/**
 * Détection des rendez-vous pris : lecture de l'adresse iCal privée de votre
 * agenda (Google Agenda, Outlook…). Un événement est rattaché à un prospect
 * contacté par l'agent quand il mentionne son adresse email, son domaine ou
 * son nom. Il crée alors un rendez-vous dans le CRM (une seule fois par
 * événement) et le statut passe à « RDV / audit ».
 */
import type { Db } from '@/lib/db';
import type { Ctx } from '../context';
import { createActivity } from '../activities';
import { autoStatus } from '../prospectStatus';
import { getSetting } from '../settings';
import { agentFetch } from './net';
import { fold } from './html';
import { displayName } from './sirene';
import { planRdvMessages } from './candidates';

export interface IcsEvent {
  uid: string;
  start: string | null; // ISO local « AAAA-MM-JJTHH:MM:SS »
  summary: string;
  description: string;
  location: string;
  attendees: string[];
  status: string;
}

function unfold(text: string): string[] {
  return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
}

function unescape(v: string): string {
  return v.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

/** Convertit une date iCal en date-heure locale (fuseau de l'ordinateur pour les heures UTC). */
export function icsDate(value: string): string | null {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', z] = m;
  if (z) {
    const dt = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
    const p = (n: number) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}T${p(dt.getHours())}:${p(dt.getMinutes())}:${p(dt.getSeconds())}`;
  }
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

export function parseIcs(text: string): IcsEvent[] {
  const out: IcsEvent[] = [];
  let cur: IcsEvent | null = null;
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') { cur = { uid: '', start: null, summary: '', description: '', location: '', attendees: [], status: '' }; continue; }
    if (line === 'END:VEVENT') { if (cur?.uid) out.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).split(';')[0].toUpperCase();
    const val = line.slice(i + 1);
    if (key === 'UID') cur.uid = val.trim();
    else if (key === 'DTSTART') cur.start = icsDate(val.trim());
    else if (key === 'SUMMARY') cur.summary = unescape(val);
    else if (key === 'DESCRIPTION') cur.description = unescape(val);
    else if (key === 'LOCATION') cur.location = unescape(val);
    else if (key === 'STATUS') cur.status = val.trim().toUpperCase();
    else if (key === 'ATTENDEE' || key === 'ORGANIZER') {
      const m = val.match(/mailto:([^\s;]+)/i);
      if (m) cur.attendees.push(m[1].toLowerCase());
    }
  }
  return out;
}

interface Target {
  candidate_id: number;
  company_id: number;
  name: string;
  emails: string[];
  domain: string;
}

async function targets(db: Db): Promise<Target[]> {
  const rows = await db.all<any>(
    `SELECT c.id, c.company_id, c.name, c.enseigne, c.email, c.website,
            (SELECT group_concat(lower(recipient), ' ') FROM outreach_drafts d WHERE d.candidate_id = c.id AND d.channel = 'email') AS rec,
            (SELECT group_concat(lower(email), ' ') FROM contacts k WHERE k.company_id = c.company_id) AS kemails
     FROM prospect_candidates c WHERE c.company_id IS NOT NULL AND c.status = 'ajoute_crm' AND IFNULL(c.outcome, '') NOT IN ('pas_interesse','stop')`,
  );
  return rows.map((r) => {
    let domain = '';
    try {
      domain = r.website ? new URL(r.website).hostname.replace(/^www\./, '') : '';
    } catch {
      domain = '';
    }
    const emails = [r.email, ...(r.rec ?? '').split(' '), ...(r.kemails ?? '').split(' ')].filter(Boolean).map((x: string) => x.toLowerCase());
    return { candidate_id: r.id, company_id: r.company_id, name: displayName(r), emails: [...new Set(emails)] as string[], domain };
  });
}

export function matchEvent(e: IcsEvent, list: Target[], ownEmail: string): Target | null {
  const hay = `${e.summary}\n${e.description}\n${e.location}`;
  const others = e.attendees.filter((a) => a !== ownEmail.toLowerCase());
  for (const t of list) {
    if (others.some((a) => t.emails.includes(a))) return t;
    if (t.domain && others.some((a) => a.endsWith('@' + t.domain))) return t;
  }
  const fh = fold(hay);
  for (const t of list) {
    const n = fold(t.name);
    if (n.length >= 5 && fh.includes(n)) return t;
    if (t.emails.some((x) => x && hay.toLowerCase().includes(x))) return t;
  }
  return null;
}

export interface CalendarSync {
  events: number;
  matched: number;
  created: number;
}

/** Lit l'agenda et crée les rendez-vous trouvés (chaque événement n'est traité qu'une fois). */
export async function syncCalendar(ctx: Ctx, now = new Date()): Promise<CalendarSync> {
  const s = await getSetting(ctx.db, 'prospecting');
  const stats: CalendarSync = { events: 0, matched: 0, created: 0 };
  if (!s.calendar_ics_url) return stats;
  const url = s.calendar_ics_url.trim().replace(/^webcals?:\/\//i, 'https://');
  const res = await agentFetch(ctx, { url, headers: { accept: 'text/calendar' }, timeout_ms: 30000, max_bytes: 5_000_000 }, 'Lecture de votre agenda (rendez-vous)');
  if (res.status !== 200 || !/BEGIN:VCALENDAR/.test(res.body.slice(0, 2000))) throw new Error(`Agenda illisible (code ${res.status}). Vérifiez l'adresse iCal dans les réglages.`);
  const own = (await getSetting(ctx.db, 'company')).email;
  const list = await targets(ctx.db);
  const from = new Date(now.getTime() - 30 * 86400000);
  for (const e of parseIcs(res.body)) {
    if (!e.start || e.status === 'CANCELLED') continue;
    if (new Date(e.start) < from) continue;
    stats.events += 1;
    if (await ctx.db.get('SELECT uid FROM agent_calendar_events WHERE uid = ?', [e.uid])) continue;
    const t = matchEvent(e, list, own);
    if (!t) continue;
    stats.matched += 1;
    await ctx.db.tx(async (tx) => {
      const actId = await createActivity(tx, { type: 'rdv', title: `Rendez-vous : ${t.name}`, company_id: t.company_id, due_at: e.start!.slice(0, 19), duration_min: 30, notes: [e.summary, e.location, 'Détecté dans votre agenda.'].filter(Boolean).join('\n'), priority: 'haute' });
      await tx.run('INSERT INTO agent_calendar_events (uid, starts_at, summary, candidate_id, company_id, activity_id) VALUES (?, ?, ?, ?, ?, ?)', [e.uid, e.start, e.summary.slice(0, 300), t.candidate_id, t.company_id, actId]);
      await tx.run("UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE candidate_id = ? AND status IN ('planifie','brouillon','approuve')", [t.candidate_id]);
      await tx.run("UPDATE activities SET status = 'annule' WHERE company_id = ? AND type = 'relance' AND status = 'a_faire' AND title LIKE 'Relance prospection%'", [t.company_id]);
      await tx.run("UPDATE prospect_candidates SET outcome = 'rdv', outcome_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [t.candidate_id]);
      await autoStatus(tx, t.company_id, 'rdv', 'rendez-vous détecté dans votre agenda');
    });
    // Rappel la veille (la confirmation est en général envoyée par l'outil de réservation).
    await planRdvMessages(ctx.db, t.candidate_id, e.start!.slice(0, 19), { confirm: false, now });
    stats.created += 1;
  }
  return stats;
}
