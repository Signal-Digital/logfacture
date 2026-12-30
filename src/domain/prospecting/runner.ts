/**
 * Tournée quotidienne de l'agent : relances arrivées à échéance, rendez-vous
 * de l'agenda, recherche de nouvelles entreprises, analyse (site, audit,
 * score), préparation des messages, rapport. Elle ne contacte personne :
 * tout ce qu'elle prépare attend votre validation.
 */
import { today } from '@/lib/format';
import { BusinessError, type Ctx } from '../context';
import { getSetting } from '../settings';
import { discoverCompanies, displayName, SKIP_LABELS, type SkipReason } from './sirene';
import { analyseCandidate, generateDrafts, releaseDueFollowUps, type Candidate } from './candidates';
import { syncCalendar } from './calendar';
import { applyContactRequirement, clearStaleGoogleData } from './candidates';
import { buildDailyReport, saveDailyReport, type DailyReport, type RunSummary } from './report';
import { campaignDailyAnalyses, discoverForCampaign, listCampaigns } from './campaigns';

export interface RunProgress {
  running: boolean;
  phase: string;
  detail: string;
  done: number;
  total: number;
  startedAt: string | null;
  lastReport: DailyReport | null;
  lastError: string | null;
}

type Listener = (p: RunProgress) => void;

class AgentRunner {
  progress: RunProgress = { running: false, phase: '', detail: '', done: 0, total: 0, startedAt: null, lastReport: null, lastError: null };
  private listeners = new Set<Listener>();
  private stopFlag = false;

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    l(this.progress);
    return () => this.listeners.delete(l);
  }

  private emit(p: Partial<RunProgress>) {
    this.progress = { ...this.progress, ...p };
    for (const l of this.listeners) l(this.progress);
  }

  stop() {
    this.stopFlag = true;
    this.emit({ detail: 'Arrêt demandé : la tournée s\'arrête après l\'étape en cours…' });
  }

  async run(ctx: Ctx, opts: { reason: 'manuel' | 'automatique' } = { reason: 'manuel' }): Promise<DailyReport | null> {
    if (this.progress.running) throw new BusinessError('Une tournée est déjà en cours.');
    this.stopFlag = false;
    this.emit({ running: true, phase: 'Démarrage', detail: '', done: 0, total: 0, startedAt: new Date().toISOString(), lastError: null });
    try {
      const report = await runDailyRound(ctx, {
        reason: opts.reason,
        onProgress: (phase, detail, done, total) => this.emit({ phase, detail, ...(done != null ? { done } : {}), ...(total != null ? { total } : {}) }),
        shouldStop: () => this.stopFlag,
      });
      this.emit({ running: false, phase: 'Terminé', detail: '', lastReport: report });
      return report;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.emit({ running: false, phase: 'Erreur', detail: msg, lastError: msg });
      throw e;
    }
  }
}

export const agentRunner = new AgentRunner();

export interface RoundOptions {
  reason?: 'manuel' | 'automatique';
  onProgress?: (phase: string, detail: string, done?: number, total?: number) => void;
  shouldStop?: () => boolean;
}

