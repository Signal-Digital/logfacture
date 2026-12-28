/** Lot 4 V2 — Sales Studio : session, découverte, configurateur, brouillon de devis, conclusion, instantanés. */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import { createOpportunity, getOpportunity } from '@/domain/pipeline';
import { createCompany, createContact } from '@/domain/companies';
import { patchSetting } from '@/domain/settings';
import { getQuote, finalizeQuote } from '@/domain/quotes';
import { getQualification } from '@/domain/prospecting/conversion';
import { listActivities } from '@/domain/activities';
import { listInteractions } from '@/domain/v2/model';
import {
  activeSession, applyAmountProposal, buildBrief, cancelSession, conclusionProposals, draftConclusion, getDiscovery, getSession,
  listSessions, saveAnswer, saveConclusion, saveDiscoveryQuestions, savePrivateNote, sessionProgress, setChecklistItem, setStep, startSession,
  DEFAULT_QUESTIONS, FIXED_PREFIX, CHECKLIST,
} from '@/domain/v2/studio';
import {
  chooseOfferConfig, computeOffer, confirmDiscount, createOfferConfig, duplicateOfferConfig, lineFromCatalog, listOfferConfigs, listOfferSnapshots,
  offerCatalog, offerDocLines, prepareQuoteDraft, quoteDraftMissing, sessionQuote, snapshotOffer, suggestFromDiscovery, updateOfferConfig,
  type OfferLine,
} from '@/domain/v2/studioOffer';
import { computeTotals, depositAmount } from '@/lib/money';

async function setup() {
  const ctx = await newCtx();
  const ref = await seedReferenceDataset(ctx.db);
  const company = await createCompany(ctx.db, {
    name: 'Exemple Menuiserie Valet', kind: 'prospect', address_line1: '4 rue Imaginaire', postal_code: '71100', city: 'Chalon-sur-Saône',
    email: 'contact@menuiserie-valet.invalid', siren: '999999994',
  });
  const contactId = await createContact(ctx.db, { company_id: company, first_name: 'Paul', last_name: 'Exemple', job_title: 'Gérant', email: 'paul@menuiserie-valet.invalid' } as any);
  const opp = await createOpportunity(ctx.db, { company_id: company, contact_id: contactId, title: 'Refonte du site (exemple)' });
  return { ctx, ref, company, opp, contactId };
}

const L = (designation: string, price: number, opts: Partial<OfferLine> = {}): OfferLine => ({
  service_id: null, designation, description: null, unit: 'forfait', quantity_milli: 1000, unit_price_cents: price, vat_rate_bp: 2000, discount_bp: 0, recurring: false, ...opts,
});

