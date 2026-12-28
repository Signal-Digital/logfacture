/** Lot 7 V2 — Facturation : montants identiques au moteur, transformation sans émission, relances préparées. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newCtx, completeSetup, clientInput } from './helpers';
import { createCompany } from '@/domain/companies';
import { acceptQuote, createQuote, finalizeQuote } from '@/domain/quotes';
import {
  addPayment, createCreditNote, createInvoiceDraft, createInvoiceFromQuote, getInvoice, issueInvoice, listInvoices, recordReminder,
} from '@/domain/invoices';
import { invoiceTotals, previewInvoiceFromQuote, quoteTotals, transformQuote, transformState } from '@/domain/v2/facturation';
import { prepareReminder, reminderCandidates } from '@/domain/v2/reminders';
import { listQuotes } from '@/domain/quotes';
import { dashboard, periodFor } from '@/domain/reports';
import type { DocLine } from '@/domain/docCommon';
import { addDays, today } from '@/lib/format';

const NOW = '2026-12-23T10:00:00';
const line = (designation: string, qty: number, price: number, vat = 2000): DocLine => ({
  kind: 'item', designation, quantity_milli: qty, unit_price_cents: price, discount_type: 'none', discount_value: 0, vat_rate_bp: vat, unit: 'forfait',
});

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(NOW)); });
afterEach(() => vi.useRealTimers());

async function setup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const companyId = await createCompany(ctx.db, clientInput);
  return { ...ctx, companyId };
}

/** Devis multi-taux avec remise globale (cas d'arrondi le plus exigeant), accepté. */
async function acceptedQuote(db: Awaited<ReturnType<typeof setup>>['db'], companyId: number) {
  const id = await createQuote(db, {
    company_id: companyId, title: 'Site et formation', global_discount_type: 'percent', global_discount_value: 733,
    lines: [line('Création du site', 1000, 149990), line('Formation', 3000, 33333, 550), line('Nom de domaine', 1000, 1199, 1000)],
  });
  await finalizeQuote(db, id);
  await acceptQuote(db, id, { via: 'manuel', note: 'test' });
  return id;
}

const counts = async (db: any) => ({
  invoices: (await db.get('SELECT COUNT(*) AS n FROM invoices')).n,
  lines: (await db.get('SELECT COUNT(*) AS n FROM invoice_lines')).n,
  audit: (await db.get('SELECT COUNT(*) AS n FROM audit_log')).n,
  projects: (await db.get('SELECT COUNT(*) AS n FROM projects')).n,
});

