/**
 * Finances (V2) : synthèse, dépenses, trésorerie et vue micro-entreprise.
 *
 * Une seule couche de calcul par indicateur (RT-01) : CA signé, facturé,
 * encaissé, créances et récurrent viennent de `dashboard()` (reports.ts),
 * la vue micro de `microBoard()` (micro.ts) et le livre des recettes de
 * `receiptsLedger()`. Ce module n'ajoute que ce qui est nouveau : dépenses
 * (`expenses`), soldes saisis (`cash_snapshots`), projection et rapprochement.
 *
 * Règles : une donnée inconnue n'est jamais comptée comme zéro (`null`) ;
 * une projection est une estimation et liste ce qu'elle exclut ; l'écart
 * de rapprochement est affiché tel quel, jamais réparti. Aucune connexion
 * bancaire. Signal Desk ne remplace pas un expert-comptable.
 */
import type { Db } from '@/lib/db';
import type { Ctx } from '@/domain/context';
import { BusinessError, assert } from '@/domain/context';
import { logEvent, type EntityType } from '@/domain/audit';
import { dashboard, type Period } from '@/domain/reports';
import { listInvoices } from '@/domain/invoices';
import { periodMonths, type Contract } from '@/domain/contracts';
import { microBoard, contributionRate, type MicroBoard } from '@/domain/micro';
import { storeDocument } from '@/domain/documents';
import { mulRate } from '@/lib/money';
import { addDays, addMonths, today } from '@/lib/format';

// ---------------------------------------------------------------- Dépenses

/** Entités du journal propres à Finances (le journal accepte tout libellé d'entité). */
const EXPENSE = 'depense' as EntityType;
const CASH = 'tresorerie' as EntityType;

export const EXPENSE_CATEGORIES = [
  'Assurances', 'Hébergement et logiciels', 'Achats pour projets', 'Matériel', 'Déplacements', 'Formation', 'Frais bancaires', 'Autre',
] as const;

export type Recurrence = 'mensuel' | 'trimestriel' | 'annuel';
export const RECURRENCES: { key: Recurrence; label: string; months: number }[] = [
  { key: 'mensuel', label: 'Mensuelle', months: 1 },
  { key: 'trimestriel', label: 'Trimestrielle', months: 3 },
  { key: 'annuel', label: 'Annuelle', months: 12 },
];

export interface Expense {
  id: number;
  date: string;
  label: string;
  amount_cents: number;
  category: string | null;
  project_id: number | null;
  company_id: number | null;
  recurring: Recurrence | null;
  receipt_path: string | null;
  notes: string | null;
  created_at: string;
  project_name?: string | null;
}

export interface ExpenseInput {
  date: string;
  label: string;
  amount_cents: number;
  category?: string | null;
  project_id?: number | null;
  company_id?: number | null;
  recurring?: Recurrence | null;
  notes?: string | null;
}

function validateExpense(e: ExpenseInput) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date ?? '')) throw new BusinessError('Date de la dépense invalide.');
  if (!e.label?.trim()) throw new BusinessError('Le libellé de la dépense est obligatoire.');
  if (!Number.isSafeInteger(e.amount_cents) || e.amount_cents <= 0) throw new BusinessError('Le montant de la dépense doit être positif.');
  if (e.recurring && !RECURRENCES.some((r) => r.key === e.recurring)) throw new BusinessError('Périodicité invalide.');
}

