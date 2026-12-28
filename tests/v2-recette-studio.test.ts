/** Recette Mac (commit 990a41e), anomalies P1.2 à P1.5 : rendez-vous, conclusion, état commercial, contact. */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import { createCompany, createContact } from '@/domain/companies';
import { createActivity } from '@/domain/activities';
import { patchSetting } from '@/domain/settings';
import { createDeal, getDeal } from '@/domain/v2/opportunities';
import { applyAmountProposal, commercialState, conclusionProposals, draftConclusion, saveConclusion, startSession, updateSessionMeeting } from '@/domain/v2/studio';
import { createOfferConfig, prepareQuoteDraft, snapshotOffer, chosenOfferConfig } from '@/domain/v2/studioOffer';

const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n: number) => local(new Date(Date.now() + n * 86400000));

async function setup() {
  const ctx = await newCtx();
  await seedReferenceDataset(ctx.db);
  await patchSetting(ctx.db, 'vat', { regime: 'franchise' });
  const company = await createCompany(ctx.db, { name: 'Exemple Garage', kind: 'prospect', address_line1: '2 rue Imaginaire', postal_code: '21000', city: 'Dijon', email: 'garage@exemple.invalid' });
  const contact = await createContact(ctx.db, { company_id: company, first_name: 'Julien', last_name: 'Martin', email: 'julien@exemple.invalid', is_primary: 1 } as any);
  const opp = await createDeal(ctx.db, { company_id: company, title: 'Site vitrine (exemple)', amount_cents: 120000 });
  return { ctx, db: ctx.db, company, contact, opp };
}
import type { Db } from '@/lib/db';
type Rdv = { id: number; due_at: string; status: string; meeting_mode: string | null };
const rdvs = (db: Db, opp: number): Promise<Rdv[]> => db.all<Rdv>("SELECT id, due_at, status, meeting_mode FROM activities WHERE type = 'rdv' AND opportunity_id = ? ORDER BY id", [opp]);

describe('P1.5 — contact de l’opportunité', () => {
  it('unique interlocuteur rattaché d’office ; plusieurs : aucun choix arbitraire', async () => {
    const { db, company, contact, opp } = await setup();
    expect((await getDeal(db, opp))!.contact_id).toBe(contact);
    await createContact(db, { company_id: company, first_name: 'Anne', last_name: 'Exemple', email: 'anne@exemple.invalid' } as any);
    const opp2 = await createDeal(db, { company_id: company, title: 'Seconde affaire', amount_cents: null });
    expect((await getDeal(db, opp2))!.contact_id).toBeNull();
  });
});

describe('P1.2 — heure du rendez-vous synchronisée', () => {
  it('modifier l’heure dans le Sales Studio met à jour le rendez-vous de l’agenda (fiche opportunité)', async () => {
    const { db, company, opp } = await setup();
    const day = inDays(3);
    await createActivity(db, { type: 'rdv', title: 'RDV', company_id: company, opportunity_id: opp, due_at: `${day}T09:00:00`, duration_min: 60, meeting_mode: 'visio', location: 'https://visio.invalid/abc' });
    const s = await startSession(db, opp);
    expect(s.meeting_at).toBe(`${day}T09:00:00`);
    await updateSessionMeeting(db, s.id, { meeting_at: `${day}T10:00`, mode: 'physique' });
    const r = await rdvs(db, opp);
    expect(r).toHaveLength(1);
    expect([r[0].due_at, r[0].meeting_mode]).toEqual([`${day}T10:00:00`, 'physique']);
    expect((await db.get<any>('SELECT location, duration_min FROM activities WHERE id = ?', [r[0].id]))).toEqual({ location: 'https://visio.invalid/abc', duration_min: 60 });
  });

  it('sans rendez-vous planifié : une date à venir en crée un seul', async () => {
    const { db, opp } = await setup();
    const s = await startSession(db, opp);
    await updateSessionMeeting(db, s.id, { meeting_at: `${inDays(5)}T14:30` });
    await updateSessionMeeting(db, s.id, { meeting_at: `${inDays(5)}T15:00` });
    const r = await rdvs(db, opp);
    expect(r.map((x) => x.due_at)).toEqual([`${inDays(5)}T15:00:00`]);
  });
});

