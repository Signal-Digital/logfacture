/**
 * Sécurité des adresses de prospection :
 * - preuve de l'adresse exacte : publiée sur le site officiel, confirmée par vous
 *   (avec la source), ou boîte vérifiée (un message reçu de cette adresse). Un
 *   contrôle DNS/MX ne prouve jamais l'existence d'une boîte ;
 * - liste d'exclusion centralisée et persistante : « exclue » (échec définitif
 *   prouvé, bloquée sans retour) ou « quarantaine » (motif incertain, levée
 *   possible par vous seulement, avec un motif) ;
 * - suspension automatique des envois quand les échecs dépassent le seuil ;
 *   aucune reprise automatique.
 */
import type { Db } from '@/lib/db';
import { BusinessError } from '../context';
import { logEvent } from '../audit';
import { getSetting, patchSetting } from '../settings';
import { emailDomain, hostOf, sameOrganisation } from './contacts';
import { countedBounceSql, normalizeEmail, type BounceType, receivedAtSql } from './dsn';

export { normalizeEmail };

// ---------------------------------------------------------------- Preuve de l'adresse

export type AddressEvidence = 'verifiee' | 'confirmee_manuellement' | 'publiee' | 'non_verifiee';

export const ADDRESS_EVIDENCE_LABELS: Record<AddressEvidence, string> = {
  verifiee: 'Boîte vérifiée',
  confirmee_manuellement: 'Confirmée par vous',
  publiee: 'Publiée sur le site officiel',
  non_verifiee: 'Non vérifiée',
};

export const ADDRESS_EVIDENCE_HELP: Record<AddressEvidence, string> = {
  verifiee: 'Un message a été reçu de cette adresse exacte : la boîte existe.',
  confirmee_manuellement: 'Vous avez confirmé cette adresse exacte en indiquant où vous l’avez trouvée.',
  publiee: 'Adresse affichée sur le site officiel confirmé de l’entreprise, sur son propre domaine. L’existence de la boîte n’est pas prouvée.',
  non_verifiee: 'Ni publiée sur le site officiel, ni confirmée par vous, ni vérifiée : envoi de prospection impossible.',
};

export interface AddressCheck {
  email: string;
  level: AddressEvidence;
  detail: string;
}

/** Niveau de preuve de l'adresse exacte (jamais déduit d'un domaine ou d'un contrôle MX). */
export async function addressEvidence(db: Db, rawEmail: string, candidateId?: number | null): Promise<AddressCheck> {
  const email = normalizeEmail(rawEmail);
  const reply = await db.get<{ at: string }>(
    `SELECT ${receivedAtSql()} AS at FROM inbox_messages WHERE lower(trim(from_email)) = ? AND kind IN ('reponse','pas_interesse','stop','absence') ORDER BY id LIMIT 1`,
    [email],
  );
  if (reply) return { email, level: 'verifiee', detail: `Message reçu de cette adresse le ${reply.at.slice(0, 10).split('-').reverse().join('/')}.` };
  const conf = await db.get<{ source: string; confirmed_at: string }>('SELECT source, confirmed_at FROM email_confirmations WHERE email = ?', [email]);
  if (conf) return { email, level: 'confirmee_manuellement', detail: `Confirmée par vous le ${conf.confirmed_at.slice(0, 10).split('-').reverse().join('/')} (source : ${conf.source}).` };
  if (candidateId) {
    const c = await db.get<{ email: string | null; email_status: string | null; email_source: string | null; site_state: string | null; website: string | null }>(
      'SELECT email, email_status, email_source, site_state, website FROM prospect_candidates WHERE id = ?',
      [candidateId],
    );
    if (c && normalizeEmail(c.email) === email && c.email_status === 'confirmee' && c.site_state === 'confirme' && sameOrganisation(emailDomain(email), hostOf(c.website))) {
      return { email, level: 'publiee', detail: `Trouvée sur le site officiel ${hostOf(c.website)}.` };
    }
  }
  return { email, level: 'non_verifiee', detail: ADDRESS_EVIDENCE_HELP.non_verifiee };
}