export async function saveExpense(db: Db, input: ExpenseInput & { id?: number }): Promise<number> {
  validateExpense(input);
  const v = [input.date, input.label.trim(), input.amount_cents, input.category?.trim() || null, input.project_id ?? null, input.company_id ?? null, input.recurring ?? null, input.notes?.trim() || null];
  if (input.id) {
    const cur = await db.get<Expense>('SELECT * FROM expenses WHERE id = ?', [input.id]);
    assert(cur, 'Dépense introuvable.');
    await db.run('UPDATE expenses SET date = ?, label = ?, amount_cents = ?, category = ?, project_id = ?, company_id = ?, recurring = ?, notes = ? WHERE id = ?', [...v, input.id]);
    await logEvent(db, { entity: EXPENSE, id: input.id, action: 'modification', summary: `Dépense modifiée : ${input.label.trim()}`, companyId: input.company_id ?? null });
    return input.id;
  }
  const r = await db.run('INSERT INTO expenses (date, label, amount_cents, category, project_id, company_id, recurring, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', v);
  await logEvent(db, { entity: EXPENSE, id: r.lastInsertId, action: 'creation', summary: `Dépense saisie : ${input.label.trim()}`, companyId: input.company_id ?? null });
  return r.lastInsertId;
}

export async function deleteExpense(db: Db, id: number): Promise<void> {
  const cur = await db.get<Expense>('SELECT * FROM expenses WHERE id = ?', [id]);
  assert(cur, 'Dépense introuvable.');
  await db.run('DELETE FROM expenses WHERE id = ?', [id]);
  await logEvent(db, { entity: EXPENSE, id, action: 'suppression', summary: `Dépense supprimée : ${cur.label}`, details: cur, companyId: cur.company_id });
}

export async function listExpenses(db: Db, f: { from?: string; to?: string } = {}): Promise<Expense[]> {
  const where: string[] = [];
  const params: string[] = [];
  if (f.from) { where.push('e.date >= ?'); params.push(f.from); }
  if (f.to) { where.push('e.date <= ?'); params.push(f.to); }
  return db.all<Expense>(
    `SELECT e.*, p.name AS project_name FROM expenses e LEFT JOIN projects p ON p.id = e.project_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.date DESC, e.id DESC`,
    params,
  );
}

/**
 * Joint un justificatif : le fichier est enregistré dans la bibliothèque
 * documentaire existante (`documents`, empreinte SHA-256) et son chemin est
 * conservé sur la dépense.
 */
export async function attachExpenseReceipt(ctx: Ctx, id: number, file: { name: string; bytes: Uint8Array }): Promise<string> {
  const e = await ctx.db.get<Expense>('SELECT * FROM expenses WHERE id = ?', [id]);
  assert(e, 'Dépense introuvable.');
  const year = Number(e.date.slice(0, 4));
  const doc = await storeDocument(ctx, {
    title: `Justificatif — ${e.label}`, docType: 'piece_jointe', fileName: file.name, bytes: file.bytes,
    folder: `documents/${year}/justificatifs`, projectId: e.project_id, companyId: e.company_id, year,
  });
  await ctx.db.run('UPDATE expenses SET receipt_path = ? WHERE id = ?', [doc.file_path, id]);
  return doc.file_path;
}

/** Montant ramené au mois d'une dépense récurrente (arrondi au centime). */
export function monthlyExpense(e: Pick<Expense, 'amount_cents' | 'recurring'>): number {
  if (!e.recurring) return 0;
  return Math.round(e.amount_cents / RECURRENCES.find((r) => r.key === e.recurring)!.months);
}

/** Échéances d'une dépense récurrente strictement après `after` et jusqu'à `until` incluse. */
export function recurrenceDates(e: Pick<Expense, 'date' | 'recurring'>, after: string, until: string): string[] {
  if (!e.recurring) return e.date > after && e.date <= until ? [e.date] : [];
  const months = RECURRENCES.find((r) => r.key === e.recurring)!.months;
  const out: string[] = [];
  for (let i = 0, d = e.date; d <= until && i < 600; i++, d = addMonths(e.date, i * months)) {
    if (d > after) out.push(d);
  }
  return out;
}

// ---------------------------------------------------------------- Synthèse

