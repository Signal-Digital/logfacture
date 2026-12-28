/**
 * Temps passé (V2, lot 6) : saisies manuelles et minuteur optionnel, table
 * `time_entries` (migration 15, `ended_at` en migration 20).
 *
 * Règles :
 *  - la saisie manuelle est la voie normale ; le minuteur ne démarre jamais seul ;
 *  - un seul minuteur en cours à la fois : son heure de début est enregistrée
 *    en base, il survit donc à la navigation et au redémarrage ;
 *  - un temps jamais saisi est INCONNU (null), jamais compté comme zéro.
 */
import type { Db } from '@/lib/db';
import { BusinessError, assert } from '@/domain/context';
import { today } from '@/lib/format';

export type TimeCategory = 'production' | 'administratif' | 'commercial';

export const TIME_CATEGORIES: { key: TimeCategory; label: string }[] = [
  { key: 'production', label: 'Production' },
  { key: 'administratif', label: 'Administratif' },
  { key: 'commercial', label: 'Commercial' },
];

export interface TimeEntry {
  id: number;
  project_id: number | null;
  activity_id: number | null;
  date: string;
  minutes: number;
  category: TimeCategory | null;
  note: string | null;
  source: 'manuel' | 'minuteur';
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
}

export interface TimeEntryRow extends TimeEntry {
  task_title: string | null;
  project_name: string | null;
}

/** Durée lisible : 90 → « 1 h 30 », 45 → « 0 h 45 », 120 → « 2 h ». */
export function formatMinutes(min: number | null | undefined): string {
  if (min == null) return 'inconnu';
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}

/**
 * Lecture d'une durée saisie : « 1 h 30 », « 1h30 », « 1:30 », « 1,5 » (heures),
 * « 90 min », « 45 » (minutes si sans unité et > 12, heures sinon). Null si illisible.
 */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+) ?h ?(\d{1,2})?(?: ?min)?$/))) return Number(m[1]) * 60 + Number(m[2] ?? 0);
  if ((m = s.match(/^(\d+):(\d{2})$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d+) ?(?:min|mn|m)$/))) return Number(m[1]);
  if ((m = s.match(/^(\d+(?:[.,]\d+)?) ?h$/))) return Math.round(Number(m[1].replace(',', '.')) * 60);
  if ((m = s.match(/^(\d+(?:[.,]\d+)?)$/))) {
    const n = Number(m[1].replace(',', '.'));
    if (!Number.isFinite(n)) return null;
    return Number.isInteger(n) && n > 12 ? n : Math.round(n * 60);
  }
  return null;
}

export interface TimeEntryInput {
  project_id?: number | null;
  activity_id?: number | null;
  date?: string;
  minutes: number;
  category?: TimeCategory | null;
  note?: string | null;
}

async function checkTask(db: Db, projectId: number | null, activityId: number | null | undefined) {
  if (!activityId) return;
  const a = await db.get<{ project_id: number | null }>('SELECT project_id FROM activities WHERE id = ?', [activityId]);
  assert(a, 'Tâche introuvable.');
  if (projectId != null) assert(a.project_id === projectId, "Cette tâche n'appartient pas au projet.");
}

export async function addTimeEntry(db: Db, input: TimeEntryInput): Promise<number> {
  assert(Number.isFinite(input.minutes) && input.minutes > 0, 'La durée doit être supérieure à zéro.');
  assert(input.minutes <= 24 * 60, 'Une saisie ne peut pas dépasser 24 heures.');
  const date = input.date ?? today();
  assert(/^\d{4}-\d{2}-\d{2}$/.test(date), 'Date invalide.');
  await checkTask(db, input.project_id ?? null, input.activity_id);
  const r = await db.run(
    `INSERT INTO time_entries (project_id, activity_id, date, minutes, category, note, source) VALUES (?, ?, ?, ?, ?, ?, 'manuel')`,
    [input.project_id ?? null, input.activity_id ?? null, date, Math.round(input.minutes), input.category ?? null, input.note?.trim() || null],
  );
  return r.lastInsertId;
}

