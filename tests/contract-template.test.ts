import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { newCtx, completeSetup, clientInput } from './helpers';
import { createCompany, createContact } from '@/domain/companies';
import { createQuote, finalizeQuote, getQuote } from '@/domain/quotes';
import { patchSetting, getAllSettings } from '@/domain/settings';
import { buildContract, DEFAULT_OFFER, NOUVEAU_TEXTE, MISSING, type ContractParams } from '@/domain/contractTemplate';
import {
  clientForContract, generateAgreement, getAgreement, listOffers, markAgreementSigned, previewContractPdf, saveOffer, servicesFromQuote, deleteOffer,
} from '@/domain/agreements';
import { listContracts } from '@/domain/contracts';
import type { DocLine } from '@/domain/docCommon';

const params = (over: Partial<ContractParams> = {}): ContractParams => ({
  ...DEFAULT_OFFER,
  startDate: '2026-12-01',
  issueDate: '2026-11-21',
  client: { name: 'Boulangerie Martin', address: '3 place du Marché, 69001 Lyon', siret: '55210055400012', representative: 'Paul Martin, gérant', email: 'paul@boulangerie.fr' },
  ...over,
});

const plain = (s: string) => s.replace(/\*\*/g, '');

async function seller() {
  const { db } = await newCtx();
  await completeSetup(db, 'franchise');
  await patchSetting(db, 'company', { address_line1: "7 rue de la Fée d'Argouges", postal_code: '61150', city: 'Rânes', email: 'contact@signal-digital.fr', phone: '07 77 75 11 58' });
  return getAllSettings(db);
}

