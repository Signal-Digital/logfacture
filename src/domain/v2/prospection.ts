/**
 * Prospection V2 (lot 2) : lecture des campagnes et des pistes pour les nouveaux
 * écrans, catégorie du score unique, éligibilité à la validation, doublons,
 * performances et migration de la clé PageSpeed vers le trousseau.
 *
 * Toutes les actions passent par les fonctions du moteur existant
 * (`reviewCandidate`, `promoteCandidate`, `approveFirstEmail`, `rejectCandidate`,
 * `createCampaign`, `setCampaignStatus`, `assertCanSend`…) : aucun garde-fou
 * (validation humaine, plafonds 20 / 40, week-end, suspension, opposition,
 * validateur d'affirmations) n'est contourné ni modifié ici.
 */
import { activeSuppression, addressEvidence, type AddressCheck, type Suppression } from '@/domain/prospecting/addressSafety';
import type { Db } from '@/lib/db';
import { BusinessError, assert, type Ctx } from '@/domain/context';
import { logEvent } from '@/domain/audit';
import { getSetting, patchSetting } from '@/domain/settings';
import { formatDate, today } from '@/lib/format';
import { displayName } from '@/domain/prospecting/sirene';
import {
  checkDraft, crmDuplicatesFor, generateDrafts, getCandidate, guardInfo, promoteCandidate, rejectCandidate,
  type Candidate, type Draft,
} from '@/domain/prospecting/candidates';
import { approveFirstEmail, commercialDashboard, reviewCandidate, type CommercialDashboard, type Rate } from '@/domain/prospecting/conversion';
import { scoreV2Of, type EvidenceKind, type V2Result } from '@/domain/prospecting/scoringV2';
import { loadAudit } from '@/domain/prospecting/audit';
import { assertCanSend } from '@/domain/prospecting/sendGuard';
import { listCampaigns, type Campaign } from '@/domain/prospecting/campaigns';
import { segmentLabel, zoneLabel } from '@/domain/prospecting/segments';

// ---------------------------------------------------------------- Score unique et catégorie

/** Règle d'affichage du score commercial (AC-PRO-17). */
export const SCORE_RULE = 'Prioritaire ≥ 70 · À explorer 50 à 69 · Faible < 50 · Bloqué : critère éliminatoire, quel que soit le score';

export type PisteCategoryKey = 'prioritaire' | 'a_explorer' | 'faible' | 'bloque' | 'non_calcule';
export interface PisteCategory { key: PisteCategoryKey; label: string; tone: 'ok' | 'info' | 'err' | undefined }

/** Catégorie dérivée du score commercial ; « Bloqué » l'emporte toujours. */
export function pisteCategory(score: number | null | undefined, blocked: boolean): PisteCategory {
  if (blocked) return { key: 'bloque', label: 'Bloqué', tone: 'err' };
  if (score == null || !Number.isFinite(score)) return { key: 'non_calcule', label: 'Score non calculé', tone: undefined };
  if (score >= 70) return { key: 'prioritaire', label: 'Prioritaire', tone: 'ok' };
  if (score >= 50) return { key: 'a_explorer', label: 'À explorer', tone: 'info' };
  return { key: 'faible', label: 'Faible', tone: undefined };
}

// ---------------------------------------------------------------- Données V2 propres à la piste (champ `extra`)

export type DupChoice = { choice: 'rattacher'; company_id: number; name: string } | { choice: 'distinct'; company_ids: number[] };
export interface Postponement { until: string; reason: string | null; at: string }

function extraOf(c: Pick<Candidate, 'extra'>): Record<string, any> {
  try { return JSON.parse(c.extra || '{}') ?? {}; } catch { return {}; }
}