export interface FinanceSummary {
  period: Period;
  /** CA signé (devis acceptés, contrats signés, affaires gagnées, dédupliqués) : signedRevenue.ts. */
  signed_cents: number;
  signed_count: number;
  /** CA facturé HT : factures émises sur la période, avoirs déduits. */
  invoiced_ht_cents: number;
  /** CA encaissé : paiements reçus sur la période (montants payés). */
  collected_cents: number;
  receivable_cents: number;
  receivable_count: number;
  overdue_cents: number;
  overdue_count: number;
  mrr_cents: number;
  contracts_active: number;
  expenses_cents: number;
  expenses_count: number;
  uncategorized: number;
  recurring_monthly_cents: number;
  /** Encaissé − dépenses saisies : estimation, avant cotisations et impôt. */
  indicative_result_cents: number;
}

export async function financeSummary(db: Db, period: Period): Promise<FinanceSummary> {
  const d = await dashboard(db, period);
  const exp = await listExpenses(db, { from: period.from, to: period.to });
  const all = await db.all<Expense>('SELECT * FROM expenses WHERE recurring IS NOT NULL');
  const expenses = exp.reduce((a, e) => a + e.amount_cents, 0);
  return {
    period,
    signed_cents: d.quotes_accepted_cents,
    signed_count: d.quotes_accepted,
    invoiced_ht_cents: d.invoiced_ht_cents,
    collected_cents: d.collected_cents,
    receivable_cents: d.unpaid_cents,
    receivable_count: d.unpaid_count,
    overdue_cents: d.overdue_cents,
    overdue_count: d.overdue_count,
    mrr_cents: d.mrr_cents,
    contracts_active: d.contracts_active,
    expenses_cents: expenses,
    expenses_count: exp.length,
    uncategorized: exp.filter((e) => !e.category).length,
    recurring_monthly_cents: all.reduce((a, e) => a + monthlyExpense(e), 0),
    indicative_result_cents: d.collected_cents - expenses,
  };
}

// ---------------------------------------------------------------- Trésorerie

export interface CashSnapshot { id: number; date: string; balance_cents: number; note: string | null; created_at: string }

export async function addCashSnapshot(db: Db, s: { date: string; balance_cents: number; note?: string | null }): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date ?? '')) throw new BusinessError('Date du solde invalide.');
  if (s.date > today()) throw new BusinessError('Le solde saisi ne peut pas être daté dans le futur.');
  if (!Number.isSafeInteger(s.balance_cents)) throw new BusinessError('Montant du solde invalide.');
  const r = await db.run('INSERT INTO cash_snapshots (date, balance_cents, note) VALUES (?, ?, ?)', [s.date, s.balance_cents, s.note?.trim() || null]);
  await logEvent(db, { entity: CASH, id: r.lastInsertId, action: 'creation', summary: `Solde de trésorerie saisi au ${s.date.split('-').reverse().join('/')}` });
  return r.lastInsertId;
}

export async function deleteCashSnapshot(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM cash_snapshots WHERE id = ?', [id]);
  await logEvent(db, { entity: CASH, id, action: 'suppression', summary: 'Solde de trésorerie supprimé' });
}

/** Soldes saisis, du plus récent au plus ancien (à date égale, la dernière saisie d'abord). */
export async function listCashSnapshots(db: Db): Promise<CashSnapshot[]> {
  return db.all<CashSnapshot>('SELECT * FROM cash_snapshots ORDER BY date DESC, id DESC');
}

export type MovementSource = 'facture' | 'abonnement' | 'depense';
export interface Movement { date: string; label: string; source: MovementSource; cents: number }
export interface Exclusion { label: string; cents: number | null; reason: string }
export interface ProjectionPoint { date: string; label: string; cents: number; kind: 'reel' | 'estimation' }

export interface CashProjection {
  asOf: string;
  horizon: string;
  /** Dernier solde saisi : sans lui, aucune projection (jamais un zéro supposé). */
  base: CashSnapshot | null;
  history: CashSnapshot[];
  movements: Movement[];
  excluded: Exclusion[];
  points: ProjectionPoint[];
  /** Le solde de base précède la date du jour : des mouvements récents peuvent manquer. */
  stale_days: number;
}

