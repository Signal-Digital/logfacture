/** Synthèse de l'agent de prospection : état de la configuration et compteurs. */
import type { Db } from '@/lib/db';
import type { ProspectingSettings } from '../settings';

export interface AgentOverview {
  candidates: Record<string, number>;
  optouts: number;
  pendingDrafts: number;
  httpToday: number;
  httpErrorsToday: number;
  lastHttpAt: string | null;
}

export async function agentOverview(db: Db, todayIso: string): Promise<AgentOverview> {
  const rows = await db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM prospect_candidates GROUP BY status');
  const candidates: Record<string, number> = {};
  for (const r of rows) candidates[r.status] = r.n;
  const optouts = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM prospecting_optout'))?.n ?? 0;
  const pendingDrafts = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status = 'brouillon'"))?.n ?? 0;
  const http = await db.get<{ n: number; e: number; last: string | null }>(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS e, MAX(at) AS last FROM agent_http_log WHERE substr(at, 1, 10) >= ?",
    [todayIso],
  );
  const last = await db.get<{ at: string }>('SELECT at FROM agent_http_log ORDER BY id DESC LIMIT 1');
  return { candidates, optouts, pendingDrafts, httpToday: http?.n ?? 0, httpErrorsToday: http?.e ?? 0, lastHttpAt: last?.at ?? null };
}

export interface SetupStep {
  key: string;
  label: string;
  done: boolean;
  hint: string;
}

export function setupChecklist(s: ProspectingSettings, connectionOk: boolean | null): SetupStep[] {
  return [
    { key: 'enabled', label: "Activer l'agent (autorise les accès réseau)", done: s.enabled, hint: 'Réglages → « Activer l\'agent de prospection ».' },
    { key: 'connection', label: "Tester la connexion à l'annuaire des entreprises", done: connectionOk === true, hint: 'Bouton « Tester la connexion ».' },
    { key: 'targets', label: 'Cibles : TPE et PME, toute la France', done: s.headcount_ranges.length > 0, hint: 'Réglages → tranches d\'effectif et départements.' },
    { key: 'booking', label: 'Lien de prise de rendez-vous', done: /^https:\/\//.test(s.booking_url), hint: 'Nécessaire à partir de la phase « messages ». Voir le guide dans les réglages.' },
  ];
}