async function patchExtra(db: Db, id: number, patch: Record<string, unknown>): Promise<void> {
  const c = await getCandidate(db, id);
  assert(c, 'Piste introuvable.');
  const next = { ...extraOf(c), ...patch };
  for (const k of Object.keys(patch)) if (patch[k] === undefined || patch[k] === null) delete next[k];
  await db.run("UPDATE prospect_candidates SET extra = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [JSON.stringify(next), id]);
}

export function postponementOf(c: Pick<Candidate, 'extra'>): Postponement | null {
  const r = extraOf(c).v2_report;
  return r && typeof r.until === 'string' ? r : null;
}

// ---------------------------------------------------------------- Doublons (AC-PRO-07)

export interface PisteDuplicate { companyId: number; name: string; reasons: string[] }
export type DupState = 'aucun' | 'a_resoudre' | 'rattacher' | 'distinct';

/** Entreprises existantes qui correspondent à la piste (moteur existant + même SIREN). */
export async function pisteDuplicates(db: Db, c: Candidate): Promise<PisteDuplicate[]> {
  if (c.company_id) return [];
  const out = new Map<number, PisteDuplicate>();
  for (const m of await crmDuplicatesFor(db, c)) out.set(m.company.id, { companyId: m.company.id, name: m.company.name, reasons: [...m.reasons] });
  if (c.siren) {
    const same = await db.all<{ id: number; name: string }>(
      'SELECT id, name FROM companies WHERE merged_into_id IS NULL AND (siren = ? OR substr(IFNULL(siret, \'\'), 1, 9) = ?)',
      [c.siren, c.siren],
    );
    for (const s of same) {
      const cur = out.get(s.id) ?? { companyId: s.id, name: s.name, reasons: [] };
      if (!cur.reasons.some((r) => /SIREN|SIRET/.test(r))) cur.reasons.unshift('Même SIREN');
      out.set(s.id, cur);
    }
  }
  return [...out.values()];
}

export function dupChoiceOf(c: Pick<Candidate, 'extra'>): DupChoice | null {
  const d = extraOf(c).v2_dup;
  return d && (d.choice === 'rattacher' || d.choice === 'distinct') ? d : null;
}

export function dupState(dups: PisteDuplicate[], choice: DupChoice | null): DupState {
  if (choice?.choice === 'rattacher') return 'rattacher';
  if (!dups.length) return 'aucun';
  if (choice?.choice === 'distinct' && dups.every((d) => choice.company_ids.includes(d.companyId))) return 'distinct';
  return 'a_resoudre';
}

/** « Rattacher à … » ou « Ce n'est pas la même entreprise » : rien n'est créé ni modifié dans Clients. */
export async function setDuplicateChoice(db: Db, id: number, choice: { attachTo: number } | { distinct: true } | null): Promise<void> {
  const c = await getCandidate(db, id);
  assert(c, 'Piste introuvable.');
  if (c.company_id) throw new BusinessError('Piste déjà validée : le rattachement ne peut plus changer.');
  if (choice && 'attachTo' in choice) {
    const co = await db.get<{ id: number; name: string }>('SELECT id, name FROM companies WHERE id = ? AND merged_into_id IS NULL', [choice.attachTo]);
    assert(co, 'Entreprise introuvable.');
    await patchExtra(db, id, { v2_dup: { choice: 'rattacher', company_id: co.id, name: co.name } satisfies DupChoice });
    await logEvent(db, { entity: 'prospection', id, action: 'piste_doublon', summary: `Piste « ${displayName(c)} » : rattachement choisi à « ${co.name} » (appliqué à la validation)` });
  } else if (choice) {
    const dups = await pisteDuplicates(db, c);
    await patchExtra(db, id, { v2_dup: { choice: 'distinct', company_ids: dups.map((d) => d.companyId) } satisfies DupChoice });
    await logEvent(db, { entity: 'prospection', id, action: 'piste_doublon', summary: `Piste « ${displayName(c)} » : ce n’est pas la même entreprise que ${dups.map((d) => `« ${d.name} »`).join(', ') || 'les fiches proposées'}` });
  } else {
    await patchExtra(db, id, { v2_dup: null });
  }
}

// ---------------------------------------------------------------- Éligibilité à la validation (AC-PRO-18)

export interface Eligibility { ok: boolean; reasons: string[] }

export function pisteEligibility(c: Pick<Candidate, 'status' | 'company_id'>, v2: V2Result | null, dup: DupState): Eligibility {
  const reasons: string[] = [];
  if (c.company_id || c.status === 'ajoute_crm') return { ok: false, reasons: ['Piste déjà validée.'] };
  if (c.status === 'oppose') reasons.push('Opposition enregistrée : aucun contact possible.');
  else if (c.status === 'ecarte') reasons.push('Piste exclue : remettez-la dans la file pour la valider.');
  else if (c.status === 'nouveau' || !v2) reasons.push('Analyse non terminée : le score commercial n’est pas calculé.');
  if (v2) for (const b of v2.blockers) if (!reasons.includes(b)) reasons.push(b);
  if (dup === 'a_resoudre') reasons.push('Doublon possible à résoudre : « Rattacher » ou « Ce n’est pas la même entreprise ».');
  return { ok: reasons.length === 0, reasons };
}

// ---------------------------------------------------------------- Premier message

export type MessageState = 'a_preparer' | 'a_approuver' | 'en_file' | 'envoye' | 'reporte';
export const MESSAGE_STATE_LABELS: Record<MessageState, string> = {
  a_preparer: 'À préparer',
  a_approuver: 'À approuver',
  en_file: 'En file d’envoi',
  envoye: 'Envoyé (accepté par le serveur)',
  reporte: 'Reporté',
};

/** Premier email (étape 0) en cours de la piste, le plus récent. */
export async function firstEmailOf(db: Db, candidateId: number): Promise<Draft | null> {
  return (await db.get<Draft>(
    "SELECT * FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND step = 0 AND status NOT IN ('annule','rejete') ORDER BY CASE status WHEN 'envoye' THEN 0 ELSE 1 END, id DESC LIMIT 1",
    [candidateId],
  )) ?? null;
}

export function messageState(d: Pick<Draft, 'status'> | null, postponed: Postponement | null): MessageState {
  if (d?.status === 'envoye') return 'envoye';
  if (d?.status === 'approuve') return 'en_file';
  if (postponed && postponed.until >= today()) return 'reporte';
  if (d && (d.status === 'brouillon' || d.status === 'planifie')) return 'a_approuver';
  return 'a_preparer';
}

// ---------------------------------------------------------------- Liste des pistes (S-23)

export type PisteStatusFilter = 'a_valider' | 'validees' | 'exclues' | 'a_analyser' | 'toutes';
export const PISTE_STATUS_LABELS: Record<PisteStatusFilter, string> = {
  a_valider: 'À valider',
  validees: 'Validées',
  exclues: 'Exclues',
  a_analyser: 'En cours d’analyse',
  toutes: 'Toutes',
};
export interface PisteFilter { status?: PisteStatusFilter; campaign?: number | 'sans' | null; search?: string }

export interface PisteRow {
  id: number;
  name: string;
  city: string | null;
  score: number | null;
  category: PisteCategory;
  mainReason: string;
  campaignId: number | null;
  campaignName: string | null;
  detectedAt: string;
  blockers: string[];
  dup: DupState;
  eligibility: Eligibility;
  companyId: number | null;
  messageState: MessageState | null;
}

const STATUS_SQL: Record<PisteStatusFilter, string> = {
  a_valider: "c.status IN ('analyse','qualifie') AND c.company_id IS NULL",
  validees: "(c.company_id IS NOT NULL OR c.status = 'ajoute_crm')",
  exclues: "c.status IN ('ecarte','oppose')",
  a_analyser: "c.status = 'nouveau'",
  toutes: '1 = 1',
};

/** Raison principale : premier blocage, sinon le fait (puis l'indice) qui rapporte le plus. */
export function mainReasonOf(v2: V2Result | null): string {
  if (!v2) return 'Analyse non terminée';
  if (v2.blockers.length) return v2.blockers[0];
  const items = v2.parts.flatMap((p) => p.items).filter((i) => i.points > 0)
    .sort((a, b) => (b.kind === 'fait' ? 1 : 0) - (a.kind === 'fait' ? 1 : 0) || b.points - a.points);
  return items[0]?.label ?? 'Aucun fait ni indice positif';
}

export async function listPistes(db: Db, f: PisteFilter = {}): Promise<PisteRow[]> {
  const where = [STATUS_SQL[f.status ?? 'a_valider']];
  const params: (string | number)[] = [];
  if (f.campaign === 'sans') where.push('c.campaign_id IS NULL');
  else if (typeof f.campaign === 'number') { where.push('c.campaign_id = ?'); params.push(f.campaign); }
  if (f.search?.trim()) {
    where.push("(c.name LIKE ? OR IFNULL(c.enseigne,'') LIKE ? OR IFNULL(c.city,'') LIKE ? OR IFNULL(c.siren,'') LIKE ?)");
    const q = `%${f.search.trim()}%`;
    params.push(q, q, q, q);
  }
  const rows = await db.all<Candidate & { campaign_name: string | null }>(
    `SELECT c.*, k.name AS campaign_name FROM prospect_candidates c LEFT JOIN campaigns k ON k.id = c.campaign_id
     WHERE ${where.join(' AND ')} ORDER BY IFNULL(c.score_v2, -1) DESC, c.found_at DESC, c.id LIMIT 500`,
    params,
  );
  const drafts = new Map<number, Draft>();
  if (rows.length) {
    const ds = await db.all<Draft>(
      `SELECT * FROM outreach_drafts WHERE channel = 'email' AND step = 0 AND status NOT IN ('annule','rejete') AND candidate_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`,
      rows.map((r) => r.id),
    );
    for (const d of ds) if (d.candidate_id && (!drafts.has(d.candidate_id) || drafts.get(d.candidate_id)!.status !== 'envoye')) drafts.set(d.candidate_id, d);
  }
  const out: PisteRow[] = [];
  for (const c of rows) {
    const v2 = scoreV2Of(c);
    const blockers = v2?.blockers ?? [];
    const open = !c.company_id && (c.status === 'analyse' || c.status === 'qualifie');
    const dup = open ? dupState(await pisteDuplicates(db, c), dupChoiceOf(c)) : 'aucun';
    const validated = !!c.company_id || c.status === 'ajoute_crm';
    out.push({
      id: c.id,
      name: displayName(c),
      city: c.city,
      score: c.score_v2 ?? null,
      category: pisteCategory(c.score_v2, blockers.length > 0 || c.status === 'oppose'),
      mainReason: mainReasonOf(v2),
      campaignId: c.campaign_id ?? null,
      campaignName: c.campaign_name ?? null,
      detectedAt: c.found_at,
      blockers,
      dup,
      eligibility: pisteEligibility(c, v2, dup),
      companyId: c.company_id,
      messageState: validated ? messageState(drafts.get(c.id) ?? null, postponementOf(c)) : null,
    });
  }
  return out;
}

/** Compteur « à valider » (onglet Pistes), selon la campagne choisie. */
export async function countToValidate(db: Db, campaign: number | 'sans' | null = null): Promise<number> {
  const params: (number)[] = [];
  let extra = '';
  if (campaign === 'sans') extra = ' AND c.campaign_id IS NULL';
  else if (typeof campaign === 'number') { extra = ' AND c.campaign_id = ?'; params.push(campaign); }
  return (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM prospect_candidates c WHERE ${STATUS_SQL.a_valider}${extra}`, params))?.n ?? 0;
}

// ---------------------------------------------------------------- Fiche piste (S-24)

export interface Evidence { kind: EvidenceKind; label: string; source: string; part: string }
export interface PisteHistoryItem { at: string; summary: string }

export interface PisteDetail {
  candidate: Candidate;
  name: string;
  v2: V2Result | null;
  score: number | null;
  category: PisteCategory;
  campaign: { id: number; name: string; status: string; manual_review: number } | null;
  criteria: { label: string; points: number; max: number }[];
  evidence: Evidence[];
  blockers: string[];
  duplicates: PisteDuplicate[];
  dupChoice: DupChoice | null;
  dup: DupState;
  eligibility: Eligibility;
  emailConfirmed: boolean;
  /** Preuve et blocage de l'adresse exacte qui recevra le premier message. */
  address: (AddressCheck & { suppression: Suppression | null }) | null;
  firstEmail: Draft | null;
  guardErrors: string[];
  messageState: MessageState | null;
  postponed: Postponement | null;
  history: PisteHistoryItem[];
  source: string;
}


/** Faits vérifiés, indices et inconnus, chacun avec sa source (AC-PRO-05, AC-PRO-19). */
export function evidenceOf(c: Candidate, v2: V2Result | null, audit: Awaited<ReturnType<typeof loadAudit>>): Evidence[] {
  const out: Evidence[] = [];
  const when = c.score_v2_at ?? c.analysed_at;
  const analysis = when ? `analyse du ${formatDate(when)}` : 'analyse de la piste';
  const seen = new Set<string>();
  for (const p of v2?.parts ?? []) {
    for (const i of p.items) {
      const key = `${i.kind}|${i.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const source = i.source ?? (i.kind === 'fait' ? `Données de la piste (${analysis})` : i.kind === 'indice' ? `Déduction de l’${analysis}` : 'Donnée non disponible : non comptée comme zéro');
      out.push({ kind: i.kind, label: i.label, source: i.source && /^https?:/.test(i.source) ? `Page ${i.source}` : source, part: p.label });
    }
  }
  // Vitesse du site : jamais affirmée sans mesure (AC-PRO-19).
  if (c.family !== 'partenaire' && c.website) {
    const ps = audit?.data?.pagespeed ?? null;
    const at = audit?.audit?.created_at ?? audit?.audit?.analysed_at ?? when;
    if (ps && ps.performance != null) {
      out.push({ kind: 'fait', label: `Performance mobile mesurée : ${ps.performance}/100${ps.lcp_ms != null ? `, affichage principal en ${(ps.lcp_ms / 1000).toFixed(1).replace('.', ',')} s` : ''}`, source: `PageSpeed Insights (Google), mesure du ${formatDate(at)}`, part: 'Site' });
    } else {
      const why = audit?.data?.pagespeed_error ? `Mesure PageSpeed impossible : ${audit.data.pagespeed_error}` : 'Aucune mesure PageSpeed effectuée pour ce site';
      out.push({ kind: 'inconnu', label: 'Vitesse du site : aucune mesure disponible, non utilisée dans le score', source: why, part: 'Site' });
    }
  }
  const order: Record<EvidenceKind, number> = { fait: 0, indice: 1, inconnu: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

export async function pisteDetail(db: Db, id: number): Promise<PisteDetail | null> {
  const c = await getCandidate(db, id);
  if (!c) return null;
  const v2 = scoreV2Of(c);
  const blockers = v2?.blockers ?? [];
  const duplicates = await pisteDuplicates(db, c);
  const choice = dupChoiceOf(c);
  const dup = c.company_id ? 'aucun' : dupState(duplicates, choice);
  const campaign = c.campaign_id ? (await db.get<{ id: number; name: string; status: string; manual_review: number }>('SELECT id, name, status, manual_review FROM campaigns WHERE id = ?', [c.campaign_id])) ?? null : null;
  const audit = await loadAudit(db, id);
  const firstEmail = await firstEmailOf(db, id);
  const postponed = postponementOf(c);
  const target = firstEmail?.recipient ?? c.email;
  const address = target ? { ...(await addressEvidence(db, target, c.id)), suppression: await activeSuppression(db, target) } : null;
  const validated = !!c.company_id || c.status === 'ajoute_crm';
  const history = (await db.all<{ at: string; summary: string }>(
    "SELECT at, summary FROM audit_log WHERE entity_type = 'prospection' AND entity_id = ? AND action NOT LIKE 'campagne%' ORDER BY id DESC LIMIT 50",
    [id],
  ));
  const sent = await db.all<{ at: string; summary: string }>(
    "SELECT sent_at AS at, 'Email envoyé (accepté par le serveur) : ' || IFNULL(subject, '(sans objet)') AS summary FROM outreach_drafts WHERE candidate_id = ? AND status = 'envoye' AND sent_at IS NOT NULL",
    [id],
  );
  return {
    candidate: c,
    name: displayName(c),
    v2,
    score: c.score_v2 ?? null,
    category: pisteCategory(c.score_v2, blockers.length > 0 || c.status === 'oppose'),
    campaign,
    criteria: (v2?.parts ?? []).map((p) => ({ label: p.label, points: p.points, max: p.max })),
    evidence: evidenceOf(c, v2, audit),
    blockers,
    duplicates,
    dupChoice: choice,
    dup,
    eligibility: pisteEligibility(c, v2, dup),
    emailConfirmed: !!address && address.level !== 'non_verifiee' && !address.suppression,
    address,
    firstEmail,
    guardErrors: firstEmail ? guardInfo(firstEmail).errors : [],
    messageState: validated ? messageState(firstEmail, postponed) : null,
    postponed,
    history: [...history, ...sent, { at: c.found_at, summary: `Piste détectée (${c.source})` }].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)),
    source: `${c.source} · détectée le ${formatDate(c.found_at)}`,
  };
}

// ---------------------------------------------------------------- Actions (moteur existant)

export interface ValidationResult { companyId: number; attached: boolean; drafted: boolean }

/**
 * Valider une piste : refusée si elle est bloquée ou en doublon non résolu.
 * Validation humaine (`reviewCandidate`), puis création de l'entreprise ou
 * rattachement à l'entreprise choisie (`promoteCandidate`, aucun doublon),
 * puis préparation des messages s'il n'y en a pas (rien n'est envoyé).
 */
export async function validatePiste(ctx: Ctx, id: number): Promise<ValidationResult> {
  const c = await getCandidate(ctx.db, id);
  assert(c, 'Piste introuvable.');
  const v2 = scoreV2Of(c);
  const dups = await pisteDuplicates(ctx.db, c);
  const choice = dupChoiceOf(c);
  const dup = dupState(dups, choice);
  const el = pisteEligibility(c, v2, dup);
  if (!el.ok) throw new BusinessError(`« ${displayName(c)} » ne peut pas être validée.`, el.reasons);
  await reviewCandidate(ctx.db, id, true);
  const attachTo = choice?.choice === 'rattacher' ? choice.company_id : undefined;
  const companyId = await promoteCandidate(ctx, id, { attachTo, force: dup === 'distinct' });
  let drafted = false;
  const live = await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE candidate_id = ? AND status NOT IN ('annule','rejete')", [id]);
  if (!live?.n) drafted = (await generateDrafts(ctx.db, id, { ctx })) > 0;
  return { companyId, attached: !!attachTo, drafted };
}

export interface BatchValidation { validated: { id: number; name: string }[]; skipped: { id: number; name: string; reasons: string[] }[] }

/** Validation par lot : seules les pistes éligibles sont validées, les autres sont indiquées (AC-PRO-18). */
export async function validatePistes(ctx: Ctx, ids: number[]): Promise<BatchValidation> {
  const out: BatchValidation = { validated: [], skipped: [] };
  for (const id of ids) {
    const c = await getCandidate(ctx.db, id);
    if (!c) continue;
    const name = displayName(c);
    const el = pisteEligibility(c, scoreV2Of(c), dupState(await pisteDuplicates(ctx.db, c), dupChoiceOf(c)));
    if (!el.ok) { out.skipped.push({ id, name, reasons: el.reasons }); continue; }
    try {
      await validatePiste(ctx, id);
      out.validated.push({ id, name });
    } catch (e) {
      out.skipped.push({ id, name, reasons: [e instanceof Error ? e.message : String(e)] });
    }
  }
  return out;
}

/** « Exclure » : un motif est obligatoire ; la piste sort des files et ses messages en attente sont annulés. */
export async function excludePiste(db: Db, id: number, reason: string): Promise<void> {
  const r = reason.trim();
  if (!r) throw new BusinessError('Indiquez le motif de l’exclusion.');
  const c = await getCandidate(db, id);
  assert(c, 'Piste introuvable.');
  if (c.company_id || c.status === 'ajoute_crm') throw new BusinessError('Piste déjà validée : elle se gère désormais depuis Clients.');
  await rejectCandidate(db, id, r);
  await logEvent(db, { entity: 'prospection', id, action: 'piste_exclue', summary: `Piste « ${displayName(c)} » exclue : ${r}` });
}

/** Approuver le premier message (validateur d'affirmations obligatoire) : il rejoint la file d'envoi, rien ne part. */
export async function approveFirstMessage(db: Db, candidateId: number, draftId: number): Promise<void> {
  const d = await db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d && d.candidate_id === candidateId && d.channel === 'email' && d.step === 0, 'Premier message introuvable.');
  const c = await getCandidate(db, candidateId);
  assert(c, 'Piste introuvable.');
  if (!c.company_id && c.status !== 'ajoute_crm') throw new BusinessError('Validez d’abord la piste.');
  const blockers = scoreV2Of(c)?.blockers ?? [];
  if (blockers.length) throw new BusinessError('Piste bloquée : le premier message ne peut pas être approuvé.', blockers);
  await approveFirstEmail(db, draftId);
  await patchExtra(db, candidateId, { v2_report: null });
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'message_approuve', summary: `Premier message approuvé pour « ${displayName(c)} » : en file d’envoi, non envoyé` });
}

