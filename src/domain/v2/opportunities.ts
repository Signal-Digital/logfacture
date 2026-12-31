/**
 * Opportunités (V2, lot 3b) : pipeline, prévisions, fiche, gain et perte.
 *
 * Règles (FUNCTIONAL_ARCHITECTURE § 2.3, § 2.4, § 5.5) :
 * - une seule probabilité, celle de l'étape (`pipeline_stages.default_probability`,
 *   D-5, AC-OPP-04) ; la probabilité stockée sur l'opportunité n'entre jamais
 *   dans les prévisions ;
 * - un montant inconnu n'est jamais compté comme zéro : exclu des sommes et
 *   compté à part (AC-OPP-02, AC-OPP-13) ; un montant saisi à 0 € reste 0 € ;
 * - aucune création automatique (AC-OPP-01) : la création est explicite ;
 * - « aucune affaire réelle » (6 conditions) : masquage seulement après
 *   validation du rapport (AC-OPP-03, AC-OPP-11, AC-OPP-12), jamais de suppression.
 *
 * Écritures : uniquement via les fonctions existantes (`moveOpportunity`,
 * `setLostReason`, `convertToClient`, `createProject`) ou des insertions
 * additives journalisées. Les moteurs de facturation ne sont que lus.
 */
import type { Db } from '@/lib/db';
import { logEvent } from '../audit';
import { BusinessError, assert } from '../context';
import { convertToClient } from '../companies';
import { listStages, moveOpportunity, setLostReason, type Stage } from '../pipeline';
import { amountKnown } from './model';

// ---------------------------------------------------------------- Réglages

/** Réglage (table `settings`, clé dédiée, hors moteurs) propre aux opportunités V2. */
export const AUTO_OPPORTUNITY_SETTING = 'v2_opportunities';

export interface OpportunitySettings {
  /** Création automatique d'opportunités depuis le statut du prospect (comportement 0.13). Défaut : non. */
  auto_create_from_status: boolean;
  /** Masquage des opportunités « sans affaire réelle », activé après lecture du rapport. Défaut : non. */
  mask_no_deal: boolean;
}

const DEFAULT_OPP_SETTINGS: OpportunitySettings = { auto_create_from_status: false, mask_no_deal: false };

export async function getOpportunitySettings(db: Db): Promise<OpportunitySettings> {
  const row = await db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [AUTO_OPPORTUNITY_SETTING]);
  if (!row) return { ...DEFAULT_OPP_SETTINGS };
  try {
    const v = JSON.parse(row.value) ?? {};
    return { auto_create_from_status: v.auto_create_from_status === true, mask_no_deal: v.mask_no_deal === true };
  } catch {
    return { ...DEFAULT_OPP_SETTINGS };
  }
}

export async function patchOpportunitySettings(db: Db, patch: Partial<OpportunitySettings>): Promise<OpportunitySettings> {
  const next = { ...(await getOpportunitySettings(db)), ...patch };
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [AUTO_OPPORTUNITY_SETTING, JSON.stringify(next)],
  );
  return next;
}

/**
 * Lu par `syncOpportunity` (prospectStatus.ts) avant toute création de carte :
 * faux par défaut en V2 (AC-OPP-01). Seule une valeur explicite le réactive.
 */
export async function autoOpportunityCreationEnabled(db: Db): Promise<boolean> {
  return (await getOpportunitySettings(db)).auto_create_from_status;
}

export async function setAutoOpportunityCreation(db: Db, enabled: boolean): Promise<void> {
  await patchOpportunitySettings(db, { auto_create_from_status: enabled });
}

// ---------------------------------------------------------------- Lecture

/** Signalement « Sans activité » (AC-OPP-14). */
export const STALE_DAYS = 14;
/** Étapes « avant tout contact » de la 0.13 : gérées par la Prospection, affichées seulement si elles contiennent une affaire. */
export const PRE_CONTACT_KEYS = ['nouveau', 'a_contacter', 'a_recontacter'];

export interface DealRow {
  id: number;
  company_id: number;
  company_name: string;
  company_kind: string;
  relationship_status: string | null;
  contact_id: number | null;
  contact_name: string | null;
  title: string;
  stage_id: number;
  stage_name: string;
  stage_kind: 'open' | 'won' | 'lost';
  stage_status_key: string | null;
  /** Probabilité de l'étape : la seule utilisée (D-5). */
  stage_probability: number;
  amount_cents: number;
  amount_known: number | null;
  status: 'open' | 'won' | 'lost';
  lost_reason: string | null;
  expected_close_date: string | null;
  need: string | null;
  notes: string | null;
  is_auto: number;
  source_campaign_id: number | null;
  source_campaign_name: string | null;
  candidate_id: number | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  quotes_count: number;
  project_id: number | null;
  activities_count: number;
  manual_edits: number;
  last_activity_at: string;
  next_action_title: string | null;
  next_action_type: string | null;
  next_action_at: string | null;
}