export async function deleteTimeEntry(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM time_entries WHERE id = ?', [id]);
}

const RUNNING = "source = 'minuteur' AND ended_at IS NULL";

export interface RunningTimer {
  id: number;
  project_id: number | null;
  activity_id: number | null;
  category: TimeCategory | null;
  started_at: string;
  project_name: string | null;
  task_title: string | null;
}

export async function getRunningTimer(db: Db): Promise<RunningTimer | null> {
  const r = await db.get<RunningTimer>(
    `SELECT t.id, t.project_id, t.activity_id, t.category, t.started_at, p.name AS project_name, a.title AS task_title
       FROM time_entries t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN activities a ON a.id = t.activity_id
      WHERE t.source = 'minuteur' AND t.ended_at IS NULL ORDER BY t.id DESC LIMIT 1`,
  );
  return r ?? null;
}

/** Démarre le minuteur (uniquement à la demande). Refusé si un minuteur tourne déjà. */
export async function startTimer(db: Db, input: { project_id: number | null; activity_id?: number | null; category?: TimeCategory | null }, now = new Date()): Promise<number> {
  return db.tx(async (t) => {
    const running = await t.get<{ id: number }>(`SELECT id FROM time_entries WHERE ${RUNNING}`);
    if (running) throw new BusinessError('Un minuteur est déjà en cours : arrêtez-le avant d’en démarrer un autre.');
    await checkTask(t, input.project_id, input.activity_id);
    const r = await t.run(
      `INSERT INTO time_entries (project_id, activity_id, date, minutes, category, source, started_at) VALUES (?, ?, ?, 0, ?, 'minuteur', ?)`,
      [input.project_id, input.activity_id ?? null, localDate(now), input.category ?? null, now.toISOString()],
    );
    return r.lastInsertId;
  });
}

function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Minutes écoulées depuis le démarrage (arrondi à la minute la plus proche). */
export function elapsedMinutes(startedAt: string, now = new Date()): number {
  return Math.max(0, Math.round((now.getTime() - new Date(startedAt).getTime()) / 60000));
}

/**
 * Arrête le minuteur et enregistre la durée (par défaut le temps écoulé ; la
 * durée peut être corrigée, par exemple après un redémarrage).
 */
export async function stopTimer(db: Db, id: number, opts: { minutes?: number; note?: string | null; activity_id?: number | null; category?: TimeCategory | null } = {}, now = new Date()): Promise<number> {
  return db.tx(async (t) => {
    const e = await t.get<TimeEntry>(`SELECT * FROM time_entries WHERE id = ? AND ${RUNNING}`, [id]);
    assert(e, 'Aucun minuteur en cours.');
    const minutes = Math.round(opts.minutes ?? elapsedMinutes(e.started_at!, now));
    assert(minutes > 0, 'La durée doit être supérieure à zéro : abandonnez le minuteur si aucun temps n’est à enregistrer.');
    assert(minutes <= 24 * 60, 'Une saisie ne peut pas dépasser 24 heures.');
    if ('activity_id' in opts) await checkTask(t, e.project_id, opts.activity_id);
    await t.run(
      `UPDATE time_entries SET minutes = ?, ended_at = ?, note = COALESCE(?, note), activity_id = ?, category = ? WHERE id = ?`,
      [minutes, now.toISOString(), opts.note?.trim() || null, 'activity_id' in opts ? opts.activity_id ?? null : e.activity_id, 'category' in opts ? opts.category ?? null : e.category, id],
    );
    return minutes;
  });
}

/** Abandonne le minuteur en cours sans rien enregistrer. */
export async function cancelTimer(db: Db, id: number): Promise<void> {
  await db.run(`DELETE FROM time_entries WHERE id = ? AND ${RUNNING}`, [id]);
}

/** Saisies terminées d'un projet, les plus récentes d'abord. */
export async function listTimeEntries(db: Db, projectId: number): Promise<TimeEntryRow[]> {
  return db.all<TimeEntryRow>(
    `SELECT t.*, a.title AS task_title, p.name AS project_name FROM time_entries t
       LEFT JOIN activities a ON a.id = t.activity_id LEFT JOIN projects p ON p.id = t.project_id
      WHERE t.project_id = ? AND NOT (t.source = 'minuteur' AND t.ended_at IS NULL)
      ORDER BY t.date DESC, t.id DESC`,
    [projectId],
  );
}

