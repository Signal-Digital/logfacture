/**
 * Clients (V2, lot 3b) : liste unique des relations et fiche 360°.
 *
 * Une seule fiche par entreprise (AC-CLI-01) : prospect, client, ancien client
 * et partenaire sont des états de la même ligne `companies`. Statut de relation
 * = `relationship_status`, sinon `kind` (modèle V2). « Ne plus contacter » =
 * registre d'opposition de l'agent (`prospecting_optout`), colonne
 * `do_not_contact` ou piste opposée. Tout est LU depuis les tables existantes
 * (devis, factures, paiements, contrats, projets, activités) : rien n'est
 * recopié. Les montants suivent exactement `clientFinancials` (AC-CLI-04).
 */
import type { Db } from '@/lib/db';
import { clientFinancials, domainOf, type ClientFinancials } from '../companies';
import { listInteractions, relationshipOf, RELATIONSHIP_LABELS, type Interaction, type Relationship } from './model';
import { listDeals, type Deal } from './opportunities';

export type RelationView = 'tous' | 'prospects' | 'clients' | 'anciens' | 'partenaires';

/** Les 5 vues enregistrées (filtres sur `companies`, sans duplication). */
export const RELATION_VIEWS: { key: RelationView; label: string; relationship?: Relationship }[] = [
  { key: 'tous', label: 'Toutes' },
  { key: 'prospects', label: 'Prospects validés', relationship: 'prospect' },
  { key: 'clients', label: 'Clients actifs', relationship: 'client' },
  { key: 'anciens', label: 'Anciens clients', relationship: 'ancien_client' },
  { key: 'partenaires', label: 'Partenaires', relationship: 'partenaire' },
];

export function isRelationView(v: string | null | undefined): v is RelationView {
  return RELATION_VIEWS.some((x) => x.key === v);
}

export { RELATIONSHIP_LABELS };

export interface RelationRow {
  id: number;
  name: string;
  kind: string;
  relationship: Relationship;
  city: string | null;
  email: string | null;
  siren: string | null;
  do_not_contact: boolean;
  /** Devis acceptés, HT (comme `clientFinancials.quotes_accepted_cents`). */
  signed_cents: number;
  /** Paiements enregistrés. */
  paid_cents: number;
  /** Restant dû des factures émises (avoirs déduits). */
  due_cents: number;
  overdue_cents: number;
  open_deals: number;
  projects: number;
  /** Équivalent mensuel HT des contrats actifs. */
  recurring_monthly_cents: number;
  next_action: string | null;
  next_action_date: string | null;
  /** Avancement commercial (Nouveau, À contacter, Contacté…), voir prospectStatus. */
  commercial_status: string;
  status_changed_at: string | null;
}

const MONTHLY_DIVISOR = { mensuel: 1, trimestriel: 3, semestriel: 6, annuel: 12 } as Record<string, number>;

/** Identifiants des entreprises à ne plus contacter (registre d'opposition, choix explicite, piste opposée). */
export async function doNotContactIds(db: Db): Promise<Set<number>> {
  const out = new Set<number>();
  for (const r of await db.all<{ id: number }>('SELECT id FROM companies WHERE do_not_contact = 1')) out.add(r.id);
  for (const r of await db.all<{ id: number }>("SELECT DISTINCT company_id AS id FROM prospect_candidates WHERE status = 'oppose' AND company_id IS NOT NULL")) out.add(r.id);
  const opt = await db.all<{ kind: string; value: string }>('SELECT kind, value FROM prospecting_optout');
  if (!opt.length) return out;
  const sirens = new Set(opt.filter((o) => o.kind === 'siren').map((o) => o.value));
  const emails = new Set(opt.filter((o) => o.kind === 'email').map((o) => o.value));
  const domains = new Set(opt.filter((o) => o.kind === 'domaine').map((o) => o.value));
  const rows = await db.all<{ id: number; siren: string | null; email: string | null; website: string | null }>('SELECT id, siren, email, website FROM companies');
  const contacts = await db.all<{ company_id: number; email: string }>('SELECT company_id, email FROM contacts WHERE email IS NOT NULL AND company_id IS NOT NULL');
  const match = (email: string | null | undefined, website?: string | null, siren?: string | null) =>
    (!!siren && sirens.has(siren.replace(/\s/g, '').slice(0, 9)))
    || (!!email && (emails.has(email.trim().toLowerCase()) || domains.has(domainOf(email))))
    || (!!website && domains.has(domainOf(website)));
  for (const c of rows) if (match(c.email, c.website, c.siren)) out.add(c.id);
  for (const k of contacts) if (match(k.email)) out.add(k.company_id);
  return out;
}

