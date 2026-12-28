/**
 * Sales Studio (lot 4) — configurateur d'offre, instantanés et brouillon de devis.
 *
 * Tous les montants viennent du moteur existant (`lib/money.ts` : computeTotals,
 * depositAmount) : le total affiché dans le configurateur est, au centime,
 * celui que `quotes.ts` calcule sur les mêmes lignes. Le devis est créé par
 * `createQuote` (brouillon) puis rattaché à la session ; la finalisation et
 * l'envoi restent dans Facturation, sur action manuelle.
 *
 * Les prestations récurrentes (abonnements) sont présentées à part, en
 * mensualité : elles ne sont pas des lignes du devis (règle existante : elles
 * deviennent un contrat récurrent, module Contrats) ; le brouillon les
 * mentionne dans ses conditions particulières.
 */
import type { Db } from '@/lib/db';
import { computeTotals, depositAmount, type Totals } from '@/lib/money';
import { applyVatRegime } from '@/domain/docCommon';
import { sha256Hex } from '@/lib/crypto';
import { formatEuro, formatRate } from '@/lib/format';
import { BusinessError, assert } from '../context';
import { logEvent } from '../audit';
import { listServices, type Service } from '../catalog';
import { getAllSettings, getSetting } from '../settings';
import type { DocLine } from '../docCommon';
import { checkQuote, createQuote, getQuote, saveQuoteDraft, type QuoteFull } from '../quotes';
import type { IssueCheck } from '../docCommon';

// ---------- Types ----------

export interface OfferLine {
  /** Prestation du catalogue d'origine (les valeurs sont copiées). */
  service_id: number | null;
  /** Offre validée (Paramètres › Prospection) d'origine. */
  offer_key?: string | null;
  designation: string;
  description: string | null;
  unit: string | null;
  quantity_milli: number;
  unit_price_cents: number;
  vat_rate_bp: number;
  /** Remise en points de base (1 % = 100). */
  discount_bp: number;
  /** Prestation récurrente : présentée en mensualité, hors lignes du devis. */
  recurring: boolean;
}

export interface OfferSettings {
  /** Acompte demandé à la signature, en points de base du total TTC ponctuel. */
  deposit_bp: number;
  payment_terms: string | null;
  /** Durée initiale des prestations récurrentes (mois). */
  months: number;
  /** Remise la plus forte confirmée explicitement (au-delà de la limite). */
  discount_confirmed_bp: number;
}

export const DEFAULT_OFFER_SETTINGS: OfferSettings = { deposit_bp: 3000, payment_terms: null, months: 12, discount_confirmed_bp: 0 };

/** D-7 : remise maximale sans confirmation (10 %). */
export const DEFAULT_DISCOUNT_LIMIT_BP = 1000;

export interface OfferConfig {
  id: number;
  session_id: number;
  label: string;
  lines: OfferLine[];
  settings: OfferSettings;
  chosen: boolean;
  total_ht_cents: number;
  recurring_cents: number;
  created_at: string;
  updated_at: string | null;
}

export interface OfferSummary {
  /** Prestations ponctuelles, calcul du moteur de devis. */
  totals: Totals;
  gross_cents: number;
  discount_cents: number;
  ht_cents: number;
  vat_cents: number;
  ttc_cents: number;
  deposit_bp: number;
  deposit_ttc_cents: number;
  balance_ttc_cents: number;
  recurring: { monthly_ht_cents: number; monthly_ttc_cents: number; months: number; total_ht_cents: number; lines: number };
  /** Ponctuel HT + mensualités HT × durée initiale. */
  commitment_ht_cents: number;
  ponctual_lines: number;
  max_discount_bp: number;
  discount_limit_bp: number;
  /** Remise au-delà de la limite, pas encore confirmée (AC-SS-17). */
  needs_discount_confirmation: boolean;
}

// ---------- Calculs (purs) ----------