export interface TimeTotals {
  /** Somme des estimations des tâches (sous-tâches comprises) ; null si aucune tâche n'est estimée. */
  estimated_minutes: number | null;
  /** Tâches principales (non annulées) sans estimation, ni sur elles ni sur leurs sous-tâches. */
  tasks_without_estimate: number;
  /** Somme du temps réel saisi ; null si rien n'a jamais été saisi. */
  real_minutes: number | null;
  entries: number;
  /** Tâches terminées sur lesquelles aucun temps n'a été saisi. */
  done_tasks_without_time: number;
  timer_running: boolean;
  /** Temps réel par tâche (id de tâche → minutes). */
  by_task: Record<number, number>;
}

/** Totaux de temps d'un projet : estimé (tâches) et réel (saisies). */
export async function projectTimeTotals(db: Db, projectId: number): Promise<TimeTotals> {
  const est = await db.get<{ n: number; est: number | null; missing: number }>(
    `SELECT COUNT(*) AS n, SUM(a.estimate_minutes) AS est,
            SUM(CASE WHEN a.parent_id IS NULL AND a.estimate_minutes IS NULL
                      AND NOT EXISTS (SELECT 1 FROM activities s WHERE s.parent_id = a.id AND s.estimate_minutes IS NOT NULL) THEN 1 ELSE 0 END) AS missing
       FROM activities a WHERE a.project_id = ? AND a.status <> 'annule'`,
    [projectId],
  );
  const real = await db.get<{ n: number; m: number | null }>(
    `SELECT COUNT(*) AS n, SUM(minutes) AS m FROM time_entries WHERE project_id = ? AND NOT (source = 'minuteur' AND ended_at IS NULL)`,
    [projectId],
  );
  const running = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM time_entries WHERE project_id = ? AND ${RUNNING}`, [projectId]);
  const per = await db.all<{ activity_id: number; m: number }>(
    `SELECT activity_id, SUM(minutes) AS m FROM time_entries WHERE project_id = ? AND activity_id IS NOT NULL AND NOT (source = 'minuteur' AND ended_at IS NULL) GROUP BY activity_id`,
    [projectId],
  );
  const doneNoTime = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM activities a WHERE a.project_id = ? AND a.status = 'fait' AND a.parent_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM time_entries t WHERE t.activity_id = a.id AND t.minutes > 0)
        AND NOT EXISTS (SELECT 1 FROM time_entries t JOIN activities s ON s.id = t.activity_id WHERE s.parent_id = a.id AND t.minutes > 0)`,
    [projectId],
  );
  return {
    estimated_minutes: est && est.est != null ? est.est : null,
    tasks_without_estimate: est?.missing ?? 0,
    real_minutes: real && real.n > 0 ? real.m ?? 0 : null,
    entries: real?.n ?? 0,
    done_tasks_without_time: doneNoTime?.n ?? 0,
    timer_running: (running?.n ?? 0) > 0,
    by_task: Object.fromEntries(per.map((r) => [r.activity_id, r.m])),
  };
}

/**
 * Temps administratif d'une période (indicateur dédié, AC-PRJ-06) : somme des
 * saisies de catégorie « administratif ». Null si AUCUN temps n'a été saisi sur
 * la période (indicateur inconnu, pas zéro).
 */
export async function adminMinutes(db: Db, from: string, to: string): Promise<number | null> {
  const r = await db.get<{ n: number; adm: number | null }>(
    `SELECT COUNT(*) AS n, SUM(CASE WHEN category = 'administratif' THEN minutes ELSE 0 END) AS adm
       FROM time_entries WHERE date BETWEEN ? AND ? AND NOT (source = 'minuteur' AND ended_at IS NULL)`,
    [from, to],
  );
  return r && r.n > 0 ? r.adm ?? 0 : null;
}
