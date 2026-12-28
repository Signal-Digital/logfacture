/** Lot 3c V2 — Objectifs : calculateur d'effort, rythme, garde-fou, indicateurs, historique, reprise des objectifs quotidiens. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx } from './helpers';
import { computeEffort, deductiblePipeline, frenchHolidays, rdvConversionRate, remainingWorkingDays, signatureRate, workingDays, RELIABILITY_THRESHOLD, averageBasket } from '@/domain/v2/objectivesPlan';
import { deleteObjective, listObjectives, saveObjective } from '@/domain/v2/objectives';
import { getSetting } from '@/domain/settings';
import { createCompany } from '@/domain/companies';

const base = { pipelineCents: 0, basketCents: 150000, rdvConversion: 0.25, replyToRdv: 0.5, positiveReplyRate: 0.03, workingDaysLeft: 20, plannedUnqualifiedRdv: 0, dailyCap: 20 };

afterEach(() => vi.useRealTimers());

describe('calculateur d’effort', () => {
  it('AC-OBJ-02 : 15 000 €, panier 1 500 €, 25 %, 50 %, 3 % ⇒ 10 clients, 40 RDV, 80 réponses, 2 667 contacts', () => {
    const r = computeEffort({ ...base, targetCents: 1500000, signedCents: 0 });
    expect([r.clients, r.qualifiedRdv, r.positiveReplies, r.firstMessages]).toEqual([10, 40, 80, 2667]);
    expect(r.perDay).toBe(134);
  });

  it('AC-OBJ-12 : 6 000 € signés, 2 RDV planifiés ⇒ reste 9 000 €, 6 clients, 24 RDV qualifiés, RDV planifiés à part', () => {
    const r = computeEffort({ ...base, targetCents: 1500000, signedCents: 600000, plannedUnqualifiedRdv: 2 });
    expect(r.remainingCents).toBe(900000);
    expect([r.clients, r.qualifiedRdv]).toEqual([6, 24]);
    expect(r.plannedUnqualifiedRdv).toBe(2);
    expect(r.reached).toBe(false);
  });

  it('AC-OBJ-12 : objectif dépassé ⇒ atteint, aucune valeur négative', () => {
    const r = computeEffort({ ...base, targetCents: 1500000, signedCents: 1800000 });
    expect(r.reached).toBe(true);
    for (const v of [r.remainingCents, r.clients, r.qualifiedRdv, r.positiveReplies, r.firstMessages, r.perDay ?? 0]) expect(v).toBe(0);
  });

  it('AC-OBJ-04 / 22 : au-delà de 20 contacts par jour, leviers proposés ; le plafond n’est pas modifié', async () => {
    const ctx = await newCtx();
    const before = await getSetting(ctx.db, 'prospecting');
    const r = computeEffort({ ...base, targetCents: 1500000, signedCents: 0 });
    expect(r.overCap).toBe(true);
    expect(r.levers.length).toBeGreaterThan(2);
    expect(await getSetting(ctx.db, 'prospecting')).toEqual(before);
    expect(computeEffort({ ...base, targetCents: 300000, signedCents: 0, positiveReplyRate: 0.07, workingDaysLeft: 20 }).overCap).toBe(false);
  });

  it('pipeline pondéré déduit du reste à signer', () => {
    const r = computeEffort({ ...base, targetCents: 800000, signedCents: 0, pipelineCents: 515280, basketCents: 174500, rdvConversion: 0.35, positiveReplyRate: 0.07 });
    expect(r.remainingCents).toBe(284720);
    expect([r.clients, r.qualifiedRdv, r.positiveReplies, r.firstMessages, r.perDay]).toEqual([2, 6, 12, 172, 9]);
  });
});

describe('jours ouvrés (AC-OBJ-03)', () => {
  it('fériés français, dont Pâques mobile', () => {
    const h = frenchHolidays(2027);
    expect(h.has('2027-01-01')).toBe(true);
    expect(h.has('2027-03-29')).toBe(true); // lundi de Pâques 2027
    expect(h.has('2027-05-06')).toBe(true); // Ascension 2027
  });
  it('janvier 2027 : 20 jours ouvrés (1er janvier férié) ; rythme sur les jours restants', () => {
    expect(workingDays('2027-01-01', '2027-02-01')).toBe(20);
    expect(remainingWorkingDays('mois', '2026-12-01', '2026-12-28')).toBe(4);
    expect(remainingWorkingDays('mois', '2026-11-01', '2026-12-28')).toBe(0);
  });
});

describe('indicateurs distincts (AC-OBJ-11) et fiabilité (AC-OBJ-06, 21)', () => {
  it('taux de signature et conversion des RDV ont chacun leur dénominateur', async () => {
    const ctx = await newCtx();
    const c = await createCompany(ctx.db, { name: 'Exemple A', kind: 'prospect' });
    const stage = (await ctx.db.get<{ id: number }>("SELECT id FROM pipeline_stages WHERE kind = 'open' LIMIT 1"))!.id;
    const cand = async (n: number) => (await ctx.db.run("INSERT INTO prospect_candidates (name, source, siren) VALUES (?, 'test', ?)", [`Exemple ${n}`, `90000009${n}`])).lastInsertId;
    const opp = async (status: string, candidate: number | null) =>
      (await ctx.db.run('INSERT INTO opportunities (company_id, title, stage_id, amount_cents, status, candidate_id) VALUES (?, ?, ?, 100000, ?, ?)', [c, 'x', stage, status, candidate])).lastInsertId;
    const c1 = await cand(1), c2 = await cand(2);
    await opp('won', c1); await opp('lost', c2); await opp('won', null); await opp('lost', null); await opp('lost', null);
    await ctx.db.run('INSERT INTO meeting_qualifications (candidate_id) VALUES (?), (?)', [c1, c2]);
    const sig = await signatureRate(ctx.db);
    const conv = await rdvConversionRate(ctx.db);
    expect([sig.numerator, sig.denominator]).toEqual([2, 5]);
    expect([conv.numerator, conv.denominator]).toEqual([1, 2]);
    expect(conv.reliable).toBe(false);
    expect(RELIABILITY_THRESHOLD).toBe(10);
    expect((await averageBasket(ctx.db)).cents).toBe(100000);
  });

  it('pipeline déduit : seulement offre ou négociation, signature prévue dans la période, montant connu', async () => {
    const ctx = await newCtx();
    const c = await createCompany(ctx.db, { name: 'Exemple B', kind: 'prospect' });
    const st = async (k: string) => (await ctx.db.get<{ id: number }>('SELECT id FROM pipeline_stages WHERE status_key = ? ORDER BY position DESC LIMIT 1', [k]))!.id;
    const add = (stage: number, amount: number, close: string, known: number | null = null) =>
      ctx.db.run('INSERT INTO opportunities (company_id, title, stage_id, amount_cents, expected_close_date, amount_known) VALUES (?, ?, ?, ?, ?, ?)', [c, 'x', stage, amount, close, known]);
    await add(await st('devis_envoye'), 420000, '2027-01-15'); // Négociation 75 %
    await add(await st('rdv'), 500000, '2027-01-10'); // RDV : non déduit
    await add(await st('devis_envoye'), 100000, '2027-02-10'); // hors période
    await add(await st('devis_envoye'), 100000, '2027-01-20', 0); // montant inconnu
    const p = await deductiblePipeline(ctx.db, 'mois', '2027-01-01');
    expect(p.items).toHaveLength(1);
    expect(p.cents).toBe(315000);
  });
});

describe('historique (AC-OBJ-09) et reprise des objectifs quotidiens (AC-OBJ-10)', () => {
  it('une période clôturée garde sa cible d’origine', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-15T10:00:00'));
    const ctx = await newCtx();
    await saveObjective(ctx.db, { period_kind: 'mois', period_start: '2026-11-01', metric: 'ca_signe', target: 600000 });
    vi.setSystemTime(new Date('2026-12-28T10:00:00'));
    await expect(saveObjective(ctx.db, { period_kind: 'mois', period_start: '2026-11-01', metric: 'ca_signe', target: 100 })).rejects.toThrow(/clôturée/);
    const [o] = await listObjectives(ctx.db);
    await expect(deleteObjective(ctx.db, o.id)).rejects.toThrow(/clôturée/);
    expect((await listObjectives(ctx.db))[0].target).toBe(600000);
  });

  it('les objectifs quotidiens existants (goals) restent intacts', async () => {
    const ctx = await newCtx();
    const before = await getSetting(ctx.db, 'goals');
    await saveObjective(ctx.db, { period_kind: 'annee', period_start: '2027-01-01', metric: 'recurrent', target: 20000 });
    expect(await getSetting(ctx.db, 'goals')).toEqual(before);
  });
});