function toDocLine(l: OfferLine): DocLine {
  return {
    kind: 'item',
    service_id: l.service_id ?? null,
    designation: l.designation,
    description: l.description,
    unit: l.unit,
    quantity_milli: l.quantity_milli,
    unit_price_cents: l.unit_price_cents,
    discount_type: l.discount_bp > 0 ? 'percent' : 'none',
    discount_value: l.discount_bp > 0 ? l.discount_bp : 0,
    vat_rate_bp: l.vat_rate_bp,
    is_recurring: 0,
  };
}

/** Lignes du devis (prestations ponctuelles uniquement), au format du moteur de devis. */
export function offerDocLines(lines: OfferLine[], vatRegime?: string | null): DocLine[] {
  return applyVatRegime(lines.filter((l) => !l.recurring).map(toDocLine), vatRegime);
}

/**
 * Seule source de calcul de l'offre (configurateur, vue client, devis). Le
 * régime de TVA ACTUEL s'applique : en franchise, toutes les lignes sont à
 * 0 %, même si elles ont été ajoutées avant la configuration du régime.
 */
export function computeOffer(lines: OfferLine[], settings: OfferSettings = DEFAULT_OFFER_SETTINGS, limitBp = DEFAULT_DISCOUNT_LIMIT_BP, vatRegime?: string | null): OfferSummary {
  lines = applyVatRegime(lines, vatRegime);
  const ponctual = offerDocLines(lines);
  const totals = computeTotals(ponctual);
  const gross = totals.lines.reduce((a, r) => a + r.gross_cents, 0);
  const discount = totals.lines.reduce((a, r) => a + r.discount_cents, 0);
  const deposit = depositAmount(totals.total_ttc_cents, 'percent', settings.deposit_bp);
  const recLines = lines.filter((l) => l.recurring).map(toDocLine);
  const rec = computeTotals(recLines);
  const months = Math.max(0, Math.round(settings.months || 0));
  const recTotal = rec.total_ht_cents * months;
  const maxDiscount = lines.reduce((m, l) => Math.max(m, l.discount_bp), 0);
  return {
    totals,
    gross_cents: gross,
    discount_cents: discount,
    ht_cents: totals.total_ht_cents,
    vat_cents: totals.total_vat_cents,
    ttc_cents: totals.total_ttc_cents,
    deposit_bp: settings.deposit_bp,
    deposit_ttc_cents: deposit,
    balance_ttc_cents: totals.total_ttc_cents - deposit,
    recurring: { monthly_ht_cents: rec.total_ht_cents, monthly_ttc_cents: rec.total_ttc_cents, months, total_ht_cents: recTotal, lines: recLines.length },
    commitment_ht_cents: totals.total_ht_cents + recTotal,
    ponctual_lines: ponctual.length,
    max_discount_bp: maxDiscount,
    discount_limit_bp: limitBp,
    needs_discount_confirmation: maxDiscount > limitBp && maxDiscount > settings.discount_confirmed_bp,
  };
}

function validateLine(l: OfferLine, i: number) {
  const n = i + 1;
  if (!String(l.designation ?? '').trim()) throw new BusinessError(`Ligne ${n} : la désignation est obligatoire.`);
  for (const [k, label] of [['quantity_milli', 'quantité'], ['unit_price_cents', 'prix'], ['vat_rate_bp', 'TVA'], ['discount_bp', 'remise']] as const) {
    if (!Number.isSafeInteger(l[k]) || l[k] < 0) throw new BusinessError(`Ligne ${n} : ${label} invalide.`);
  }
  if (l.discount_bp > 10000) throw new BusinessError(`Ligne ${n} : remise supérieure à 100 %.`);
  if (l.vat_rate_bp > 10000) throw new BusinessError(`Ligne ${n} : taux de TVA invalide.`);
}

