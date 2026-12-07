import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup, clientInput } from './helpers';
import { createCompany } from '@/domain/companies';
import { addPayment, createInvoiceDraft, issueInvoice } from '@/domain/invoices';
import { patchSetting } from '@/domain/settings';
import { cashIn, contributionRate, estimateContributions, microBoard, periodOf, setDeclared } from '@/domain/micro';
import type { DocLine } from '@/domain/docCommon';

const line = (price: number, vat = 0): DocLine => ({ kind: 'item', designation: 'Site vitrine', quantity_milli: 1000, unit_price_cents: price, discount_type: 'none', discount_value: 0, vat_rate_bp: vat, unit: 'forfait' });

async function paid(db: any, companyId: number, price: number, at: string, vat = 0) {
  const id = await createInvoiceDraft(db, { company_id: companyId, lines: [line(price, vat)] });
  await issueInvoice(db, id, { issueDate: at.slice(0, 10), dueDate: at.slice(0, 10) });
  const inv = await db.get('SELECT total_ttc_cents FROM invoices WHERE id = ?', [id]);
  await addPayment(db, id, { amount_cents: inv.total_ttc_cents, paid_at: at, method: 'virement' });
}

describe('micro-entreprise', () => {
  it('périodes et échéances de déclaration', () => {
    expect(periodOf('2026-11-20', 'trimestrielle')).toMatchObject({ key: '2026-T4', start: '2026-10-01', end: '2026-12-31', deadline: '2027-01-31' });
    expect(periodOf('2026-02-10', 'trimestrielle')).toMatchObject({ label: '1er trimestre 2026', deadline: '2026-04-30' });
    expect(periodOf('2026-02-10', 'mensuelle')).toMatchObject({ key: '2026-02', end: '2026-02-28', deadline: '2026-03-31' });
    expect(periodOf('2026-12-03', 'mensuelle').deadline).toBe('2027-01-31');
  });

  it('cotisations : taux, formation, versement libératoire, ACRE', () => {
    const s = { activity: 'bnc', periodicity: 'trimestrielle', contribution_rate: 26.1, cfp_rate: 0.2, versement_liberatoire: false, vl_rate: 2.2, acre_until: '', micro_ceiling_cents: 0, vat_threshold_cents: 0, vat_threshold_major_cents: 0, rates_year: 2026 } as const;
    expect(estimateContributions(100000, s)).toBe(26300);
    expect(contributionRate({ ...s, versement_liberatoire: true })).toBeCloseTo(28.5);
    expect(estimateContributions(100000, { ...s, acre_until: '2026-12-31' }, '2026-06-30')).toBe(13250);
  });

  it('tableau de bord : encaissements, déclaration due, alertes de seuil', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db, 'franchise');
    await patchSetting(ctx.db, 'micro', { activity: 'bnc' });
    const companyId = await createCompany(ctx.db, clientInput);
    await paid(ctx.db, companyId, 150000, '2026-08-14');
    await paid(ctx.db, companyId, 180000, '2026-09-30');
    await paid(ctx.db, companyId, 1_200_000, '2026-11-05');
    await paid(ctx.db, companyId, 2_000_000, '2026-12-02');
    expect(await cashIn(ctx.db, '2026-07-01', '2026-09-30')).toBe(330000);
    const b = await microBoard(ctx.db, '2026-10-20');
    expect(b.toDeclare).toMatchObject({ key: '2026-T3', revenue: 330000, deadline: '2026-10-31', days: 11, declared: false, contributions: 86790 });
    expect(b.alerts.some((a) => /3e trimestre 2026 à faire avant le 31\/10\/2026/.test(a.text))).toBe(true);
    await setDeclared(ctx.db, '2026-T3', true);
    const b2 = await microBoard(ctx.db, '2026-12-07');
    expect(b2.year).toBe(3_530_000);
    expect(b2.vatPct).toBeGreaterThan(90);
    expect(b2.alerts.some((a) => /seuil de franchise de TVA/.test(a.text))).toBe(true);
    expect(b2.months).toHaveLength(12);
    expect(b2.months.at(-1)).toMatchObject({ key: '2026-12', revenue: 2_000_000 });
    expect(b2.toDeclare?.key).toBe('2026-T3');
    expect(b2.toDeclare?.declared).toBe(true);
  });

  it('TVA facturée : encaissements comptés hors taxe', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db, 'reel_simplifie');
    const companyId = await createCompany(ctx.db, clientInput);
    await paid(ctx.db, companyId, 100000, '2026-05-10', 2000);
    expect(await cashIn(ctx.db, '2026-05-01', '2026-05-31')).toBe(100000);
  });
});
