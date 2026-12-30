/**
 * Accueil (V2) : agrégats en lecture seule, sans duplication de données.
 * - état réel de l'agent (désactivé, suspendu, actif, en erreur) ;
 * - 4 indicateurs : CA signé du mois (signedRevenue), CA encaissé du mois
 *   (paiements), RDV qualifiés sur 30 jours (qualifications), réponses
 *   positives sur 30 jours (catégories des réponses, correction manuelle comprise) ;
 * - rendez-vous du jour, alertes financières et administratives.
 * Une donnée inconnue vaut null (affichée « — », jamais 0).
 */
import { receivedAtSql } from '@/domain/prospecting/dsn';
import type { Db } from '@/lib/db';
import { signedTotal } from '@/domain/signedRevenue';
import { getAllSettings } from '@/domain/settings';
import { microBoard } from '@/domain/micro';
import { qualificationStatus, type MeetingQualification } from '@/domain/prospecting/conversion';
import { addDays, toLocalIsoDate } from '@/lib/format';
import { POSITIVE_CATEGORIES, agentFailure, backupState, localStamp, MODE_LABELS } from './priorities';

export type AgentStateKind = 'desactive' | 'suspendu' | 'actif' | 'erreur';
export interface AgentState {
  state: AgentStateKind;
  label: string;
  detail: string;
  lastRun: { at: string; status: string } | null;
  sentToday: number;
  cap: number;
}

export const AGENT_LABELS: Record<AgentStateKind, string> = {
  desactive: 'Agent désactivé',
  suspendu: 'Agent actif · prospection suspendue',
  actif: 'Agent actif',
  erreur: 'Agent en erreur',
};

/** État réel de l'agent, cohérent avec les réglages et la dernière exécution (agent_runs). */
export async function agentState(db: Db, now = new Date()): Promise<AgentState> {
  const s = (await getAllSettings(db)).prospecting;
  const last = await db.get<{ started_at: string; status: string }>('SELECT started_at, status FROM agent_runs ORDER BY id DESC LIMIT 1');
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const sentToday = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE channel = 'email' AND status = 'envoye' AND step BETWEEN 0 AND 9 AND sent_at >= ?", [dayStart]))?.n ?? 0;
  const cap = s.daily_send_cap;
  const failure = s.enabled ? await agentFailure(db, now) : null;
  const state: AgentStateKind = !s.enabled ? 'desactive' : failure ? 'erreur' : s.sending_paused ? 'suspendu' : 'actif';
  const detail = state === 'desactive'
    ? 'Aucune recherche ni requête réseau ; aucun message n’est préparé.'
    : state === 'erreur' ? failure!
      : state === 'suspendu' ? 'Il prépare et classe les pistes ; aucun premier email ni relance ne part.'
        : 'Envois de prospection autorisés dans les plafonds du jour, toujours après votre validation.';
  return { state, label: AGENT_LABELS[state], detail, lastRun: last ? { at: last.started_at, status: last.status } : null, sentToday, cap };
}

export interface Kpi {
  /** null = inconnu (jamais compté comme zéro). */
  value: number | null;
  previous: number | null;
  /** Série mensuelle (6 mois, le dernier = mois en cours à date), pour les montants. */
  series?: number[];
  side?: string;
  unknownReason?: string;
}

