/**
 * Lecture des réponses : la boîte de réception est consultée en lecture
 * seule (IMAP). Seuls les messages venant d'un prospect contacté (ou un
 * rebond le concernant) sont retenus ; les autres ne sont ni conservés ni
 * analysés.
 *
 * - chaque message est classé dans l'une des 12 catégories (replies.ts) ;
 * - STOP / désinscription : opposition enregistrée immédiatement, relances annulées ;
 * - toute autre réponse, y compris une réponse automatique : relances
 *   automatiques interrompues ; une réponse est préparée (jamais envoyée sans vous) ;
 * - rebond (adresse invalide) : relances annulées, adresse à corriger.
 */
import type { Ctx } from '../context';
import { BusinessError } from '../context';
import { getAllSettings } from '../settings';
import { createActivity } from '../activities';
import type { InboxMessage } from '@/lib/services';
import { addDays, today } from '@/lib/format';
import { cancelPending, recordReply, trackOutcome } from './candidates';
import { CONSUMER_DOMAINS } from './contacts';
import { displayName } from './sirene';
import { REPLY_CATEGORIES, classifyReply, kindOf, prepareReplyDraft, type ReplyCategory } from './replies';
import { BOUNCE_TYPE_LABELS, COUNTED_BOUNCE_TYPES, analyzeDsn, countedBounceSql, headerDateToIso, matchBounce, type BounceType, type SentTarget as DsnTarget, receivedAtSql } from './dsn';
import { enforceAutoSuspension, suppressAddress, suppressionFor } from './addressSafety';

export type InboxKind = 'reponse' | 'pas_interesse' | 'stop' | 'absence' | 'rebond';

export const INBOX_KIND: Record<InboxKind, { label: string; tone: string }> = {
  reponse: { label: 'Réponse', tone: 'success' },
  pas_interesse: { label: 'Pas intéressé', tone: 'muted' },
  stop: { label: 'STOP', tone: 'danger' },
  absence: { label: 'Absence', tone: 'muted' },
  rebond: { label: 'Adresse invalide', tone: 'warning' },
};

const BOUNCE_FROM = /^(mailer-daemon|postmaster|mail-daemon|bounce|bounces)@/i;
const BOUNCE_SUBJECT = /undeliver|delivery status|delivery fail|mail delivery|returned mail|non remis|non distribu|échec de (la )?(remise|livraison)|echec de (la )?(remise|livraison)|address not found|adresse introuvable/i;
const AUTO_SUBJECT = /\b(absence|absent|out of (the )?office|automatic reply|auto(matic)?[- ]?reply|réponse automatique|reponse automatique|congés|conges|en vacances)\b/i;
const STOP_RE = /(^|\W)stop(\W|$)|désinscri|desinscri|ne (plus|pas) me (contacter|solliciter|démarcher|demarcher)|ne plus (recevoir|être contacté|etre contacte)|retirez[- ]moi|supprimez (mes|mon)|unsubscribe|opposition/i;
const NO_RE = /pas int[ée]ress|aucun besoin|pas besoin|non merci|pas pour le moment|pas d'actualit|ne sommes pas int|pas concern/i;
const GENERIC_DOMAINS = CONSUMER_DOMAINS;

