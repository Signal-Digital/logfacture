/** Rapport quotidien de l'agent de prospection. */
import type { Db } from '@/lib/db';
import { addDays } from '@/lib/format';
import { displayName } from './sirene';

export interface RunSummary {
  discovered: number;
  analysed: number;
  qualified: number;
  drafts: number;
  followups_released: number;
  rdv_detected: number;
  requests: number;
  skipped: Record<string, number>;
  errors: string[];
  exhausted?: boolean;
  stopped?: boolean;
}

export interface DailyReport {
  day: string;
  generated_at: string;
  run: RunSummary | null;
  pipeline: {
    detected_total: number;
    to_validate: number;
    drafts_to_send: number;
    followups_due: number;
    in_crm: number;
    sent_today: number;
    sent_7d: number;
    replies_7d: number;
    rdv_7d: number;
    optouts: number;
  };
  top: { id: number; name: string; city: string | null; score: number; summary: string; website_status: string }[];
  upcoming_rdv: { company_id: number; name: string; due_at: string }[];
  advice: string[];
}

export async function buildDailyReport(db: Db, day: string, run: RunSummary | null): Promise<DailyReport> {
  const n = async (sql: string, p: (string | number)[] = []) => (await db.get<{ n: number }>(sql, p))?.n ?? 0;
  const since = addDays(day, -6);
  const pipeline = {
    detected_total: await n('SELECT COUNT(*) AS n FROM prospect_candidates'),
    to_validate: await n("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'qualifie'"),
    drafts_to_send: await n("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status IN ('brouillon','approuve')"),
    followups_due: await n("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status IN ('brouillon','approuve') AND step > 0"),
    in_crm: await n("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'ajoute_crm'"),
    sent_today: await n("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status = 'envoye' AND substr(sent_at, 1, 10) = ?", [day]),
    sent_7d: await n("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status = 'envoye' AND substr(sent_at, 1, 10) >= ?", [since]),
    replies_7d: await n('SELECT COUNT(*) AS n FROM prospect_candidates WHERE outcome IS NOT NULL AND substr(outcome_at, 1, 10) >= ?', [since]),
    rdv_7d: await n("SELECT COUNT(*) AS n FROM prospect_candidates WHERE outcome = 'rdv' AND substr(outcome_at, 1, 10) >= ?", [since]),
    optouts: await n('SELECT COUNT(*) AS n FROM prospecting_optout'),
  };
  const topRows = await db.all<any>("SELECT id, name, enseigne, city, score, score_detail, website_status FROM prospect_candidates WHERE status = 'qualifie' ORDER BY score DESC, found_at DESC LIMIT 8");
  const top = topRows.map((r) => {
    let summary = '';
    try {
      summary = JSON.parse(r.score_detail)?.summary ?? '';
    } catch {
      summary = '';
    }
    return { id: r.id, name: displayName(r), city: r.city, score: r.score, summary, website_status: r.website_status };
  });
  const upcoming_rdv = await db.all<any>(
    `SELECT a.company_id, co.name, a.due_at FROM activities a JOIN companies co ON co.id = a.company_id
     WHERE a.type = 'rdv' AND a.status = 'a_faire' AND a.due_at >= ? AND a.company_id IN (SELECT company_id FROM prospect_candidates WHERE company_id IS NOT NULL)
     ORDER BY a.due_at LIMIT 10`,
    [day],
  );
  const advice: string[] = [];
  if (pipeline.to_validate) advice.push(`${pipeline.to_validate} prospect(s) qualifié(s) attendent votre validation : ouvrez « Prospects détectés ».`);
  if (pipeline.drafts_to_send) advice.push(`${pipeline.drafts_to_send} message(s) prêt(s) à envoyer, dont ${pipeline.followups_due} relance(s).`);
  if (run?.exhausted) advice.push('Tous les départements et secteurs ciblés ont été parcourus : élargissez les cibles dans les réglages.');
  if (run?.errors.length) advice.push(`${run.errors.length} incident(s) pendant la tournée (voir le détail ci-dessous et le journal réseau).`);
  if (!advice.length) advice.push('Rien en attente : la prochaine tournée aura lieu à la prochaine ouverture de Signal Desk (ou lancez-la maintenant).');
  return { day, generated_at: new Date().toISOString(), run, pipeline, top, upcoming_rdv, advice };
}

/** Enregistre le rapport du jour ; si une tournée a déjà eu lieu ce jour-là, les chiffres s'additionnent. */
export async function saveDailyReport(db: Db, r: DailyReport): Promise<void> {
  const prev = await db.get<{ data: string }>('SELECT data FROM agent_daily_reports WHERE day = ?', [r.day]);
  if (prev && r.run) {
    try {
      const old: DailyReport = JSON.parse(prev.data);
      if (old.run) {
        const a = old.run;
        const b = r.run;
        const skipped: Record<string, number> = { ...a.skipped };
        for (const [k, v] of Object.entries(b.skipped)) skipped[k] = (skipped[k] ?? 0) + v;
        r.run = {
          discovered: a.discovered + b.discovered, analysed: a.analysed + b.analysed, qualified: a.qualified + b.qualified, drafts: a.drafts + b.drafts,
          followups_released: a.followups_released + b.followups_released, rdv_detected: a.rdv_detected + b.rdv_detected, requests: a.requests + b.requests,
          skipped, errors: [...a.errors, ...b.errors].slice(-30), exhausted: b.exhausted, stopped: b.stopped,
        };
      }
    } catch {
      /* rapport précédent illisible : remplacé */
    }
  } else if (prev && !r.run) {
    try {
      r.run = (JSON.parse(prev.data) as DailyReport).run;
    } catch {
      r.run = null;
    }
  }
  await db.run(
    "INSERT INTO agent_daily_reports (day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data, generated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')",
    [r.day, JSON.stringify(r)],
  );
}

export async function listReports(db: Db, limit = 60): Promise<DailyReport[]> {
  const rows = await db.all<{ data: string }>('SELECT data FROM agent_daily_reports ORDER BY day DESC LIMIT ?', [limit]);
  return rows.flatMap((r) => {
    try {
      return [JSON.parse(r.data) as DailyReport];
    } catch {
      return [];
    }
  });
}

/** Rapport au format texte (copie, email à soi-même). */
export function reportText(r: DailyReport): string {
  const d = r.day.split('-').reverse().join('/');
  const lines = [`Rapport de prospection du ${d}`, ''];
  if (r.run) {
    lines.push(`Tournée : ${r.run.discovered} entreprise(s) trouvée(s), ${r.run.analysed} analysée(s), ${r.run.qualified} qualifiée(s), ${r.run.drafts} prospect(s) avec messages préparés, ${r.run.followups_released} relance(s) prête(s), ${r.run.rdv_detected} rendez-vous détecté(s).`);
  }
  const p = r.pipeline;
  lines.push(`À valider : ${p.to_validate} — Messages à envoyer : ${p.drafts_to_send} — Envoyés sur 7 jours : ${p.sent_7d} — Réponses : ${p.replies_7d} — Rendez-vous : ${p.rdv_7d}`);
  if (r.top.length) {
    lines.push('', 'Meilleurs prospects :');
    for (const t of r.top) lines.push(`– ${t.name}${t.city ? ` (${t.city})` : ''} : ${t.score}/100 — ${t.summary}`);
  }
  if (r.upcoming_rdv.length) {
    lines.push('', 'Rendez-vous à venir :');
    for (const a of r.upcoming_rdv) lines.push(`– ${a.due_at.slice(0, 16).replace('T', ' à ')} : ${a.name}`);
  }
  lines.push('', ...r.advice);
  return lines.join('\n');
}