/**
 * Filtre d'avancement : un statut précis, « en_cours » (tout sauf perdu et gagné),
 * ou rien (toutes les fiches de la vue).
 */
export type ProgressFilter = string | 'en_cours' | null | undefined;

function progressWhere(progress: ProgressFilter, where: string[], params: any[]) {
  if (!progress) return;
  if (progress === 'en_cours') where.push("COALESCE(c.commercial_status, 'nouveau') NOT IN ('perdu','client')");
  else { where.push("COALESCE(c.commercial_status, 'nouveau') = ?"); params.push(progress); }
}

export async function listRelations(db: Db, f: { view?: RelationView; search?: string; city?: string; withDue?: boolean; progress?: ProgressFilter } = {}): Promise<RelationRow[]> {
  const where = ['c.merged_into_id IS NULL', 'c.archived_at IS NULL'];
  const params: any[] = [];
  const rel = RELATION_VIEWS.find((v) => v.key === (f.view ?? 'tous'))?.relationship;
  if (rel) { where.push('COALESCE(c.relationship_status, c.kind) = ?'); params.push(rel); }
  if (f.search?.trim()) {
    const q = `%${f.search.trim().toLowerCase()}%`;
    where.push(`(lower(c.name) LIKE ? OR lower(COALESCE(c.email,'')) LIKE ? OR COALESCE(c.siren,'') LIKE ? OR lower(COALESCE(c.city,'')) LIKE ?
      OR EXISTS (SELECT 1 FROM contacts k WHERE k.company_id = c.id AND lower(COALESCE(k.first_name,'') || ' ' || k.last_name || ' ' || COALESCE(k.email,'')) LIKE ?))`);
    params.push(q, q, q.replace(/\s/g, ''), q, q);
  }
  if (f.city?.trim()) { where.push('lower(COALESCE(c.city,\'\')) = ?'); params.push(f.city.trim().toLowerCase()); }
  progressWhere(f.progress, where, params);
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db.all<any>(
    `SELECT c.id, c.name, c.kind, c.relationship_status, c.city, c.email, c.siren, c.next_action, c.next_action_date, c.commercial_status, c.status_changed_at,
       COALESCE((SELECT SUM(q.total_ht_cents) FROM quotes q WHERE q.company_id = c.id AND q.status = 'accepte' AND q.archived_at IS NULL), 0) AS signed_cents,
       COALESCE((SELECT SUM(p.amount_cents) FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.company_id = c.id), 0) AS paid_cents,
       (SELECT COUNT(*) FROM opportunities o WHERE o.company_id = c.id AND o.status = 'open' AND o.archived_at IS NULL) AS open_deals,
       (SELECT COUNT(*) FROM projects p WHERE p.company_id = c.id AND p.archived_at IS NULL) AS projects
     FROM companies c WHERE ${where.join(' AND ')} ORDER BY c.name COLLATE NOCASE`,
    params,
  );
  // Restant dû : même calcul que clientFinancials (factures émises, paiements et avoirs déduits).
  const balances = await db.all<{ company_id: number; due_date: string | null; balance: number }>(
    `SELECT i.company_id, i.due_date, i.total_ttc_cents
        - COALESCE((SELECT SUM(amount_cents) FROM payments p WHERE p.invoice_id = i.id), 0)
        - COALESCE((SELECT SUM(a.total_ttc_cents) FROM invoices a WHERE a.credited_invoice_id = i.id AND a.kind = 'avoir' AND a.status <> 'brouillon'), 0) AS balance
     FROM invoices i WHERE i.kind <> 'avoir' AND i.status IN ('emise','partiellement_payee')`,
  );
  const contracts = await db.all<{ company_id: number; amount_cents: number; periodicity: string }>(
    "SELECT company_id, amount_cents, periodicity FROM contracts WHERE status = 'actif' AND archived_at IS NULL",
  );
  const dnc = await doNotContactIds(db);
  let out: RelationRow[] = rows.map((r) => {
    const b = balances.filter((x) => x.company_id === r.id);
    return {
      id: r.id, name: r.name, kind: r.kind, relationship: relationshipOf(r), city: r.city, email: r.email, siren: r.siren,
      do_not_contact: dnc.has(r.id),
      signed_cents: r.signed_cents, paid_cents: r.paid_cents,
      due_cents: b.reduce((a, x) => a + Math.max(x.balance, 0), 0),
      overdue_cents: b.filter((x) => x.due_date && x.due_date < today).reduce((a, x) => a + Math.max(x.balance, 0), 0),
      open_deals: r.open_deals, projects: r.projects,
      recurring_monthly_cents: Math.round(contracts.filter((k) => k.company_id === r.id).reduce((a, k) => a + k.amount_cents / (MONTHLY_DIVISOR[k.periodicity] ?? 1), 0)),
      next_action: r.next_action, next_action_date: r.next_action_date,
      commercial_status: r.commercial_status ?? 'nouveau', status_changed_at: r.status_changed_at ?? null,
    };
  });
  if (f.withDue) out = out.filter((r) => r.due_cents > 0);
  return out;
}