export interface Deal extends DealRow {
  /** Montant connu (colonne V2, sinon montant non nul). */
  known: boolean;
  /** Les 6 conditions de « aucune affaire réelle » sont réunies (§ 2.4). */
  noRealDeal: boolean;
  /** Masquée du pipeline (règle activée et `noRealDeal`). */
  hidden: boolean;
}

const MANUAL_EDIT = `(l.action IN ('modification','retablissement','gain','perte','montant')
  OR (l.action = 'changement_etape' AND l.summary NOT LIKE '%(statut du prospect)%'))`;

const DEAL_SELECT = `
  SELECT o.id, o.company_id, c.name AS company_name, c.kind AS company_kind, c.relationship_status,
    o.contact_id, (SELECT TRIM(COALESCE(k.first_name,'') || ' ' || k.last_name) FROM contacts k WHERE k.id = o.contact_id) AS contact_name,
    o.title, o.stage_id, s.name AS stage_name, s.kind AS stage_kind, s.status_key AS stage_status_key, s.default_probability AS stage_probability,
    o.amount_cents, o.amount_known, o.status, o.lost_reason, o.expected_close_date, o.need, o.notes, o.is_auto,
    o.source_campaign_id, (SELECT g.name FROM campaigns g WHERE g.id = o.source_campaign_id) AS source_campaign_name, o.candidate_id,
    o.created_at, o.updated_at, o.closed_at,
    (SELECT COUNT(*) FROM quotes q WHERE q.opportunity_id = o.id) AS quotes_count,
    (SELECT MIN(p.id) FROM projects p WHERE p.opportunity_id = o.id) AS project_id,
    (SELECT COUNT(*) FROM activities a WHERE a.opportunity_id = o.id) AS activities_count,
    (SELECT COUNT(*) FROM audit_log l WHERE l.entity_type = 'opportunite' AND l.entity_id = o.id AND ${MANUAL_EDIT}) AS manual_edits,
    MAX(o.updated_at, o.created_at,
      COALESCE((SELECT MAX(COALESCE(a.done_at, a.created_at)) FROM activities a WHERE a.opportunity_id = o.id), ''),
      COALESCE((SELECT MAX(l.at) FROM audit_log l WHERE l.entity_type = 'opportunite' AND l.entity_id = o.id), ''),
      COALESCE((SELECT MAX(q.updated_at) FROM quotes q WHERE q.opportunity_id = o.id), '')) AS last_activity_at,
    (SELECT a.title FROM activities a WHERE a.opportunity_id = o.id AND a.status IN ('a_faire','en_cours') ORDER BY COALESCE(a.due_at, '9999'), a.id LIMIT 1) AS next_action_title,
    (SELECT a.type FROM activities a WHERE a.opportunity_id = o.id AND a.status IN ('a_faire','en_cours') ORDER BY COALESCE(a.due_at, '9999'), a.id LIMIT 1) AS next_action_type,
    (SELECT a.due_at FROM activities a WHERE a.opportunity_id = o.id AND a.status IN ('a_faire','en_cours') ORDER BY COALESCE(a.due_at, '9999'), a.id LIMIT 1) AS next_action_at
  FROM opportunities o
  JOIN companies c ON c.id = o.company_id
  JOIN pipeline_stages s ON s.id = o.stage_id`;

/** Les 6 conditions de « aucune affaire réelle » (FUNCTIONAL_ARCHITECTURE § 2.4). */
export function isNoRealDeal(r: Pick<DealRow, 'is_auto' | 'quotes_count' | 'project_id' | 'activities_count' | 'manual_edits' | 'amount_cents' | 'amount_known'>): boolean {
  return r.is_auto === 1 // 1. créée automatiquement
    && r.quotes_count === 0 // 2. aucun devis lié
    && r.project_id == null // 3. aucun projet lié
    && r.activities_count === 0 // 4. aucun RDV ni aucune activité liée
    && r.manual_edits === 0 // 5. étape jamais modifiée à la main (journal)
    && r.amount_cents === 0 && r.amount_known == null; // 6. montant jamais saisi
}

