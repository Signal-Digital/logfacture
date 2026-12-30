/**
 * Avis de non-distribution (rebonds) : lecture de la partie technique
 * (RFC 3464 : Action, Status, Final-Recipient, Diagnostic-Code), classement
 * prudent et rattachement exact à l'email envoyé.
 *
 * Classement :
 * - definitif  : boîte ou domaine inexistant prouvé (5.1.x, « user unknown », « address not found »…) → adresse exclue ;
 * - incertain  : échec sans motif exploitable (texte générique, 5.2.1, 5.4.x…) → quarantaine ;
 * - temporaire : boîte pleine, quota, échec temporaire final (5.2.2, 4.x.x) → quarantaine ;
 * - blocage    : refus antispam / politique / authentification (5.7.x) → quarantaine et suspension préventive ;
 * - retard     : avis de retard (le serveur réessaie) → aucun effet, non compté ;
 * - lecture    : accusé de lecture → aucun effet, non compté ;
 * - non_rebond : avis de remise réussie → aucun effet, non compté.
 */
import type { InboxMessage } from '@/lib/services';

export type BounceType = 'definitif' | 'incertain' | 'temporaire' | 'blocage' | 'retard' | 'lecture' | 'non_rebond';

/** Types comptés comme échecs (les autres ne sont pas des rebonds). */
export const COUNTED_BOUNCE_TYPES: BounceType[] = ['definitif', 'incertain', 'temporaire', 'blocage'];

export const BOUNCE_TYPE_LABELS: Record<BounceType, string> = {
  definitif: 'Échec définitif (adresse inexistante)',
  incertain: 'Échec au motif incertain',
  temporaire: 'Échec temporaire (boîte pleine, indisponible)',
  blocage: 'Refus du serveur (filtrage, réputation)',
  retard: 'Retard de remise (le serveur réessaie)',
  lecture: 'Accusé de lecture',
  non_rebond: 'Avis de remise réussie',
};

/** Condition SQL : rebond réellement compté (les anciens rebonds non analysés comptent comme incertains). */
export function countedBounceSql(alias = ''): string {
  const a = alias ? `${alias}.` : '';
  return `(${a}kind = 'rebond' AND COALESCE(${a}bounce_type, 'incertain') IN ('definitif','incertain','temporaire','blocage'))`;
}

export interface DsnFields {
  action: string | null;
  status: string | null;
  diagnostic: string | null;
  recipients: string[];
  messageIds: string[];
}

export interface DsnAnalysis {
  type: BounceType;
  status: string | null;
  diagnostic: string | null;
  recipients: string[];
  messageIds: string[];
  /** Explication courte du classement. */
  evidence: string;
}

export function normalizeEmail(e: string | null | undefined): string {
  return (e ?? '').trim().replace(/^<|>$/g, '').trim().toLowerCase();
}