/** Nombre d'entreprises par vue (chaque entreprise est comptée dans « Toutes » et dans la vue de son statut). */
export async function relationCounts(db: Db): Promise<Record<RelationView, number>> {
  const rows = await db.all<{ r: string; n: number }>(
    'SELECT COALESCE(relationship_status, kind) AS r, COUNT(*) AS n FROM companies WHERE merged_into_id IS NULL AND archived_at IS NULL GROUP BY r',
  );
  const n = (r: string) => rows.find((x) => x.r === r)?.n ?? 0;
  return { tous: rows.reduce((a, x) => a + x.n, 0), prospects: n('prospect'), clients: n('client'), anciens: n('ancien_client'), partenaires: n('partenaire') };
}

/** Nombre de fiches par avancement commercial, dans une vue (Prospects, Partenaires…). */
export async function progressCounts(db: Db, view: RelationView = 'tous'): Promise<Record<string, number>> {
  const rel = RELATION_VIEWS.find((v) => v.key === view)?.relationship;
  const rows = await db.all<{ s: string; n: number }>(
    `SELECT COALESCE(commercial_status, 'nouveau') AS s, COUNT(*) AS n FROM companies
      WHERE merged_into_id IS NULL AND archived_at IS NULL${rel ? ' AND COALESCE(relationship_status, kind) = ?' : ''} GROUP BY s`,
    rel ? [rel] : [],
  );
  return Object.fromEntries(rows.map((r) => [r.s, r.n]));
}

// ---------------------------------------------------------------- Fiche relation

export interface RelationHeader {
  id: number;
  name: string;
  kind: string;
  relationship: Relationship;
  do_not_contact: boolean;
  legal_form: string | null;
  siren: string | null;
  city: string | null;
  postal_code: string | null;
  address_line1: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  sector: string | null;
  source: string | null;
  became_client_at: string | null;
  created_at: string;
  notes: string | null;
  commercial_status: string;
  financials: ClientFinancials;
  recurring_monthly_cents: number;
  counts: { activity: number; deals: number; projects: number; documents: number; billing: number };
}

