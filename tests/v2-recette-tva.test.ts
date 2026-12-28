/**
 * Recette Mac (commit 990a41e), anomalie P0.1 : TVA du Sales Studio et des
 * brouillons de devis après passage en franchise en base. Scénario réel :
 * site 1 800 €, maintenance 69 €/mois sur 12 mois, acompte 30 %.
 */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import { createOpportunity } from '@/domain/pipeline';
import { createCompany } from '@/domain/companies';
import { patchSetting } from '@/domain/settings';
import { createQuote, finalizeQuote, getQuote, checkQuote, saveQuoteDraft } from '@/domain/quotes';
import { createInvoiceDraft, getInvoice } from '@/domain/invoices';
import { startSession } from '@/domain/v2/studio';
import { chosenOfferConfig, computeOffer, createOfferConfig, prepareQuoteDraft, sessionQuote, type OfferLine } from '@/domain/v2/studioOffer';

const L = (designation: string, price: number, recurring = false): OfferLine => ({
  service_id: null, designation, description: null, unit: recurring ? 'mois' : 'forfait', quantity_milli: 1000, unit_price_cents: price, vat_rate_bp: 2000, discount_bp: 0, recurring,
});

async function setup(regime: '' | 'franchise' | 'reel_simplifie') {
  const ctx = await newCtx();
  await seedReferenceDataset(ctx.db);
  await patchSetting(ctx.db, 'vat', { regime: regime as any });
  const company = await createCompany(ctx.db, { name: 'Exemple Boulangerie', kind: 'prospect', address_line1: '1 rue Imaginaire', postal_code: '21000', city: 'Dijon', email: 'contact@boulangerie.invalid', siren: '999999972' });
  const opp = await createOpportunity(ctx.db, { company_id: company, title: 'Site vitrine (exemple)', amount_cents: 120000 } as any);
  const session = await startSession(ctx.db, opp);
  await createOfferConfig(ctx.db, session.id, { label: 'Offre', lines: [L('Création de site internet', 180000), L('Maintenance', 6900, true)], settings: { deposit_bp: 3000, months: 12 } });
  return { ctx, company, opp, session };
}

describe('P0.1 — TVA du Sales Studio et des devis', () => {
  it('régime non renseigné puis franchise : offre et brouillon recalculés à 0 %, montants attendus', async () => {
    const { ctx, session } = await setup('');
    await prepareQuoteDraft(ctx.db, session.id);
    const before = (await sessionQuote(ctx.db, session.id))!;
    expect(before.quote.totals.total_ttc_cents).toBe(216000); // 20 % par défaut tant que le régime est inconnu
    expect(before.check!.errors.some((e) => /Régime de TVA/.test(e))).toBe(true); // finalisation bloquée
    await expect(finalizeQuote(ctx.db, before.quote.id)).rejects.toThrow();

    await patchSetting(ctx.db, 'vat', { regime: 'franchise' });
    const c = (await chosenOfferConfig(ctx.db, session.id))!;
    expect(c.lines.every((l) => l.vat_rate_bp === 0)).toBe(true);
    const sum = computeOffer(c.lines, c.settings, undefined, 'franchise');
    expect({ ht: sum.ht_cents, tva: sum.vat_cents, ttc: sum.ttc_cents, acompte: sum.deposit_ttc_cents, solde: sum.balance_ttc_cents, mensuel: sum.recurring.monthly_ht_cents, recurrent: sum.recurring.total_ht_cents, engagement: sum.commitment_ht_cents })
      .toEqual({ ht: 180000, tva: 0, ttc: 180000, acompte: 54000, solde: 126000, mensuel: 6900, recurrent: 82800, engagement: 262800 });
    // Même résultat sans passer le régime : les lignes lues sont déjà à 0 %.
    expect(computeOffer(c.lines, c.settings).ttc_cents).toBe(180000);

    await prepareQuoteDraft(ctx.db, session.id); // « Mettre à jour le devis (brouillon) »
    const after = (await sessionQuote(ctx.db, session.id))!;
    expect(after.quote.id).toBe(before.quote.id);
    expect(after.quote.lines.map((l) => l.vat_rate_bp)).toEqual([0]);
    expect([after.quote.totals.total_ttc_cents, after.quote.totals.total_vat_cents, after.quote.deposit_ttc_cents]).toEqual([180000, 0, 54000]);
    expect(after.check!.errors.filter((e) => /TVA/.test(e))).toEqual([]);
    expect(after.quote.special_conditions).toMatch(/Maintenance : 69,00\s€ HT \(TVA non applicable\) par mois, durée initiale 12 mois/);
  });

  it('assujetti à la TVA : 20 % conservés, acompte calculé sur le TTC', async () => {
    const { ctx, session } = await setup('reel_simplifie');
    const c = (await chosenOfferConfig(ctx.db, session.id))!;
    const sum = computeOffer(c.lines, c.settings, undefined, 'reel_simplifie');
    expect([sum.ht_cents, sum.vat_cents, sum.ttc_cents, sum.deposit_ttc_cents, sum.balance_ttc_cents, sum.recurring.total_ht_cents]).toEqual([180000, 36000, 216000, 64800, 151200, 82800]);
    await prepareQuoteDraft(ctx.db, session.id);
    const q = (await sessionQuote(ctx.db, session.id))!;
    expect([q.quote.totals.total_ttc_cents, q.quote.deposit_ttc_cents]).toEqual([216000, 64800]);
  });

  it('brouillon de devis saisi avant la franchise : remis à 0 % au prochain enregistrement ; devis finalisé immuable', async () => {
    const { ctx, company } = await setup('reel_simplifie');
    const line = { kind: 'item', designation: 'Site', quantity_milli: 1000, unit_price_cents: 180000, discount_type: 'none', discount_value: 0, vat_rate_bp: 2000, unit: 'forfait' } as any;
    const finalId = await createQuote(ctx.db, { company_id: company, lines: [line] });
    await finalizeQuote(ctx.db, finalId);
    const draftId = await createQuote(ctx.db, { company_id: company, lines: [line] });
    await patchSetting(ctx.db, 'vat', { regime: 'franchise' });
    expect((await checkQuote(ctx.db, draftId)).errors.some((e) => /Franchise en base/.test(e))).toBe(true); // bloqué tant que non enregistré
    await saveQuoteDraft(ctx.db, draftId, { title: 'Site' });
    const d = (await getQuote(ctx.db, draftId))!;
    expect([d.lines[0].vat_rate_bp, d.totals.total_ttc_cents, d.total_ttc_cents]).toEqual([0, 180000, 180000]);
    expect((await checkQuote(ctx.db, draftId)).errors.filter((e) => /TVA/.test(e))).toEqual([]);
    const f = (await getQuote(ctx.db, finalId))!;
    expect([f.status, f.lines[0].vat_rate_bp, f.total_ttc_cents]).toEqual(['envoye', 2000, 216000]);
    // Nouveau brouillon de facture en franchise : 0 % d'office.
    const inv = await createInvoiceDraft(ctx.db, { company_id: company, lines: [line] });
    expect((await getInvoice(ctx.db, inv))!.lines[0].vat_rate_bp).toBe(0);
  });
});