const EMAIL_RE = /(?<![a-z0-9._%+'-])[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?![a-z0-9-])/gi;
const STATUS_RE = /(?<![\d.])([245])\.(\d{1,3})\.(\d{1,3})(?![\d.])/;

/** Champs RFC 3464 (et Message-ID d'origine) d'un texte d'avis. Les lignes repliées sont rattachées. */
export function parseDsnFields(raw: string): DsnFields {
  const lines = raw.replace(/\r/g, '').split('\n');
  const unfolded: string[] = [];
  for (const l of lines) {
    if (/^[ \t]+\S/.test(l) && unfolded.length) unfolded[unfolded.length - 1] += ` ${l.trim()}`;
    else unfolded.push(l);
  }
  const out: DsnFields = { action: null, status: null, diagnostic: null, recipients: [], messageIds: [] };
  for (const l of unfolded) {
    const m = l.match(/^\s*([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'action' && !out.action) out.action = val.toLowerCase();
    else if (key === 'status' && !out.status) out.status = val.match(STATUS_RE)?.[0] ?? null;
    else if (key === 'diagnostic-code' && !out.diagnostic) out.diagnostic = val.slice(0, 500);
    else if (key === 'final-recipient' || key === 'original-recipient' || key === 'x-failed-recipients') {
      for (const e of val.replace(/^rfc822\s*;/i, '').match(EMAIL_RE) ?? []) {
        const n = normalizeEmail(e);
        if (!out.recipients.includes(n)) out.recipients.push(n);
      }
    } else if (key === 'message-id') {
      const id = val.match(/<[^>\s]+>/)?.[0];
      if (id && !out.messageIds.includes(id)) out.messageIds.push(id);
    }
  }
  return out;
}

/** Texte de l'avis sans la liste générique des « raisons possibles » (qui cite toutes les causes à la fois). */
export function withoutBoilerplate(text: string): string {
  return text
    .replace(/possible reasons?\s*:[\s\S]*?(?=what you can do\s*:|$)/gi, ' ')
    .replace(/what you can do\s*:[\s\S]*$/gi, ' ')
    .replace(/raisons? possibles?\s*:[\s\S]*?(?=que faire\s*:|$)/gi, ' ');
}

const DEF_TEXT = /user unknown|unknown user|no such (user|mailbox|recipient|address)|does ?n[o']t exist|address not found|nosuchuser|mailbox not found|invalid (recipient|mailbox|address)|recipient (address )?rejected: ?(user unknown|unknown|invalid)|adresse introuvable|n'existe pas|destinataire inconnu|utilisateur inconnu|host or domain name not found|domain (name )?not found|unrouteable address|no mx (record|host)|nxdomain|account (has been )?disabled|this account has been (disabled|deleted)/i;
const TEMP_TEXT = /mailbox (is )?full|over ?quota|quota exceeded|exceeded (the )?(storage|quota)|insufficient storage|bo[iî]te (aux lettres )?pleine|try again later|temporar(il)?y (deferred|rejected|failed)|greylist/i;
const BLOCK_TEXT = /spam|blocked|block ?list|black ?list|listed (at|in|on)|reputation|r[ée]putation|policy|politique|dmarc|\bspf\b|dkim|unauthenticated|not authenticated|rejected (by|due to) (policy|content)|content rejected/i;
const DELAY_SUBJECT = /\(delay\)|delayed|delay(ed)? (notification|warning)|warning:.*delay|remise diff[ée]r[ée]e|retard/i;
const DELAY_TEXT = /will (continue to )?retry|still trying|has not (yet )?been delivered|not yet been delivered|delivery (has been )?delayed|nouvelle tentative|sera retent/i;
const FAIL_TEXT = /could not be delivered|undeliverable|delivery (has )?failed|permanent(ly)? (error|failure)|giving up|n'a pas pu [êe]tre remis|non remis|[ée]chec (de la )?(remise|livraison)/i;
const MDN_TYPE = /report-type\s*=\s*"?disposition-notification/i;

function typeFromStatus(status: string): BounceType {
  const [cls, subj, det] = status.split('.').map(Number);
  if (cls === 2) return 'non_rebond';
  if (cls === 4) return 'temporaire';
  if (subj === 1) {
    if ([0, 1, 2, 3, 6, 10].includes(det)) return 'definitif';
    if (det === 7 || det === 8) return 'blocage';
    return 'incertain';
  }
  if (subj === 2) return det === 2 ? 'temporaire' : 'incertain';
  if (subj === 7) return 'blocage';
  return 'incertain';
}

/** Classe un message reconnu comme notification de serveur (rebond, retard, accusé de lecture). */
export function analyzeDsn(m: Pick<InboxMessage, 'subject' | 'text' | 'content_type'> & { dsn?: string }): DsnAnalysis {
  const dsnRaw = m.dsn ?? '';
  const fromPart = parseDsnFields(dsnRaw);
  const fromText = parseDsnFields(m.text);
  const f: DsnFields = {
    action: fromPart.action ?? fromText.action,
    status: fromPart.status ?? fromText.status,
    diagnostic: fromPart.diagnostic ?? fromText.diagnostic,
    recipients: fromPart.recipients.length ? fromPart.recipients : fromText.recipients,
    messageIds: [...new Set([...fromPart.messageIds, ...fromText.messageIds])],
  };
  const base = { status: f.status, diagnostic: f.diagnostic, recipients: f.recipients, messageIds: f.messageIds };

  if (MDN_TYPE.test(m.content_type) || /^\s*(lu|read|read receipt|accus[ée] de lecture)\s*:/i.test(m.subject)) {
    return { ...base, type: 'lecture', evidence: 'Accusé de lecture : le message a été ouvert, ce n’est pas un échec.' };
  }
  if (f.action === 'delayed') return { ...base, type: 'retard', evidence: 'Avis de retard (Action: delayed) : le serveur réessaie.' };
  if (f.action && ['delivered', 'relayed', 'expanded'].includes(f.action)) return { ...base, type: 'non_rebond', evidence: `Avis de remise (Action: ${f.action}).` };

  const clean = withoutBoilerplate(m.text);
  const diag = f.diagnostic ?? '';
  const status = f.status ?? diag.match(STATUS_RE)?.[0] ?? clean.match(STATUS_RE)?.[0] ?? null;
  const why = (t: BounceType, e: string): DsnAnalysis => ({ ...base, status, type: t, evidence: e });

  if (status) {
    let t = typeFromStatus(status);
    if (t === 'temporaire' && status.startsWith('4.') && f.action !== 'failed' && (DELAY_SUBJECT.test(m.subject) || DELAY_TEXT.test(clean))) {
      return why('retard', `Code ${status} temporaire avec avis de retard : le serveur réessaie.`);
    }
    if (t === 'incertain' && DEF_TEXT.test(diag)) t = 'definitif';
    else if (t === 'incertain' && BLOCK_TEXT.test(diag)) t = 'blocage';
    else if (t === 'incertain' && TEMP_TEXT.test(diag)) t = 'temporaire';
    return why(t, `Code SMTP ${status}${diag ? ` (${diag.slice(0, 120)})` : ''}.`);
  }
  if ((DELAY_SUBJECT.test(m.subject) || DELAY_TEXT.test(clean)) && f.action !== 'failed' && !FAIL_TEXT.test(clean)) {
    return why('retard', 'Avis de retard : le serveur réessaie, ce n’est pas un échec.');
  }
  const probe = `${diag}\n${clean}`;
  if (DEF_TEXT.test(probe)) return why('definitif', `Adresse ou domaine inexistant : « ${probe.match(DEF_TEXT)![0]} ».`);
  if (BLOCK_TEXT.test(probe)) return why('blocage', `Refus du serveur : « ${probe.match(BLOCK_TEXT)![0]} ».`);
  if (TEMP_TEXT.test(probe)) return why('temporaire', `Échec temporaire : « ${probe.match(TEMP_TEXT)![0]} ».`);
  return why('incertain', 'Échec de remise sans code ni motif exploitable : quarantaine, l’adresse n’est pas déclarée inexistante.');
}

export interface SentTarget {
  candidate_id: number;
  recipient: string;
  message_id: string | null;
}

/** Adresses citées dans le texte (bornes de mot strictes : « info.contact@x » n'est pas « contact@x »). */
export function emailsIn(text: string): string[] {
  return [...new Set((text.match(EMAIL_RE) ?? []).map(normalizeEmail))];
}

/**
 * Rattache un avis au prospect : 1) Message-ID de l'email d'origine, 2) destinataire
 * déclaré par le serveur (Final-Recipient), 3) adresse citée telle quelle dans le texte.
 * Égalité exacte uniquement. `targets` : les envois les plus récents d'abord.
 */
export function matchBounce(a: DsnAnalysis, text: string, targets: SentTarget[]): { candidate_id: number; recipient: string } | null {
  for (const id of a.messageIds) {
    const t = targets.find((x) => x.message_id && x.message_id === id);
    if (t) return { candidate_id: t.candidate_id, recipient: normalizeEmail(t.recipient) };
  }
  for (const r of a.recipients) {
    const t = targets.find((x) => normalizeEmail(x.recipient) === r);
    if (t) return { candidate_id: t.candidate_id, recipient: r };
  }
  const cited = emailsIn(text);
  for (const t of targets) if (cited.includes(normalizeEmail(t.recipient))) return { candidate_id: t.candidate_id, recipient: normalizeEmail(t.recipient) };
  return null;
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const ZONES: Record<string, number> = { UT: 0, UTC: 0, GMT: 0, Z: 0, EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420, CET: 60, CEST: 120 };

/**
 * Date d'en-tête email (RFC 5322 : « Wed, 30 Dec 2026 13:18:50 +0100 ») ou ISO → ISO UTC.
 * Renvoie null si la date est illisible.
 */
export function headerDateToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().replace(/\s*\([^)]*\)\s*$/, '');
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const m = s.match(/^(?:[A-Za-z]{3},?\s*)?(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4}|[A-Za-z]{1,5})?/);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon !== undefined) {
      let y = Number(m[3]);
      if (y < 100) y += y < 50 ? 2000 : 1900;
      let offset = 0;
      const z = m[7];
      if (z && /^[+-]\d{4}$/.test(z)) offset = (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5)));
      else if (z) offset = ZONES[z.toUpperCase()] ?? 0;
      const t = Date.UTC(y, mon, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)) - offset * 60000;
      return Number.isNaN(t) ? null : new Date(t).toISOString();
    }
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/**
 * Date de réception utilisable en SQL : date ISO calculée (`received_iso`), sinon la
 * date d'origine si elle est déjà au format ISO, sinon la date d'enregistrement.
 */
export function receivedAtSql(alias = ''): string {
  const a = alias ? `${alias}.` : '';
  return `COALESCE(${a}received_iso, CASE WHEN ${a}received_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*' THEN ${a}received_at END, ${a}created_at)`;
}
