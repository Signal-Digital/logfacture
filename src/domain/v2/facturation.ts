/**
 * Facturation (V2) : fonctions d'appui des nouveaux écrans. Les moteurs de
 * devis, factures, avoirs, PDF et mentions légales sont UTILISÉS tels quels
 * (AC-FAC-04, AC-FAC-09) : aucun calcul de montant n'est refait ici.
 *
 * - Aperçu de la transformation d'un devis accepté : la facture est créée par
 *   le moteur (`createInvoiceFromQuote`) dans une transaction annulée ; les
 *   montants affichés sont donc ceux que le moteur produira, au centime près.
 * - Transformation : brouillon de facture (moteur) et, sur demande, projet
 *   (moteur des projets) ; rien n'est émis ni envoyé (AC-FAC-01 phase 3.2).
 */
import type { Db } from '@/lib/db';
import { BusinessError } from '@/domain/context';
import { createInvoiceFromQuote, getInvoice, saveInvoiceDraft, quoteInvoicingState, type InvoiceKind, type InvoiceListRow } from '@/domain/invoices';
import { createProject } from '@/domain/projects';
import type { QuoteListRow } from '@/domain/quotes';
import type { DiscountType } from '@/lib/money';
import { today } from '@/lib/format';

export type TransformMode = 'totale' | 'acompte' | 'solde';

export interface InvoicePreview {
  kind: InvoiceKind;
  title: string;
  total_ht_cents: number;
  total_vat_cents: number;
  total_ttc_cents: number;
  lines: { designation: string; ht_cents: number }[];
}

class Rollback extends Error {
  constructor(readonly value: InvoicePreview) { super('aperçu'); }
}

/**
 * Montants de la facture que le moteur créerait, sans rien enregistrer
 * (création dans une transaction volontairement annulée).
 */
export async function previewInvoiceFromQuote(
  db: Db, quoteId: number, mode: TransformMode, opts: { depositType?: DiscountType; depositValue?: number } = {},
): Promise<InvoicePreview> {
  try {
    await db.tx(async (t) => {
      const id = await createInvoiceFromQuote(t, quoteId, mode, opts);
      const inv = (await getInvoice(t, id))!;
      throw new Rollback({
        kind: inv.kind, title: inv.title, total_ht_cents: inv.totals.total_ht_cents, total_vat_cents: inv.totals.total_vat_cents, total_ttc_cents: inv.totals.total_ttc_cents,
        lines: inv.lines.map((l, i) => ({ designation: l.designation, ht_cents: inv.totals.lines[i]?.ht_cents ?? 0 })),
      });
    });
  } catch (e) {
    if (e instanceof Rollback) return e.value;
    throw e;
  }
  throw new BusinessError('Aperçu impossible.');
}

export interface TransformState {
  quote_id: number;
  /** Projet déjà rattaché au devis (la création est alors désactivée : pas de doublon, RT-03). */
  project: { id: number; name: string } | null;
  issued: { id: number; number: string | null; kind: InvoiceKind; total_ttc_cents: number }[];
  drafts: { id: number; kind: InvoiceKind; total_ttc_cents: number }[];
  deposits_ttc_cents: number;
  hasFinal: boolean;
  /** Modes que le moteur accepte dans l'état actuel. */
  modes: TransformMode[];
}

export async function transformState(db: Db, quoteId: number): Promise<TransformState> {
  const s = await quoteInvoicingState(db, quoteId);
  const project = (await db.get<{ id: number; name: string }>('SELECT id, name FROM projects WHERE quote_id = ? ORDER BY id LIMIT 1', [quoteId])) ?? null;
  const modes: TransformMode[] = s.hasFinal ? [] : s.deposits.length ? ['acompte', 'solde'] : ['totale', 'acompte', 'solde'];
  return {
    quote_id: quoteId, project,
    issued: s.issued.map((i) => ({ id: i.id, number: i.number, kind: i.kind, total_ttc_cents: i.total_ttc_cents })),
    drafts: s.drafts.map((i) => ({ id: i.id, kind: i.kind, total_ttc_cents: i.total_ttc_cents })),
    deposits_ttc_cents: s.deposits_ttc_cents, hasFinal: s.hasFinal, modes,
  };
}

/**
 * Transforme un devis accepté : brouillon de facture (moteur existant) et,
 * si demandé, projet depuis un modèle. Tout ou rien (une transaction).
 * Rien n'est émis ni envoyé.
 */
export async function transformQuote(
  db: Db, quoteId: number,
  input: { mode: TransformMode; depositType?: DiscountType; depositValue?: number; project?: { name: string; template_id: number | null } | null },
): Promise<{ invoiceId: number; projectId: number | null }> {
  return db.tx(async (t) => {
    const s = await quoteInvoicingState(t, quoteId);
    const invoiceId = await createInvoiceFromQuote(t, quoteId, input.mode, { depositType: input.depositType, depositValue: input.depositValue });
    let projectId: number | null = null;
    if (input.project) {
      const existing = await t.get('SELECT 1 FROM projects WHERE quote_id = ?', [quoteId]);
      if (existing) throw new BusinessError('Un projet est déjà rattaché à ce devis : aucun doublon n’est créé.');
      projectId = await createProject(t, {
        company_id: s.quote.company_id, name: input.project.name, quote_id: quoteId, opportunity_id: s.quote.opportunity_id,
        contract_amount_cents: s.quote.total_ht_cents, template_id: input.project.template_id, start_date: today(),
      });
      await saveInvoiceDraft(t, invoiceId, { project_id: projectId });
    }
    return { invoiceId, projectId };
  });
}

// ---------------------------------------------------------------- Listes

export interface InvoiceTotals {
  /** Total TTC des documents émis affichés, avoirs déduits (même règle que l'ancienne liste). */
  issued_ttc_cents: number;
  due_cents: number;
  overdue_cents: number;
  overdue_count: number;
  drafts: number;
}

export function invoiceTotals(rows: InvoiceListRow[]): InvoiceTotals {
  const out: InvoiceTotals = { issued_ttc_cents: 0, due_cents: 0, overdue_cents: 0, overdue_count: 0, drafts: 0 };
  for (const i of rows) {
    if (i.status === 'brouillon') { out.drafts++; continue; }
    out.issued_ttc_cents += i.kind === 'avoir' ? -i.total_ttc_cents : i.total_ttc_cents;
    out.due_cents += Math.max(0, i.due_cents);
    if (i.display_status === 'en_retard') { out.overdue_cents += i.due_cents; out.overdue_count++; }
  }
  return out;
}

export interface QuoteTotals { open_ht_cents: number; open_count: number; accepted_ht_cents: number; accepted_count: number; drafts: number; expiring: number }

/** Devis en cours (envoyés ou en attente de signature), acceptés et brouillons. */
export function quoteTotals(rows: QuoteListRow[], asOf = today()): QuoteTotals {
  const out: QuoteTotals = { open_ht_cents: 0, open_count: 0, accepted_ht_cents: 0, accepted_count: 0, drafts: 0, expiring: 0 };
  for (const q of rows) {
    if (q.status === 'envoye' || q.status === 'attente_signature') {
      out.open_ht_cents += q.total_ht_cents; out.open_count++;
      if (q.validity_date && q.validity_date < asOf) out.expiring++;
    }
    if (q.status === 'accepte') { out.accepted_ht_cents += q.total_ht_cents; out.accepted_count++; }
    if (q.status === 'brouillon') out.drafts++;
  }
  return out;
}