function toDeal(r: DealRow, mask: boolean): Deal {
  const noRealDeal = isNoRealDeal(r);
  return { ...r, known: amountKnown(r), noRealDeal, hidden: mask && noRealDeal };
}

export async function listDeals(db: Db, opts: { companyId?: number; includeClosed?: boolean; includeHidden?: boolean; search?: string } = {}): Promise<Deal[]> {
  const where = ['o.archived_at IS NULL', 'c.merged_into_id IS NULL'];
  const params: any[] = [];
  if (opts.companyId != null) { where.push('o.company_id = ?'); params.push(opts.companyId); }
  if (!opts.includeClosed) where.push("o.status = 'open'");
  if (opts.search?.trim()) {
    const q = `%${opts.search.trim().toLowerCase()}%`;
    where.push('(lower(o.title) LIKE ? OR lower(c.name) LIKE ?)');
    params.push(q, q);
  }
  const { mask_no_deal } = await getOpportunitySettings(db);
  const rows = await db.all<DealRow>(`${DEAL_SELECT} WHERE ${where.join(' AND ')} ORDER BY s.position, o.position, o.id`, params);
  const deals = rows.map((r) => toDeal(r, mask_no_deal));
  return opts.includeHidden ? deals : deals.filter((d) => !d.hidden);
}

export async function getDeal(db: Db, id: number): Promise<Deal | undefined> {
  const { mask_no_deal } = await getOpportunitySettings(db);
  const r = await db.get<DealRow>(`${DEAL_SELECT} WHERE o.id = ?`, [id]);
  return r ? toDeal(r, mask_no_deal) : undefined;
}

/** Jours sans activité (AC-OPP-14) ; null si la date est illisible. */
export function idleDays(d: Pick<DealRow, 'last_activity_at'>, now: Date = new Date()): number | null {
  const t = new Date(d.last_activity_at).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / 86_400_000));
}

export function isStale(d: Pick<DealRow, 'last_activity_at' | 'status'>, now: Date = new Date()): boolean {
  const n = idleDays(d, now);
  return d.status === 'open' && n != null && n >= STALE_DAYS;
}

// ---------------------------------------------------------------- Calculs (purs)

export interface Totals {
  count: number;
  /** Nombre d'affaires dont le montant est connu (0 € saisi compris). */
  knownCount: number;
  /** Somme des montants connus (HT, centimes). */
  knownCents: number;
  /** Σ montant connu × probabilité de l'étape, arrondi au centime. */
  weightedCents: number;
  /** Nombre d'affaires au montant inconnu (exclues des deux sommes). */
  unknownCount: number;
}

/** Montant pondéré d'une affaire ; null si le montant est inconnu. */
export function weightedOf(d: Pick<Deal, 'known' | 'amount_cents' | 'stage_probability'>): number | null {
  return d.known ? Math.round((d.amount_cents * d.stage_probability) / 100) : null;
}

export function totalsOf(deals: Pick<Deal, 'known' | 'amount_cents' | 'stage_probability'>[]): Totals {
  let knownCount = 0, knownCents = 0, raw = 0;
  for (const d of deals) {
    if (!d.known) continue;
    knownCount += 1;
    knownCents += d.amount_cents;
    raw += d.amount_cents * d.stage_probability;
  }
  return { count: deals.length, knownCount, knownCents, weightedCents: Math.round(raw / 100), unknownCount: deals.length - knownCount };
}

/**
 * Les 7 étapes d'affaire validées (FUNCTIONAL_ARCHITECTURE § 3.2) : 5 ouvertes,
 * puis Gagnée et Perdue. « À qualifier » n'apparaît que si d'anciennes
 * affaires de la 0.13 sont encore à une étape « avant tout contact ».
 *
 * Il s'agit d'un REGROUPEMENT À L'AFFICHAGE : les étapes enregistrées
 * (`pipeline_stages`, `opportunities.stage_id`) ne sont ni modifiées ni
 * supprimées. Déplacer une affaire vers une colonne l'affecte à l'étape
 * existante qui représente ce groupe, comme un déplacement ordinaire.
 */