function validateSettings(s: OfferSettings) {
  if (!Number.isSafeInteger(s.deposit_bp) || s.deposit_bp < 0 || s.deposit_bp > 10000) throw new BusinessError("Pourcentage d'acompte invalide (0 à 100 %).");
  if (!Number.isSafeInteger(s.months) || s.months < 0 || s.months > 120) throw new BusinessError('Durée initiale invalide (0 à 120 mois).');
}

// ---------- Réglages du studio (questionnaire, limite de remise) ----------

export async function discountLimitBp(db: Db): Promise<number> {
  const row = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'sales_studio'");
  try {
    const v = row ? JSON.parse(row.value)?.discount_limit_bp : undefined;
    return Number.isSafeInteger(v) && v >= 0 && v <= 10000 ? v : DEFAULT_DISCOUNT_LIMIT_BP;
  } catch {
    return DEFAULT_DISCOUNT_LIMIT_BP;
  }
}

// ---------- Catalogue proposé (AC-SS-15) ----------

export interface CatalogItem {
  key: string;
  kind: 'prestation' | 'offre';
  service_id: number | null;
  offer_key: string | null;
  name: string;
  description: string | null;
  category: string | null;
  unit: string;
  unit_price_cents: number;
  vat_rate_bp: number;
  recurring: boolean;
}

/**
 * Le configurateur ne propose que des prestations actives du catalogue et des
 * offres VALIDÉES dont le prix de départ est renseigné : rien d'autre.
 */
export async function offerCatalog(db: Db): Promise<CatalogItem[]> {
  const s = await getAllSettings(db);
  const franchise = s.vat.regime === 'franchise';
  const services: Service[] = await listServices(db);
  const out: CatalogItem[] = services.map((x) => ({
    key: `s${x.id}`, kind: 'prestation', service_id: x.id, offer_key: null, name: x.name, description: x.description, category: x.category,
    unit: x.unit, unit_price_cents: x.unit_price_cents, vat_rate_bp: franchise ? 0 : x.vat_rate_bp, recurring: !!x.is_recurring,
  }));
  for (const o of s.commercial.offers ?? []) {
    if (!o.validated || o.price_from_eur == null || !(o.price_from_eur > 0)) continue;
    out.push({
      key: `o${o.key}`, kind: 'offre', service_id: null, offer_key: o.key, name: o.label, description: o.summary ?? null, category: 'Offres validées',
      unit: 'forfait', unit_price_cents: Math.round(o.price_from_eur * 100), vat_rate_bp: franchise ? 0 : s.vat.default_rate_bp, recurring: false,
    });
  }
  return out;
}

export function lineFromCatalog(item: CatalogItem): OfferLine {
  return {
    service_id: item.service_id, offer_key: item.offer_key, designation: item.name, description: item.description, unit: item.unit,
    quantity_milli: 1000, unit_price_cents: item.unit_price_cents, vat_rate_bp: item.vat_rate_bp, discount_bp: 0, recurring: item.recurring,
  };
}

/**
 * Proposition de prestations d'après la découverte (mots-clés des réponses) :
 * une simple suggestion, jamais ajoutée sans clic.
 */
export function suggestFromDiscovery(catalog: CatalogItem[], answersText: string): { item: CatalogItem; reason: string }[] {
  const t = answersText.toLowerCase();
  const rules: { re: RegExp; match: RegExp; reason: string }[] = [
    { re: /site|page d.attente|vitrine|refonte/, match: /site/i, reason: 'site évoqué pendant la découverte' },
    { re: /google|fiche|avis|local/, match: /google|local/i, reason: 'visibilité locale évoquée' },
    { re: /seo|référencement|trouv|visib/, match: /référencement|seo/i, reason: 'référencement évoqué' },
    { re: /maintenance|mise à jour|sauvegarde|hébergement|site ancien/, match: /maintenance/i, reason: 'maintenance ou site existant évoqués' },
    { re: /contenu|texte|article|rédaction/, match: /contenu|article|rédaction/i, reason: 'contenus évoqués' },
  ];
  const out: { item: CatalogItem; reason: string }[] = [];
  for (const r of rules) {
    if (!r.re.test(t)) continue;
    const item = catalog.find((c) => r.match.test(c.name) && !out.some((o) => o.item.key === c.key));
    if (item) out.push({ item, reason: r.reason });
  }
  return out;
}