export async function getRelation(db: Db, id: number): Promise<RelationHeader | undefined> {
  const c = await db.get<any>('SELECT * FROM companies WHERE id = ?', [id]);
  if (!c) return undefined;
  const financials = await clientFinancials(db, id);
  const contracts = await db.all<{ amount_cents: number; periodicity: string }>("SELECT amount_cents, periodicity FROM contracts WHERE company_id = ? AND status = 'actif' AND archived_at IS NULL", [id]);
  const n = async (sql: string) => (await db.get<{ n: number }>(sql, [id]))?.n ?? 0;
  const counts = {
    activity: await n('SELECT COUNT(*) AS n FROM v_interactions WHERE company_id = ?'),
    deals: (await n('SELECT COUNT(*) AS n FROM opportunities WHERE company_id = ? AND archived_at IS NULL')) + (await n('SELECT COUNT(*) AS n FROM projects WHERE company_id = ? AND archived_at IS NULL')),
    projects: await n('SELECT COUNT(*) AS n FROM projects WHERE company_id = ? AND archived_at IS NULL'),
    documents: (await n('SELECT COUNT(*) AS n FROM documents WHERE company_id = ? AND archived_at IS NULL')) + (await n("SELECT COUNT(*) AS n FROM quotes WHERE company_id = ? AND archived_at IS NULL AND status <> 'brouillon'")) + (await n("SELECT COUNT(*) AS n FROM invoices WHERE company_id = ? AND status <> 'brouillon'")),
    billing: (await n('SELECT COUNT(*) AS n FROM quotes WHERE company_id = ? AND archived_at IS NULL')) + (await n('SELECT COUNT(*) AS n FROM invoices WHERE company_id = ?')),
  };
  return {
    id: c.id, name: c.name, kind: c.kind, relationship: relationshipOf(c), do_not_contact: (await doNotContactIds(db)).has(id),
    legal_form: c.legal_form, siren: c.siren, city: c.city, postal_code: c.postal_code, address_line1: c.address_line1, email: c.email, phone: c.phone,
    website: c.website, sector: c.sector, source: c.source, became_client_at: c.became_client_at, created_at: c.created_at, notes: c.notes,
    commercial_status: c.commercial_status ?? 'nouveau', financials, recurring_monthly_cents: Math.round(contracts.reduce((a, k) => a + k.amount_cents / (MONTHLY_DIVISOR[k.periodicity] ?? 1), 0)), counts,
  };
}

export interface RelationOverview {
  contacts: { id: number; name: string; job_title: string | null; email: string | null; phone: string | null; is_primary: number }[];
  nextActions: { id: number; type: string; title: string; due_at: string | null; opportunity_id: number | null; project_id: number | null }[];
  renewals: { id: number; title: string; amount_cents: number; periodicity: string; next_invoice_date: string | null; renewal_date: string | null; end_date: string | null }[];
  services: { quote_id: number; quote_number: string | null; designation: string; total_ht_cents: number; recurring: boolean }[];
  overdueInvoices: { id: number; number: string | null; due_date: string | null }[];
}