export type StageGroup = 'a_qualifier' | 'contact' | 'rdv' | 'besoin' | 'offre' | 'negociation' | 'gagnee' | 'perdue';
export const STAGE_GROUPS: { key: StageGroup; label: string }[] = [
  { key: 'a_qualifier', label: 'À qualifier' },
  { key: 'contact', label: 'Contact établi' },
  { key: 'rdv', label: 'RDV planifié' },
  { key: 'besoin', label: 'Besoin qualifié' },
  { key: 'offre', label: 'Offre envoyée' },
  { key: 'negociation', label: 'Négociation' },
  { key: 'gagnee', label: 'Gagnée' },
  { key: 'perdue', label: 'Perdue' },
];
export const groupLabel = (g: StageGroup) => STAGE_GROUPS.find((x) => x.key === g)!.label;

/** Groupe d'une étape existante, d'après son type, sa clé de statut et, à défaut, son nom. */
export function stageGroup(st: { name: string; kind: string; status_key?: string | null }): StageGroup {
  if (st.kind === 'won') return 'gagnee';
  if (st.kind === 'lost') return 'perdue';
  const n = st.name.toLowerCase();
  if (/n[ée]go/.test(n)) return 'negociation';
  switch (st.status_key) {
    case 'nouveau': case 'a_contacter': return 'a_qualifier';
    case 'contacte': case 'a_recontacter': return 'contact';
    case 'rdv': return 'rdv';
    case 'devis_en_cours': return 'besoin';
    case 'devis_envoye': return 'offre';
    case 'client': return 'gagnee';
    case 'perdu': return 'perdue';
  }
  if (/(rdv|rendez|audit)/.test(n)) return 'rdv';
  if (/(devis|offre)/.test(n)) return 'offre';
  if (/(besoin|proposition|qualifi[ée] )/.test(n)) return 'besoin';
  if (/(qualifier|contacter|nouveau)/.test(n)) return 'a_qualifier';
  return 'contact';
}

/** Étape existante qui reçoit une affaire déplacée vers un groupe (nom canonique de la 0.13 en priorité). */
const PREFERRED: Partial<Record<StageGroup, RegExp>> = { rdv: /^rendez-vous/i, offre: /^devis envoy/i, besoin: /^proposition/i, a_qualifier: /^à qualifier/i, contact: /^contact/i };
export function groupTarget(stages: Stage[], g: StageGroup): Stage | undefined {
  const inG = stages.filter((s) => !s.archived_at && stageGroup(s) === g);
  const pref = PREFERRED[g];
  return (pref && inG.find((s) => pref.test(s.name))) ?? inG[0];
}

export interface BoardColumn { group: StageGroup; label: string; stage: Stage; deals: Deal[]; totals: Totals }

/**
 * Colonnes du pipeline : les 5 étapes ouvertes validées, dans l'ordre
 * (Gagnée et Perdue sont des zones de dépôt). « À qualifier » ne s'affiche
 * que si elle contient une affaire.
 */
export function buildBoard(stages: Stage[], deals: Deal[]): BoardColumn[] {
  const out: BoardColumn[] = [];
  for (const { key, label } of STAGE_GROUPS) {
    if (key === 'gagnee' || key === 'perdue') continue;
    const stage = groupTarget(stages, key);
    const ds = deals.filter((d) => d.status === 'open' && stageGroup({ name: d.stage_name, kind: d.stage_kind, status_key: d.stage_status_key }) === key);
    if (!stage && !ds.length) continue;
    if (key === 'a_qualifier' && !ds.length) continue;
    out.push({ group: key, label, stage: stage ?? stages.find((s) => s.id === ds[0].stage_id) ?? ({ id: ds[0].stage_id, name: ds[0].stage_name, kind: 'open', default_probability: ds[0].stage_probability, position: 0, color: '#64748b', status_key: ds[0].stage_status_key, archived_at: null } as Stage), deals: ds, totals: totalsOf(ds) });
  }
  return out;
}

export interface ForecastRow extends Totals {
  /** Mois de signature prévue (AAAA-MM) ; null = sans date. */
  month: string | null;
}

export interface Forecast {
  months: ForecastRow[];
  noDate: ForecastRow;
  total: ForecastRow;
}

/**
 * Prévisions par mois de signature prévue (AC-OPP-05) : brut connu, pondéré
 * par la probabilité de l'étape, nombre sans montant ; les affaires sans date
 * sont comptées à part. Seules les affaires ouvertes et visibles entrent.
 */