/** Vous confirmez une adresse exacte, en indiquant où vous l'avez trouvée. */
export async function confirmAddress(db: Db, rawEmail: string, source: string, candidateId?: number | null): Promise<void> {
  const email = normalizeEmail(rawEmail);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new BusinessError('Adresse invalide.');
  const src = source.trim();
  if (src.length < 4) throw new BusinessError('Indiquez où vous avez trouvé cette adresse (ex. « page Contact du site », « carte de visite », « donnée au téléphone »).');
  const sup = await activeSuppression(db, email);
  if (sup?.status === 'exclue') throw new BusinessError('Adresse exclue après un échec définitif : elle ne peut pas être confirmée. Utilisez une autre adresse.');
  await db.run(
    "INSERT INTO email_confirmations (email, candidate_id, source) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET source = excluded.source, candidate_id = COALESCE(excluded.candidate_id, candidate_id), confirmed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')",
    [email, candidateId ?? null, src.slice(0, 200)],
  );
  await logEvent(db, { entity: 'prospection', id: candidateId ?? null, action: 'adresse_confirmee', summary: `Adresse confirmée à la main : ${email} (source : ${src.slice(0, 200)})` });
}

// ---------------------------------------------------------------- Exclusion et quarantaine

export type SuppressionStatus = 'exclue' | 'quarantaine';

export interface Suppression {
  id: number;
  email: string;
  status: SuppressionStatus;
  reason: string;
  smtp_status: string | null;
  evidence: string | null;
  source: string;
  inbox_message_id: number | null;
  candidate_id: number | null;
  created_at: string;
  updated_at: string;
  released_at: string | null;
  release_reason: string | null;
}

export const SUPPRESSION_LABELS: Record<SuppressionStatus, string> = {
  exclue: 'Exclue (échec définitif)',
  quarantaine: 'En quarantaine (motif incertain)',
};

/** Statut d'exclusion selon le type d'échec (les retards et accusés de lecture n'en donnent aucun). */
export function suppressionFor(type: BounceType): SuppressionStatus | null {
  if (type === 'definitif') return 'exclue';
  if (type === 'incertain' || type === 'temporaire' || type === 'blocage') return 'quarantaine';
  return null;
}

export async function activeSuppression(db: Db, rawEmail: string): Promise<Suppression | null> {
  return (await db.get<Suppression>('SELECT * FROM email_suppressions WHERE email = ? AND released_at IS NULL', [normalizeEmail(rawEmail)])) ?? null;
}

export async function listSuppressions(db: Db, opts: { includeReleased?: boolean } = {}): Promise<Suppression[]> {
  return db.all<Suppression>(`SELECT * FROM email_suppressions ${opts.includeReleased ? '' : 'WHERE released_at IS NULL'} ORDER BY status, updated_at DESC`);
}

/**
 * Inscrit une adresse (ou durcit son statut). Jamais d'assouplissement automatique :
 * une adresse exclue le reste ; une quarantaine levée par vous est rétablie si un
 * nouvel échec arrive.
 */