export async function runDailyRound(ctx: Ctx, opts: RoundOptions = {}): Promise<DailyReport> {
  const db = ctx.db;
  const s = await getSetting(db, 'prospecting');
  if (!s.enabled) throw new BusinessError("L'agent de prospection est désactivé (Réglages).");
  if (!ctx.net) throw new BusinessError("L'agent fonctionne uniquement dans l'application de bureau (Windows ou Mac) (accès réseau).");
  const day = today();
  const progress = opts.onProgress ?? (() => undefined);
  const stop = opts.shouldStop ?? (() => false);
  const sum: RunSummary = { discovered: 0, analysed: 0, qualified: 0, drafts: 0, followups_released: 0, rdv_detected: 0, requests: 0, skipped: {}, errors: [] };
  const run = await db.run("INSERT INTO agent_runs (kind, stats) VALUES (?, '{}')", [opts.reason === 'automatique' ? 'tournee_auto' : 'tournee']);
  const runId = run.lastInsertId;
  const reqBefore = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM agent_http_log'))?.n ?? 0;
  let status: 'termine' | 'erreur' | 'interrompu' = 'termine';
  try {
    // 0. Données Google de plus de 30 jours effacées des prospects non retenus (conditions de Google)
    await clearStaleGoogleData(db);

    // 1. Relances arrivées à échéance
    progress('Relances', 'Préparation des relances du jour');
    sum.followups_released = await releaseDueFollowUps(db, day);

    // 2. Rendez-vous pris (agenda)
    if (s.calendar_ics_url && !stop()) {
      progress('Agenda', 'Recherche des rendez-vous pris');
      try {
        sum.rdv_detected = (await syncCalendar(ctx)).created;
      } catch (e) {
        sum.errors.push(`Agenda : ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // 3. Nouvelles entreprises (en complément des entreprises encore à analyser)
    const analysedToday = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM prospect_candidates WHERE substr(analysed_at, 1, 10) = ?', [day]))?.n ?? 0;
    const quota = Math.max(0, s.daily_candidates - analysedToday);
    const backlog = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'nouveau'"))?.n ?? 0;
    // V2 (AC-PRO-02) : recherche générale désactivée dès qu'une campagne existe, si `legacy_discovery` est faux.
    const generalSearch = s.legacy_discovery !== false || (await listCampaigns(db)).length === 0;
    if (generalSearch && quota > backlog && !stop()) {
      progress('Recherche', "Interrogation de l'annuaire des entreprises");
      try {
        const d = await discoverCompanies(ctx, s, quota - backlog, { onProgress: (m) => progress('Recherche', m), shouldStop: stop });
        sum.discovered = d.added;
        sum.exhausted = d.exhausted;
        for (const [k, v] of Object.entries(d.skipped)) sum.skipped[SKIP_LABELS[k as SkipReason] ?? k] = v as number;
      } catch (e) {
        sum.errors.push(`Annuaire : ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // 3 bis. Campagnes actives (phase 2) : recherche de prospects dans leurs segments et zones.
    for (const camp of (await listCampaigns(db)).filter((x) => x.status === 'active')) {
      if (stop()) break;
      try {
        const backlog = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prospect_candidates WHERE campaign_id = ? AND status = 'nouveau'", [camp.id]))?.n ?? 0;
        const target = campaignDailyAnalyses(camp.daily_new_cap);
        if (backlog < target) {
          progress('Recherche', `Campagne « ${camp.name} »`);
          sum.discovered += (await discoverForCampaign(ctx, camp.id, target - backlog, { onProgress: (m) => progress('Recherche', m), shouldStop: stop })).added;
        }
      } catch (e) {
        sum.errors.push(`Campagne « ${camp.name} » : ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // 4. Analyse : site, audit, score
    const todo = await db.all<Candidate>("SELECT * FROM prospect_candidates WHERE status = 'nouveau' ORDER BY found_at, id LIMIT ?", [quota + (await listCampaigns(db)).filter((x) => x.status === 'active').reduce((a, x) => a + campaignDailyAnalyses(x.daily_new_cap), 0)]);
    let pagespeedLeft = s.daily_drafts;
    for (let i = 0; i < todo.length; i++) {
      if (stop()) { status = 'interrompu'; break; }
      const c = todo[i];
      progress('Analyse', `${displayName(c)}${c.city ? ` (${c.city})` : ''}`, i, todo.length);
      try {
        const r = await analyseCandidate(ctx, c.id, { pagespeed: pagespeedLeft > 0, onProgress: (m) => progress('Analyse', m, i, todo.length) });
        sum.analysed += 1;
        if (r.status === 'qualifie') {
          sum.qualified += 1;
          pagespeedLeft -= 1;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        sum.errors.push(`${displayName(c)} : ${msg}`.slice(0, 300));
        const attempts = (await db.get<{ n: number }>("SELECT IFNULL(json_extract(extra, '$.attempts'), 0) AS n FROM prospect_candidates WHERE id = ?", [c.id]))?.n ?? 0;
        if (attempts >= 2) {
          await db.run("UPDATE prospect_candidates SET status = 'ecarte', reject_reason = 'Analyse impossible (3 essais)', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [c.id]);
        } else {
          await db.run("UPDATE prospect_candidates SET extra = json_set(extra, '$.attempts', ?) WHERE id = ?", [attempts + 1, c.id]);
        }
      }
    }

    // 5. Messages pour les meilleurs prospects qualifiés (fiches complètes seulement, selon les réglages)
    if (!stop()) {
      await applyContactRequirement(db);
      const preparedToday = (await db.get<{ n: number }>("SELECT COUNT(DISTINCT candidate_id) AS n FROM outreach_drafts WHERE step = 0 AND substr(created_at, 1, 10) = ?", [day]))?.n ?? 0;
      const room = Math.max(0, s.daily_drafts - preparedToday);
      const best = await db.all<{ id: number }>(
        "SELECT id FROM prospect_candidates c WHERE status = 'qualifie' AND NOT EXISTS (SELECT 1 FROM outreach_drafts d WHERE d.candidate_id = c.id) ORDER BY CASE WHEN email IS NOT NULL AND phone IS NOT NULL THEN 0 WHEN email IS NOT NULL OR phone IS NOT NULL THEN 1 ELSE 2 END, COALESCE(score_v2, score) DESC, found_at LIMIT ?",
        [room],
      );
      for (const b of best) {
        progress('Messages', 'Rédaction des messages personnalisés');
        try {
          let aiNote: string | null = null;
          if ((await generateDrafts(db, b.id, { ctx, onAiSkip: (why) => (aiNote = why) })) > 0) sum.drafts += 1;
          if (aiNote && !sum.errors.some((e) => e.startsWith('IA :'))) sum.errors.push(`IA : ${aiNote} (messages rédigés par les modèles intégrés)`);
        } catch (e) {
          sum.errors.push(`Messages : ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    } else status = 'interrompu';
  } catch (e) {
    status = 'erreur';
    sum.errors.push(e instanceof Error ? e.message : String(e));
  }
  sum.stopped = status === 'interrompu';
  sum.requests = ((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM agent_http_log'))?.n ?? 0) - reqBefore;
  progress('Rapport', 'Rédaction du rapport quotidien');
  const report = await buildDailyReport(db, day, sum);
  await saveDailyReport(db, report);
  await db.run("UPDATE agent_runs SET status = ?, ended_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), stats = ?, error = ? WHERE id = ?", [status, JSON.stringify(sum), sum.errors[0] ?? null, runId]);
  return (await import('./report')).listReports(db, 1).then((r) => r[0] ?? report);
}

/** La tournée automatique a-t-elle déjà eu lieu aujourd'hui ? */
export async function autoRunDue(ctx: Ctx): Promise<boolean> {
  const s = await getSetting(ctx.db, 'prospecting');
  if (!s.enabled || !s.auto_daily_run || !ctx.net) return false;
  const r = await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM agent_runs WHERE kind LIKE 'tournee%' AND substr(started_at, 1, 10) = ?", [new Date().toISOString().slice(0, 10)]);
  return (r?.n ?? 0) === 0;
}