/** « Reporter… » : la piste quitte la file du jour jusqu'à la date choisie (rien n'est supprimé). */
export async function postponeFirstMessage(db: Db, candidateId: number, until: string, reason: string | null): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new BusinessError('Date de report invalide.');
  if (until <= today()) throw new BusinessError('Choisissez une date postérieure à aujourd’hui.');
  const c = await getCandidate(db, candidateId);
  assert(c, 'Piste introuvable.');
  await patchExtra(db, candidateId, { v2_report: { until, reason: reason?.trim() || null, at: new Date().toISOString() } satisfies Postponement });
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'message_reporte', summary: `Premier message reporté au ${formatDate(until)}${reason?.trim() ? ` : ${reason.trim()}` : ''}` });
}

/**
 * L'envoi est-il possible maintenant ? Contrôle du moteur (`assertCanSend`) :
 * suspension, plafonds, week-end, campagne active, validation pilote,
 * opposition, validateur. Rien n'est envoyé.
 */
export async function sendReadiness(ctx: Ctx, draftId: number): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    await assertCanSend(ctx, draftId);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/** Validateur d'affirmations relancé sur le texte actuel du premier message. */
export async function checkFirstMessage(db: Db, draftId: number): Promise<{ ok: boolean; errors: string[] }> {
  return checkDraft(db, draftId);
}

