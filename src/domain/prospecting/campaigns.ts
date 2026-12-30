/**
 * Campagnes commerciales (phase 2) : indépendantes les unes des autres,
 * chacune avec sa famille (clients directs ou partenaires), ses segments, son
 * objectif, sa zone, son volume quotidien, son offre et son modèle de message.
 *
 * - Le plafond global d'envoi (Réglages → Envois) est commun à toutes les campagnes ;
 *   chaque campagne a en plus son propre volume quotidien de nouveaux contacts.
 * - Les relances dues passent avant les nouveaux contacts (sendGuard.ts).
 * - Une campagne créée est « brouillon » : aucun premier email ne part tant
 *   qu'elle n'est pas activée, ET tant que les envois restent suspendus.
 * - La recherche de prospects n'envoie rien : elle remplit la file « à valider ».
 */
import type { Db } from '@/lib/db';
import { today } from '@/lib/format';
import { BusinessError, assert, type Ctx } from '../context';
import { logEvent } from '../audit';
import { getSetting, type ProspectingSettings } from '../settings';
import { addCandidate, mapSireneResult, runDiscovery, type DiscoveryStats, type SearchCursor, type SkipReason } from './sirene';
import { ALL_DEPARTMENTS } from './naf';
import type { Zone } from './targeting';
import { FAMILY_LABELS, OTHER_SEGMENT, SEGMENTS, classifySegment, customSegmentDef, customSegmentError, segmentDef, specMatchesCompany, zoneDepartments, zoneLabel, type CampaignZone, type CommercialSegment, type CustomSegment, type Family, type SegmentSpec } from './segments';
import { getCandidate, messageContext, type Candidate } from './candidates';
import { scoreV2Of, TIER_LABELS, type V2Result } from './scoringV2';
import { buildSegmentEmail, buildSegmentFollowUp, buildPartnerLinkedIn } from './segmentMessages';
import { checkMessage } from './messageGuard';
import { abVariantFor, guardFactsFor } from './candidates';
import type { DraftText } from './messages';

export type CampaignStatus = 'brouillon' | 'active' | 'suspendue' | 'archivee';

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  brouillon: 'Brouillon',
  active: 'Active',
  suspendue: 'Suspendue',
  archivee: 'Archivée',
};

export interface Campaign {
  id: number;
  name: string;
  family: Family;
  segments: string[];
  objective: string | null;
  zone: CampaignZone;
  daily_new_cap: number;
  offer_key: string | null;
  template_key: string | null;
  /** Activité « Autre » choisie librement (segment autre_activite), ou null. */
  custom_segment?: CustomSegment | null;
  status: CampaignStatus;
  /** Pilote : chaque prospect et chaque premier email sont validés à la main (1 par défaut). */
  manual_review?: number;
  cursor: string;
  created_at: string;
  updated_at: string;
}

export interface CampaignInput {
  name: string;
  family: Family;
  segments: string[];
  objective?: string | null;
  zone: CampaignZone;
  daily_new_cap: number;
  offer_key?: string | null;
  template_key?: string | null;
  custom_segment?: CustomSegment | null;
}

/** Modèles de message disponibles (un seul par famille pour l'instant, extensible). */
export const TEMPLATE_CHOICES: { key: string; family: Family; label: string }[] = [
  { key: 'direct-standard', family: 'direct', label: 'Clients directs : contexte vérifié + variante A (question simple) ou B (proposition + court échange)' },
  { key: 'partenaire-standard', family: 'partenaire', label: 'Partenaires : contexte vérifié + variante A (question simple) ou B (renfort en marque blanche + court échange)' },
];

function rowToCampaign(r: any): Campaign {
  const parse = <T>(v: string, d: T): T => { try { return JSON.parse(v) ?? d; } catch { return d; } };
  return { ...r, segments: parse<string[]>(r.segments, []), zone: parse<CampaignZone>(r.zone, { mode: 'france' }), custom_segment: r.custom_segment ? parse<CustomSegment | null>(r.custom_segment, null) : null };
}