describe('P1.3 / P1.4 — conclusion, montant, état commercial', () => {
  it('montant confirmé enregistré ; rendez-vous passé marqué fait ; une seule entrée de journal ; brouillon ≠ devis envoyé', async () => {
    const { db, company, opp } = await setup();
    const past = inDays(-1);
    await createActivity(db, { type: 'rdv', title: 'RDV', company_id: company, opportunity_id: opp, due_at: `${past}T09:00:00` });
    const s = await startSession(db, opp);
    expect((await commercialState(db, s.id)).key).toBe('aucun');
    await createOfferConfig(db, s.id, { label: 'Offre', lines: [
      { service_id: null, designation: 'Site', description: null, unit: 'forfait', quantity_milli: 1000, unit_price_cents: 180000, vat_rate_bp: 0, discount_bp: 0, recurring: false },
      { service_id: null, designation: 'Maintenance', description: null, unit: 'mois', quantity_milli: 1000, unit_price_cents: 6900, vat_rate_bp: 0, discount_bp: 0, recurring: true },
    ], settings: { deposit_bp: 3000, months: 12 } });
    expect((await commercialState(db, s.id)).label).toBe('Offre préparée');
    await snapshotOffer(db, (await chosenOfferConfig(db, s.id))!.id, 'vue_client');
    expect((await commercialState(db, s.id)).label).toBe('Offre présentée');
    await prepareQuoteDraft(db, s.id);
    expect((await commercialState(db, s.id)).label).toBe('Devis préparé (brouillon, non envoyé)');
    const prop = await conclusionProposals(db, s.id, true);
    expect(prop.stage?.to.status_key).not.toBe('devis_envoye');
    expect(prop.amount).toMatchObject({ from: expect.stringMatching(/^1.200,00/), to_cents: 180000, recurring_monthly_cents: 6900 });
    await applyAmountProposal(db, s.id, prop.amount!.to_cents);
    expect((await getDeal(db, opp))!.amount_cents).toBe(180000);

    const before = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log WHERE entity_type = 'opportunite' AND entity_id = ? AND summary LIKE 'Sales Studio : %conclusion%' OR summary LIKE 'Sales Studio : session terminée%'", [opp]))!.n;
    const c = { ...(await draftConclusion(db, s.id)), summary: 'Échange fictif.', follow_ups: [{ title: 'Relancer', due_date: '2027-01-05' }] };
    const saved = await saveConclusion(db, s.id, c); // « Enregistrer la conclusion »
    await saveConclusion(db, s.id, saved, { complete: true }); // « Terminer la session »
    const logs = await db.all<{ summary: string }>("SELECT summary FROM audit_log WHERE entity_type = 'opportunite' AND entity_id = ? AND summary LIKE 'Sales Studio : %' AND (summary LIKE '%conclusion%' OR summary LIKE '%terminée%')", [opp]);
    expect(logs.length - before).toBe(1);
    const relances = await db.all<{ due_at: string }>("SELECT due_at FROM activities WHERE type = 'relance' AND opportunity_id = ?", [opp]);
    expect(relances.map((x) => x.due_at)).toEqual(['2027-01-05T09:00:00']); // créée une seule fois
    expect((await rdvs(db, opp)).map((x) => x.status)).toEqual(['fait']);
  });

  it('un rendez-vous à venir n’est pas clôturé par la fin d’une session de préparation', async () => {
    const { db, company, opp } = await setup();
    await createActivity(db, { type: 'rdv', title: 'RDV', company_id: company, opportunity_id: opp, due_at: `${inDays(4)}T09:00:00` });
    const s = await startSession(db, opp);
    await saveConclusion(db, s.id, { ...(await draftConclusion(db, s.id)), summary: 'Préparation.' }, { complete: true });
    expect((await rdvs(db, opp)).map((x) => x.status)).toEqual(['a_faire']);
  });
});