// ---------------------------------------------------------------- Campagnes (S-20, S-22)

export interface CampaignRow {
  campaign: Campaign;
  segmentsLabel: string;
  zone: string;
  offer: string | null;
  pistes: number;
  toValidate: number;
  contacted: number;
  positive: number;
  qualifiedMeetings: number;
  /** null : aucune opportunité rattachée à la campagne (« — », jamais zéro). */
  revenueCents: number | null;
  sentToday: number;
}

/** CA attribuable (AC-PRO-15) : devis acceptés des opportunités issues de la campagne ; null si aucune opportunité. */
export async function attributableRevenue(db: Db, campaignId: number): Promise<{ cents: number | null; opportunities: number; quotes: number }> {
  const opp = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM opportunities WHERE source_campaign_id = ?', [campaignId]))?.n ?? 0;
  const r = await db.get<{ n: number; s: number }>(
    'SELECT COUNT(*) AS n, COALESCE(SUM(q.total_ht_cents), 0) AS s FROM quotes q WHERE q.accepted_at IS NOT NULL AND q.opportunity_id IN (SELECT id FROM opportunities WHERE source_campaign_id = ?)',
    [campaignId],
  );
  return { cents: opp ? r?.s ?? 0 : null, opportunities: opp, quotes: r?.n ?? 0 };
}