// ---------- Configurations (sales_offer_configs) ----------

interface ConfigRow {
  id: number;
  session_id: number;
  label: string;
  lines_json: string;
  settings_json: string | null;
  chosen: number;
  total_ht_cents: number;
  recurring_cents: number;
  created_at: string;
  updated_at: string | null;
}

async function vatRegime(db: Db): Promise<string> {
  return (await getSetting(db, 'vat')).regime;
}

function parseConfig(r: ConfigRow, regime: string | null): OfferConfig {
  let lines: OfferLine[] = [];
  let settings: OfferSettings = { ...DEFAULT_OFFER_SETTINGS };
  try { lines = JSON.parse(r.lines_json) ?? []; } catch { lines = []; }
  try { settings = { ...DEFAULT_OFFER_SETTINGS, ...(r.settings_json ? JSON.parse(r.settings_json) : {}) }; } catch { /* valeurs par défaut */ }
  lines = applyVatRegime(lines, regime);
  return { id: r.id, session_id: r.session_id, label: r.label, lines, settings, chosen: r.chosen === 1, total_ht_cents: r.total_ht_cents, recurring_cents: r.recurring_cents, created_at: r.created_at, updated_at: r.updated_at };
}

export async function listOfferConfigs(db: Db, sessionId: number): Promise<OfferConfig[]> {
  const rows = await db.all<ConfigRow>('SELECT * FROM sales_offer_configs WHERE session_id = ? ORDER BY id', [sessionId]);
  const regime = await vatRegime(db);
  return rows.map((r) => parseConfig(r, regime));
}

export async function getOfferConfig(db: Db, id: number): Promise<OfferConfig | undefined> {
  const r = await db.get<ConfigRow>('SELECT * FROM sales_offer_configs WHERE id = ?', [id]);
  return r ? parseConfig(r, await vatRegime(db)) : undefined;
}

/** Configuration retenue : celle marquée « choisie », sinon la seule existante. */
export async function chosenOfferConfig(db: Db, sessionId: number): Promise<OfferConfig | undefined> {
  const all = await listOfferConfigs(db, sessionId);
  return all.find((c) => c.chosen) ?? (all.length === 1 ? all[0] : undefined);
}

async function assertSessionOpen(db: Db, sessionId: number) {
  const s = await db.get<{ status: string }>('SELECT status FROM sales_sessions WHERE id = ?', [sessionId]);
  assert(s, 'Session introuvable.');
  if (s.status === 'terminee' || s.status === 'annulee') throw new BusinessError('Session terminée : elle reste consultable mais n’est plus modifiable.');
}