describe('P1.6 — support de présentation prérempli, rien d’inventé', () => {
  it('reprend découverte et offre, signale les diapositives incomplètes', async () => {
    const { saveAnswer } = await import('@/domain/v2/studio');
    const { createDeck, ensureDefaultTemplate, getDeck, incompleteSlides, prefillSessionDeck, templateVars, slideIssues } = await import('@/domain/v2/deck');
    const { db, opp } = await setup();
    const s = await startSession(db, opp);
    const tpl = await ensureDefaultTemplate(db);
    // Sans aucune information : rien n'est rempli, les diapositives génériques sont signalées.
    const empty = await createDeck(db, { title: 'Vide', kind: 'session', session_id: s.id, from_deck_id: tpl, vars: await templateVars(db, { name: 'Exemple Garage' }) });
    expect(await prefillSessionDeck(db, empty, s.id)).toBe(0);
    const inc0 = (await incompleteSlides(db, empty)).map((x) => x.issues.join());
    expect(inc0.some((t) => /Constat 1/.test(t))).toBe(true);
    expect(inc0.some((t) => /points génériques/.test(t))).toBe(true);

    await saveAnswer(db, s.id, 'activite', 'Garage automobile, clientèle de particuliers');
    await saveAnswer(db, s.id, 'objectif', JSON.stringify(['Plus d’appels']));
    await saveAnswer(db, s.id, 'fixe.need', 'Être trouvé sur Google');
    await saveAnswer(db, s.id, 'fixe.current_situation', 'Aucun site, une fiche Google incomplète');
    await createOfferConfig(db, s.id, { label: 'Offre', lines: [
      { service_id: null, designation: 'Site vitrine', description: null, unit: 'forfait', quantity_milli: 1000, unit_price_cents: 180000, vat_rate_bp: 0, discount_bp: 0, recurring: false },
      { service_id: null, designation: 'Maintenance', description: null, unit: 'mois', quantity_milli: 1000, unit_price_cents: 6900, vat_rate_bp: 0, discount_bp: 0, recurring: true },
    ], settings: { deposit_bp: 3000, months: 12 } });
    const deck = await createDeck(db, { title: 'Garage', kind: 'session', session_id: s.id, from_deck_id: tpl, vars: await templateVars(db, { name: 'Exemple Garage' }) });
    expect(await prefillSessionDeck(db, deck, s.id)).toBeGreaterThanOrEqual(4);
    const slides = (await getDeck(db, deck))!.slides;
    const byType = (t: string) => slides.find((x) => x.layout === t)!;
    expect(slides.find((x) => x.data.kicker === 'Votre entreprise')!.data.items).toEqual(['Activité et clientèle : Garage automobile, clientèle de particuliers', 'Objectif : Plus d’appels']);
    expect(byType('diagnostic').data.findings).toEqual([
      { title: 'Besoin exprimé', text: 'Être trouvé sur Google', evidence: 'declaratif' },
      { title: 'Situation actuelle', text: 'Aucun site, une fiche Google incomplète', evidence: 'declaratif' },
    ]);
    expect(byType('deux_colonnes').data.right!.items).toEqual(['Site vitrine', 'Maintenance']);
    const prices = byType('tarifs').data.prices!;
    expect(prices.map((p) => p.label)).toEqual(['Site vitrine', 'Maintenance']);
    expect(prices[0].amount).toMatch(/^1.800,00/);
    expect(prices[1].detail).toMatch(/TVA non applicable · durée initiale 12 mois · abonnement distinct/);
    expect(byType('tarifs').data.note).toMatch(/Acompte 30 % à la signature : 540,00.*solde 1.260,00/);
    expect(slideIssues(byType('diagnostic'))).toEqual([]);
    // Notes privées jamais reprises dans le contenu des diapositives.
    expect(JSON.stringify(slides.map((x) => x.data))).not.toMatch(/Ne présenter comme/);
  });
});