export async function listCampaignRows(db: Db): Promise<CampaignRow[]> {
  const com = await getSetting(db, 'commercial');
  const dayStart = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
  const out: CampaignRow[] = [];
  for (const c of await listCampaigns(db)) {
    const one = async (sql: string, p: (string | number)[] = [c.id]) => (await db.get<{ n: number }>(sql, p))?.n ?? 0;
    const dash = await commercialDashboard(db, { campaignId: c.id });
    out.push({
      campaign: c,
      segmentsLabel: c.segments.map(segmentLabel).join(', '),
      zone: zoneLabel(c.zone),
      offer: com.offers.find((o) => o.key === c.offer_key)?.label ?? null,
      pistes: await one('SELECT COUNT(*) AS n FROM prospect_candidates WHERE campaign_id = ?'),
      toValidate: await countToValidate(db, c.id),
      contacted: dash.counts.contacted,
      positive: dash.counts.positive,
      qualifiedMeetings: dash.counts.qualifiedMeetings,
      revenueCents: (await attributableRevenue(db, c.id)).cents,
      sentToday: await one("SELECT COUNT(*) AS n FROM outreach_drafts WHERE campaign_id = ? AND channel = 'email' AND step = 0 AND status = 'envoye' AND sent_at >= ?", [c.id, dayStart]),
    });
  }
  return out;
}