export function validateCampaign(p: CampaignInput): CampaignInput {
  const name = p.name.trim();
  if (!name) throw new BusinessError('Donnez un nom à la campagne.');
  if (p.family !== 'direct' && p.family !== 'partenaire') throw new BusinessError('Famille de campagne inconnue.');
  const segments = [...new Set(p.segments)].filter((k) => k === OTHER_SEGMENT || segmentDef(k)?.family === p.family);
  let custom: CustomSegment | null = null;
  if (segments.includes(OTHER_SEGMENT)) {
    const err = customSegmentError(p.custom_segment);
    if (err) throw new BusinessError(err);
    const cs = p.custom_segment!;
    custom = { label: cs.label.trim(), sector: cs.codes?.length ? null : cs.sector ?? null, codes: cs.codes ?? [], keyword: cs.keyword?.trim() || null };
  }
  if (!segments.length) throw new BusinessError(`Choisissez au moins un segment « ${FAMILY_LABELS[p.family]} ».`);
  const cap = Math.round(Number(p.daily_new_cap));
  if (!Number.isFinite(cap) || cap < 1 || cap > 50) throw new BusinessError('Volume quotidien : entre 1 et 50 nouveaux contacts.');
  const z = p.zone ?? { mode: 'france' };
  if (p.family === 'partenaire' && z.mode !== 'france') throw new BusinessError('Les campagnes de partenariat couvrent la France entière.');
  if (z.mode === 'departements' && !(z.departments ?? []).length) throw new BusinessError('Choisissez au moins un département.');
  if (z.mode === 'region' && !zoneDepartments(z).length) throw new BusinessError('Choisissez une région.');
  if (z.mode === 'rayon' && !(z.postal_codes ?? []).length) throw new BusinessError('Zone en rayon : choisissez une ville et calculez la zone.');
  return { ...p, name, segments, daily_new_cap: cap, zone: z, objective: p.objective?.trim() || null, offer_key: p.offer_key || null, template_key: p.template_key || (p.family === 'direct' ? 'direct-standard' : 'partenaire-standard'), custom_segment: custom };
}

export async function listCampaigns(db: Db): Promise<Campaign[]> {
  return (await db.all<any>("SELECT * FROM campaigns WHERE status <> 'archivee' ORDER BY id DESC")).map(rowToCampaign);
}

export async function getCampaign(db: Db, id: number): Promise<Campaign | undefined> {
  const r = await db.get<any>('SELECT * FROM campaigns WHERE id = ?', [id]);
  return r ? rowToCampaign(r) : undefined;
}

export async function createCampaign(db: Db, input: CampaignInput): Promise<number> {
  const p = validateCampaign(input);
  const r = await db.run(
    `INSERT INTO campaigns (name, family, segments, objective, zone, daily_new_cap, offer_key, template_key, custom_segment, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'brouillon')`,
    [p.name, p.family, JSON.stringify(p.segments), p.objective ?? null, JSON.stringify(p.zone), p.daily_new_cap, p.offer_key ?? null, p.template_key ?? null, p.custom_segment ? JSON.stringify(p.custom_segment) : null],
  );
  await logEvent(db, { entity: 'prospection', id: r.lastInsertId, action: 'campagne_creee', summary: `Campagne créée : ${p.name} (${FAMILY_LABELS[p.family]})` });
  return r.lastInsertId;
}

export async function updateCampaign(db: Db, id: number, input: CampaignInput): Promise<void> {
  const cur = await getCampaign(db, id);
  assert(cur, 'Campagne introuvable.');
  const p = validateCampaign(input);
  if (p.family !== cur.family && (await db.get('SELECT 1 FROM prospect_candidates WHERE campaign_id = ?', [id]))) {
    throw new BusinessError('La famille ne peut plus changer : des prospects sont déjà rattachés à cette campagne.');
  }
  await db.run(
    "UPDATE campaigns SET name = ?, family = ?, segments = ?, objective = ?, zone = ?, daily_new_cap = ?, offer_key = ?, template_key = ?, custom_segment = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
    [p.name, p.family, JSON.stringify(p.segments), p.objective ?? null, JSON.stringify(p.zone), p.daily_new_cap, p.offer_key ?? null, p.template_key ?? null, p.custom_segment ? JSON.stringify(p.custom_segment) : null, id],
  );
}

