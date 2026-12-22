import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup, clientInput } from './helpers';
import { createCompany } from '@/domain/companies';
import { addPayment, createInvoiceDraft, issueInvoice } from '@/domain/invoices';
import { patchSetting } from '@/domain/settings';
import { ledgerCsv, ledgerYears, receiptsLedger } from '@/domain/receiptsLedger';
import { renderReceiptsLedgerPdf } from '@/pdf/receiptsLedger';
import type { DocLine } from '@/domain/docCommon';

const line = (price: number): DocLine => ({ kind: 'item', designation: 'Site vitrine', quantity_milli: 1000, unit_price_cents: price, discount_type: 'none', discount_value: 0, vat_rate_bp: 0, unit: 'forfait' });

describe('livre des recettes', () => {
  it('encaissements chronologiques numérotés, sous-totaux mensuels, total annuel, CSV et PDF', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db, 'franchise');
    await patchSetting(ctx.db, 'micro', { activity: 'bnc' });
    const companyId = await createCompany(ctx.db, clientInput);
    const inv = async (price: number, day: string) => {
      const id = await createInvoiceDraft(ctx.db, { company_id: companyId, lines: [line(price)] });
      await issueInvoice(ctx.db, id, { issueDate: day, dueDate: day });
      return id;
    };
    const old = await inv(20000, '2025-12-01');
    await addPayment(ctx.db, old, { amount_cents: 20000, paid_at: '2025-12-15', method: 'virement' });
    const a = await inv(100000, '2026-03-01');
    const b = await inv(50000, '2026-04-01');
    // Saisis dans le désordre : le livre les remet dans l'ordre chronologique.
    await addPayment(ctx.db, b, { amount_cents: 50000, paid_at: '2026-04-20', method: 'cheque', reference: 'Chq 123' });
    await addPayment(ctx.db, a, { amount_cents: 40000, paid_at: '2026-03-10', method: 'virement' });
    await addPayment(ctx.db, a, { amount_cents: 60000, paid_at: '2026-04-02', method: 'carte' });

    const l = await receiptsLedger(ctx.db, 2026);
    expect(l.count).toBe(3);
    expect(l.totalCents).toBe(150000);
    expect(l.months.map((m) => [m.label, m.totalCents])).toEqual([['Mars 2026', 40000], ['Avril 2026', 110000]]);
    expect(l.months.flatMap((m) => m.lines.map((x) => [x.n, x.date, x.method]))).toEqual([[1, '2026-03-10', 'Virement'], [2, '2026-04-02', 'Carte bancaire'], [3, '2026-04-20', 'Chèque']]);
    expect(l.months[1].lines[1]).toMatchObject({ reference: 'Chq 123', nature: 'Prestation de services' });
    expect(l.months[0].lines[0].invoice).toMatch(/^Facture /);
    expect(l.owner.activity).toMatch(/BNC/);
    expect(await ledgerYears(ctx.db, 2026)).toEqual([2026, 2025]);

    const csv = ledgerCsv(l);
    expect(csv).toContain("N°;Date d'encaissement;Client;Nature");
    expect(csv).toContain('10/03/2026');
    expect(csv).toContain('Total Mars 2026;400,00');
    expect(csv).toContain('Total 2026;1500,00');

    const pdf = await renderReceiptsLedgerPdf(l);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    if (process.env.LEDGER_OUT) (await import('node:fs')).writeFileSync(process.env.LEDGER_OUT, pdf);
    const empty = await renderReceiptsLedgerPdf(await receiptsLedger(ctx.db, 2024));
    expect(empty.length).toBeGreaterThan(500);
  });
});

describe('paiement d\'une échéance de contrat récurrent pas encore facturée', () => {
  it('facture la période, l’émet, puis le paiement entre dans le livre des recettes', async () => {
    const { createContract, nextBillablePeriods, invoiceNextPeriodNow } = await import('@/domain/contracts');
    const { today, addDays } = await import('@/lib/format');
    const ctx = await newCtx();
    await completeSetup(ctx.db, 'franchise');
    const companyId = await createCompany(ctx.db, clientInput);
    const start = addDays(today(), 10); // début du contrat dans 10 jours : rien n'est encore « à facturer »
    const cid = await createContract(ctx.db, { company_id: companyId, title: 'Maintenance site', amount_cents: 14900, start_date: start, periodicity: 'mensuel', vat_rate_bp: 0, payment_terms_days: 30 });
    const up = await nextBillablePeriods(ctx.db);
    expect(up.map((u) => [u.contract.id, u.period_start])).toEqual([[cid, start]]);
    const invId = await invoiceNextPeriodNow(ctx.db, cid, start);
    const inv = await ctx.db.get<any>('SELECT status, number, total_ttc_cents FROM invoices WHERE id = ?', [invId]);
    expect(inv.status).toBe('emise');
    expect(inv.number).toBeTruthy();
    // Sans doublon : la même période renvoie la même facture ; la suivante est proposée.
    expect(await invoiceNextPeriodNow(ctx.db, cid, start)).toBe(invId);
    expect((await nextBillablePeriods(ctx.db))[0].period_start).not.toBe(start);
    await addPayment(ctx.db, invId, { amount_cents: inv.total_ttc_cents, paid_at: today(), method: 'virement' });
    const l = await receiptsLedger(ctx.db, Number(today().slice(0, 4)));
    expect(l.totalCents).toBe(14900);
    expect(l.months[0].lines[0].nature).toMatch(/^Maintenance site — période du/);
  });
});