describe('transformation d’un devis accepté', () => {
  it('l’aperçu donne exactement les montants du moteur, sans rien enregistrer', async () => {
    const { db, companyId } = await setup();
    const q = await acceptedQuote(db, companyId);
    for (const [mode, opts] of [['totale', {}], ['acompte', { depositType: 'percent', depositValue: 3000 }], ['acompte', { depositType: 'amount', depositValue: 33337 }]] as const) {
      const before = await counts(db);
      const p = await previewInvoiceFromQuote(db, q, mode, opts as any);
      expect(await counts(db)).toEqual(before);
      // Même appel, réellement enregistré : mêmes montants au centime.
      const id = await createInvoiceFromQuote(db, q, mode, opts as any);
      const inv = (await getInvoice(db, id))!;
      expect([p.total_ht_cents, p.total_vat_cents, p.total_ttc_cents]).toEqual([inv.totals.total_ht_cents, inv.totals.total_vat_cents, inv.totals.total_ttc_cents]);
      expect(p.kind).toBe(inv.kind);
      // On n'émet que l'acompte en pourcentage pour tester ensuite le solde.
      if (mode === 'acompte' && (opts as any).depositType === 'percent') await issueInvoice(db, id);
      else await db.run('DELETE FROM invoice_lines WHERE invoice_id = ?', [id]).then(() => db.run('DELETE FROM invoices WHERE id = ?', [id]));
    }
    const solde = await previewInvoiceFromQuote(db, q, 'solde');
    const id = await createInvoiceFromQuote(db, q, 'solde');
    const inv = (await getInvoice(db, id))!;
    expect(solde.total_ttc_cents).toBe(inv.totals.total_ttc_cents);
    expect(solde.kind).toBe('solde');
  });

  it('ne crée que des brouillons (aucun numéro, rien d’émis) ; projet optionnel sans doublon ; tout ou rien', async () => {
    const { db, companyId } = await setup();
    const q = await acceptedQuote(db, companyId);
    const st = await transformState(db, q);
    expect(st.modes).toEqual(['totale', 'acompte', 'solde']);
    expect(st.project).toBeNull();
    const r = await transformQuote(db, q, { mode: 'acompte', depositType: 'percent', depositValue: 3000, project: { name: 'Projet site', template_id: null } });
    const inv = (await getInvoice(db, r.invoiceId))!;
    expect(inv).toMatchObject({ status: 'brouillon', number: null, kind: 'acompte', project_id: r.projectId });
    expect(await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM invoices WHERE status <> 'brouillon'")).toEqual({ n: 0 });
    expect((await transformState(db, q)).project?.id).toBe(r.projectId);
    // Second projet refusé : la facture de la même transaction n'est pas créée non plus.
    const before = await counts(db);
    await expect(transformQuote(db, q, { mode: 'acompte', depositType: 'percent', depositValue: 1000, project: { name: 'Doublon', template_id: null } })).rejects.toThrow(/déjà rattaché/);
    expect(await counts(db)).toEqual(before);
  });
});

describe('listes de facturation', () => {
  it('totaux identiques au tableau de bord et à l’ancienne liste (avoirs déduits)', async () => {
    const { db, companyId } = await setup();
    const a = await createInvoiceDraft(db, { company_id: companyId, lines: [line('Audit', 1000, 39000), line('Fiche Google', 1000, 60000)] });
    await issueInvoice(db, a, { issueDate: addDays(today(), -30), dueDate: addDays(today(), -5) });
    await addPayment(db, a, { amount_cents: 10000, paid_at: today(), method: 'virement' });
    const b = await createInvoiceDraft(db, { company_id: companyId, lines: [line('Page', 1000, 18000)] });
    await issueInvoice(db, b, { issueDate: today() });
    const av = await createCreditNote(db, b, { mode: 'partiel', reason: 'geste', lines: [line('Remise', 1000, 3000)] });
    await issueInvoice(db, av);
    await createInvoiceDraft(db, { company_id: companyId, lines: [line('Brouillon', 1000, 5000)] });
    const rows = await listInvoices(db, {});
    const t = invoiceTotals(rows);
    expect(t.issued_ttc_cents).toBe(118800 + 21600 - 3600);
    expect(t.due_cents).toBe(118800 - 10000 + 21600 - 3600);
    expect(t).toMatchObject({ overdue_cents: 108800, overdue_count: 1, drafts: 1 });
    const d = await dashboard(db, periodFor('12_mois'));
    expect([t.due_cents, t.overdue_cents]).toEqual([d.unpaid_cents, d.overdue_cents]);
    const qid = await createQuote(db, { company_id: companyId, lines: [line('Refonte', 1000, 180000)] });
    await finalizeQuote(db, qid);
    expect(quoteTotals(await listQuotes(db, {}))).toMatchObject({ open_ht_cents: 180000, open_count: 1, accepted_count: 0 });
  });
});

describe('relances préparées', () => {
  it('uniquement pour les factures émises, échues et non soldées ; rien n’est envoyé ni journalisé', async () => {
    const { db, companyId } = await setup();
    const issue = async (due: number, price: number) => {
      const id = await createInvoiceDraft(db, { company_id: companyId, lines: [line('Prestation', 1000, price)] });
      await issueInvoice(db, id, { issueDate: addDays(today(), -40), dueDate: addDays(today(), due) });
      return id;
    };
    const overdue = await issue(-12, 82500);
    const partial = await issue(-3, 50000);
    await addPayment(db, partial, { amount_cents: 20000, paid_at: today(), method: 'virement' });
    const paid = await issue(-20, 10000);
    await addPayment(db, paid, { amount_cents: 12000, paid_at: today(), method: 'virement' });
    const notYet = await issue(5, 10000);
    const credited = await issue(-15, 10000);
    await issueInvoice(db, await createCreditNote(db, credited, { mode: 'total', reason: 'annulation' }));
    const draft = await createInvoiceDraft(db, { company_id: companyId, lines: [line('Brouillon', 1000, 10000)] });
    const cands = await reminderCandidates(db);
    expect(cands.map((c) => c.invoice_id)).toEqual([overdue, partial]);
    expect(cands[0]).toMatchObject({ due_cents: 99000, days_late: 12, level: 'relance_1' });
    expect(cands[1]).toMatchObject({ due_cents: 40000, days_late: 3 });
    for (const id of [paid, notYet, credited, draft]) expect(await prepareReminder(db, id)).toBeNull();
    const auditBefore = (await counts(db)).audit;
    const r = (await prepareReminder(db, overdue))!;
    const inv = (await getInvoice(db, overdue))!;
    expect(r.level).toBe('relance_1');
    expect(r.subject).toContain(inv.number!);
    expect(r.body).toContain('990,00');
    expect(r.to).toBe(clientInput.email);
    expect(r.missing).toEqual([]);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM payment_reminders'))!.n).toBe(0);
    expect((await counts(db)).audit).toBe(auditBefore);
    // Après une première relance faite par la personne : relance finale proposée.
    await recordReminder(db, overdue, 'relance_1', 'copie', r.subject, r.body);
    expect((await prepareReminder(db, overdue))!.level).toBe('relance_finale');
  });
});