export function forecastByMonth(deals: Deal[]): Forecast {
  const open = deals.filter((d) => d.status === 'open' && !d.hidden);
  const byMonth = new Map<string, Deal[]>();
  const noDate: Deal[] = [];
  for (const d of open) {
    const m = d.expected_close_date && /^\d{4}-\d{2}/.test(d.expected_close_date) ? d.expected_close_date.slice(0, 7) : null;
    if (!m) noDate.push(d);
    else byMonth.set(m, [...(byMonth.get(m) ?? []), d]);
  }
  const months = [...byMonth.keys()].sort().map((month) => ({ month, ...totalsOf(byMonth.get(month)!) }));
  return { months, noDate: { month: null, ...totalsOf(noDate) }, total: { month: null, ...totalsOf(open) } };
}

// ---------------------------------------------------------------- Rapport de masquage (AC-OPP-12)

export interface NoDealReport {
  count: number;
  examples: { id: number; title: string; company_name: string; created_at: string; stage_name: string }[];
  active: boolean;
}

/** Rapport en lecture seule : opportunités automatiques « sans affaire réelle » (aucune n'est modifiée). */
export async function noRealDealReport(db: Db): Promise<NoDealReport> {
  const all = await listDeals(db, { includeHidden: true });
  const hit = all.filter((d) => d.noRealDeal);
  const { mask_no_deal } = await getOpportunitySettings(db);
  return {
    count: hit.length,
    examples: hit.slice(0, 5).map((d) => ({ id: d.id, title: d.title, company_name: d.company_name, created_at: d.created_at, stage_name: d.stage_name })),
    active: mask_no_deal,
  };
}

/** Rétablit une opportunité masquée : seul un événement est ajouté au journal (aucune donnée modifiée). */
export async function restoreDeal(db: Db, id: number): Promise<void> {
  const d = await getDeal(db, id);
  assert(d, 'Opportunité introuvable.');
  await logEvent(db, { entity: 'opportunite', id, action: 'retablissement', summary: `Opportunité rétablie dans le pipeline : ${d.title}`, companyId: d.company_id });
}

/**
 * Supprime un prospect du pipeline (après confirmation) : l'opportunité est archivée et,
 * s'il s'agit d'un prospect (pas d'un client) sans autre opportunité en cours, sa fiche
 * est archivée aussi. Rien n'est effacé : historique, devis et documents restent
 * consultables et la fiche peut être désarchivée.
 */