export async function createOfferConfig(db: Db, sessionId: number, input: { label?: string; lines?: OfferLine[]; settings?: Partial<OfferSettings> } = {}): Promise<number> {
  await assertSessionOpen(db, sessionId);
  const n = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sales_offer_configs WHERE session_id = ?', [sessionId]);
  const lines = applyVatRegime(input.lines ?? [], await vatRegime(db));
  lines.forEach(validateLine);
  const terms = (await getSetting(db, 'payment')).payment_terms_text || null;
  const settings: OfferSettings = { ...DEFAULT_OFFER_SETTINGS, payment_terms: terms, ...input.settings };
  validateSettings(settings);
  const sum = computeOffer(lines, settings);
  const r = await db.run(
    `INSERT INTO sales_offer_configs (session_id, label, lines_json, settings_json, total_ht_cents, recurring_cents, chosen, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
    [sessionId, input.label?.trim() || `Proposition ${(n?.n ?? 0) + 1}`, JSON.stringify(lines), JSON.stringify(settings), sum.ht_cents, sum.recurring.monthly_ht_cents, (n?.n ?? 0) === 0 ? 1 : 0],
  );
  await touchSession(db, sessionId);
  return r.lastInsertId;
}

export async function updateOfferConfig(db: Db, id: number, patch: { label?: string; lines?: OfferLine[]; settings?: Partial<OfferSettings> }): Promise<OfferConfig> {
  const cur = await getOfferConfig(db, id);
  assert(cur, 'Proposition introuvable.');
  await assertSessionOpen(db, cur.session_id);
  const lines = applyVatRegime(patch.lines ?? cur.lines, await vatRegime(db));
  lines.forEach(validateLine);
  const settings: OfferSettings = { ...cur.settings, ...patch.settings };
  validateSettings(settings);
  const label = patch.label !== undefined ? patch.label.trim() || cur.label : cur.label;
  const sum = computeOffer(lines, settings);
  await db.run(
    `UPDATE sales_offer_configs SET label = ?, lines_json = ?, settings_json = ?, total_ht_cents = ?, recurring_cents = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    [label, JSON.stringify(lines), JSON.stringify(settings), sum.ht_cents, sum.recurring.monthly_ht_cents, id],
  );
  await touchSession(db, cur.session_id);
  return (await getOfferConfig(db, id))!;
}

export async function duplicateOfferConfig(db: Db, id: number): Promise<number> {
  const cur = await getOfferConfig(db, id);
  assert(cur, 'Proposition introuvable.');
  return createOfferConfig(db, cur.session_id, { label: `${cur.label} (variante)`, lines: cur.lines, settings: cur.settings });
}

export async function deleteOfferConfig(db: Db, id: number): Promise<void> {
  const cur = await getOfferConfig(db, id);
  assert(cur, 'Proposition introuvable.');
  await assertSessionOpen(db, cur.session_id);
  await db.run('DELETE FROM sales_offer_configs WHERE id = ?', [id]);
  if (cur.chosen) {
    const next = await db.get<{ id: number }>('SELECT id FROM sales_offer_configs WHERE session_id = ? ORDER BY id LIMIT 1', [cur.session_id]);
    if (next) await db.run('UPDATE sales_offer_configs SET chosen = 1 WHERE id = ?', [next.id]);
  }
}

/** Une seule proposition retenue par session. */
export async function chooseOfferConfig(db: Db, id: number): Promise<void> {
  const cur = await getOfferConfig(db, id);
  assert(cur, 'Proposition introuvable.');
  await assertSessionOpen(db, cur.session_id);
  await db.tx(async (t) => {
    await t.run('UPDATE sales_offer_configs SET chosen = 0 WHERE session_id = ?', [cur.session_id]);
    await t.run('UPDATE sales_offer_configs SET chosen = 1 WHERE id = ?', [id]);
  });
  await touchSession(db, cur.session_id);
}

/** Confirme la remise la plus forte de la proposition (au-delà de la limite autorisée). */
export async function confirmDiscount(db: Db, id: number): Promise<void> {
  const cur = await getOfferConfig(db, id);
  assert(cur, 'Proposition introuvable.');
  const max = cur.lines.reduce((m, l) => Math.max(m, l.discount_bp), 0);
  await updateOfferConfig(db, id, { settings: { discount_confirmed_bp: max } });
  const s = await db.get<{ company_id: number | null; opportunity_id: number | null }>('SELECT company_id, opportunity_id FROM sales_sessions WHERE id = ?', [cur.session_id]);
  await logEvent(db, { entity: 'opportunite', id: s?.opportunity_id ?? null, action: 'remise_confirmee', summary: `Sales Studio : remise de ${formatRate(max)} confirmée (« ${cur.label} »)`, companyId: s?.company_id ?? null });
}