export interface FunnelStep { key: string; label: string; value: number | null; rate: Rate | null; note?: string }

export interface Performance {
  scope: string;
  period: { from: string | null; to: string; label: string };
  funnel: FunnelStep[];
  dashboard: CommercialDashboard;
  revenue: { cents: number | null; opportunities: number; quotes: number };
}

function rate(label: string, num: number, den: number): Rate {
  return { label, num, den, pct: den > 0 ? Math.round((num / den) * 1000) / 10 : null };
}

/**
 * Entonnoir complet (AC-PRO-13, AC-PRO-14) : chaque taux porte son dénominateur
 * et la période. « Délivrés » n'est jamais affiché : seuls les emails acceptés
 * par le serveur et les rebonds sont connus.
 */
export async function performance(db: Db, campaignId: number | null = null): Promise<Performance> {
  const dashboard = await commercialDashboard(db, { campaignId });
  const cand = campaignId ? 'campaign_id = ?' : '1 = 1';
  const p = campaignId ? [campaignId] : [];
  const one = async (sql: string, params: (string | number)[] = p) => (await db.get<{ n: number }>(sql, params))?.n ?? 0;
  const detected = await one(`SELECT COUNT(*) AS n FROM prospect_candidates WHERE ${cand}`);
  // Validées : par vous dans la V2 (revue, entreprise), ou déjà contactées dans la 0.13 (premier email approuvé puis envoyé).
  const validated = await one(`SELECT COUNT(*) AS n FROM prospect_candidates WHERE ${cand} AND (company_id IS NOT NULL OR reviewed_at IS NOT NULL OR id IN (SELECT candidate_id FROM outreach_drafts WHERE status = 'envoye' AND candidate_id IS NOT NULL))`);
  const from = (await db.get<{ d: string | null }>(`SELECT MIN(found_at) AS d FROM prospect_candidates WHERE ${cand}`, p))?.d ?? null;
  const k = dashboard.counts;
  const opportunities = campaignId
    ? await one('SELECT COUNT(*) AS n FROM opportunities WHERE source_campaign_id = ?')
    : await one('SELECT COUNT(*) AS n FROM opportunities WHERE source_campaign_id IS NOT NULL', []);
  const revenue = campaignId
    ? await attributableRevenue(db, campaignId)
    : await (async () => {
      const r = await db.get<{ n: number; s: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(q.total_ht_cents), 0) AS s FROM quotes q WHERE q.accepted_at IS NOT NULL AND q.opportunity_id IN (SELECT id FROM opportunities WHERE source_campaign_id IS NOT NULL)');
      return { cents: opportunities ? r?.s ?? 0 : null, opportunities, quotes: r?.n ?? 0 };
    })();
  const funnel: FunnelStep[] = [
    { key: 'detectees', label: 'Détectées', value: detected, rate: null },
    { key: 'analysees', label: 'Analysées', value: k.analysed, rate: rate('Analysées / détectées', k.analysed, detected) },
    { key: 'eligibles', label: 'Éligibles', value: k.eligible, rate: rate('Éligibles / analysées', k.eligible, k.analysed) },
    { key: 'validees', label: 'Validées', value: validated, rate: rate('Validées / éligibles', validated, k.eligible) },
    { key: 'contactees', label: 'Contactées', value: k.contacted, rate: rate('Contactées / validées', k.contacted, validated), note: 'premier email accepté par le serveur d’envoi' },
    { key: 'acceptes', label: 'Acceptés par le serveur', value: k.emailsSent, rate: rate('Acceptés / tentatives d’envoi', k.emailsSent, k.emailsSent + k.smtpRejected), note: 'la remise dans la boîte du destinataire n’est pas connue' },
    { key: 'rebonds', label: 'Rebonds', value: k.bounces, rate: rate('Rebonds / contactées', k.bounces, k.contacted) },
    { key: 'positives', label: 'Réponses positives', value: k.positive, rate: rate('Réponses positives / contactées', k.positive, k.contacted) },
    { key: 'negatives', label: 'Réponses négatives', value: k.negative, rate: rate('Réponses négatives / contactées', k.negative, k.contacted) },
    { key: 'oppositions', label: 'Oppositions', value: k.oppositions, rate: rate('Oppositions / contactées', k.oppositions, k.contacted) },
    { key: 'rdv', label: 'RDV qualifiés', value: k.qualifiedMeetings, rate: rate('RDV qualifiés / réponses positives', k.qualifiedMeetings, k.positive) },
    { key: 'opportunites', label: 'Opportunités', value: opportunities, rate: rate('Opportunités / RDV qualifiés', opportunities, k.qualifiedMeetings) },
    { key: 'signees', label: 'Signées', value: revenue.quotes, rate: rate('Devis acceptés / opportunités', revenue.quotes, opportunities) },
  ];
  const to = today();
  return {
    scope: campaignId ? dashboard.scope : 'Toutes les pistes (campagnes et historique)',
    period: { from: from ? from.slice(0, 10) : null, to, label: from ? `du ${formatDate(from)} au ${formatDate(to)}` : 'aucune piste pour l’instant' },
    funnel,
    dashboard,
    revenue,
  };
}