export async function suppressAddress(db: Db, p: { email: string; status: SuppressionStatus; reason: string; smtpStatus?: string | null; evidence?: string | null; source?: string; inboxMessageId?: number | null; candidateId?: number | null }): Promise<Suppression> {
  const email = normalizeEmail(p.email);
  const cur = await db.get<Suppression>('SELECT * FROM email_suppressions WHERE email = ?', [email]);
  if (!cur) {
    await db.run(
      'INSERT INTO email_suppressions (email, status, reason, smtp_status, evidence, source, inbox_message_id, candidate_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [email, p.status, p.reason, p.smtpStatus ?? null, p.evidence?.slice(0, 500) ?? null, p.source ?? 'rebond', p.inboxMessageId ?? null, p.candidateId ?? null],
    );
    await logEvent(db, { entity: 'prospection', id: p.candidateId ?? null, action: p.status === 'exclue' ? 'adresse_exclue' : 'adresse_quarantaine', summary: `${SUPPRESSION_LABELS[p.status]} : ${email} — ${p.reason}` });
  } else {
    const status: SuppressionStatus = cur.status === 'exclue' || p.status === 'exclue' ? 'exclue' : 'quarantaine';
    const escalated = status !== cur.status || cur.released_at !== null;
    await db.run(
      `UPDATE email_suppressions SET status = ?, reason = CASE WHEN ? THEN ? ELSE reason END, smtp_status = COALESCE(?, smtp_status), evidence = COALESCE(?, evidence),
         inbox_message_id = COALESCE(?, inbox_message_id), candidate_id = COALESCE(candidate_id, ?), released_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      [status, escalated ? 1 : 0, p.reason, p.smtpStatus ?? null, p.evidence?.slice(0, 500) ?? null, p.inboxMessageId ?? null, p.candidateId ?? null, cur.id],
    );
    if (escalated) await logEvent(db, { entity: 'prospection', id: p.candidateId ?? null, action: status === 'exclue' ? 'adresse_exclue' : 'adresse_quarantaine', summary: `${SUPPRESSION_LABELS[status]} : ${email} — ${p.reason}` });
  }
  return (await db.get<Suppression>('SELECT * FROM email_suppressions WHERE email = ?', [email]))!;
}

/** Levée d'une quarantaine par vous, avec le motif (une adresse exclue ne peut pas être levée). */
export async function releaseQuarantine(db: Db, id: number, reason: string): Promise<void> {
  const s = await db.get<Suppression>('SELECT * FROM email_suppressions WHERE id = ?', [id]);
  if (!s || s.released_at) throw new BusinessError('Inscription introuvable ou déjà levée.');
  if (s.status === 'exclue') throw new BusinessError('Adresse exclue après un échec définitif prouvé : elle reste bloquée. Utilisez une autre adresse.');
  const r = reason.trim();
  if (r.length < 5) throw new BusinessError('Indiquez pourquoi l’adresse est fiable (ex. « confirmée par téléphone avec le gérant »).');
  await db.run("UPDATE email_suppressions SET released_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), release_reason = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [r.slice(0, 300), id]);
  await logEvent(db, { entity: 'prospection', id: s.candidate_id, action: 'quarantaine_levee', summary: `Quarantaine levée pour ${s.email} : ${r.slice(0, 300)}` });
}

// ---------------------------------------------------------------- Contrôle au moment de l'envoi

/** Étapes de la séquence de prospection (premier email et relances). */
const isProspecting = (step: number) => step >= 0 && step < 10;

/**
 * Contrôle de l'adresse exacte, appelé juste avant tout envoi (direct ou via votre
 * messagerie) : syntaxe, exclusion/quarantaine (toutes étapes), preuve de l'adresse
 * (étapes de prospection), quelle que soit l'origine de l'adresse.
 */
export async function assertRecipientAllowed(db: Db, p: { email: string | null | undefined; candidateId?: number | null; step: number }): Promise<AddressCheck | null> {
  const email = normalizeEmail(p.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new BusinessError('Adresse du destinataire invalide.');
  const sup = await activeSuppression(db, email);
  if (sup?.status === 'exclue') throw new BusinessError(`Adresse exclue : échec définitif le ${sup.updated_at.slice(0, 10).split('-').reverse().join('/')}${sup.smtp_status ? ` (code ${sup.smtp_status})` : ''}. Aucun envoi possible vers ${email}.`);
  if (sup?.status === 'quarantaine') throw new BusinessError(`Adresse en quarantaine : ${sup.reason}. Vérifiez-la, puis levez la quarantaine (Prospection → Réglages → Adresses exclues) avant tout envoi.`);
  if (!isProspecting(p.step)) return null;
  const ev = await addressEvidence(db, email, p.candidateId);
  if (ev.level === 'non_verifiee') {
    throw new BusinessError(`Adresse non vérifiée : ${email} n’est ni publiée sur le site officiel du prospect, ni confirmée par vous, ni vérifiée par un message reçu. Confirmez cette adresse exacte en indiquant où vous l’avez trouvée.`);
  }
  return ev;
}

// ---------------------------------------------------------------- Suspension automatique

/**
 * Règles de suspension automatique (jamais de reprise automatique) :
 * - fenêtre : 30 derniers jours, commençant au plus tôt à votre dernière reprise manuelle ;
 * - dénominateur N : adresses distinctes ayant reçu un premier email dans la fenêtre ;
 * - D : adresses de N en échec définitif ; U : adresses de N en échec incertain ou temporaire ;
 *   B : refus de type blocage (5.7.x) ; une adresse comptée une seule fois ;
 * - N ≥ 30 : suspension si D/N > 3 % ou (D+U)/N > 5 % ;
 * - N < 30 (petits volumes, suspension préventive) : suspension si D ≥ 2 ou D+U ≥ 3 ;
 * - tout blocage (B ≥ 1) : suspension immédiate.
 */
export const SUSPENSION_RULES = {
  windowDays: 30,
  minSample: 30,
  maxDefinitiveRate: 0.03,
  maxFailureRate: 0.05,
  smallSampleMaxDefinitive: 2,
  smallSampleMaxFailures: 3,
  maxBlockages: 1,
} as const;

export interface FailureWindow {
  since: string;
  sent: number;
  definitive: number;
  uncertain: number;
  blockages: number;
  definitiveRate: number;
  failureRate: number;
  smallSample: boolean;
  breach: string | null;
}

async function resumedAt(db: Db): Promise<string | null> {
  return (await db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_sending_resumed_at'"))?.value?.replace(/"/g, '') ?? null;
}

/** Vous levez la suspension : la fenêtre de calcul repart de ce moment. */
export async function recordSendingResumed(db: Db, now = new Date()): Promise<void> {
  await db.run("INSERT INTO settings (key, value) VALUES ('_sending_resumed_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify(now.toISOString())]);
}

export async function failureWindow(db: Db, now = new Date()): Promise<FailureWindow> {
  const R = SUSPENSION_RULES;
  const floor = new Date(now.getTime() - R.windowDays * 86400000).toISOString();
  const resumed = await resumedAt(db);
  const since = resumed && resumed > floor ? resumed : floor;
  const sentRows = await db.all<{ r: string }>(
    "SELECT DISTINCT lower(trim(recipient)) AS r FROM outreach_drafts WHERE channel = 'email' AND status = 'envoye' AND step = 0 AND recipient IS NOT NULL AND sent_at >= ?",
    [since],
  );
  const sent = new Set(sentRows.map((x) => x.r));
  const bounces = await db.all<{ r: string; t: string | null }>(
    `SELECT lower(trim(bounce_recipient)) AS r, bounce_type AS t FROM inbox_messages WHERE ${countedBounceSql()} AND bounce_recipient IS NOT NULL AND ${receivedAtSql()} >= ?`,
    [since],
  );
  const worst = new Map<string, string>();
  const rank = (t: string) => (t === 'definitif' ? 3 : t === 'blocage' ? 2 : 1);
  let blockages = 0;
  for (const b of bounces) {
    const t = b.t ?? 'incertain';
    if (t === 'blocage') blockages += 1;
    if (!sent.has(b.r)) continue;
    if (!worst.has(b.r) || rank(t) > rank(worst.get(b.r)!)) worst.set(b.r, t);
  }
  const definitive = [...worst.values()].filter((t) => t === 'definitif').length;
  const uncertain = [...worst.values()].filter((t) => t === 'incertain' || t === 'temporaire').length;
  const n = sent.size;
  const definitiveRate = n ? definitive / n : 0;
  const failureRate = n ? (definitive + uncertain) / n : 0;
  const smallSample = n < R.minSample;
  let breach: string | null = null;
  const pct = (x: number) => `${(x * 100).toFixed(1).replace('.', ',')} %`;
  if (blockages >= R.maxBlockages) breach = `${blockages} refus de type blocage (filtrage ou réputation) depuis le ${since.slice(0, 10).split('-').reverse().join('/')}`;
  else if (smallSample && definitive >= R.smallSampleMaxDefinitive) breach = `${definitive} adresses en échec définitif sur ${n} destinataires (petit volume : seuil de ${R.smallSampleMaxDefinitive})`;
  else if (smallSample && definitive + uncertain >= R.smallSampleMaxFailures) breach = `${definitive + uncertain} adresses en échec sur ${n} destinataires (petit volume : seuil de ${R.smallSampleMaxFailures})`;
  else if (!smallSample && definitiveRate > R.maxDefinitiveRate) breach = `${pct(definitiveRate)} d’échecs définitifs (${definitive} sur ${n} destinataires, seuil 3 %)`;
  else if (!smallSample && failureRate > R.maxFailureRate) breach = `${pct(failureRate)} d’échecs définitifs ou incertains (${definitive + uncertain} sur ${n} destinataires, seuil 5 %)`;
  return { since, sent: n, definitive, uncertain, blockages, definitiveRate, failureRate, smallSample, breach };
}

export interface AutoSuspension {
  at: string;
  reason: string;
}

export async function lastAutoSuspension(db: Db): Promise<AutoSuspension | null> {
  const v = (await db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_auto_suspension'"))?.value;
  if (!v) return null;
  try {
    return JSON.parse(v) as AutoSuspension;
  } catch {
    return null;
  }
}

/** Évalue le seuil ; s'il est dépassé, suspend les envois (jamais l'inverse). */
export async function enforceAutoSuspension(db: Db, now = new Date()): Promise<{ suspended: boolean; window: FailureWindow }> {
  const w = await failureWindow(db, now);
  if (!w.breach) return { suspended: false, window: w };
  const s = await getSetting(db, 'prospecting');
  const prev = await lastAutoSuspension(db);
  if (!s.sending_paused || !prev || prev.reason !== w.breach) {
    await db.tx(async (t) => {
      if (!s.sending_paused) await patchSetting(t, 'prospecting', { sending_paused: true });
      const rec: AutoSuspension = { at: now.toISOString(), reason: w.breach! };
      await t.run("INSERT INTO settings (key, value) VALUES ('_auto_suspension', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify(rec)]);
      await logEvent(t, { entity: 'prospection', action: 'suspension_automatique', summary: `Envois de prospection suspendus automatiquement : ${w.breach}` });
    });
  }
  return { suspended: true, window: w };
}