export async function relationOverview(db: Db, id: number): Promise<RelationOverview> {
  const contacts = await db.all<any>(
    "SELECT id, TRIM(COALESCE(first_name,'') || ' ' || last_name) AS name, job_title, email, phone, is_primary FROM contacts WHERE company_id = ? AND archived_at IS NULL ORDER BY is_primary DESC, last_name COLLATE NOCASE",
    [id],
  );
  const nextActions = await db.all<any>(
    "SELECT id, type, title, due_at, opportunity_id, project_id FROM activities WHERE company_id = ? AND status IN ('a_faire','en_cours') ORDER BY COALESCE(due_at, '9999'), id LIMIT 7",
    [id],
  );
  const renewals = await db.all<any>(
    "SELECT id, title, amount_cents, periodicity, next_invoice_date, renewal_date, end_date FROM contracts WHERE company_id = ? AND status = 'actif' AND archived_at IS NULL ORDER BY COALESCE(renewal_date, end_date, next_invoice_date, '9999')",
    [id],
  );
  const services = await db.all<any>(
    `SELECT l.quote_id, q.number AS quote_number, l.designation, l.is_recurring AS recurring,
       CAST(ROUND(l.quantity_milli * l.unit_price_cents / 1000.0) AS INTEGER) AS total_ht_cents
     FROM quote_lines l JOIN quotes q ON q.id = l.quote_id
     WHERE q.company_id = ? AND q.status = 'accepte' AND q.archived_at IS NULL AND l.kind = 'item' AND trim(l.designation) <> ''
     ORDER BY q.accepted_at DESC, l.position`,
    [id],
  );
  const today = new Date().toISOString().slice(0, 10);
  const overdueInvoices = await db.all<any>(
    "SELECT id, number, due_date FROM invoices WHERE company_id = ? AND kind <> 'avoir' AND status IN ('emise','partiellement_payee') AND due_date < ? ORDER BY due_date",
    [id, today],
  );
  return { contacts, nextActions, renewals, services: services.map((s) => ({ ...s, recurring: !!s.recurring })), overdueInvoices };
}

export interface OriginLead { id: number; name: string; source: string; found_at: string; score: number | null; status: string; website: string | null }

/** Activité (AC-CLI-03) : piste d'origine (détection, score) et historique unifié `v_interactions`. */
export async function relationActivity(db: Db, id: number): Promise<{ origin: OriginLead[]; interactions: Interaction[] }> {
  const origin = await db.all<OriginLead>('SELECT id, name, source, found_at, score, status, website FROM prospect_candidates WHERE company_id = ? ORDER BY found_at', [id]);
  const interactions = await listInteractions(db, id, 300);
  return { origin, interactions };
}

export interface RelationDeals {
  deals: Deal[];
  projects: { id: number; name: string; status: string | null; is_closed: number; contract_amount_cents: number; start_date: string | null; due_date: string | null }[];
  contracts: { id: number; title: string; amount_cents: number; periodicity: string; status: string; next_invoice_date: string | null }[];
}

export async function relationDeals(db: Db, id: number): Promise<RelationDeals> {
  const deals = await listDeals(db, { companyId: id, includeClosed: true, includeHidden: true });
  const projects = await db.all<any>(
    `SELECT p.id, p.name, s.name AS status, COALESCE(s.is_closed, 0) AS is_closed, p.contract_amount_cents, p.start_date, p.due_date
     FROM projects p LEFT JOIN project_statuses s ON s.id = p.status_id WHERE p.company_id = ? AND p.archived_at IS NULL ORDER BY p.created_at DESC`,
    [id],
  );
  const contracts = await db.all<any>(
    'SELECT id, title, amount_cents, periodicity, status, next_invoice_date FROM contracts WHERE company_id = ? AND archived_at IS NULL ORDER BY start_date DESC',
    [id],
  );
  return { deals, projects, contracts };
}

export interface RelationDocuments {
  quotes: { id: number; number: string | null; title: string; status: string; issue_date: string | null; total_ht_cents: number }[];
  invoices: { id: number; number: string | null; kind: string; status: string; issue_date: string | null; total_ttc_cents: number }[];
  agreements: { id: number; title: string; status: string; signed_at: string | null }[];
  files: { id: number; title: string; doc_type: string; file_name: string; created_at: string; locked: boolean }[];
}