const monthEnd = (iso: string) => addDays(addMonths(`${iso.slice(0, 7)}-01`, 1), -1);

/** Échéances futures d'un abonnement actif, non encore facturées, et leur date d'encaissement attendue. */
async function subscriptionMovements(db: Db, asOf: string, horizon: string): Promise<Movement[]> {
  const contracts = await db.all<Contract & { company_name: string }>(
    "SELECT k.*, c.name AS company_name FROM contracts k JOIN companies c ON c.id = k.company_id WHERE k.status = 'actif' AND k.archived_at IS NULL AND k.next_invoice_date IS NOT NULL",
  );
  const out: Movement[] = [];
  for (const c of contracts) {
    const months = periodMonths(c.periodicity);
    for (let i = 0, start = c.next_invoice_date!; i < 120; i++, start = addMonths(c.next_invoice_date!, i * months)) {
      if (c.end_date && start > c.end_date) break;
      const cashDate = addDays(start, c.payment_terms_days ?? 30);
      if (cashDate > horizon) break;
      const runs = await db.get('SELECT 1 FROM contract_invoice_runs WHERE contract_id = ? AND period_start = ?', [c.id, start]);
      if (runs) continue; // déjà facturée (créance ou brouillon) : comptée ailleurs ou exclue
      if (cashDate <= asOf) continue;
      out.push({ date: cashDate, label: `${c.title} · ${c.company_name}`, source: 'abonnement', cents: c.amount_cents + mulRate(c.amount_cents, c.vat_rate_bp) });
    }
  }
  return out;
}

/**
 * Projection de trésorerie (AC-FIN-05) : dernier solde saisi + factures émises
 * non payées à leur échéance + échéances d'abonnements actifs − dépenses
 * prévues (récurrentes ou datées dans le futur). Estimation, hors cotisations
 * et retraits personnels ; les factures échues sont exclues (date de paiement
 * inconnue) et listées.
 */
export async function cashProjection(db: Db, asOf = today(), horizonDays = 90): Promise<CashProjection> {
  const horizon = addDays(asOf, horizonDays);
  const history = await listCashSnapshots(db);
  const base = history[0] ?? null;
  const movements: Movement[] = [];
  const excluded: Exclusion[] = [];

  const open = (await listInvoices(db, {})).filter((i) => i.kind !== 'avoir' && (i.status === 'emise' || i.status === 'partiellement_payee') && i.due_cents > 0);
  for (const i of open) {
    if (!i.due_date || i.due_date < asOf) {
      excluded.push({ label: `${i.number} · ${i.company_name} · en retard`, cents: i.due_cents, reason: 'date de paiement inconnue' });
    } else if (i.due_date > horizon) {
      excluded.push({ label: `${i.number} · ${i.company_name}`, cents: i.due_cents, reason: 'échéance au-delà de l’horizon' });
    } else {
      movements.push({ date: i.due_date, label: `${i.number} · ${i.company_name}`, source: 'facture', cents: i.due_cents });
    }
  }
  movements.push(...(await subscriptionMovements(db, asOf, horizon)));
  for (const e of await db.all<Expense>('SELECT * FROM expenses')) {
    for (const d of recurrenceDates(e, asOf, horizon)) movements.push({ date: d, label: e.label, source: 'depense', cents: -e.amount_cents });
  }
  const drafts = await db.get<{ n: number; s: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(total_ttc_cents), 0) AS s FROM invoices WHERE status = 'brouillon' AND kind <> 'avoir' AND archived_at IS NULL");
  if (drafts?.n) excluded.push({ label: `${drafts.n} brouillon(s) de facture`, cents: drafts.s, reason: 'non émis' });
  excluded.push({ label: 'Cotisations sociales et impôt', cents: null, reason: 'non estimés dans la projection' });
  excluded.push({ label: 'Retraits personnels', cents: null, reason: 'non saisis' });
  excluded.push({ label: 'Devis acceptés non encore facturés', cents: null, reason: 'date de facturation inconnue' });
  movements.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));

  const points: ProjectionPoint[] = [];
  if (base) {
    for (const s of history.slice(0, 3).reverse()) points.push({ date: s.date, label: s.date, cents: s.balance_cents, kind: 'reel' });
    let running = base.balance_cents;
    let idx = 0;
    for (let m = monthEnd(asOf), i = 0; i < 4; i++, m = monthEnd(addMonths(`${m.slice(0, 7)}-01`, 1))) {
      const end = m > horizon ? horizon : m;
      while (idx < movements.length && movements[idx].date <= end) running += movements[idx++].cents;
      if (end > base.date) points.push({ date: end, label: end, cents: running, kind: 'estimation' });
      if (end === horizon) break;
    }
  }
  const stale = base ? Math.max(0, Math.round((Date.parse(asOf) - Date.parse(base.date)) / 86400000)) : 0;
  return { asOf, horizon, base, history, movements, excluded, points, stale_days: stale };
}