describe('Sales Studio — cycle de vie de la session', () => {
  it('démarre une seule session ouverte par opportunité, reprend à la dernière étape, se termine', async () => {
    const { ctx, opp } = await setup();
    const s = await startSession(ctx.db, opp);
    expect(s.status).toBe('preparation');
    expect(s.current_step).toBe('preparation');
    expect((await startSession(ctx.db, opp)).id).toBe(s.id);
    await setStep(ctx.db, s.id, 'devis');
    const again = await activeSession(ctx.db, opp);
    expect(again?.current_step).toBe('devis');
    expect(again?.status).toBe('offre');
    await saveConclusion(ctx.db, s.id, { ...(await draftConclusion(ctx.db, s.id)), summary: 'Échange fictif.' }, { complete: true });
    expect((await getSession(ctx.db, s.id))?.status).toBe('terminee');
    expect(await activeSession(ctx.db, opp)).toBeUndefined();
    // Session terminée : consultable, non modifiable.
    await expect(saveAnswer(ctx.db, s.id, 'activite', 'x')).rejects.toThrow(/terminée/);
    const s2 = await startSession(ctx.db, opp);
    expect(s2.id).not.toBe(s.id);
    await cancelSession(ctx.db, s2.id);
    const all = await listSessions(ctx.db, { opportunityId: opp });
    expect(all.map((x) => x.status).sort()).toEqual(['annulee', 'terminee']);
    // Visible dans l'activité de l'entreprise (journal).
    const h = await listInteractions(ctx.db, all[0].company_id!);
    expect(h.some((x) => /Sales Studio : session terminée/.test(x.title))).toBe(true);
  });

  it('liste de préparation et avancement des étapes (vide, partiel, complet)', async () => {
    const { ctx, opp } = await setup();
    const s = await startSession(ctx.db, opp);
    let p = await sessionProgress(ctx.db, s.id);
    expect(p).toEqual({ preparation: 'vide', decouverte: 'vide', offre: 'vide', devis: 'vide', conclusion: 'vide' });
    await setChecklistItem(ctx.db, s.id, CHECKLIST[0].key, true);
    p = await sessionProgress(ctx.db, s.id);
    expect(p.preparation).toBe('partiel');
    for (const c of CHECKLIST) await setChecklistItem(ctx.db, s.id, c.key, true);
    expect((await sessionProgress(ctx.db, s.id)).preparation).toBe('complet');
  });

  it('briefing : uniquement des données de la base, chacune avec sa source ; inconnues signalées', async () => {
    const { ctx, opp } = await setup();
    const b = await buildBrief(ctx, opp);
    expect(b.company.name).toBe('Exemple Menuiserie Valet');
    expect(b.facts.length).toBeGreaterThan(0);
    for (const f of b.facts) expect(f.source.trim().length).toBeGreaterThan(0);
    expect(b.facts.some((f) => f.text.includes('Paul Exemple') && f.source === 'contacts')).toBe(true);
    expect(b.unknowns).toContain('Montant de l’affaire (inconnu, non compté comme zéro)');
    expect(b.audit.available).toBe(false);
    // Aucun texte du briefing ne cite une entreprise absente de la base.
    const names = (await ctx.db.all<{ name: string }>('SELECT name FROM companies')).map((r) => r.name);
    const exempleMentions = JSON.stringify(b).match(/Exemple [A-Z][a-zé]+ [A-Z][a-zé]+/g) ?? [];
    for (const m of exempleMentions) expect(names.some((n) => n.startsWith(m))).toBe(true);
  });
});

