/**
 * Objectifs (V2) : cibles par période et réalisé calculé à partir des données
 * existantes (devis acceptés, paiements, rendez-vous, opportunités). Lecture
 * seule sur les tables existantes ; seules les cibles sont enregistrées.
 */
import type { Db } from '@/lib/db';
import { BusinessError } from '@/domain/context';

export type PeriodKind = 'mois' | 'trimestre' | 'annee';
export type Metric = 'ca_signe' | 'ca_encaisse' | 'rdv' | 'opportunites';

export const METRICS: Record<Metric, { label: string; money: boolean; help: string }> = {
  ca_signe: { label: 'CA signé', money: true, help: 'Montant HT des devis acceptés pendant la période.' },
  ca_encaisse: { label: 'CA encaissé', money: true, help: 'Paiements enregistrés pendant la période.' },
  rdv: { label: 'Rendez-vous', money: false, help: 'Activités de type rendez-vous prévues pendant la période (hors annulées).' },
  opportunites: { label: 'Nouvelles opportunités', money: false, help: 'Opportunités créées pendant la période.' },
};

export interface Objective { id: number; period_kind: PeriodKind; period_start: string; metric: Metric; target: number; assumptions_json: string }

/** Début et fin (exclue) d'une période, au format AAAA-MM-JJ. */
export function periodBounds(kind: PeriodKind, start: string): { start: string; end: string } {
  const [y, m] = start.split('-').map(Number);
  const months = kind === 'mois' ? 1 : kind === 'trimestre' ? 3 : 12;
  const s = kind === 'annee' ? new Date(Date.UTC(y, 0, 1)) : kind === 'trimestre' ? new Date(Date.UTC(y, Math.floor((m - 1) / 3) * 3, 1)) : new Date(Date.UTC(y, m - 1, 1));
  const e = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + months, 1));
  return { start: s.toISOString().slice(0, 10), end: e.toISOString().slice(0, 10) };
}

export function periodLabel(kind: PeriodKind, start: string): string {
  const { start: s } = periodBounds(kind, start);
  const d = new Date(s + 'T00:00:00Z');
  if (kind === 'annee') return String(d.getUTCFullYear());
  if (kind === 'trimestre') return `T${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
  return d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export async function actualFor(db: Db, metric: Metric, kind: PeriodKind, start: string): Promise<number> {
  const b = periodBounds(kind, start);
  const q = async (sql: string) => (await db.get<{ v: number | null }>(sql, [b.start, b.end]))?.v ?? 0;
  switch (metric) {
    case 'ca_signe': return q("SELECT SUM(total_ht_cents) AS v FROM quotes WHERE status = 'accepte' AND date(accepted_at) >= ? AND date(accepted_at) < ?");
    case 'ca_encaisse': return q('SELECT SUM(amount_cents) AS v FROM payments WHERE date(paid_at) >= ? AND date(paid_at) < ?');
    case 'rdv': return q("SELECT COUNT(*) AS v FROM activities WHERE type = 'rdv' AND status <> 'annule' AND date(due_at) >= ? AND date(due_at) < ?");
    case 'opportunites': return q('SELECT COUNT(*) AS v FROM opportunities WHERE date(created_at) >= ? AND date(created_at) < ?');
  }
}

export async function listObjectives(db: Db): Promise<(Objective & { actual: number })[]> {
  const rows = await db.all<Objective>('SELECT id, period_kind, period_start, metric, target, assumptions_json FROM objectives ORDER BY period_start DESC, metric');
  const out = [];
  for (const r of rows) out.push({ ...r, actual: await actualFor(db, r.metric, r.period_kind, r.period_start) });
  return out;
}

/** Crée ou met à jour la cible d'une métrique pour une période. */
export async function saveObjective(db: Db, input: { period_kind: PeriodKind; period_start: string; metric: Metric; target: number }): Promise<void> {
  if (!METRICS[input.metric]) throw new BusinessError('Métrique inconnue.');
  if (!Number.isInteger(input.target) || input.target <= 0) throw new BusinessError('La cible doit être un nombre positif.');
  const start = periodBounds(input.period_kind, input.period_start).start;
  await db.run(
    `INSERT INTO objectives (period_kind, period_start, metric, target) VALUES (?, ?, ?, ?)
     ON CONFLICT (period_kind, period_start, metric) DO UPDATE SET target = excluded.target, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    [input.period_kind, start, input.metric, input.target],
  );
}

export async function deleteObjective(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM objectives WHERE id = ?', [id]);
}