export function emailOf(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

/** Garde seulement la partie écrite par l'expéditeur (sans la citation de votre message). */
export function freshText(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  for (const l of lines) {
    if (/^\s*>/.test(l)) break;
    // Notre propre message recopié sans marque de citation (certaines messageries) : sa mention
    // d'information contient « STOP » et ne doit jamais être prise pour une demande d'opposition.
    if (/Message envoyé par .{1,120} à votre adresse professionnelle|Pour ne plus être contacté, répondez/i.test(l)) break;
    if (/^\s*(le .{3,80} a écrit ?:|on .{3,80} wrote:|-{2,} ?(original message|message d'origine|message original)|de ?: .+@|from: .+@|envoyé depuis|sent from my)/i.test(l)) break;
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function classify(m: InboxMessage): InboxKind {
  const from = emailOf(m.from);
  if (BOUNCE_FROM.test(from) || BOUNCE_SUBJECT.test(m.subject) || /multipart\/report/i.test(m.content_type)) return 'rebond';
  if ((m.auto_submitted && m.auto_submitted.toLowerCase() !== 'no') || AUTO_SUBJECT.test(m.subject)) return 'absence';
  const fresh = freshText(m.text).slice(0, 1500);
  const head = `${m.subject.replace(/^(re|tr|fwd?)\s*:\s*/gi, '')}\n${fresh}`;
  if (STOP_RE.test(head)) return 'stop';
  if (NO_RE.test(head)) return 'pas_interesse';
  return 'reponse';
}

/**
 * Cause d'un rebond : « adresse » (boîte inexistante : à corriger) ou
 * « technique » (refus du serveur du destinataire : en-tête manquant,
 * filtrage, authentification… — l'adresse est bonne, l'email peut être renvoyé).
 */
export function bounceReason(text: string): 'adresse' | 'technique' | 'inconnue' {
  const t = text.toLowerCase();
  if (/5\.1\.\d|user unknown|unknown user|no such user|does not exist|doesn't exist|introuvable|n'existe pas|mailbox (is )?(unavailable|not found)|invalid recipient|recipient address rejected|address not found|adresse introuvable/.test(t)) return 'adresse';
  if (/message-?id|5\.7\.\d|not accepted|spam|policy|blocked|bloqu|unauthenticated|dmarc|spf|dkim|rejected|refus/.test(t)) return 'technique';
  return 'inconnue';
}

interface SentTarget { candidate_id: number; recipient: string }

async function sentTargets(ctx: Ctx): Promise<DsnTarget[]> {
  return ctx.db.all<DsnTarget>(
    `SELECT d.candidate_id, lower(trim(d.recipient)) AS recipient, d.message_id FROM outreach_drafts d
     WHERE d.channel = 'email' AND d.status = 'envoye' AND d.recipient IS NOT NULL AND d.candidate_id IS NOT NULL
     ORDER BY d.sent_at DESC, d.id DESC`,
  );
}

/** Retrouve le prospect concerné : expéditeur connu, même domaine (hors messageries grand public), ou adresse citée dans un rebond. */
export function matchCandidate(m: InboxMessage, kind: InboxKind, targets: SentTarget[]): number | null {
  if (kind === 'rebond') {
    const hit = matchBounce(analyzeDsn(m), `${m.text}\n${m.dsn ?? ''}`, targets.map((t) => ({ ...t, message_id: null })));
    return hit?.candidate_id ?? null;
  }
  const from = emailOf(m.from);
  const exact = targets.find((t) => t.recipient === from);
  if (exact) return exact.candidate_id;
  const domain = from.split('@')[1];
  if (!domain || GENERIC_DOMAINS.has(domain)) return null;
  const same = targets.filter((t) => t.recipient.split('@')[1] === domain);
  return same.length ? same[same.length - 1].candidate_id : null;
}

export interface InboxSyncResult {
  checked: number;
  matched: number;
  replies: number;
  stops: number;
  bounces: number;
  absences: number;
  /** Réponses intéressantes (intérêt, renseignements, tarif, références, objection, projet futur, ambiguë). */
  interesting: number;
  /** Brouillons de réponse préparés (à relire et envoyer vous-même). */
  drafts: number;
}

async function lastSync(ctx: Ctx): Promise<string | null> {
  return (await ctx.db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_inbox_sync'"))?.value?.replace(/"/g, '') ?? null;
}

export async function inboxStatus(ctx: Ctx): Promise<{ ready: boolean; reason?: string; last: string | null }> {
  const last = await lastSync(ctx);
  const e = (await getAllSettings(ctx.db)).email;
  if (!ctx.services) return { ready: false, reason: "Disponible dans l'application de bureau.", last };
  if (!e.imap_enabled) return { ready: false, reason: 'Lecture des réponses désactivée.', last };
  if (!e.imap_host) return { ready: false, reason: 'Serveur de réception manquant.', last };
  if (!e.smtp_user) return { ready: false, reason: "Identifiant manquant : saisissez votre adresse email complète dans la carte « Envoi direct des emails » ci-dessus, puis « Enregistrer le serveur ».", last };
  if (!(await ctx.services.secretHas('smtp_password'))) return { ready: false, reason: 'Mot de passe de la boîte mail non enregistré (carte « Envoi direct des emails » ci-dessus).', last };
  return { ready: true, last };
}

/** Consulte la boîte de réception et traite les messages des prospects. */
export async function syncInbox(ctx: Ctx, opts: { days?: number } = {}): Promise<InboxSyncResult> {
  const st = await inboxStatus(ctx);
  if (!st.ready) throw new BusinessError(st.reason!);
  const e = (await getAllSettings(ctx.db)).email;
  const since = st.last && !opts.days ? addDays(st.last.slice(0, 10), -2) : addDays(today(), -(opts.days ?? 21));
  const messages = await ctx.services!.inboxFetch({ host: e.imap_host, port: e.imap_port, username: e.smtp_user, since, max: 300 });
  const targets = await sentTargets(ctx);
  const own = (e.smtp_from || e.smtp_user).toLowerCase();
  const res: InboxSyncResult = { checked: messages.length, matched: 0, replies: 0, stops: 0, bounces: 0, absences: 0, interesting: 0, drafts: 0 };
  let countedBounces = 0;
  for (const m of messages) {
    if (emailOf(m.from) === own) continue;
    const cls = classifyReply(m);
    const kind = kindOf(cls.category);
    let candidateId: number | null;
    let dsn: ReturnType<typeof analyzeDsn> | null = null;
    let bounceRecipient: string | null = null;
    if (kind === 'rebond') {
      dsn = analyzeDsn(m);
      const hit = matchBounce(dsn, `${m.text}\n${m.dsn ?? ''}`, targets);
      candidateId = hit?.candidate_id ?? null;
      bounceRecipient = hit?.recipient ?? null;
    } else {
      candidateId = matchCandidate(m, kind, targets);
    }
    if (!candidateId) continue;
    const key = m.message_id || `uid:${m.folder && m.folder !== 'INBOX' ? `${m.folder}:` : ''}${m.uid}:${m.date}`;
    if (await ctx.db.get('SELECT id FROM inbox_messages WHERE message_key = ?', [key])) continue;
    res.matched += 1;
    const bounceText = dsn ? `${m.text}${m.dsn ? `\n--- Partie technique ---\n${m.dsn}` : ''}` : '';
    const snippet = (kind === 'rebond' ? bounceText : freshText(m.text)).replace(/\s+\n/g, '\n').slice(0, kind === 'rebond' ? 4000 : 600);
    let status: 'a_traiter' | 'traite' | 'ignore' = 'a_traiter';
    let action: string | null = null;
    let duplicateOf: number | null = null;
    const c = await ctx.db.get<{ id: number; name: string; enseigne: string | null; company_id: number | null; outcome: string | null }>('SELECT id, name, enseigne, company_id, outcome FROM prospect_candidates WHERE id = ?', [candidateId]);
    if (!c) continue;
    if (kind === 'stop') {
      if (c.outcome !== 'stop') await recordReply(ctx, candidateId, 'stop', { note: `Demande reçue par email le ${(m.date || today()).slice(0, 16)}` });
      status = 'traite';
      action = 'Opposition enregistrée, plus aucun envoi';
      res.stops += 1;
    } else if (kind === 'rebond' && dsn && !COUNTED_BOUNCE_TYPES.includes(dsn.type)) {
      // Retard, accusé de lecture, avis de remise : ni rebond compté, ni relance annulée.
      status = 'traite';
      action = `${BOUNCE_TYPE_LABELS[dsn.type]} : aucune action`;
    } else if (kind === 'rebond' && dsn) {
      const prev = bounceRecipient
        ? await ctx.db.get<{ id: number }>(`SELECT id FROM inbox_messages WHERE ${countedBounceSql()} AND bounce_recipient = ? AND duplicate_of IS NULL ORDER BY id LIMIT 1`, [bounceRecipient])
        : null;
      const sup = suppressionFor(dsn.type);
      if (prev) {
        duplicateOf = prev.id;
        status = 'traite';
        action = `Même adresse qu’un rebond déjà enregistré (compté une seule fois) : ${BOUNCE_TYPE_LABELS[dsn.type]}`;
      } else {
        const n = await cancelPending(ctx.db, candidateId);
        await trackOutcome(ctx.db, candidateId, { bounced: true });
        countedBounces += 1;
        res.bounces += 1;
        const code = dsn.status ? ` (code ${dsn.status})` : '';
        const cancelled = n ? ` ; ${n} relance(s) annulée(s)` : '';
        action = dsn.type === 'blocage'
          ? `Refusé par le serveur du destinataire (raison technique ou filtrage, l'adresse n'est pas mise en cause)${code}${cancelled} : adresse en quarantaine et envois suspendus ; corrigez la cause, puis utilisez « Préparer le renvoi »`
          : `${BOUNCE_TYPE_LABELS[dsn.type]}${code}${cancelled} : ${sup === 'exclue' ? 'adresse exclue définitivement' : 'adresse en quarantaine, à vérifier (non classée inexistante)'}`;
      }
      if (sup && bounceRecipient) {
        await suppressAddress(ctx.db, { email: bounceRecipient, status: sup, reason: BOUNCE_TYPE_LABELS[dsn.type], smtpStatus: dsn.status, evidence: dsn.evidence, source: 'rebond', candidateId });
      }
    } else if (kind === 'absence') {
      // Phase 3 : une réponse automatique interrompt aussi les relances (aucun message ne part pendant l'absence).
      const n = await cancelPending(ctx.db, candidateId);
      status = 'traite';
      action = n ? `Réponse automatique : ${n} relance(s) interrompue(s) ; recontactez à la main après son retour si besoin` : 'Réponse automatique';
      res.absences += 1;
    } else {
      const n = await cancelPending(ctx.db, candidateId);
      // Le classement automatique ne vaut pas qualification : « positif » seulement après votre confirmation.
      await trackOutcome(ctx.db, candidateId, { replied: true, sentiment: kind === 'pas_interesse' ? 'negatif' : 'a_qualifier' });
      action = `${REPLY_CATEGORIES[cls.category].label}${n ? ` : ${n} relance(s) interrompue(s)` : ''} ; réponse préparée, à relire et envoyer vous-même`;
      res.replies += 1;
      if (REPLY_CATEGORIES[cls.category].interesting) res.interesting += 1;
    }
    const inboxId = (await ctx.db.run(
      `INSERT INTO inbox_messages (message_key, candidate_id, from_email, subject, received_at, received_iso, snippet, kind, status, action, category, category_reason,
         bounce_type, smtp_status, smtp_diagnostic, bounce_recipient, duplicate_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [key, candidateId, emailOf(m.from), m.subject.slice(0, 300), m.date || null, headerDateToIso(m.date) ?? new Date().toISOString(), snippet, kind, status, action, cls.category,
        dsn ? `${cls.reason} ${dsn.evidence}` : cls.reason, dsn?.type ?? null, dsn?.status ?? null, dsn?.diagnostic ?? null, bounceRecipient, duplicateOf],
    )).lastInsertId;
    if (dsn && bounceRecipient) await ctx.db.run('UPDATE email_suppressions SET inbox_message_id = COALESCE(inbox_message_id, ?) WHERE email = ?', [inboxId, bounceRecipient]);
    if (c.company_id && (kind === 'reponse' || kind === 'pas_interesse')) {
      await createActivity(ctx.db, { type: 'email', title: `Réponse reçue (${REPLY_CATEGORIES[cls.category].label}) : ${m.subject.slice(0, 120) || displayName(c)}`, notes: snippet.slice(0, 500), company_id: c.company_id, status: 'fait' });
    }
    if (REPLY_CATEGORIES[cls.category].draft) {
      try {
        if (await prepareReplyDraft(ctx, inboxId)) res.drafts += 1;
      } catch {
        // Brouillon impossible (opposition, prospect supprimé…) : le message reste à traiter.
      }
    }
  }
  // Échecs comptés : contrôle du seuil (suspension automatique, jamais de reprise).
  if (countedBounces) await enforceAutoSuspension(ctx.db);
  await ctx.db.run("INSERT INTO settings (key, value) VALUES ('_inbox_sync', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify(new Date().toISOString())]);
  return res;
}

export interface InboxRow {
  id: number;
  candidate_id: number | null;
  candidate_name: string | null;
  candidate_enseigne: string | null;
  candidate_outcome: string | null;
  from_email: string;
  subject: string;
  received_at: string | null;
  snippet: string;
  kind: InboxKind;
  category: ReplyCategory | null;
  category_reason: string | null;
  reply_draft_id: number | null;
  bounce_type: BounceType | null;
  smtp_status: string | null;
  bounce_recipient: string | null;
  duplicate_of: number | null;
  received_iso: string | null;
  status: 'a_traiter' | 'traite' | 'ignore';
  action: string | null;
}

export async function listInbox(ctx: Ctx, f: { status?: 'a_traiter' | 'tous' } = {}): Promise<InboxRow[]> {
  return ctx.db.all<InboxRow>(
    `SELECT m.*, c.name AS candidate_name, c.enseigne AS candidate_enseigne, c.outcome AS candidate_outcome
     FROM inbox_messages m LEFT JOIN prospect_candidates c ON c.id = m.candidate_id
     ${f.status === 'tous' ? '' : "WHERE m.status = 'a_traiter'"}
     ORDER BY ${receivedAtSql('m')} DESC LIMIT 200`,
  );
}

export async function setInboxStatus(ctx: Ctx, id: number, status: 'traite' | 'ignore'): Promise<void> {
  await ctx.db.run('UPDATE inbox_messages SET status = ? WHERE id = ?', [status, id]);
}

/**
 * Rebond « technique » : prépare un nouvel email identique au dernier envoyé
 * (même destinataire, objet et texte), à relire et envoyer depuis « Messages ».
 * Rien n'est envoyé automatiquement.
 */
export async function prepareResend(ctx: Ctx, inboxId: number): Promise<number | null> {
  const m = await ctx.db.get<{ id: number; candidate_id: number | null }>('SELECT id, candidate_id FROM inbox_messages WHERE id = ?', [inboxId]);
  if (!m?.candidate_id) return null;
  const c = await ctx.db.get<{ outcome: string | null; status: string }>('SELECT outcome, status FROM prospect_candidates WHERE id = ?', [m.candidate_id]);
  if (!c || c.outcome === 'stop' || c.status === 'oppose') return null;
  const last = await ctx.db.get<{ company_id: number | null; recipient: string; subject: string | null; body: string }>(
    "SELECT company_id, recipient, subject, body FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND status = 'envoye' AND step = 0 AND recipient IS NOT NULL ORDER BY sent_at DESC LIMIT 1",
    [m.candidate_id],
  );
  if (!last) return null;
  const pending = await ctx.db.get<{ id: number }>("SELECT id FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND step = 0 AND status IN ('brouillon','approuve')", [m.candidate_id]);
  const id = pending?.id ?? (await ctx.db.run(
    "INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, status) VALUES (?, ?, 'email', 0, ?, ?, ?, 'brouillon')",
    [m.candidate_id, last.company_id, last.recipient, last.subject, last.body],
  )).lastInsertId;
  await ctx.db.run("UPDATE inbox_messages SET status = 'traite', action = 'Nouvel envoi préparé (Messages → À envoyer)' WHERE id = ?", [inboxId]);
  return id;
}

/** Rebonds techniques à traiter (l'adresse est bonne : l'email peut être renvoyé). */
export async function technicalBounces(ctx: Ctx): Promise<number[]> {
  const rows = await ctx.db.all<{ id: number; snippet: string; bounce_type: BounceType | null }>(`SELECT id, snippet, bounce_type FROM inbox_messages WHERE ${countedBounceSql()} AND status = 'a_traiter' AND candidate_id IS NOT NULL AND duplicate_of IS NULL`);
  return rows.filter((r) => (r.bounce_type ? r.bounce_type === 'blocage' : bounceReason(r.snippet) === 'technique')).map((r) => r.id);
}

export async function inboxCount(ctx: Ctx): Promise<number> {
  return (await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM inbox_messages WHERE status = 'a_traiter'"))?.n ?? 0;
}