/** Active, suspend ou archive une campagne (journalisé). Archiver ne supprime rien. */
export async function setCampaignStatus(db: Db, id: number, status: CampaignStatus): Promise<void> {
  const cur = await getCampaign(db, id);
  assert(cur, 'Campagne introuvable.');
  await db.run("UPDATE campaigns SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [status, id]);
  await logEvent(db, { entity: 'prospection', id, action: 'campagne_statut', summary: `Campagne « ${cur.name} » : ${CAMPAIGN_STATUS_LABELS[cur.status]} → ${CAMPAIGN_STATUS_LABELS[status]}` });
}

// ---------- Recherche de prospects ----------

/**
 * Entreprises analysées par jour pour une campagne. Les recettes de décembre 2026 ont
 * mesuré qu'environ 2 % des entreprises analysées deviennent des prospects éligibles
 * (site officiel avec un défaut constaté ET une coordonnée publiée par l'artisan) :
 * il faut donc en analyser bien plus que le volume quotidien de contacts visé.
 * L'analyse est gratuite (annuaire officiel, OpenStreetMap, site de l'entreprise) ;
 * elle n'envoie rien.
 */
export const ANALYSES_PER_CONTACT = 20;
export const MAX_DAILY_ANALYSES_PER_CAMPAIGN = 200;

export function campaignDailyAnalyses(dailyNewCap: number): number {
  return Math.max(2, Math.min(Math.round(dailyNewCap) * ANALYSES_PER_CONTACT, MAX_DAILY_ANALYSES_PER_CAMPAIGN));
}

/** Zones interrogées pour la campagne. */
export function campaignZones(z: CampaignZone): Zone[] {
  if (z.mode === 'rayon' && z.postal_codes?.length) {
    const out: Zone[] = [];
    for (let i = 0; i < z.postal_codes.length; i += 60) out.push({ label: zoneLabel(z), codesPostaux: z.postal_codes.slice(i, i + 60) });
    return out;
  }
  const depts = zoneDepartments(z);
  return (depts.length ? depts : ALL_DEPARTMENTS).map((d) => ({ label: `département ${d}`, departement: d }));
}

/** Spécifications interrogées (une par segment et variante), avec leur segment. */
export function campaignSpecs(c: Pick<Campaign, 'segments' | 'family'> & { custom_segment?: CustomSegment | null }): (SegmentSpec & { segment: string })[] {
  return c.segments.flatMap((k) => (campaignSegment(c, k)?.specs ?? []).map((sp) => ({ ...sp, segment: k })));
}

/** Segment de la campagne (y compris l'activité « Autre » choisie librement). */
export function campaignSegment(c: Pick<Campaign, 'family'> & { custom_segment?: CustomSegment | null }, key: string): CommercialSegment | undefined {
  if (key === OTHER_SEGMENT) return c.custom_segment && !customSegmentError(c.custom_segment) ? customSegmentDef(c.custom_segment, c.family) : undefined;
  return segmentDef(key);
}

export interface CampaignCursor extends SearchCursor {
  stats?: { at: string; seen: number; added: number; skipped: Record<string, number> };
}

/**
 * Cherche de nouveaux prospects pour la campagne (annuaire officiel, gratuit).
 * Rien n'est envoyé : les entreprises trouvées attendent l'analyse puis votre validation.
 */
export async function discoverForCampaign(ctx: Ctx, campaignId: number, target: number, opts: { maxRequests?: number; onProgress?: (m: string) => void; shouldStop?: () => boolean } = {}): Promise<DiscoveryStats> {
  const camp = await getCampaign(ctx.db, campaignId);
  assert(camp, 'Campagne introuvable.');
  if (camp.status === 'archivee') throw new BusinessError('Campagne archivée.');
  const base = await getSetting(ctx.db, 'prospecting');
  // Réglages de la campagne (vos réglages généraux ne sont pas modifiés).
  const s: ProspectingSettings = {
    ...base,
    sectors: [],
    departments: zoneDepartments(camp.zone),
    zone_mode: camp.zone.mode === 'rayon' ? 'rayon' : 'standard',
    zone_postal_codes: camp.zone.mode === 'rayon' ? camp.zone.postal_codes ?? [] : [],
    headcount_ranges: [],
  };
  let cursor: CampaignCursor = { d: 0, s: 0, t: 0, page: 1 };
  try { cursor = { ...cursor, ...JSON.parse(camp.cursor || '{}') }; } catch { /* curseur illisible : on repart du début */ }
  const specs = campaignSpecs(camp);
  const day = today();
  const stats = await runDiscovery(ctx, {
    zones: campaignZones(camp.zone),
    specs,
    tranches: [''],
    cursor,
    key: JSON.stringify([camp.segments, camp.zone]),
    s,
    handle: async (r, spec): Promise<number | SkipReason> => {
      const mapped = mapSireneResult(r, s, day, { allowCompetitors: camp.family === 'partenaire', ignoreMinAge: true });
      if (typeof mapped === 'string') return mapped;
      const sp = spec as SegmentSpec & { segment: string };
      const seg = campaignSegment(camp, sp.segment);
      if (!seg || !specMatchesCompany(sp, seg, mapped, day)) {
        // Période de création ciblée (entreprises récentes) ou nom qui ne confirme pas le segment.
        return sp.createdWithinMonths && seg && specMatchesCompany({ ...sp, createdWithinMonths: undefined }, seg, mapped, day) ? 'hors_periode' : 'hors_secteur';
      }
      // Segment retenu : le premier de la campagne auquel l'entreprise correspond.
      const finalSeg = classifySegment(mapped, camp.segments, day, campaignSegment(camp, OTHER_SEGMENT)) ?? seg;
      return addCandidate(ctx, mapped, `Campagne : ${camp.name}`, s, null, { id: camp.id, family: camp.family, segment: finalSeg.key });
    },
  }, target, opts);
  cursor.stats = { at: new Date().toISOString(), seen: stats.seen, added: stats.added, skipped: stats.skipped as Record<string, number> };
  await ctx.db.run("UPDATE campaigns SET cursor = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [JSON.stringify(cursor), campaignId]);
  return stats;
}

// ---------- Prospects retenus et écartés ----------

export interface CampaignProspect {
  id: number;
  name: string;
  city: string | null;
  segment: string | null;
  status: string;
  score_v2: number | null;
  tier: string | null;
  tier_label: string;
  blockers: string[];
  /** Justification courte : pourquoi retenu ou écarté. */
  reason: string;
  retained: boolean;
  /** Validation humaine du prospect (pilote). */
  reviewed_at: string | null;
}

/** Prospects de la campagne, séparés en retenus et écartés, avec leur justification. */
export async function campaignProspects(db: Db, campaignId: number): Promise<{ retained: CampaignProspect[]; excluded: CampaignProspect[]; pending: number }> {
  const rows = await db.all<Candidate>('SELECT * FROM prospect_candidates WHERE campaign_id = ? ORDER BY IFNULL(score_v2, -1) DESC, id', [campaignId]);
  const retained: CampaignProspect[] = [];
  const excluded: CampaignProspect[] = [];
  let pending = 0;
  for (const c of rows) {
    if (c.status === 'nouveau') { pending++; continue; }
    const v2 = scoreV2Of(c);
    const blockers = v2?.blockers ?? [];
    const tier = c.score_v2_tier ?? null;
    let reason: string;
    let ok: boolean;
    if (c.status === 'oppose') { ok = false; reason = 'Opposition enregistrée.'; }
    else if (c.status === 'ecarte') { ok = false; reason = `Écarté par vous${c.reject_reason ? ` : ${c.reject_reason}` : ''}.`; }
    else if (!v2) { ok = false; reason = 'Score V2 non calculé (à réanalyser).'; }
    else if (blockers.some((b) => /opposition|déjà contacté/i.test(b))) { ok = false; reason = `${blockers.find((b) => /opposition|déjà contacté/i.test(b))} (score ${v2.total}/100).`; }
    else if (tier === 'non_retenu') { ok = false; reason = `Score ${v2.total}/100 sous le seuil : ${topReasons(v2)}.`; }
    else { ok = true; reason = `${TIER_LABELS[v2.tier]} (${v2.total}/100) : ${topReasons(v2)}.`; }
    const row: CampaignProspect = {
      id: c.id, name: c.enseigne && c.enseigne.length >= 3 ? c.enseigne : c.name, city: c.city, segment: c.segment ?? null, status: c.status,
      score_v2: c.score_v2 ?? null, tier, tier_label: tier ? TIER_LABELS[tier as keyof typeof TIER_LABELS] : '—', blockers, reason, retained: ok, reviewed_at: (c as { reviewed_at?: string | null }).reviewed_at ?? null,
    };
    (ok ? retained : excluded).push(row);
  }
  return { retained, excluded, pending };
}

/** Les 3 lignes qui rapportent le plus de points (faits d'abord). */
export function topReasons(v2: V2Result, n = 3): string {
  const items = v2.parts.flatMap((p) => p.items.filter((i) => i.points > 0)).sort((a, b) => (b.kind === 'fait' ? 1 : 0) - (a.kind === 'fait' ? 1 : 0) || b.points - a.points);
  return items.slice(0, n).map((i) => `${i.label} (${i.kind === 'fait' ? 'fait' : 'indice'})`).join(' ; ') || 'aucun fait ni indice positif';
}

// ---------- Aperçu des messages (sans enregistrement) ----------

export interface MessagePreview {
  /** Variante attribuée (ou qui serait attribuée) à ce prospect. */
  variant: 'A' | 'B';
  email: DraftText;
  /** L'autre variante, pour comparaison (non envoyée). */
  other: DraftText;
  otherErrors: string[];
  followUps: DraftText[];
  linkedin?: DraftText;
  errors: { step: number; errors: string[] }[];
}

/** Aperçu du premier email et des deux relances, vérifiés par le validateur. Rien n'est enregistré ni envoyé. */
export async function previewCampaignMessages(db: Db, candidateId: number): Promise<MessagePreview> {
  const c = await getCandidate(db, candidateId);
  assert(c, 'Prospect introuvable.');
  if (!c.campaign_id) throw new BusinessError("Ce prospect n'appartient à aucune campagne.");
  const camp = await getCampaign(db, c.campaign_id);
  const m = await messageContext(db, c);
  const variant = await abVariantFor(db, c.campaign_id, c.id);
  const email = buildSegmentEmail(m, today(), { offerKey: camp?.offer_key, variant });
  const other = buildSegmentEmail(m, today(), { offerKey: camp?.offer_key, variant: variant === 'A' ? 'B' : 'A' });
  const followUps = [buildSegmentFollowUp(m, 1, email.subject ?? ''), buildSegmentFollowUp(m, 2, email.subject ?? '')];
  const errors = [email, ...followUps].map((t) => ({ step: t.step, errors: checkMessage(t, guardFactsFor(m, c, 'email', t.step)).errors }));
  const otherErrors = checkMessage(other, guardFactsFor(m, c, 'email', 0)).errors;
  return { variant, email, other, otherErrors, followUps, linkedin: c.family === 'partenaire' ? buildPartnerLinkedIn(m) : undefined, errors };
}

/** Statistiques d'une campagne (pour la liste). */
export async function campaignStats(db: Db, campaignId: number): Promise<{ prospects: number; retained: number; sent: number; replies: number; meetings: number; sentToday: number }> {
  const r = await db.get<any>(
    `SELECT COUNT(*) AS prospects, SUM(CASE WHEN status IN ('qualifie','ajoute_crm') THEN 1 ELSE 0 END) AS retained FROM prospect_candidates WHERE campaign_id = ?`,
    [campaignId],
  );
  const d = await db.get<any>(
    `SELECT SUM(CASE WHEN step = 0 AND status = 'envoye' THEN 1 ELSE 0 END) AS sent, SUM(CASE WHEN replied_at IS NOT NULL THEN 1 ELSE 0 END) AS replies,
            SUM(CASE WHEN meeting_at IS NOT NULL THEN 1 ELSE 0 END) AS meetings,
            SUM(CASE WHEN step = 0 AND status = 'envoye' AND sent_at >= ? THEN 1 ELSE 0 END) AS sent_today
     FROM outreach_drafts WHERE campaign_id = ? AND channel = 'email'`,
    [new Date(new Date().setHours(0, 0, 0, 0)).toISOString(), campaignId],
  );
  return { prospects: r?.prospects ?? 0, retained: r?.retained ?? 0, sent: d?.sent ?? 0, replies: d?.replies ?? 0, meetings: d?.meetings ?? 0, sentToday: d?.sent_today ?? 0 };
}

export { SEGMENTS, FAMILY_LABELS };

// ---------- Exécution manuelle d'une campagne (rien n'est envoyé) ----------

export interface CampaignRunResult {
  discovery: DiscoveryStats | null;
  analysed: number;
  drafted: number;
  errors: string[];
}

/**
 * Recherche, analyse et préparation des messages d'une campagne, à votre demande.
 * Les messages préparés attendent votre validation (onglet Messages) : rien ne part.
 */
export async function runCampaign(ctx: Ctx, campaignId: number, opts: { discover?: boolean; onProgress?: (m: string) => void; shouldStop?: () => boolean } = {}): Promise<CampaignRunResult> {
  const { analyseCandidate, generateDrafts } = await import('./candidates');
  const camp = await getCampaign(ctx.db, campaignId);
  assert(camp, 'Campagne introuvable.');
  const out: CampaignRunResult = { discovery: null, analysed: 0, drafted: 0, errors: [] };
  const want = campaignDailyAnalyses(camp.daily_new_cap);
  if (opts.discover !== false) {
    const backlog = (await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prospect_candidates WHERE campaign_id = ? AND status = 'nouveau'", [campaignId]))?.n ?? 0;
    if (backlog < want) out.discovery = await discoverForCampaign(ctx, campaignId, want - backlog, { onProgress: opts.onProgress, shouldStop: opts.shouldStop });
  }
  const todo = await ctx.db.all<{ id: number; name: string }>("SELECT id, name FROM prospect_candidates WHERE campaign_id = ? AND status = 'nouveau' ORDER BY id LIMIT ?", [campaignId, want]);
  for (const c of todo) {
    if (opts.shouldStop?.()) break;
    opts.onProgress?.(`Analyse : ${c.name}`);
    try {
      await analyseCandidate(ctx, c.id, { pagespeed: camp.family === 'direct', onProgress: opts.onProgress });
      out.analysed++;
    } catch (e) {
      out.errors.push(`${c.name} : ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
    }
  }
  const ready = await ctx.db.all<{ id: number }>(
    "SELECT id FROM prospect_candidates c WHERE campaign_id = ? AND status = 'qualifie' AND NOT EXISTS (SELECT 1 FROM outreach_drafts d WHERE d.candidate_id = c.id) ORDER BY score_v2 DESC LIMIT ?",
    [campaignId, camp.daily_new_cap],
  );
  for (const r of ready) {
    try {
      if ((await generateDrafts(ctx.db, r.id)) > 0) out.drafted++;
    } catch (e) {
      out.errors.push(`Messages : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  await logEvent(ctx.db, { entity: 'prospection', id: campaignId, action: 'campagne_recherche', summary: `Campagne « ${camp.name} » : ${out.discovery?.added ?? 0} trouvé(s), ${out.analysed} analysé(s), ${out.drafted} message(s) préparé(s) — rien n'est envoyé` });
  return out;
}

// ---------- Réanalyse sélective ----------

export interface ReanalysisFilter {
  /** Analysés avant la phase 1 (état du site inconnu). */
  legacyOnly?: boolean;
  /** Sans score V2. */
  withoutV2?: boolean;
  campaignId?: number | null;
  segment?: string | null;
  limit?: number;
}

/** Prospects à réanalyser (jamais les prospects en opposition, écartés ou déjà dans le CRM). */
export async function reanalysisCandidates(db: Db, f: ReanalysisFilter = {}): Promise<{ id: number; name: string; analysed_at: string | null }[]> {
  const where = ["status IN ('analyse','qualifie')"];
  const params: (string | number)[] = [];
  if (f.legacyOnly) where.push('site_state IS NULL');
  if (f.withoutV2) where.push('score_v2 IS NULL');
  if (f.campaignId) { where.push('campaign_id = ?'); params.push(f.campaignId); }
  if (f.segment) { where.push('segment = ?'); params.push(f.segment); }
  return db.all(`SELECT id, CASE WHEN enseigne IS NOT NULL AND length(enseigne) >= 3 THEN enseigne ELSE name END AS name, analysed_at FROM prospect_candidates WHERE ${where.join(' AND ')} ORDER BY analysed_at, id LIMIT ?`, [...params, Math.max(1, Math.min(200, f.limit ?? 50))]);
}

/** Réanalyse les prospects choisis (réseau requis). Les oppositions ne sont jamais levées. */
export async function reanalyseCandidates(ctx: Ctx, ids: number[], opts: { onProgress?: (m: string, done: number, total: number) => void; shouldStop?: () => boolean } = {}): Promise<{ done: number; errors: string[] }> {
  const { analyseCandidate } = await import('./candidates');
  const errors: string[] = [];
  let done = 0;
  for (const id of ids) {
    if (opts.shouldStop?.()) break;
    const c = await getCandidate(ctx.db, id);
    if (!c || c.status === 'oppose' || c.status === 'ecarte' || c.status === 'ajoute_crm') continue;
    opts.onProgress?.(c.name, done, ids.length);
    try {
      await analyseCandidate(ctx, id, { pagespeed: false });
      done++;
    } catch (e) {
      errors.push(`${c.name} : ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
    }
  }
  await logEvent(ctx.db, { entity: 'prospection', id: 0, action: 'reanalyse', summary: `Réanalyse sélective : ${done} prospect(s)` });
  return { done, errors };
}