export interface Reconciliation {
  from: CashSnapshot;
  to: CashSnapshot;
  collected_cents: number;
  expenses_cents: number;
  expected_cents: number;
  /** Écart non expliqué : affiché tel quel, jamais réparti automatiquement. */
  gap_cents: number;
}

/** Rapprochement entre les deux derniers soldes saisis (null s'il en manque un). */
export async function reconciliation(db: Db): Promise<Reconciliation | null> {
  const [to, from] = await listCashSnapshots(db);
  if (!to || !from) return null;
  const collected = (await db.get<{ s: number }>('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM payments WHERE date(paid_at) > ? AND date(paid_at) <= ?', [from.date, to.date]))!.s;
  const expenses = (await db.get<{ s: number }>('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM expenses WHERE date > ? AND date <= ?', [from.date, to.date]))!.s;
  const expected = from.balance_cents + collected - expenses;
  return { from, to, collected_cents: collected, expenses_cents: expenses, expected_cents: expected, gap_cents: to.balance_cents - expected };
}

// ---------------------------------------------------------------- Micro-entreprise

type Contribs = 'contributions';
/** Tableau micro sans aucune estimation de cotisations (elles sont dans `contributions`). */
export type MicroBoardPublic = Omit<MicroBoard, 'current' | 'toDeclare' | 'yearContributions' | 'yearNet'> & {
  current: Omit<MicroBoard['current'], Contribs>;
  toDeclare: Omit<NonNullable<MicroBoard['toDeclare']>, Contribs> | null;
};

export interface MicroView {
  board: MicroBoardPublic;
  /** Type d'activité (BNC/BIC) renseigné : sinon aucune estimation de cotisations n'est exposée. */
  activityKnown: boolean;
  /** Cotisations estimées (période à déclarer, période en cours, année) et taux : null si le type d'activité est inconnu. */
  contributions: { toDeclare: number | null; current: number | null; year: number | null; rate: number | null };
}

/**
 * Vue micro-entreprise (AC-FIN-06) : reprend `microBoard` à l'identique pour
 * le chiffre d'affaires, les échéances et les seuils, mais n'expose AUCUNE
 * estimation de cotisations tant que le type d'activité n'est pas renseigné
 * (null, jamais zéro).
 */
export async function microView(db: Db, at = today()): Promise<MicroView> {
  const full = await microBoard(db, at);
  const known = !!full.settings.activity;
  const { current, toDeclare, yearContributions, yearNet: _n, ...rest } = full;
  const { contributions: cur, ...curRest } = current;
  const td = toDeclare ? (({ contributions: _c, ...x }) => x)(toDeclare) : null;
  return {
    board: { ...rest, current: curRest, toDeclare: td },
    activityKnown: known,
    contributions: known
      ? { toDeclare: toDeclare?.contributions ?? null, current: cur, year: yearContributions, rate: contributionRate(full.settings, at) }
      : { toDeclare: null, current: null, year: null, rate: null },
  };
}