export interface HomeKpis {
  signed: Kpi;
  cashed: Kpi;
  qualified: Kpi;
  positive: Kpi;
  monthLabel: string;
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function monthStart(day: string, back = 0): string {
  const [y, m] = day.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return d.toISOString().slice(0, 10);
}
function sameDayIn(start: string, day: string): string {
  const [y, m] = start.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${start.slice(0, 8)}${String(Math.min(Number(day.slice(8, 10)), last)).padStart(2, '0')}`;
}
function monthEnd(start: string): string {
  const [y, m] = start.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Encaissements (paiements enregistrés) entre deux dates incluses : même source que Finances et Objectifs. */
export async function cashedBetween(db: Db, from: string, to: string): Promise<number> {
  return (await db.get<{ v: number | null }>('SELECT SUM(amount_cents) AS v FROM payments WHERE date(paid_at) >= ? AND date(paid_at) <= ?', [from, to]))?.v ?? 0;
}

/** RDV qualifiés dont la date tombe dans la période (règle de qualification existante). */
export async function qualifiedMeetings(db: Db, from: string, to: string): Promise<{ qualified: number; held: number }> {
  const rows = await db.all<MeetingQualification>('SELECT * FROM meeting_qualifications WHERE meeting_at IS NOT NULL AND substr(meeting_at, 1, 10) BETWEEN ? AND ?', [from, to]);
  const held = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM activities WHERE type = 'rdv' AND status <> 'annule' AND substr(due_at, 1, 10) BETWEEN ? AND ?", [from, to]))?.n ?? 0;
  return { qualified: rows.filter((q) => qualificationStatus(q).qualified).length, held };
}

/** Réponses positives (une par piste) reçues dans la période, catégorie corrigée par vous comprise. */
export async function positiveReplies(db: Db, fromIso: string, toIso: string): Promise<number> {
  const cats = POSITIVE_CATEGORIES.map((c) => `'${c}'`).join(',');
  return (await db.get<{ n: number }>(
    `SELECT COUNT(DISTINCT candidate_id) AS n FROM inbox_messages WHERE category IN (${cats}) AND ${receivedAtSql()} >= ? AND ${receivedAtSql()} < ?`,
    [fromIso, toIso],
  ))?.n ?? 0;
}

export async function homeKpis(db: Db, now = new Date()): Promise<HomeKpis> {
  const day = toLocalIsoDate(now);
  const prevStart = monthStart(day, 1);
  const series: number[] = [];
  const cashSeries: number[] = [];
  for (let i = 5; i >= 0; i--) {
    const s = monthStart(day, i);
    const e = i === 0 ? day : monthEnd(s);
    series.push((await signedTotal(db, s, e)).cents);
    cashSeries.push(await cashedBetween(db, s, e));
  }
  const signedPrev = (await signedTotal(db, prevStart, sameDayIn(prevStart, day))).cents;
  const cashPrev = await cashedBetween(db, prevStart, sameDayIn(prevStart, day));
  const from30 = addDays(day, -29);
  const q = await qualifiedMeetings(db, from30, day);
  const qPrev = await qualifiedMeetings(db, addDays(day, -59), addDays(day, -30));
  const planned = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM activities WHERE type = 'rdv' AND status IN ('a_faire','en_cours') AND substr(due_at, 1, 10) = ?", [day]))?.n ?? 0;

  // Réponses positives : inconnues si la lecture des réponses n'a jamais fonctionné (aucun relevé, aucun message).
  const startIso = new Date(`${from30}T00:00:00`).toISOString();
  const endIso = new Date(now.getTime() + 1000).toISOString();
  const prevIso = new Date(`${addDays(day, -59)}T00:00:00`).toISOString();
  const sync = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_inbox_sync'");
  const anyInbox = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM inbox_messages'))?.n ?? 0;
  const readable = !!sync || anyInbox > 0;
  const firsts = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE channel = 'email' AND step = 0 AND status = 'envoye' AND sent_at >= ?", [startIso]))?.n ?? 0;
  const pos = readable ? await positiveReplies(db, startIso, endIso) : null;
  const posPrev = readable ? await positiveReplies(db, prevIso, startIso) : null;
  return {
    monthLabel: MONTHS[Number(day.slice(5, 7)) - 1],
    signed: { value: series[5], previous: signedPrev, series },
    cashed: { value: cashSeries[5], previous: cashPrev, series: cashSeries },
    qualified: { value: q.qualified, previous: qPrev.qualified, side: `sur ${q.held} RDV prévus ou tenus${planned ? ` · ${planned} aujourd’hui` : ''}` },
    positive: pos == null
      ? { value: null, previous: null, unknownReason: 'Lecture des réponses jamais effectuée : le nombre de réponses positives est inconnu.' }
      : { value: pos, previous: posPrev, side: `sur ${firsts} premier${firsts > 1 ? 's' : ''} email${firsts > 1 ? 's' : ''} acceptés par le serveur` },
  };
}

export interface AgendaItem {
  id: number;
  time: string;
  durationMin: number | null;
  title: string;
  company: string | null;
  companyId: number | null;
  mode: string | null;
  location: string | null;
  type: string;
}

/** Rendez-vous et réunions du jour (activités), dans l'ordre horaire. */
export async function todayAgenda(db: Db, now = new Date()): Promise<AgendaItem[]> {
  const day = toLocalIsoDate(now);
  const rows = await db.all<{ id: number; due_at: string; duration_min: number | null; title: string; company_name: string | null; company_id: number | null; meeting_mode: string | null; location: string | null; type: string }>(
    `SELECT a.id, a.due_at, a.duration_min, a.title, c.name AS company_name, a.company_id, a.meeting_mode, a.location, a.type
       FROM activities a LEFT JOIN companies c ON c.id = a.company_id
      WHERE a.type IN ('rdv','reunion') AND a.status <> 'annule' AND substr(a.due_at, 1, 10) = ? ORDER BY a.due_at`,
    [day],
  );
  return rows.map((r) => ({ id: r.id, time: r.due_at.slice(11, 16), durationMin: r.duration_min, title: r.title, company: r.company_name, companyId: r.company_id, mode: r.meeting_mode ? MODE_LABELS[r.meeting_mode] ?? r.meeting_mode : null, location: r.location, type: r.type }));
}

export interface HomeAlert { level: 'info' | 'warning' | 'danger' | 'ok'; text: string; route: string | null }

/** Alertes financières et administratives (micro-entreprise, sauvegarde). */
export async function homeAlerts(db: Db, now = new Date()): Promise<HomeAlert[]> {
  const out: HomeAlert[] = [];
  const all = await getAllSettings(db);
  const mb = await microBoard(db, toLocalIsoDate(now));
  for (const a of mb.alerts) out.push({ level: a.level, text: a.text, route: '/finances/micro-entreprise' });
  const b = await backupState(db, all.backup.last_auto_at, now);
  if (b.last) out.push({ level: b.stale ? 'warning' : 'ok', text: `Dernière sauvegarde : ${b.last.slice(0, 10).split('-').reverse().join('/')}${b.stale ? ' (plus de 7 jours)' : ''}`, route: '/parametres/sauvegardes' });
  else out.push({ level: b.stale ? 'warning' : 'info', text: 'Aucune sauvegarde effectuée pour l’instant.', route: '/parametres/sauvegardes' });
  return out;
}

/** Salutation (prénom du gérant s'il est connu). */
export async function greeting(db: Db, now = new Date()): Promise<{ hello: string; date: string; time: string }> {
  const manager = (await getAllSettings(db)).company.manager?.trim() ?? '';
  const first = manager.split(/\s+/)[0] ?? '';
  const h = now.getHours();
  const hello = `${h >= 18 ? 'Bonsoir' : 'Bonjour'}${first ? ` ${first}` : ''}`;
  const date = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return { hello, date: date.charAt(0).toUpperCase() + date.slice(1), time: localStamp(now).slice(11, 16) };
}