async function touchSession(db: Db, sessionId: number) {
  await db.run("UPDATE sales_sessions SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [sessionId]);
}

// ---------- Instantanés de l'offre (AC-SS-24) ----------

export type SnapshotReason = 'vue_client' | 'devis' | 'conclusion';
export const SNAPSHOT_REASONS: Record<SnapshotReason, string> = {
  vue_client: 'Offre montrée au client (vue client)',
  devis: 'Offre reprise dans le brouillon de devis',
  conclusion: 'Offre retenue à la conclusion',
};

export interface OfferSnapshot {
  id: number;
  session_id: number;
  config_id: number | null;
  quote_id: number | null;
  reason: SnapshotReason;
  snapshot_json: string;
  snapshot_sha256: string;
  created_at: string;
}

export interface OfferSnapshotContent {
  type: 'offre_sales_studio';
  session_id: number;
  config_id: number;
  label: string;
  lines: OfferLine[];
  settings: OfferSettings;
  summary: Omit<OfferSummary, 'totals'> & { vat: Totals['vat'] };
}

/**
 * Fige l'offre (JSON + empreinte SHA-256, sur le modèle des versions de devis).
 * Un instantané n'est jamais réécrit (déclencheur SQLite) ; un instantané
 * identique au précédent de la session n'est pas dupliqué.
 */
export async function snapshotOffer(db: Db, configId: number, reason: SnapshotReason, quoteId: number | null = null): Promise<OfferSnapshot> {
  const c = await getOfferConfig(db, configId);
  assert(c, 'Proposition introuvable.');
  const limit = await discountLimitBp(db);
  const { totals, ...rest } = computeOffer(c.lines, c.settings, limit);
  const content: OfferSnapshotContent = { type: 'offre_sales_studio', session_id: c.session_id, config_id: c.id, label: c.label, lines: c.lines, settings: c.settings, summary: { ...rest, vat: totals.vat } };
  const json = JSON.stringify(content);
  const sha = await sha256Hex(json);
  const last = await db.get<OfferSnapshot>('SELECT * FROM sales_offer_snapshots WHERE session_id = ? ORDER BY id DESC LIMIT 1', [c.session_id]);
  if (last && last.snapshot_sha256 === sha && last.reason === reason && (last.quote_id ?? null) === quoteId) return last;
  const r = await db.run('INSERT INTO sales_offer_snapshots (session_id, config_id, quote_id, reason, snapshot_json, snapshot_sha256) VALUES (?, ?, ?, ?, ?, ?)', [c.session_id, c.id, quoteId, reason, json, sha]);
  return (await db.get<OfferSnapshot>('SELECT * FROM sales_offer_snapshots WHERE id = ?', [r.lastInsertId]))!;
}

export async function listOfferSnapshots(db: Db, sessionId: number): Promise<OfferSnapshot[]> {
  return db.all<OfferSnapshot>('SELECT * FROM sales_offer_snapshots WHERE session_id = ? ORDER BY id DESC', [sessionId]);
}

// ---------- Brouillon de devis (AC-SS-19, 20, 21, 23) ----------

/** Ce qui manque pour préparer le devis (vide : prêt). */
export async function quoteDraftMissing(db: Db, sessionId: number): Promise<string[]> {
  const all = await listOfferConfigs(db, sessionId);
  if (!all.length) return ['Aucune proposition : composez l’offre à l’étape « Offre ».'];
  const c = all.find((x) => x.chosen) ?? (all.length === 1 ? all[0] : undefined);
  if (!c) return ['Choisissez la proposition à reprendre dans le devis (étape « Offre »).'];
  const out: string[] = [];
  const sum = computeOffer(c.lines, c.settings, await discountLimitBp(db));
  if (sum.ponctual_lines === 0) out.push(`« ${c.label} » ne contient aucune prestation ponctuelle : ajoutez au moins une ligne d’offre.`);
  if (sum.needs_discount_confirmation) out.push(`Remise de ${formatRate(sum.max_discount_bp)} au-delà de votre limite de ${formatRate(sum.discount_limit_bp)} : confirmez-la à l’étape « Offre ».`);
  return out;
}

function recurringConditions(c: OfferConfig, sum: OfferSummary, franchise: boolean): string | null {
  const rec = c.lines.filter((l) => l.recurring);
  if (!rec.length) return null;
  const tax = franchise ? 'HT (TVA non applicable)' : 'HT';
  const items = rec.map((l) => `${l.designation} : ${formatEuro(computeTotals([toDocLine(l)]).total_ht_cents)} ${tax} par mois`).join(' ; ');
  return `Prestations récurrentes proposées, hors présent devis (abonnement distinct) : ${items}${sum.recurring.months ? `, durée initiale ${sum.recurring.months} mois` : ''}.`;
}

/**
 * Crée (ou met à jour, tant qu'il est en brouillon) le devis de la session à
 * partir de la proposition retenue, sans aucune ressaisie : client, contact,
 * opportunité, objet, lignes, quantités, prix, remises, acompte et modalités.
 */
export async function prepareQuoteDraft(db: Db, sessionId: number): Promise<{ quoteId: number; created: boolean }> {
  await assertSessionOpen(db, sessionId);
  const missing = await quoteDraftMissing(db, sessionId);
  if (missing.length) throw new BusinessError('Le devis ne peut pas encore être préparé.', missing);
  const session = await db.get<{ id: number; company_id: number | null; opportunity_id: number | null; quote_id: number | null; title: string }>('SELECT * FROM sales_sessions WHERE id = ?', [sessionId]);
  assert(session?.company_id, 'Aucune entreprise n’est liée à cette session.');
  const c = (await chosenOfferConfig(db, sessionId))!;
  const s = await getAllSettings(db);
  const sum = computeOffer(c.lines, c.settings, await discountLimitBp(db));
  const opp = session.opportunity_id ? await db.get<{ title: string; contact_id: number | null }>('SELECT title, contact_id FROM opportunities WHERE id = ?', [session.opportunity_id]) : undefined;
  const rec = recurringConditions(c, sum, s.vat.regime === 'franchise');
  const conditions = [s.quotes.default_conditions?.trim() || null, rec].filter(Boolean).join('\n\n') || null;
  const header = {
    company_id: session.company_id,
    contact_id: opp?.contact_id ?? null,
    opportunity_id: session.opportunity_id,
    title: opp?.title ?? c.label,
    deposit_type: (c.settings.deposit_bp > 0 ? 'percent' : 'none') as 'percent' | 'none',
    deposit_value: c.settings.deposit_bp > 0 ? c.settings.deposit_bp : 0,
    payment_terms: c.settings.payment_terms?.trim() || s.payment.payment_terms_text,
    special_conditions: conditions,
  };
  const lines = offerDocLines(c.lines, s.vat.regime);
  let quoteId: number;
  let created = false;
  const existing = session.quote_id ? await db.get<{ id: number; status: string }>('SELECT id, status FROM quotes WHERE id = ?', [session.quote_id]) : undefined;
  if (existing && existing.status === 'brouillon') {
    await saveQuoteDraft(db, existing.id, header, lines);
    quoteId = existing.id;
  } else {
    quoteId = await createQuote(db, { ...header, lines });
    created = true;
  }
  await db.run("UPDATE quotes SET sales_session_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'brouillon'", [sessionId, quoteId]);
  await db.run("UPDATE sales_sessions SET quote_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [quoteId, sessionId]);
  await snapshotOffer(db, c.id, 'devis', quoteId);
  await logEvent(db, { entity: 'opportunite', id: session.opportunity_id, action: 'devis_sales_studio', summary: `Sales Studio : brouillon de devis ${created ? 'préparé' : 'mis à jour'} depuis « ${c.label} »`, companyId: session.company_id });
  return { quoteId, created };
}

export interface SessionQuote {
  quote: QuoteFull;
  check: IssueCheck | null;
}

/** Devis de la session et contrôles `checkBeforeIssue` (brouillon uniquement). */
export async function sessionQuote(db: Db, sessionId: number): Promise<SessionQuote | null> {
  const s = await db.get<{ quote_id: number | null }>('SELECT quote_id FROM sales_sessions WHERE id = ?', [sessionId]);
  if (!s?.quote_id) return null;
  const quote = await getQuote(db, s.quote_id);
  if (!quote) return null;
  const check = quote.status === 'brouillon' ? await checkQuote(db, quote.id) : null;
  return { quote, check };
}

// ---------- Abonnement après acceptation (recette P1.7) ----------

export interface SubscriptionProposal { designation: string; monthly_ht_cents: number; months: number; vat_rate_bp: number; service_id: number | null }

/**
 * Prestations récurrentes de l'offre Sales Studio reprise dans un devis
 * ACCEPTÉ, pas encore transformées en contrat. Simple proposition : aucun
 * contrat, aucune facture, aucun prélèvement sans clic.
 */
export async function subscriptionProposal(db: Db, quoteId: number): Promise<SubscriptionProposal[]> {
  const q = await db.get<{ status: string }>('SELECT status FROM quotes WHERE id = ?', [quoteId]);
  if (!q || q.status !== 'accepte') return [];
  if (await db.get('SELECT 1 FROM contracts WHERE quote_id = ? AND archived_at IS NULL', [quoteId])) return [];
  const snap = await db.get<{ snapshot_json: string }>("SELECT snapshot_json FROM sales_offer_snapshots WHERE quote_id = ? ORDER BY id DESC LIMIT 1", [quoteId]);
  if (!snap) return [];
  let content: OfferSnapshotContent;
  try { content = JSON.parse(snap.snapshot_json); } catch { return []; }
  const regime = (await getSetting(db, 'vat')).regime;
  return applyVatRegime(content.lines ?? [], regime).filter((l) => l.recurring).map((l) => ({
    designation: l.designation,
    monthly_ht_cents: computeTotals([toDocLine(l)]).total_ht_cents,
    months: Math.max(0, Math.round(content.settings?.months ?? 0)),
    vat_rate_bp: l.vat_rate_bp,
    service_id: l.service_id ?? null,
  }));
}

/** Crée, sur validation explicite, le(s) contrat(s) d'abonnement proposé(s). Facturation automatique désactivée. */
export async function createSubscriptionFromQuote(db: Db, quoteId: number, startDate: string): Promise<number[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new BusinessError('Date de début invalide (AAAA-MM-JJ).');
  const props = await subscriptionProposal(db, quoteId);
  if (!props.length) throw new BusinessError('Aucun abonnement à créer pour ce devis (déjà créé ou aucune prestation récurrente).');
  const q = (await db.get<{ company_id: number; number: string | null }>('SELECT company_id, number FROM quotes WHERE id = ?', [quoteId]))!;
  const project = await db.get<{ id: number }>('SELECT id FROM projects WHERE quote_id = ? ORDER BY id LIMIT 1', [quoteId]);
  const { createContract } = await import('@/domain/contracts');
  const { addMonths, addDays } = await import('@/lib/format');
  const ids: number[] = [];
  for (const p of props) {
    ids.push(await createContract(db, {
      company_id: q.company_id, service_id: p.service_id, title: p.designation, amount_cents: p.monthly_ht_cents, vat_rate_bp: p.vat_rate_bp,
      periodicity: 'mensuel', start_date: startDate, end_date: p.months ? addDays(addMonths(startDate, p.months), -1) : null,
      auto_issue: 0, quote_id: quoteId, project_id: project?.id ?? null,
      notes: `Abonnement prévu au devis ${q.number ?? ''} (offre Sales Studio)${p.months ? `, durée initiale ${p.months} mois` : ''}. Facturation automatique désactivée.`,
    }));
  }
  return ids;
}