const csvCell = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Export CSV des performances (séparateur « ; », taux avec numérateur et dénominateur). Aucun secret, aucune adresse. */
export function performanceCsv(p: Performance): string {
  const lines: (string | number | null)[][] = [
    ['Périmètre', p.scope], ['Période', p.period.label], [],
    ['Étape', 'Valeur', 'Taux', 'Numérateur', 'Dénominateur', 'Note'],
    ...p.funnel.map((f) => [f.label, f.value, f.rate?.pct != null ? `${String(f.rate.pct).replace('.', ',')} %` : '—', f.rate?.num ?? '', f.rate?.den ?? '', f.note ?? '']),
    ['CA attribuable (HT, €)', p.revenue.cents == null ? 'inconnu' : (p.revenue.cents / 100).toFixed(2).replace('.', ','), '', '', '', 'devis acceptés des opportunités issues de la prospection'],
    [],
    ['Variante', 'Contactés', 'Réponses humaines', 'Réponses positives', 'RDV'],
    ...p.dashboard.ab.variants.map((v) => [v.variant, v.contacted, v.humanReplies, v.positive, v.meetings]),
  ];
  return lines.map((l) => l.map(csvCell).join(';')).join('\n') + '\n';
}

// ---------------------------------------------------------------- Clé PageSpeed : trousseau (AC-NR-11)