describe('Sales Studio — découverte', () => {
  it('sauvegarde automatique : chaque réponse est relue après « rechargement »', async () => {
    const { ctx, opp } = await setup();
    const s = await startSession(ctx.db, opp);
    await saveAnswer(ctx.db, s.id, 'activite', 'Plomberie, particuliers (fictif)');
    await saveAnswer(ctx.db, s.id, 'presence', JSON.stringify(['Site ancien', 'Fiche Google']));
    await saveAnswer(ctx.db, s.id, 'activite', 'Plomberie et chauffage, particuliers (fictif)');
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}need`, 'Être trouvé sur Google');
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}decision_maker`, 'oui');
    await savePrivateNote(ctx.db, s.id, 'Note privée fictive');
    const d = await getDiscovery(ctx.db, s.id);
    expect(d.answers.activite).toBe('Plomberie et chauffage, particuliers (fictif)');
    expect(JSON.parse(d.answers.presence)).toEqual(['Site ancien', 'Fiche Google']);
    expect(d.fixed.need).toBe('Être trouvé sur Google');
    expect(d.fixed.decision_maker).toBe('oui');
    expect(d.privateNote).toBe('Note privée fictive');
    expect(d.answered).toBe(4);
    expect(d.total).toBe(DEFAULT_QUESTIONS.length + 7);
    const n = await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sales_discovery_answers WHERE session_id = ?', [s.id]);
    expect(n?.n).toBe(4);
    await expect(saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}decision_maker`, 'peut-être')).rejects.toThrow();
    await expect(saveAnswer(ctx.db, s.id, 'inexistante', 'x')).rejects.toThrow();
  });

  it('champs fixes de la phase 3 reportés dans meeting_qualifications (opportunité issue d’une piste)', async () => {
    const { ctx, ref, opp } = await setup();
    const cand = ref.pilot.ids.D1;
    await ctx.db.run('UPDATE opportunities SET candidate_id = ? WHERE id = ?', [cand, opp]);
    const s = await startSession(ctx.db, opp);
    expect(s.candidate_id).toBe(cand);
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}need`, 'Site vitrine (fictif)');
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}deadline`, 'Mars');
    const q = await getQualification(ctx.db, cand);
    expect(q.need).toBe('Site vitrine (fictif)');
    expect(q.deadline).toBe('Mars');
    const row = await ctx.db.get<{ opportunity_id: number }>('SELECT opportunity_id FROM meeting_qualifications WHERE candidate_id = ?', [cand]);
    expect(row?.opportunity_id).toBe(opp);
    // Lisibles depuis une nouvelle session (pré-remplissage depuis la qualification).
    await cancelSession(ctx.db, s.id);
    const s2 = await startSession(ctx.db, opp);
    expect((await getDiscovery(ctx.db, s2.id)).fixed.need).toBe('Site vitrine (fictif)');
  });

  it('questionnaire personnalisable (clés uniques, choix obligatoires pour les questions à choix)', async () => {
    const { ctx, opp } = await setup();
    await saveDiscoveryQuestions(ctx.db, [{ key: '', label: 'Nombre de salariés', kind: 'texte' }, { key: '', label: 'Nombre de salariés', kind: 'choix', options: ['1', '2 à 5'] }]);
    const s = await startSession(ctx.db, opp);
    const d = await getDiscovery(ctx.db, s.id);
    expect(d.questions.map((q) => q.key)).toEqual(['nombre_de_salaries', 'nombre_de_salaries_2']);
    await expect(saveDiscoveryQuestions(ctx.db, [{ key: 'x', label: 'Choix', kind: 'choix', options: [] }])).rejects.toThrow();
    await expect(saveDiscoveryQuestions(ctx.db, [])).rejects.toThrow();
  });
});

describe('Sales Studio — configurateur et devis', () => {
  it('catalogue : prestations actives et offres validées avec prix uniquement (AC-SS-15)', async () => {
    const { ctx } = await setup();
    let cat = await offerCatalog(ctx.db);
    expect(cat.every((c) => c.kind === 'prestation')).toBe(true);
    const services = await ctx.db.all<{ id: number }>('SELECT id FROM services WHERE archived_at IS NULL');
    expect(cat.length).toBe(services.length);
    const commercial = (await import('@/domain/settings')).getSetting;
    const com = await commercial(ctx.db, 'commercial');
    await patchSetting(ctx.db, 'commercial', { offers: [{ ...com.offers[0], validated: true, price_from_eur: 1490 }, { ...com.offers[1], validated: false, price_from_eur: 900 }, { ...com.offers[2], validated: true, price_from_eur: null }] });
    cat = await offerCatalog(ctx.db);
    const offers = cat.filter((c) => c.kind === 'offre');
    expect(offers.map((o) => [o.name, o.unit_price_cents])).toEqual([[com.offers[0].label, 149000]]);
    // Franchise en base : TVA à 0 %.
    await patchSetting(ctx.db, 'vat', { regime: 'franchise' });
    expect((await offerCatalog(ctx.db)).every((c) => c.vat_rate_bp === 0)).toBe(true);
  });

  it('totaux du configurateur = totaux du moteur de devis, au centime (AC-SS-16, 19, 20, 23)', async () => {
    const { ctx, opp, company, contactId } = await setup();
    const s = await startSession(ctx.db, opp);
    expect(await quoteDraftMissing(ctx.db, s.id)).toHaveLength(1);
    await expect(prepareQuoteDraft(ctx.db, s.id)).rejects.toThrow(/pas encore/);
    const lines: OfferLine[] = [
      L('Site vitrine (exemple)', 149_000),
      L('Fiche Google (exemple)', 9_999, { discount_bp: 750, quantity_milli: 3000 }),
      L('Pages supplémentaires', 18_033, { quantity_milli: 2500, discount_bp: 333, vat_rate_bp: 1000 }),
      L('Maintenance', 4_900, { recurring: true, unit: 'mois' }),
    ];
    const id = await createOfferConfig(ctx.db, s.id, { label: 'Proposition A', lines, settings: { deposit_bp: 3000, payment_terms: 'Virement à 30 jours (exemple)', months: 12 } });
    const sum = computeOffer(lines, { deposit_bp: 3000, payment_terms: null, months: 12, discount_confirmed_bp: 0 });
    const ref = computeTotals(offerDocLines(lines));
    expect(sum.ht_cents).toBe(ref.total_ht_cents);
    expect(sum.ttc_cents).toBe(ref.total_ttc_cents);
    expect(sum.deposit_ttc_cents).toBe(depositAmount(ref.total_ttc_cents, 'percent', 3000));
    expect(sum.recurring.monthly_ht_cents).toBe(4_900);
    expect(sum.recurring.total_ht_cents).toBe(4_900 * 12);
    expect(sum.commitment_ht_cents).toBe(sum.ht_cents + 4_900 * 12);
    expect(sum.balance_ttc_cents).toBe(sum.ttc_cents - sum.deposit_ttc_cents);

    const { quoteId, created } = await prepareQuoteDraft(ctx.db, s.id);
    expect(created).toBe(true);
    const q = (await getQuote(ctx.db, quoteId))!;
    expect(q.status).toBe('brouillon');
    expect(q.company_id).toBe(company);
    expect(q.contact_id).toBe(contactId);
    expect(q.opportunity_id).toBe(opp);
    expect(q.title).toBe('Refonte du site (exemple)');
    expect(q.payment_terms).toBe('Virement à 30 jours (exemple)');
    expect(q.deposit_type).toBe('percent');
    expect(q.deposit_value).toBe(3000);
    expect(q.totals.total_ht_cents).toBe(sum.ht_cents);
    expect(q.totals.total_vat_cents).toBe(sum.vat_cents);
    expect(q.totals.total_ttc_cents).toBe(sum.ttc_cents);
    expect(q.deposit_ttc_cents).toBe(sum.deposit_ttc_cents);
    expect(q.lines.map((l) => [l.designation, l.quantity_milli, l.unit_price_cents, l.discount_type, l.discount_value, l.vat_rate_bp])).toEqual([
      ['Site vitrine (exemple)', 1000, 149_000, 'none', 0, 2000],
      ['Fiche Google (exemple)', 3000, 9_999, 'percent', 750, 2000],
      ['Pages supplémentaires', 2500, 18_033, 'percent', 333, 1000],
    ]);
    // Récurrent : hors lignes, mentionné dans les conditions (AC-SS-18).
    expect(q.special_conditions).toMatch(/Maintenance : 49,00\s€ HT par mois.*12 mois/);
    const link = await ctx.db.get<{ sales_session_id: number }>('SELECT sales_session_id FROM quotes WHERE id = ?', [quoteId]);
    expect(link?.sales_session_id).toBe(s.id);
    expect((await getSession(ctx.db, s.id))?.quote_id).toBe(quoteId);
    // Contrôles checkBeforeIssue disponibles.
    const sq = (await sessionQuote(ctx.db, s.id))!;
    expect(sq.check).not.toBeNull();
    expect(sq.check!.errors).toEqual([]);

    // Modification de l'offre : le même brouillon est mis à jour.
    await updateOfferConfig(ctx.db, id, { lines: lines.slice(0, 1) });
    const again = await prepareQuoteDraft(ctx.db, s.id);
    expect(again).toEqual({ quoteId, created: false });
    expect((await getQuote(ctx.db, quoteId))!.totals.total_ht_cents).toBe(149_000);
    // Devis finalisé : un nouveau brouillon est créé, l'ancien n'est pas touché.
    await finalizeQuote(ctx.db, quoteId);
    const third = await prepareQuoteDraft(ctx.db, s.id);
    expect(third.created).toBe(true);
    expect(third.quoteId).not.toBe(quoteId);
    expect((await sessionProgress(ctx.db, s.id)).devis).toBe('partiel');
  });

  it('franchise en base : TVA nulle, totaux identiques au moteur', async () => {
    const { ctx, opp } = await setup();
    await patchSetting(ctx.db, 'vat', { regime: 'franchise' });
    const s = await startSession(ctx.db, opp);
    const cat = await offerCatalog(ctx.db);
    const lines = [lineFromCatalog(cat.find((c) => !c.recurring)!), lineFromCatalog(cat.find((c) => c.recurring)!)];
    await createOfferConfig(ctx.db, s.id, { lines });
    const sum = computeOffer(lines);
    expect(sum.vat_cents).toBe(0);
    const { quoteId } = await prepareQuoteDraft(ctx.db, s.id);
    const q = (await getQuote(ctx.db, quoteId))!;
    expect(q.totals.total_ttc_cents).toBe(sum.ttc_cents);
    expect(q.totals.total_vat_cents).toBe(0);
    expect(q.special_conditions).toMatch(/TVA non applicable/);
  });

  it('remise au-delà de la limite : confirmation exigée avant le devis (AC-SS-17)', async () => {
    const { ctx, opp } = await setup();
    const s = await startSession(ctx.db, opp);
    const id = await createOfferConfig(ctx.db, s.id, { lines: [L('Site', 100_000, { discount_bp: 1500 })] });
    expect(computeOffer((await listOfferConfigs(ctx.db, s.id))[0].lines).needs_discount_confirmation).toBe(true);
    expect((await quoteDraftMissing(ctx.db, s.id)).join(' ')).toMatch(/15\s%.*10\s%/);
    expect((await sessionProgress(ctx.db, s.id)).offre).toBe('partiel');
    await confirmDiscount(ctx.db, id);
    expect(await quoteDraftMissing(ctx.db, s.id)).toEqual([]);
    // Une remise plus forte exige une nouvelle confirmation.
    await updateOfferConfig(ctx.db, id, { lines: [L('Site', 100_000, { discount_bp: 2000 })] });
    expect(await quoteDraftMissing(ctx.db, s.id)).toHaveLength(1);
  });

  it('plusieurs propositions : une seule retenue, variante, suggestion d’après la découverte', async () => {
    const { ctx, opp } = await setup();
    const s = await startSession(ctx.db, opp);
    const a = await createOfferConfig(ctx.db, s.id, { lines: [L('Site', 100_000)] });
    const b = await duplicateOfferConfig(ctx.db, a);
    let all = await listOfferConfigs(ctx.db, s.id);
    expect(all.map((c) => c.chosen)).toEqual([true, false]);
    await chooseOfferConfig(ctx.db, b);
    all = await listOfferConfigs(ctx.db, s.id);
    expect(all.map((c) => c.chosen)).toEqual([false, true]);
    const cat = await offerCatalog(ctx.db);
    const sug = suggestFromDiscovery(cat, 'Page d’attente · veut être trouvé sur Google');
    expect(sug.map((x) => x.item.name)).toEqual(expect.arrayContaining(['Création de site Internet', 'Optimisation Google Business Profile']));
  });
});

describe('Sales Studio — instantanés et conclusion', () => {
  it('instantané non modifiable, empreinte SHA-256, pas de doublon identique (AC-SS-24)', async () => {
    const { ctx, opp } = await setup();
    const s = await startSession(ctx.db, opp);
    const id = await createOfferConfig(ctx.db, s.id, { lines: [L('Site', 100_000)] });
    const snap = await snapshotOffer(ctx.db, id, 'vue_client');
    expect(snap.snapshot_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await snapshotOffer(ctx.db, id, 'vue_client')).id).toBe(snap.id);
    await expect(ctx.db.run("UPDATE sales_offer_snapshots SET snapshot_json = '{}' WHERE id = ?", [snap.id])).rejects.toThrow(/plus modifiable/);
    // L'offre modifiée ensuite ne change pas l'instantané.
    await updateOfferConfig(ctx.db, id, { lines: [L('Site', 120_000)] });
    const after = await listOfferSnapshots(ctx.db, s.id);
    const first = after.find((x) => x.id === snap.id)!;
    expect(JSON.parse(first.snapshot_json).summary.ht_cents).toBe(100_000);
    expect(first.snapshot_sha256).toBe(snap.snapshot_sha256);
    const second = await snapshotOffer(ctx.db, id, 'vue_client');
    expect(second.id).not.toBe(snap.id);
    expect(JSON.parse(second.snapshot_json).summary.ht_cents).toBe(120_000);
  });

  it('conclusion : compte rendu pré-rempli, relances datées créées une fois, propositions confirmées (AC-SS-25, 26, 27)', async () => {
    const { ctx, opp } = await setup();
    const s = await startSession(ctx.db, opp);
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}need`, 'Être trouvé à Chalon');
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}decision_maker`, 'oui');
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}deadline`, 'Mars');
    await saveAnswer(ctx.db, s.id, `${FIXED_PREFIX}budget`, '1 500 à 2 000 € HT');
    await createOfferConfig(ctx.db, s.id, { lines: [L('Site', 150_000)] });
    const draft = await draftConclusion(ctx.db, s.id);
    expect(draft.summary).toContain('Besoin exprimé : Être trouvé à Chalon.');
    expect(draft.summary).toContain('Offre étudiée : Site.');
    expect(draft.criteria).toEqual({ need: true, decider: true, budget: true, deadline: true });
    await expect(saveConclusion(ctx.db, s.id, { ...draft, budget_confirmed: '' })).rejects.toThrow(/Budget/);
    const saved = await saveConclusion(ctx.db, s.id, { ...draft, objections: 'Prix (fictif)', decisions: 'Devis avant le 08/01', follow_ups: [{ title: 'Relancer le devis', due_date: '2027-01-07' }] });
    expect(saved.follow_ups[0].activity_id).toBeTruthy();
    await saveConclusion(ctx.db, s.id, saved);
    const acts = (await listActivities(ctx.db, {} as any)).filter((a) => a.title === 'Relancer le devis');
    expect(acts).toHaveLength(1);
    expect(acts[0].type).toBe('relance');
    expect(acts[0].due_at).toBe('2027-01-07T09:00:00');
    expect(acts[0].opportunity_id).toBe(opp);
    const st = await getSession(ctx.db, s.id);
    expect(st?.outcome).toBe('qualifie');
    expect(JSON.parse(st!.conclusion_json!).objections).toBe('Prix (fictif)');
    expect((await listOfferSnapshots(ctx.db, s.id)).some((x) => x.reason === 'conclusion')).toBe(true);
    // Propositions : rien n'est appliqué sans confirmation.
    const before = await getOpportunity(ctx.db, opp);
    const p = await conclusionProposals(ctx.db, s.id, true);
    expect(p.amount?.to_cents).toBe(150_000);
    expect(p.stage).not.toBeNull();
    expect((await getOpportunity(ctx.db, opp))).toEqual(before);
    await applyAmountProposal(ctx.db, s.id, p.amount!.to_cents);
    expect((await getOpportunity(ctx.db, opp))?.amount_cents).toBe(150_000);
    // Les objections sont reprises dans le briefing suivant.
    await saveConclusion(ctx.db, s.id, saved, { complete: true });
    expect((await buildBrief(ctx, opp)).previousObjections[0].text).toBe('Prix (fictif)');
  });
});
