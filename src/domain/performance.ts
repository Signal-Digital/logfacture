/**
 * Performance commerciale : objectifs et progression, statistiques,
 * célébrations, et tableau « Aujourd'hui ». Lecture seule sur les données
 * du CRM (aucune modification), sauf la mémoire des célébrations affichées.
 */
import type { Db } from '@/lib/db';
import { addDays, today as todayIso } from '@/lib/format';
import { getSetting, setSetting, type GoalSettings } from './settings';
import { WON_WITHOUT_QUOTE } from './pipeline';
import { signedTotal } from './signedRevenue';

// ---------- Périodes ----------

/** Lundi de la semaine (date locale AAAA-MM-JJ). */
export function weekStart(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  const wd = (d.getDay() + 6) % 7; // lundi = 0
  return addDays(day, -wd);
}

export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** Numéro de semaine ISO (clé de célébration). */
export function isoWeekKey(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  const target = new Date(d);
  target.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const week = 1 + Math.round(((target.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
  return `${target.getFullYear()}-S${String(week).padStart(2, '0')}`;
}

const n = async (db: Db, sql: string, p: (string | number)[] = []) => (await db.get<{ n: number }>(sql, p))?.n ?? 0;

// ---------- Compteurs ----------

/** Prises de contact entre deux dates incluses : emails et appels réalisés, messages LinkedIn envoyés. */
export async function countContacts(db: Db, from: string, to: string): Promise<number> {
  const acts = await n(db, "SELECT COUNT(*) AS n FROM activities WHERE type IN ('email','appel') AND status = 'fait' AND date(COALESCE(done_at, created_at), 'localtime') BETWEEN ? AND ?", [from, to]);
  const li = await n(db, "SELECT COUNT(*) AS n FROM outreach_drafts WHERE channel = 'linkedin' AND status = 'envoye' AND date(sent_at, 'localtime') BETWEEN ? AND ?", [from, to]);
  return acts + li;
}

export async function countRdv(db: Db, from: string, to: string): Promise<number> {
  return n(db, "SELECT COUNT(*) AS n FROM activities WHERE type = 'rdv' AND status <> 'annule' AND date(created_at, 'localtime') BETWEEN ? AND ?", [from, to]);
}

export async function countQuotesSent(db: Db, from: string, to: string): Promise<number> {
  return n(db, "SELECT COUNT(*) AS n FROM quotes WHERE sent_at IS NOT NULL AND date(sent_at, 'localtime') BETWEEN ? AND ?", [from, to]);
}

export async function signedRevenue(db: Db, from: string, to: string): Promise<{ count: number; cents: number }> {
  return signedTotal(db, from, to);
}

// ---------- Objectifs ----------

export interface GoalProgress {
  key: 'contacts' | 'rdv' | 'devis' | 'ca';
  label: string;
  period: string;
  done: number;
  target: number;
  money?: boolean;
  reached: boolean;
  /** Clé unique de la période (célébration une seule fois). */
  celebrationKey: string;
}

export async function goalsProgress(db: Db, day = todayIso(), goals?: GoalSettings): Promise<GoalProgress[]> {
  const g = goals ?? (await getSetting(db, 'goals'));
  const ws = weekStart(day);
  const ms = monthStart(day);
  const contacts = await countContacts(db, day, day);
  const rdv = await countRdv(db, ws, addDays(ws, 6));
  const quotes = await countQuotesSent(db, ms, day);
  const ca = await signedRevenue(db, ms, day);
  const mk = (key: GoalProgress['key'], label: string, period: string, done: number, target: number, ck: string, money = false): GoalProgress => ({
    key, label, period, done, target, money, reached: target > 0 && done >= target, celebrationKey: ck,
  });
  return [
    mk('contacts', 'Prises de contact', "aujourd'hui", contacts, g.daily_contacts, `jour:${day}:contacts`),
    mk('rdv', 'Rendez-vous obtenus', 'cette semaine', rdv, g.weekly_rdv, `semaine:${isoWeekKey(day)}:rdv`),
    mk('devis', 'Devis envoyés', 'ce mois-ci', quotes, g.monthly_quotes, `mois:${day.slice(0, 7)}:devis`),
    mk('ca', 'Chiffre signé', 'ce mois-ci', ca.cents, g.monthly_signed_cents, `mois:${day.slice(0, 7)}:ca`, true),
  ];
}

// ---------- Statistiques ----------

export interface PerfStats {
  from: string;
  to: string;
  contacts: number;
  prospectsContacted: number;
  replies: number;
  rdv: number;
  quotesSent: number;
  quotesSigned: number;
  signedCents: number;
  replyRate: number | null;
  rdvRate: number | null;
  signRate: number | null;
}

const rate = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export async function performanceStats(db: Db, days = 30, day = todayIso()): Promise<PerfStats> {
  const from = addDays(day, -(days - 1));
  const contacts = await countContacts(db, from, day);
  const prospectsContacted = await n(db, "SELECT COUNT(DISTINCT candidate_id) AS n FROM outreach_drafts WHERE status = 'envoye' AND date(sent_at, 'localtime') BETWEEN ? AND ?", [from, day]);
  const replies = await n(db, "SELECT COUNT(*) AS n FROM prospect_candidates WHERE outcome IS NOT NULL AND date(outcome_at, 'localtime') BETWEEN ? AND ?", [from, day]);
  const rdv = await countRdv(db, from, day);
  const quotesSent = await countQuotesSent(db, from, day);
  const signed = await signedRevenue(db, from, day);
  // Taux de rendez-vous rapporté aux entreprises contactées (toutes sources).
  const companiesContacted = await n(db, "SELECT COUNT(DISTINCT company_id) AS n FROM activities WHERE company_id IS NOT NULL AND type IN ('email','appel') AND status = 'fait' AND date(COALESCE(done_at, created_at), 'localtime') BETWEEN ? AND ?", [from, day]);
  return {
    from, to: day, contacts, prospectsContacted, replies, rdv, quotesSent, quotesSigned: signed.count, signedCents: signed.cents,
    replyRate: rate(replies, prospectsContacted),
    rdvRate: rate(rdv, Math.max(companiesContacted, prospectsContacted)),
    signRate: rate(signed.count, quotesSent),
  };
}

// ---------- Aujourd'hui ----------

export interface TodayItem {
  id: number;
  kind: 'activite' | 'rdv';
  title: string;
  company_id: number | null;
  company_name: string | null;
  due_at: string | null;
  late: boolean;
  type: string;
}

export interface TodayBoard {
  day: string;
  todo: TodayItem[];
  rdvToday: TodayItem[];
  rdvUpcoming: TodayItem[];
  toValidate: number;
  toSend: number;
  awaitingSignature: { id: number; number: string; company_name: string; total_ht_cents: number; sent_at: string | null }[];
  overdueInvoices: { count: number; cents: number };
}

export async function todayBoard(db: Db, day = todayIso()): Promise<TodayBoard> {
  const rows = await db.all<any>(
    `SELECT a.id, a.type, a.title, a.company_id, c.name AS company_name, a.due_at
     FROM activities a LEFT JOIN companies c ON c.id = a.company_id
     WHERE a.status IN ('a_faire','en_cours') AND a.due_at IS NOT NULL AND date(a.due_at) <= ? AND a.type <> 'rdv'
     ORDER BY a.due_at LIMIT 50`,
    [day],
  );
  const todo: TodayItem[] = rows.map((r) => ({ ...r, kind: 'activite', late: r.due_at.slice(0, 10) < day }));
  const rdvRows = await db.all<any>(
    `SELECT a.id, a.type, a.title, a.company_id, c.name AS company_name, a.due_at
     FROM activities a LEFT JOIN companies c ON c.id = a.company_id
     WHERE a.type = 'rdv' AND a.status IN ('a_faire','en_cours') AND a.due_at IS NOT NULL AND date(a.due_at) BETWEEN ? AND ?
     ORDER BY a.due_at LIMIT 20`,
    [day, addDays(day, 7)],
  );
  const rdv: TodayItem[] = rdvRows.map((r) => ({ ...r, kind: 'rdv', late: false }));
  const awaitingSignature = await db.all<any>(
    `SELECT q.id, q.number, c.name AS company_name, q.total_ht_cents, q.sent_at FROM quotes q JOIN companies c ON c.id = q.company_id
     WHERE q.status IN ('envoye','attente_signature') AND q.archived_at IS NULL ORDER BY q.sent_at LIMIT 10`,
  );
  const { receivablesAging } = await import('./reports');
  const late = (await receivablesAging(db)).invoices.filter((i) => i.due_date && i.due_date < day);
  const overdue = { c: late.length, s: late.reduce((a, i) => a + i.due_cents, 0) };
  return {
    day,
    todo,
    rdvToday: rdv.filter((r) => r.due_at!.slice(0, 10) === day),
    rdvUpcoming: rdv.filter((r) => r.due_at!.slice(0, 10) > day),
    toValidate: await n(db, "SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'qualifie'"),
    toSend: await n(db, "SELECT COUNT(*) AS n FROM outreach_drafts WHERE status IN ('brouillon','approuve')"),
    awaitingSignature,
    overdueInvoices: { count: overdue?.c ?? 0, cents: overdue?.s ?? 0 },
  };
}

// ---------- Célébrations ----------

export interface Celebration {
  key: string;
  kind: 'objectif' | 'rdv' | 'signature';
  title: string;
  detail: string;
}

interface CelebrationMemory {
  since: string;
  seen: string[];
}

async function memory(db: Db): Promise<CelebrationMemory> {
  const row = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_celebrations'");
  if (row) {
    try {
      return JSON.parse(row.value);
    } catch {
      /* mémoire illisible : on repart de maintenant */
    }
  }
  const m = { since: new Date().toISOString(), seen: [] };
  await db.run("INSERT INTO settings (key, value) VALUES ('_celebrations', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify(m)]);
  return m;
}

const fmtEuro = (c: number) => `${Math.round(c / 100).toLocaleString('fr-FR')} €`;

/**
 * Bonnes nouvelles à fêter, jamais deux fois : objectif atteint, rendez-vous
 * obtenu, devis signé. Seuls les événements postérieurs à la première
 * utilisation sont pris en compte (pas de rattrapage de l'historique).
 */
export async function pendingCelebrations(db: Db, day = todayIso()): Promise<Celebration[]> {
  const g = await getSetting(db, 'goals');
  if (!g.celebrations) return [];
  const m = await memory(db);
  const seen = new Set(m.seen);
  const out: Celebration[] = [];
  for (const p of await goalsProgress(db, day, g)) {
    if (p.reached && !seen.has(p.celebrationKey)) {
      out.push({ key: p.celebrationKey, kind: 'objectif', title: `Objectif atteint : ${p.label.toLowerCase()} ${p.period} !`, detail: p.money ? `${fmtEuro(p.done)} signés pour un objectif de ${fmtEuro(p.target)}.` : `${p.done} sur ${p.target}. Bravo !` });
    }
  }
  const signed = await db.all<any>("SELECT q.id, q.number, q.total_ht_cents, c.name FROM quotes q JOIN companies c ON c.id = q.company_id WHERE q.accepted_at IS NOT NULL AND q.accepted_at > ? ORDER BY q.accepted_at", [m.since]);
  for (const q of signed) {
    const key = `devis:${q.id}`;
    if (!seen.has(key)) out.push({ key, kind: 'signature', title: `Devis signé : ${q.name} !`, detail: `${q.number} — ${fmtEuro(q.total_ht_cents)} HT.` });
  }
  const contracts = await db.all<any>("SELECT g.id, g.title, c.name FROM agreements g JOIN companies c ON c.id = g.company_id WHERE g.status = 'signe' AND g.archived_at IS NULL AND g.signed_at > ? ORDER BY g.signed_at", [m.since]);
  for (const g of contracts) {
    const key = `contrat:${g.id}`;
    if (!seen.has(key)) out.push({ key, kind: 'signature', title: `Contrat signé : ${g.name} !`, detail: g.title });
  }
  const wins = await db.all<any>(`SELECT o.id, o.amount_cents, c.name ${WON_WITHOUT_QUOTE} AND o.closed_at > ? ORDER BY o.closed_at`, [m.since]);
  for (const w of wins) {
    const key = `gain:${w.id}`;
    if (!seen.has(key)) out.push({ key, kind: 'signature', title: `Client gagné : ${w.name} !`, detail: w.amount_cents ? `${fmtEuro(w.amount_cents)} HT signés.` : 'Bravo pour cette signature !' });
  }
  const rdv = await db.all<any>("SELECT a.id, c.name FROM activities a LEFT JOIN companies c ON c.id = a.company_id WHERE a.type = 'rdv' AND a.status <> 'annule' AND a.created_at > ? ORDER BY a.created_at", [m.since]);
  for (const r of rdv) {
    const key = `rdv:${r.id}`;
    if (!seen.has(key)) out.push({ key, kind: 'rdv', title: `Rendez-vous décroché${r.name ? ` avec ${r.name}` : ''} !`, detail: 'Une étape de plus vers la signature.' });
  }
  return out;
}

export async function acknowledgeCelebrations(db: Db, keys: string[]): Promise<void> {
  if (!keys.length) return;
  const m = await memory(db);
  const seen = [...new Set([...m.seen, ...keys])].slice(-500);
  await db.run("UPDATE settings SET value = ? WHERE key = '_celebrations'", [JSON.stringify({ ...m, seen })]);
}

export async function saveGoals(db: Db, g: GoalSettings): Promise<void> {
  for (const k of ['daily_contacts', 'weekly_rdv', 'monthly_quotes', 'monthly_signed_cents'] as const) {
    if (!Number.isFinite(g[k]) || g[k] < 0) throw new Error('Objectif invalide.');
  }
  await setSetting(db, 'goals', g);
}