describe('trame de contrat', () => {
  it('reprend mot pour mot le contrat relu (abonnement 12 mois, 249 €/mois)', async () => {
    const s = await seller();
    const d = buildContract(params(), s.company, s.vat);
    expect(d.title).toBe("Contrat d'accompagnement : Accompagnement complet");
    expect(d.subtitle).toBe("Abonnement mensuel avec une période d'engagement de 12 mois.");
    expect(d.headerRight).toEqual(['Contrat de prestation de services', 'Établi le 21 novembre 2026']);
    expect(d.seller.lines.map(plain)).toEqual([
      'Giovani Zunino, entrepreneur individuel (EI), exerçant sous le nom commercial Signal Digital',
      "7 rue de la Fée d'Argouges, 61150 Rânes",
      'SIRET : 944 784 891 00011',
      'contact@signal-digital.fr · 07 77 75 11 58',
      'TVA non applicable, art. 293 B du CGI',
    ]);
    expect(d.articles.map((a) => a.title)).toEqual([
      'Objet', 'Prestations incluses', 'Prestations non incluses', 'Engagements du Client', 'Durée et engagement', 'Prix et paiement',
      'Obligation de moyens', 'Propriété', 'Résiliation anticipée', 'Confidentialité et données personnelles', 'Responsabilité', 'Droit applicable et litiges',
    ]);
    const text = plain(JSON.stringify(d.articles));
    for (const phrase of [
      "accompagne le Client pour améliorer sa visibilité en ligne, dans le cadre de l'offre « Accompagnement complet ».",
      'Le contrat prend effet le 1er décembre 2026 pour une période d\'engagement ferme de 12 mois. À son échéance, le contrat est reconduit tacitement pour une nouvelle période de 12 mois',
      "au moins 1 mois avant la date d'échéance",
      'Prix : 249 € par mois. TVA non applicable, art. 293 B du CGI.',
      'Une facture est émise au début de chaque mois. Elle est payable sous 8 jours par virement bancaire.',
      'Valider ou commenter les contenus proposés dans un délai de 7 jours ; à défaut, le Prestataire peut les publier.',
      'ne peut excéder le montant payé par le Client au titre des trois derniers mois',
      'ne le dispense pas du paiement des mensualités restant dues jusqu\'au terme de cette période.',
    ]) expect(text).toContain(phrase);
    expect(d.newTextNotes).toEqual([]); // rien d'autre que le texte relu
    expect(d.missing).toEqual([]);
  });

  it('variantes : paiement unique, durée fixe, périodicité ; passages nouveaux signalés ; cases manquantes', async () => {
    const s = await seller();
    const u = buildContract(params({ kind: 'unique', offerName: 'Création de site vitrine', purpose: 'créer son site internet', priceCents: 180000, depositPercent: 30, deliveryText: '4 semaines', adsBudgetClause: false }), s.company, s.vat);
    expect(u.title).toBe('Contrat de prestation : Création de site vitrine');
    const t = plain(JSON.stringify(u.articles));
    expect(t).toContain("Prix : 1 800 € pour l'ensemble des prestations");
    expect(t).toContain('Un acompte de 30 % (540 €) est facturé à la signature du contrat');
    expect(t).toContain('dans un délai de 4 semaines');
    expect(t).not.toContain('mensualités');
    expect(u.articles.find((a) => a.title === 'Durée et délais')).toBeTruthy();
    expect(u.newTextNotes).toEqual(expect.arrayContaining([NOUVEAU_TEXTE.uniqueDuree, NOUVEAU_TEXTE.uniquePrix, NOUVEAU_TEXTE.uniqueResiliation, NOUVEAU_TEXTE.uniqueResponsabilite]));
    const f = buildContract(params({ tacitRenewal: false, engagementMonths: 6, periodicity: 'trimestriel', priceCents: 70000 }), s.company, s.vat);
    expect(f.subtitle).toBe('Abonnement trimestriel pour une durée de 6 mois.');
    expect(plain(JSON.stringify(f.articles))).toContain('Prix : 700 € par trimestre.');
    expect(f.newTextNotes).toEqual(expect.arrayContaining([NOUVEAU_TEXTE.dureeFixe, NOUVEAU_TEXTE.periodicite]));
    const m = buildContract(params({ client: { name: '', address: '', siret: '', representative: '', email: '' }, startDate: '' }), s.company, s.vat);
    expect(m.missing).toEqual(["Date de prise d'effet", 'Nom du client', 'Adresse du client', 'SIRET du client', 'Représentant du client', 'E-mail du client']);
    expect(m.client.lines.join(' ')).toContain(MISSING);
    const p = buildContract(params({ particular: 'Remise de bienvenue : premier mois offert.' }), s.company, s.vat);
    expect(p.articles.map((a) => a.title).slice(-2)).toEqual(['Conditions particulières', 'Droit applicable et litiges']);
  });

  it('génération, reprise du client et du devis, signature → facturation récurrente ; offres enregistrées', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db, 'franchise');
    const c = await createCompany(ctx.db, { ...clientInput, siret: '55210055400012' });
    await createContact(ctx.db, { company_id: c, first_name: 'Paul', last_name: 'Martin', job_title: 'Gérant', email: 'paul@bm.fr', is_primary: 1 });
    expect(await clientForContract(ctx.db, c)).toEqual({ name: 'Boulangerie Martin', address: '3 place du Marché, 69001 Lyon', siret: '55210055400012', representative: 'Paul Martin, Gérant', email: 'paul@bm.fr' });
    const line: DocLine = { kind: 'item', designation: 'Fiche Google', description: 'Optimisation et suivi', quantity_milli: 1000, unit_price_cents: 24900, discount_type: 'none', discount_value: 0, vat_rate_bp: 0 };
    const q = await createQuote(ctx.db, { company_id: c, lines: [line] });
    await finalizeQuote(ctx.db, q);
    expect(await servicesFromQuote(ctx.db, q)).toMatchObject({ services: ['Fiche Google : Optimisation et suivi'], priceCents: 24900 });

    const p = params({ client: await clientForContract(ctx.db, c) });
    const { pdf } = await previewContractPdf(ctx, p);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    if (process.env.CONTRACT_SAMPLE) writeFileSync(process.env.CONTRACT_SAMPLE, pdf);
    const id = await generateAgreement(ctx, { companyId: c, quoteId: q, params: p });
    const a = (await getAgreement(ctx.db, id))!;
    expect(a).toMatchObject({ status: 'brouillon', signer_email: 'paul@bm.fr', title: "Contrat d'accompagnement : Accompagnement complet" });
    await markAgreementSigned(ctx, id, { acceptLinkedQuote: true, createBilling: true });
    expect((await getQuote(ctx.db, q))!.status).toBe('accepte');
    const billing = await listContracts(ctx.db, {});
    expect(billing).toHaveLength(1);
    expect(billing[0]).toMatchObject({ amount_cents: 24900, periodicity: 'mensuel', start_date: '2026-12-01', renewal_date: '2027-12-01', company_id: c });

    expect((await listOffers(ctx.db)).map((o) => o.offerName)).toEqual(['Accompagnement complet']);
    await saveOffer(ctx.db, { ...p, kind: 'unique', priceCents: 180000 }, 'Site vitrine');
    expect((await listOffers(ctx.db)).map((o) => o.offerName)).toEqual(['Accompagnement complet', 'Site vitrine']);
    expect((await listOffers(ctx.db))[1]).not.toHaveProperty('client');
    await deleteOffer(ctx.db, 'site-vitrine');
    await expect(deleteOffer(ctx.db, 'accompagnement-complet')).rejects.toThrow(/au moins une/);
  });
});