/** Documents : devis et factures émis (PDF figés), contrats et signatures, pièces jointes. */
export async function relationDocuments(db: Db, id: number): Promise<RelationDocuments> {
  const quotes = await db.all<any>("SELECT id, number, title, status, issue_date, total_ht_cents FROM quotes WHERE company_id = ? AND archived_at IS NULL AND status <> 'brouillon' ORDER BY issue_date DESC, id DESC", [id]);
  const invoices = await db.all<any>("SELECT id, number, kind, status, issue_date, total_ttc_cents FROM invoices WHERE company_id = ? AND status <> 'brouillon' ORDER BY issue_date DESC, id DESC", [id]);
  const agreements = await db.all<any>('SELECT id, title, status, signed_at FROM agreements WHERE company_id = ? AND archived_at IS NULL ORDER BY created_at DESC', [id]);
  const files = await db.all<any>('SELECT id, title, doc_type, file_name, created_at, sha256 FROM documents WHERE company_id = ? AND archived_at IS NULL ORDER BY created_at DESC', [id]);
  return { quotes, invoices, agreements, files: files.map(({ sha256, ...f }: any) => ({ ...f, locked: !!sha256 })) };
}

export interface RelationBilling {
  quotes: { id: number; number: string | null; title: string; status: string; total_ht_cents: number; validity_date: string | null }[];
  invoices: { id: number; number: string | null; kind: string; status: string; issue_date: string | null; due_date: string | null; total_ttc_cents: number; balance_cents: number }[];
  payments: { id: number; invoice_id: number; invoice_number: string | null; amount_cents: number; paid_at: string; method: string }[];
  reminders: { id: number; invoice_id: number; invoice_number: string | null; level: string; created_at: string }[];
}

export async function relationBilling(db: Db, id: number): Promise<RelationBilling> {
  const quotes = await db.all<any>('SELECT id, number, title, status, total_ht_cents, validity_date FROM quotes WHERE company_id = ? AND archived_at IS NULL ORDER BY id DESC', [id]);
  const invoices = await db.all<any>(
    `SELECT i.id, i.number, i.kind, i.status, i.issue_date, i.due_date, i.total_ttc_cents,
       CASE WHEN i.kind <> 'avoir' AND i.status IN ('emise','partiellement_payee') THEN MAX(0, i.total_ttc_cents
         - COALESCE((SELECT SUM(amount_cents) FROM payments p WHERE p.invoice_id = i.id), 0)
         - COALESCE((SELECT SUM(a.total_ttc_cents) FROM invoices a WHERE a.credited_invoice_id = i.id AND a.kind = 'avoir' AND a.status <> 'brouillon'), 0)) ELSE 0 END AS balance_cents
     FROM invoices i WHERE i.company_id = ? ORDER BY i.id DESC`,
    [id],
  );
  const payments = await db.all<any>('SELECT p.id, p.invoice_id, i.number AS invoice_number, p.amount_cents, p.paid_at, p.method FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.company_id = ? ORDER BY p.paid_at DESC', [id]);
  const reminders = await db.all<any>('SELECT r.id, r.invoice_id, i.number AS invoice_number, r.level, r.created_at FROM payment_reminders r JOIN invoices i ON i.id = r.invoice_id WHERE i.company_id = ? ORDER BY r.created_at DESC', [id]);
  return { quotes, invoices, payments, reminders };
}

export interface ContactRow { id: number; name: string; job_title: string | null; email: string | null; phone: string | null; company_id: number | null; company_name: string | null }

export async function listAllContacts(db: Db, search = ''): Promise<ContactRow[]> {
  const params: any[] = [];
  let where = 'k.archived_at IS NULL';
  if (search.trim()) {
    where += " AND lower(COALESCE(k.first_name,'') || ' ' || k.last_name || ' ' || COALESCE(k.email,'') || ' ' || COALESCE(c.name,'')) LIKE ?";
    params.push(`%${search.trim().toLowerCase()}%`);
  }
  return db.all<ContactRow>(
    `SELECT k.id, TRIM(COALESCE(k.first_name,'') || ' ' || k.last_name) AS name, k.job_title, k.email, k.phone, k.company_id, c.name AS company_name
     FROM contacts k LEFT JOIN companies c ON c.id = k.company_id WHERE ${where} ORDER BY k.last_name COLLATE NOCASE LIMIT 500`,
    params,
  );
}
