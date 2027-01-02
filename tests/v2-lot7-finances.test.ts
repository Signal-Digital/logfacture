/** Lot 7 V2 — Finances : synthèse égale aux sources, dépenses, trésorerie (projection, rapprochement), micro-entreprise. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newCtx, completeSetup, clientInput } from './helpers';
import { createCompany } from '@/domain/companies';
import { addPayment, createInvoiceDraft, issueInvoice } from '@/domain/invoices';
import { createContract, recurringSummary } from '@/domain/contracts';
import { dashboard, periodFor } from '@/domain/reports';
import { signedTotal } from '@/domain/signedRevenue';
import { microBoard } from '@/domain/micro';
import { patchSetting } from '@/domain/settings';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import {
  addCashSnapshot, attachExpenseReceipt, cashProjection, deleteExpense, financeSummary, listExpenses, microView, monthlyExpense, reconciliation,
  recurrenceDates, saveExpense,
} from '@/domain/v2/finances';
import type { DocLine } from '@/domain/docCommon';

const NOW = '2026-12-23T10:00:00';
const line = (price: number, vat = 2000): DocLine => ({
  kind: 'item', designation: 'Prestation', quantity_milli: 1000, unit_price_cents: price, discount_type: 'none', discount_value: 0, vat_rate_bp: vat, unit: 'forfait',
});

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(NOW)); });
afterEach(() => vi.useRealTimers());

async function setup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const companyId = await createCompany(ctx.db, clientInput);
  return { ...ctx, companyId };
}

describe('synthèse', () => {
  it('CA signé, facturé, encaissé, créances et récurrent égaux aux modules sources (jeu de référence)', async () => {
    const ctx = await newCtx();
    await seedReferenceDataset(ctx.db);
    // SQLite date l'acceptation avec l'horloge réelle, pas l'horloge simulée du test.
    await ctx.db.run("UPDATE quotes SET accepted_at = ? WHERE accepted_at IS NOT NULL", [new Date(NOW).toISOString()]);
    const period = periodFor('mois');
    await saveExpense(ctx.db, { date: '2026-12-05', label: 'Hébergement', amount_cents: 2388, category: 'Hébergement et logiciels', recurring: 'mensuel' });
    await saveExpense(ctx.db, { date: '2026-12-17', label: 'Train', amount_cents: 1840 });
    const s = await financeSummary(ctx.db, period);
    const d = await dashboard(ctx.db, period);
    const signed = await signedTotal(ctx.db, period.from, period.to);
    const paid = (await ctx.db.get<{ s: number }>('SELECT SUM(amount_cents) AS s FROM payments'))!.s;
    expect(s.signed_cents).toBe(signed.cents);
    expect(s.signed_cents).toBe(185000 + 60000);
    expect(s.invoiced_ht_cents).toBe(d.invoiced_ht_cents);
    expect(s.invoiced_ht_cents).toBe(60000);
    expect(s.collected_cents).toBe(paid);
    expect(s.collected_cents).toBe(20000);
    expect([s.receivable_cents, s.overdue_cents, s.mrr_cents]).toEqual([d.unpaid_cents, d.overdue_cents, (await recurringSummary(ctx.db)).mrr_cents]);
    expect(s.receivable_cents).toBe(72000 - 20000);
    expect(s).toMatchObject({ expenses_cents: 4228, expenses_count: 2, uncategorized: 1, recurring_monthly_cents: 2388, indicative_result_cents: 20000 - 4228 });
  });
});

describe('dépenses', () => {
  it('saisie, validation, modification, suppression ; montants mensualisés', async () => {
    const { db } = await setup();
    await expect(saveExpense(db, { date: '2026-12-01', label: ' ', amount_cents: 100 })).rejects.toThrow(/libellé/);
    await expect(saveExpense(db, { date: '2026-12-01', label: 'X', amount_cents: 0 })).rejects.toThrow(/positif/);
    await expect(saveExpense(db, { date: '12/2026', label: 'X', amount_cents: 10 })).rejects.toThrow(/Date/);
    const id = await saveExpense(db, { date: '2026-12-02', label: 'Assurance RC Pro', amount_cents: 69744, category: 'Assurances', recurring: 'annuel' });
    await saveExpense(db, { id, date: '2026-12-02', label: 'Assurance RC Pro', amount_cents: 69744, category: 'Assurances', recurring: 'trimestriel' });
    const [e] = await listExpenses(db);
    expect(e).toMatchObject({ recurring: 'trimestriel', amount_cents: 69744 });
    expect(monthlyExpense(e)).toBe(23248);
    expect(monthlyExpense({ amount_cents: 1000, recurring: 'annuel' })).toBe(83);
    expect(monthlyExpense({ amount_cents: 1000, recurring: null })).toBe(0);
    expect(recurrenceDates({ date: '2026-01-31', recurring: 'mensuel' }, '2026-12-23', '2027-03-23')).toEqual(['2026-12-31', '2027-01-31', '2027-02-28']);
    expect(recurrenceDates({ date: '2027-01-10', recurring: null }, '2026-12-23', '2027-03-23')).toEqual(['2027-01-10']);
    expect(recurrenceDates({ date: '2026-12-10', recurring: null }, '2026-12-23', '2027-03-23')).toEqual([]);
    await deleteExpense(db, id);
    expect(await listExpenses(db)).toEqual([]);
  });

  it('justificatif enregistré dans la bibliothèque documentaire (empreinte) et rattaché au projet', async () => {
    const ctx = await setup();
    const projectId = (await ctx.db.run("INSERT INTO projects (company_id, name) VALUES (?, 'Refonte')", [ctx.companyId])).lastInsertId;
    const id = await saveExpense(ctx.db, { date: '2026-12-06', label: 'Nom de domaine', amount_cents: 1200, project_id: projectId });
    const path = await attachExpenseReceipt(ctx, id, { name: 'facture-domaine.pdf', bytes: new TextEncoder().encode('%PDF-1.4 fictif') });
    const doc = await ctx.db.get<any>('SELECT * FROM documents WHERE file_path = ?', [path]);
    expect(doc).toMatchObject({ project_id: projectId, doc_type: 'piece_jointe' });
    expect(doc.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await listExpenses(ctx.db))[0]).toMatchObject({ receipt_path: path, project_name: 'Refonte' });
    expect(await ctx.files.exists(path)).toBe(true);
  });
});

describe('trésorerie', () => {
  it('sans solde saisi : aucune projection (jamais un zéro supposé)', async () => {
    const { db } = await setup();
    const p = await cashProjection(db);
    expect(p.base).toBeNull();
    expect(p.points).toEqual([]);
  });

  it('projection = solde + factures émises à échéance + abonnements − dépenses prévues ; les factures échues sont exclues', async () => {
    const { db, companyId } = await setup();
    await addCashSnapshot(db, { date: '2026-11-30', balance_cents: 310690 });
    await addCashSnapshot(db, { date: '2026-12-22', balance_cents: 431250 });
    await expect(addCashSnapshot(db, { date: '2027-01-02', balance_cents: 1 })).rejects.toThrow(/futur/);
    // Facture émise à échéance le 20/01 (180 € HT → 216 € TTC), et une facture échue (exclue).
    const a = await createInvoiceDraft(db, { company_id: companyId, lines: [line(18000)] });
    await issueInvoice(db, a, { issueDate: '2026-12-21', dueDate: '2027-01-20' });
    const late = await createInvoiceDraft(db, { company_id: companyId, lines: [line(82500)] });
    await issueInvoice(db, late, { issueDate: '2026-12-21', dueDate: '2026-12-21' });
    // Abonnement mensuel 49 € HT (TVA 20 %) à partir du 01/01, payable à 30 jours.
    await createContract(db, { company_id: companyId, title: 'Maintenance', amount_cents: 4900, vat_rate_bp: 2000, periodicity: 'mensuel', start_date: '2027-01-01', payment_terms_days: 30 });
    await saveExpense(db, { date: '2026-12-05', label: 'Logiciel', amount_cents: 9700, recurring: 'mensuel' });
    const p = await cashProjection(db, '2026-12-23', 90);
    expect(p.base).toMatchObject({ date: '2026-12-22', balance_cents: 431250 });
    expect(p.horizon).toBe('2027-03-23');
    const by = (src: string) => p.movements.filter((m) => m.source === src).map((m) => [m.date, m.cents]);
    expect(by('facture')).toEqual([['2027-01-20', 21600]]);
    expect(by('abonnement')).toEqual([['2027-01-31', 5880], ['2027-03-03', 5880]]);
    expect(by('depense')).toEqual([['2027-01-05', -9700], ['2027-02-05', -9700], ['2027-03-05', -9700]]);
    expect(p.excluded.map((x) => x.label).join(' | ')).toMatch(/en retard.*Cotisations.*Retraits/);
    expect(p.excluded.find((x) => /en retard/.test(x.label))!.cents).toBe(99000);
    // Points : soldes réels puis fins de mois estimées.
    expect(p.points.map((x) => [x.date, x.cents, x.kind])).toEqual([
      ['2026-11-30', 310690, 'reel'],
      ['2026-12-22', 431250, 'reel'],
      ['2026-12-31', 431250, 'estimation'],
      ['2027-01-31', 431250 + 21600 + 5880 - 9700, 'estimation'],
      ['2027-02-28', 431250 + 21600 + 5880 - 9700 - 9700, 'estimation'],
      ['2027-03-23', 431250 + 21600 + 5880 * 2 - 9700 * 3, 'estimation'],
    ]);
    expect(p.stale_days).toBe(1);
  });

  it('rapprochement : écart non expliqué affiché tel quel', async () => {
    const { db, companyId } = await setup();
    expect(await reconciliation(db)).toBeNull();
    await addCashSnapshot(db, { date: '2026-11-30', balance_cents: 310690 });
    const a = await createInvoiceDraft(db, { company_id: companyId, lines: [line(182500, 0)] });
    await issueInvoice(db, a, { issueDate: '2026-12-01' });
    await addPayment(db, a, { amount_cents: 219000 - 36500, paid_at: '2026-12-10', method: 'virement' });
    await saveExpense(db, { date: '2026-12-08', label: 'Module', amount_cents: 18640 });
    await saveExpense(db, { date: '2026-11-30', label: 'Hors période', amount_cents: 999 });
    await addCashSnapshot(db, { date: '2026-12-22', balance_cents: 431250 });
    const r = (await reconciliation(db))!;
    expect(r).toMatchObject({ collected_cents: 182500, expenses_cents: 18640, expected_cents: 310690 + 182500 - 18640 });
    expect(r.gap_cents).toBe(431250 - (310690 + 182500 - 18640));
  });
});

describe('micro-entreprise', () => {
  it('type d’activité inconnu : aucune estimation de cotisations exposée ; connu : identique au moteur micro', async () => {
    const { db, companyId } = await setup();
    const a = await createInvoiceDraft(db, { company_id: companyId, lines: [line(100000, 0)] });
    await issueInvoice(db, a, { issueDate: '2026-10-05' });
    await addPayment(db, a, { amount_cents: 100000, paid_at: '2026-10-10', method: 'virement' });
    const v = await microView(db, '2026-12-23');
    expect(v.activityKnown).toBe(false);
    expect(v.contributions).toEqual({ toDeclare: null, current: null, year: null, rate: null });
    expect('contributions' in v.board.current).toBe(false);
    expect('yearContributions' in v.board).toBe(false);
    expect(JSON.stringify(v.board)).not.toContain('"contributions"');
    expect('yearNet' in v.board).toBe(false);
    expect(v.board.year).toBe(100000);
    await patchSetting(db, 'micro', { activity: 'bnc', contribution_rate: 26.1, cfp_rate: 0.2 });
    const k = await microView(db, '2026-12-23');
    const b = await microBoard(db, '2026-12-23');
    expect(k.activityKnown).toBe(true);
    expect(k.contributions).toMatchObject({ year: b.yearContributions, current: b.current.contributions });
    expect(k.contributions.year).toBe(26300);
    expect(k.board.year).toBe(b.year);
  });
});