export async function removeDealFromPipeline(db: Db, id: number): Promise<{ companyArchived: boolean }> {
  const d = await getDeal(db, id);
  assert(d, 'Opportunité introuvable.');
  return db.tx(async (t) => {
    await t.run("UPDATE opportunities SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND archived_at IS NULL", [id]);
    await logEvent(t, { entity: 'opportunite', id, action: 'suppression_pipeline', summary: `Supprimée du pipeline : ${d.title} (archivée, historique conservé)`, companyId: d.company_id });
    const c = await t.get<{ name: string; kind: string; archived_at: string | null }>('SELECT name, kind, archived_at FROM companies WHERE id = ?', [d.company_id]);
    const others = (await t.get<{ n: number }>("SELECT COUNT(*) AS n FROM opportunities WHERE company_id = ? AND id <> ? AND status = 'open' AND archived_at IS NULL", [d.company_id, id]))?.n ?? 0;
    if (!c || c.kind === 'client' || c.archived_at || others > 0) return { companyArchived: false };
    await t.run("UPDATE companies SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [d.company_id]);
    await logEvent(t, { entity: 'entreprise', id: d.company_id, action: 'archivage', summary: `${c.name} supprimé du pipeline : fiche archivée (historique et documents conservés)`, companyId: d.company_id });
    return { companyArchived: true };
  });
}

// ---------------------------------------------------------------- Écritures

export interface DealInput {
  company_id: number;
  title: string;
  /** null = montant inconnu (jamais compté comme zéro). */
  amount_cents: number | null;
  stage_id?: number | null;
  contact_id?: number | null;
  expected_close_date?: string | null;
  need?: string | null;
  notes?: string | null;
  source_campaign_id?: number | null;
  candidate_id?: number | null;
}

function checkAmount(v: number | null | undefined) {
  if (v != null && (!Number.isSafeInteger(v) || v < 0)) throw new BusinessError('Montant invalide.');
}
function checkDate(v: string | null | undefined) {
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BusinessError('Date de signature prévue invalide.');
}

/** Première étape d'affaire : « Contact établi » (statut « contacte »), sinon la première étape ouverte hors avant-contact. */
export async function defaultStage(db: Db): Promise<Stage | undefined> {
  const stages = (await listStages(db)).filter((s) => s.kind === 'open');
  return stages.find((s) => s.status_key === 'contacte') ?? stages.find((s) => !PRE_CONTACT_KEYS.includes(s.status_key ?? '')) ?? stages[0];
}

/**
 * Création EXPLICITE d'une opportunité (par vous, depuis une réponse, un RDV ou
 * un devis). Ne remplace jamais une opportunité automatique existante.
 */
export async function createDeal(db: Db, input: DealInput): Promise<number> {
  assert(input.title?.trim(), "L'intitulé de l'opportunité est obligatoire.");
  assert(input.company_id, 'Une entreprise doit être associée.');
  checkAmount(input.amount_cents);
  checkDate(input.expected_close_date);
  return db.tx(async (t) => {
    const company = await t.get<{ id: number; name: string }>('SELECT id, name FROM companies WHERE id = ?', [input.company_id]);
    assert(company, 'Entreprise introuvable.');
    const stage = input.stage_id ? (await listStages(t)).find((s) => s.id === input.stage_id) : await defaultStage(t);
    assert(stage, 'Étape du pipeline introuvable.');
    if (stage.kind !== 'open') throw new BusinessError('Une nouvelle opportunité commence dans une étape en cours.');
    const max = await t.get<{ p: number }>('SELECT COALESCE(MAX(position), 0) AS p FROM opportunities WHERE stage_id = ?', [stage.id]);
    const known = input.amount_cents != null;
    // Contact : celui choisi ; à défaut, l'unique interlocuteur de l'entreprise (jamais un choix arbitraire parmi plusieurs).
    let contactId = input.contact_id ?? null;
    if (contactId == null && !('contact_id' in input)) {
      const cs = await t.all<{ id: number }>('SELECT id FROM contacts WHERE company_id = ? AND archived_at IS NULL LIMIT 2', [input.company_id]);
      if (cs.length === 1) contactId = cs[0].id;
    }
    const r = await t.run(
      `INSERT INTO opportunities (company_id, contact_id, title, stage_id, amount_cents, amount_known, probability, expected_close_date, notes, need,
         source_campaign_id, candidate_id, status, position, is_auto)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, 0)`,
      [
        input.company_id, contactId, input.title.trim(), stage.id, known ? input.amount_cents : 0, known ? 1 : 0, stage.default_probability,
        input.expected_close_date || null, input.notes ?? null, input.need ?? null, input.source_campaign_id ?? null, input.candidate_id ?? null, (max?.p ?? 0) + 1,
      ],
    );
    await logEvent(t, { entity: 'opportunite', id: r.lastInsertId, action: 'creation', summary: `Opportunité créée : ${input.title.trim()} (${stage.name})`, companyId: input.company_id });
    return r.lastInsertId;
  });
}

export type DealPatch = Partial<Pick<DealInput, 'title' | 'amount_cents' | 'contact_id' | 'expected_close_date' | 'need' | 'notes'>>;

/** Modification de la fiche (journalisée ; un montant saisi rend l'opportunité « réelle »). */
export async function updateDeal(db: Db, id: number, patch: DealPatch): Promise<void> {
  const d = await getDeal(db, id);
  assert(d, 'Opportunité introuvable.');
  const sets: string[] = [];
  const params: any[] = [];
  if ('title' in patch) { assert(patch.title?.trim(), "L'intitulé est obligatoire."); sets.push('title = ?'); params.push(patch.title!.trim()); }
  if ('amount_cents' in patch) {
    checkAmount(patch.amount_cents);
    sets.push('amount_cents = ?', 'amount_known = ?');
    params.push(patch.amount_cents ?? 0, patch.amount_cents == null ? 0 : 1);
  }
  if ('expected_close_date' in patch) { checkDate(patch.expected_close_date); sets.push('expected_close_date = ?'); params.push(patch.expected_close_date || null); }
  for (const k of ['contact_id', 'need', 'notes'] as const) if (k in patch) { sets.push(`${k} = ?`); params.push(patch[k] ?? null); }
  if (!sets.length) return;
  await db.tx(async (t) => {
    await t.run(`UPDATE opportunities SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [...params, id]);
    await logEvent(t, { entity: 'opportunite', id, action: 'modification', summary: `Opportunité modifiée : ${patch.title?.trim() || d.title}`, companyId: d.company_id });
  });
}

/**
 * Changement d'étape (glisser-déposer, clavier ou « Déplacer vers… ») vers une
 * étape EN COURS : historisé par `moveOpportunity` (AC-OPP-06). « Gagnée » et
 * « Perdue » passent par `markWon` / `markLost`.
 */
export async function moveDeal(db: Db, id: number, stageId: number): Promise<void> {
  const stage = (await listStages(db)).find((s) => s.id === stageId);
  assert(stage, 'Étape introuvable.');
  if (stage.kind === 'won') throw new BusinessError('« Gagnée » se confirme avec « Marquer gagnée ».');
  if (stage.kind === 'lost') throw new BusinessError('« Perdue » exige un motif : utilisez « Marquer perdue ».');
  await moveOpportunity(db, id, stageId);
}

/** « Perdue » exige un motif (AC-OPP-07). */
export async function markLost(db: Db, id: number, reason: string): Promise<void> {
  const why = reason?.trim();
  if (!why) throw new BusinessError('Indiquez le motif de la perte.');
  await db.tx(async (t) => {
    const d = await getDeal(t, id);
    assert(d, 'Opportunité introuvable.');
    const lost = (await listStages(t)).find((s) => s.kind === 'lost');
    assert(lost, 'Étape « Perdue » introuvable dans le pipeline.');
    await moveOpportunity(t, id, lost.id);
    await setLostReason(t, id, why);
    await logEvent(t, { entity: 'opportunite', id, action: 'perte', summary: `Opportunité perdue : ${d.title} — ${why}`, companyId: d.company_id });
  });
}

export interface WonPrefill {
  projectName: string;
  quotes: { id: number; number: string | null; title: string; status: string; total_ht_cents: number }[];
  /** Devis proposé : accepté d'abord, sinon le plus récent. */
  quoteId: number | null;
  /** Prestations (lignes des devis liés), reprises sans ressaisie. */
  services: { quote_id: number; designation: string }[];
  templates: { id: number; name: string; tasks: number }[];
  templateId: number | null;
  existingProjectId: number | null;
}

/** Pré-remplissage de « Gagnée → Créer le projet » (AC-OPP-08) : nom, client, devis, montant, prestations. */
export async function wonPrefill(db: Db, id: number): Promise<WonPrefill> {
  const d = await getDeal(db, id);
  assert(d, 'Opportunité introuvable.');
  const quotes = await db.all<WonPrefill['quotes'][number]>(
    "SELECT id, number, title, status, total_ht_cents FROM quotes WHERE opportunity_id = ? AND status <> 'annule' ORDER BY (status = 'accepte') DESC, id DESC",
    [id],
  );
  const services = quotes.length
    ? await db.all<{ quote_id: number; designation: string }>(
      `SELECT quote_id, designation FROM quote_lines WHERE kind = 'item' AND trim(designation) <> '' AND quote_id IN (${quotes.map(() => '?').join(',')}) ORDER BY quote_id, position`,
      quotes.map((q) => q.id),
    )
    : [];
  const tpls = await db.all<{ id: number; name: string; service_type: string | null; tasks: number }>(
    'SELECT t.id, t.name, t.service_type, (SELECT COUNT(*) FROM project_template_tasks k WHERE k.template_id = t.id) AS tasks FROM project_templates t ORDER BY t.name COLLATE NOCASE',
  );
  const quoteId = quotes[0]?.id ?? null;
  const text = [d.title, ...services.filter((s) => s.quote_id === quoteId).map((s) => s.designation)].join(' ').toLowerCase();
  const words = (s: string) => s.toLowerCase().split(/[^a-zà-ÿ0-9]+/).filter((w) => w.length > 3);
  const tpl = tpls.find((t) => [...words(t.name), ...words(t.service_type ?? '')].some((w) => text.includes(w)));
  return {
    projectName: d.title,
    quotes,
    quoteId,
    services,
    templates: tpls.map(({ id: tid, name, tasks }) => ({ id: tid, name, tasks })),
    templateId: tpl?.id ?? null,
    existingProjectId: d.project_id,
  };
}

export interface WonOptions {
  createProject: boolean;
  projectName?: string;
  templateId?: number | null;
  quoteId?: number | null;
  /** Montant final HT (centimes) si le montant était inconnu ; null = rester inconnu. */
  finalAmountCents?: number | null;
  startDate?: string | null;
}

/**
 * « Gagnée » (après confirmation, AC-OPP-08 et 09) : étape gagnée (historisée),
 * l'entreprise devient cliente, puis le projet est créé pré-rempli (nom, client,
 * devis, montant, prestations) via `createProject`. Idempotent : une
 * opportunité qui a déjà un projet n'en recrée pas.
 */
export async function markWon(db: Db, id: number, opts: WonOptions): Promise<{ projectId: number | null }> {
  checkAmount(opts.finalAmountCents);
  return db.tx(async (t) => {
    const d = await getDeal(t, id);
    assert(d, 'Opportunité introuvable.');
    if (opts.finalAmountCents != null) {
      await t.run("UPDATE opportunities SET amount_cents = ?, amount_known = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [opts.finalAmountCents, id]);
      await logEvent(t, { entity: 'opportunite', id, action: 'montant', summary: `Montant final saisi : ${(opts.finalAmountCents / 100).toLocaleString('fr-FR')} € HT`, companyId: d.company_id });
    }
    const won = (await listStages(t)).find((s) => s.kind === 'won');
    assert(won, 'Étape « Gagnée » introuvable dans le pipeline.');
    if (d.status !== 'won') await moveOpportunity(t, id, won.id);
    await logEvent(t, { entity: 'opportunite', id, action: 'gain', summary: `Opportunité gagnée : ${d.title}`, companyId: d.company_id });
    await convertToClient(t, d.company_id, `opportunité gagnée : ${d.title}`);
    // Statut de relation : « Client » à la première affaire gagnée (un partenaire reste partenaire).
    await t.run("UPDATE companies SET relationship_status = 'client' WHERE id = ? AND relationship_status IN ('prospect','ancien_client')", [d.company_id]);
    if (!opts.createProject) return { projectId: d.project_id };
    if (d.project_id) return { projectId: d.project_id };
    const quote = opts.quoteId
      ? await t.get<{ id: number; total_ht_cents: number; opportunity_id: number | null }>('SELECT id, total_ht_cents, opportunity_id FROM quotes WHERE id = ?', [opts.quoteId])
      : undefined;
    if (opts.quoteId) assert(quote && quote.opportunity_id === id, "Ce devis n'est pas lié à l'opportunité.");
    const amount = quote ? quote.total_ht_cents : opts.finalAmountCents ?? (d.known ? d.amount_cents : 0);
    const lines = quote
      ? await t.all<{ designation: string }>("SELECT designation FROM quote_lines WHERE quote_id = ? AND kind = 'item' AND trim(designation) <> '' ORDER BY position", [quote.id])
      : [];
    const { createProject } = await import('../projects');
    const projectId = await createProject(t, {
      company_id: d.company_id,
      name: opts.projectName?.trim() || d.title,
      opportunity_id: id,
      quote_id: quote?.id ?? null,
      contract_amount_cents: amount,
      template_id: opts.templateId ?? null,
      start_date: opts.startDate ?? null,
      notes: lines.length ? `Prestations : ${lines.map((l) => l.designation).join(' ; ')}` : null,
    });
    return { projectId };
  });
}

// ---------------------------------------------------------------- Fiche

export interface DealEvent { source: string; source_id: number; kind: string; title: string; detail: string | null; at: string }

/**
 * Historique de l'opportunité (vue `v_interactions`) : éléments liés à
 * l'opportunité, journal de l'opportunité, et échanges de l'entreprise depuis
 * sa création. Lecture seule.
 */
export async function dealTimeline(db: Db, id: number, limit = 100): Promise<DealEvent[]> {
  const d = await getDeal(db, id);
  if (!d) return [];
  return db.all<DealEvent>(
    `SELECT * FROM (
       SELECT source, source_id, kind, title, detail, at FROM v_interactions WHERE opportunity_id = ?
       UNION ALL
       SELECT 'journal', l.id, l.action, l.summary, NULL, l.at FROM audit_log l WHERE l.entity_type = 'opportunite' AND l.entity_id = ?
       UNION ALL
       SELECT source, source_id, kind, title, detail, at FROM v_interactions
        WHERE company_id = ? AND source IN ('email_envoye','email_recu') AND at >= ?
     ) WHERE at IS NOT NULL ORDER BY at DESC LIMIT ?`,
    [id, id, d.company_id, d.created_at.slice(0, 10), limit],
  );
}

export interface DealQuote { id: number; number: string | null; title: string; status: string; total_ht_cents: number; issue_date: string | null; accepted_at: string | null }

export async function dealQuotes(db: Db, id: number): Promise<DealQuote[]> {
  return db.all<DealQuote>('SELECT id, number, title, status, total_ht_cents, issue_date, accepted_at FROM quotes WHERE opportunity_id = ? AND archived_at IS NULL ORDER BY id DESC', [id]);
}