export type PageSpeedKeyStatus =
  | { state: 'trousseau' }
  | { state: 'en_clair'; keychain: boolean }
  | { state: 'absente'; keychain: boolean };

/** Où se trouve la clé PageSpeed ? (la valeur n'est jamais renvoyée). */
export async function pageSpeedKeyStatus(ctx: Ctx): Promise<PageSpeedKeyStatus> {
  const s = await getSetting(ctx.db, 'prospecting');
  const keychain = !!ctx.services?.secretVerify && !!ctx.services?.pageSpeedFetch;
  if (s.pagespeed_api_key.trim()) return { state: 'en_clair', keychain };
  if (ctx.services && (await ctx.services.secretHas('pagespeed_api_key').catch(() => false))) return { state: 'trousseau' };
  return { state: 'absente', keychain };
}

export type PageSpeedMigration = 'rien_a_migrer' | 'migree' | 'trousseau_indisponible' | 'verification_echouee';

/**
 * Copie la clé PageSpeed dans le trousseau du système, vérifie la relecture
 * (directe, sans cache), puis SEULEMENT alors efface la copie en clair des
 * réglages et les traces éventuelles dans le journal réseau. En cas d'échec,
 * la copie en clair est conservée : la mesure PageSpeed continue de fonctionner.
 */
export async function migratePageSpeedKey(ctx: Ctx): Promise<PageSpeedMigration> {
  const s = await getSetting(ctx.db, 'prospecting');
  const key = s.pagespeed_api_key.trim();
  if (!key) return 'rien_a_migrer';
  const svc = ctx.services;
  if (!svc?.secretVerify || !svc.pageSpeedFetch) return 'trousseau_indisponible';
  try {
    await svc.secretSet('pagespeed_api_key', key);
    if (!(await svc.secretVerify('pagespeed_api_key', key))) return 'verification_echouee';
  } catch {
    return 'verification_echouee';
  }
  await patchSetting(ctx.db, 'prospecting', { pagespeed_api_key: '' });
  await scrubKeyFromHttpLog(ctx.db, key);
  await logEvent(ctx.db, { entity: 'parametres', action: 'modification', summary: 'Clé PageSpeed déplacée dans le trousseau du système (copie en clair effacée après vérification)' });
  return 'migree';
}

/** Enregistre une nouvelle clé PageSpeed : trousseau si possible (vérifié), sinon réglage local (démonstration). */
export async function savePageSpeedKey(ctx: Ctx, value: string): Promise<'trousseau' | 'en_clair'> {
  const v = value.trim();
  if (!v) throw new BusinessError('Clé vide.');
  if (/\s/.test(v) || v.length > 200) throw new BusinessError('Clé invalide.');
  const svc = ctx.services;
  if (svc?.secretVerify && svc.pageSpeedFetch) {
    await svc.secretSet('pagespeed_api_key', v);
    if (!(await svc.secretVerify('pagespeed_api_key', v))) throw new BusinessError('Le trousseau du système n’a pas pu être relu : clé non enregistrée.');
    await patchSetting(ctx.db, 'prospecting', { pagespeed_api_key: '' });
    return 'trousseau';
  }
  await patchSetting(ctx.db, 'prospecting', { pagespeed_api_key: v });
  return 'en_clair';
}

/** Supprime la clé PageSpeed (trousseau et réglage). */
export async function deletePageSpeedKey(ctx: Ctx): Promise<void> {
  const s = await getSetting(ctx.db, 'prospecting');
  if (s.pagespeed_api_key) {
    await scrubKeyFromHttpLog(ctx.db, s.pagespeed_api_key.trim());
    await patchSetting(ctx.db, 'prospecting', { pagespeed_api_key: '' });
  }
  if (ctx.services) await ctx.services.secretDelete('pagespeed_api_key');
}

async function scrubKeyFromHttpLog(db: Db, key: string): Promise<void> {
  if (!key) return;
  const enc = encodeURIComponent(key);
  await db.run(
    "UPDATE agent_http_log SET path = replace(replace(path, ?, '***'), ?, '***') WHERE instr(path, ?) > 0 OR instr(path, ?) > 0",
    [enc, key, enc, key],
  );
}

// ---------------------------------------------------------------- Réglages essentiels (S-B1)

export interface ProspectionEssentials {
  enabled: boolean;
  paused: boolean;
  legacyDiscovery: boolean;
  newCap: number;
  totalCap: number;
  spacingSeconds: number;
  autoDailyRun: boolean;
  campaigns: number;
}

export async function prospectionEssentials(db: Db): Promise<ProspectionEssentials> {
  const s = await getSetting(db, 'prospecting');
  return {
    enabled: s.enabled,
    paused: s.sending_paused,
    legacyDiscovery: s.legacy_discovery !== false,
    newCap: s.daily_new_contacts_cap,
    totalCap: s.daily_send_cap,
    spacingSeconds: s.send_spacing_seconds,
    autoDailyRun: s.auto_daily_run,
    campaigns: (await listCampaigns(db)).length,
  };
}
