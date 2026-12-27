/**
 * Session d'appels : la liste des appels du jour (relances après l'email en
 * premier, puis premiers contacts) et l'enregistrement de l'issue en un clic.
 * Chaque issue met à jour la fiche du CRM, le pipeline et la suite de la
 * séquence. L'appel lui-même est passé par vous (rien n'est composé
 * automatiquement).
 */
import { addDays, today } from '@/lib/format';
import { BusinessError, assert, type Ctx } from '../context';
import { createActivity } from '../activities';
import { loadAudit } from './audit';
import { CALL_STEP_BASE, softObservations, workday } from './messages';
import { exploitableFindings } from './audit';
import { executivesOf, getCandidate, markDraftSent, promoteCandidate, recordReply, releaseDueFollowUps, type Draft } from './candidates';
import { displayName } from './sirene';
import type { Db } from '@/lib/db';

export type CallOutcome = 'rdv' | 'rappeler' | 'injoignable' | 'pas_interesse' | 'stop';

export const CALL_OUTCOMES: Record<CallOutcome, string> = {
  rdv: 'RDV pris',
  rappeler: 'À rappeler',
  injoignable: 'Pas joignable',
  pas_interesse: 'Pas intéressé',
  stop: 'Ne plus contacter',
};

/** Tentatives sans réponse avant de retirer l'appel de la liste (les emails continuent). */
export const MAX_CALL_ATTEMPTS = 3;

export interface CallItem {
  draft: Draft;
  candidateId: number;
  name: string;
  city: string | null;
  phone: string;
  contact: string | null;
  role: string | null;
  website: string | null;
  score: number | null;
  inCrm: boolean;
  kind: 'relance' | 'premier';
  emailSentAt: string | null;
  attempts: number;
  /** Points de l'audit à citer au téléphone. */
  pitches: string[];
}

export async function callQueue(db: Db, todayIso = today()): Promise<CallItem[]> {
  await releaseDueFollowUps(db, todayIso);
  const rows = await db.all<Draft & { c_id: number }>(
    `SELECT d.*, c.id AS c_id FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
     WHERE d.channel = 'appel' AND d.status IN ('brouillon','approuve') AND c.status IN ('qualifie','ajoute_crm') AND c.outcome IS NULL
       AND IFNULL(trim(IFNULL(d.recipient, c.phone)), '') <> ''
     ORDER BY CASE WHEN d.step >= ${CALL_STEP_BASE} THEN 0 ELSE 1 END, IFNULL(d.scheduled_for, ''), IFNULL(c.score, 0) DESC, d.id
     LIMIT 80`,
  );
  const out: CallItem[] = [];
  for (const r of rows) {
    const c = await getCandidate(db, r.c_id);
    if (!c) continue;
    const exec = executivesOf(c)[0];
    const sent = await db.get<{ sent_at: string }>("SELECT sent_at FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND step = 0 AND status = 'envoye' ORDER BY sent_at LIMIT 1", [c.id]);
    const extra = (() => { try { return JSON.parse(c.extra ?? '{}'); } catch { return {}; } })();
    const audit = await loadAudit(db, c.id);
    const { c_id: _cid, ...draft } = r;
    void _cid;
    out.push({
      draft,
      candidateId: c.id,
      name: displayName(c),
      city: c.city,
      phone: (r.recipient || c.phone)!,
      contact: exec ? [exec.first_name, exec.last_name].filter(Boolean).join(' ') : null,
      role: exec?.role ?? null,
      website: c.website,
      score: c.score,
      inCrm: !!c.company_id,
      kind: r.step >= CALL_STEP_BASE || sent ? 'relance' : 'premier',
      emailSentAt: sent?.sent_at ?? null,
      attempts: Number(extra.call_attempts ?? 0),
      // Seulement des constats confirmés sur un site confirmé, formulés comme des pistes.
      pitches: softObservations(exploitableFindings(audit?.findings ?? [], c.site_state), c.city, 3).map((x) => `le site : ${x.replace(/^il /, '')}`),
    });
  }
  return out;
}

/** Nombre d'appels à passer aujourd'hui (pour l'onglet). */
export async function callCount(db: Db, todayIso = today()): Promise<number> {
  return (await callQueue(db, todayIso)).length;
}

/**
 * Enregistre l'issue d'un appel. Cliquer une issue vaut validation du
 * prospect : il est ajouté au CRM s'il ne l'était pas encore.
 */
export async function logCall(ctx: Ctx, draftId: number, outcome: CallOutcome, opts: { at?: string; note?: string; todayIso?: string } = {}): Promise<{ message: string }> {
  const db = ctx.db;
  const day = opts.todayIso ?? today();
  const d = await db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d && d.candidate_id && d.channel === 'appel', 'Appel introuvable.');
  if (!['brouillon', 'approuve', 'planifie'].includes(d.status)) throw new BusinessError('Cet appel a déjà été traité.');
  const cand = await getCandidate(db, d.candidate_id);
  assert(cand, 'Prospect introuvable.');
  if ((outcome === 'rdv' || outcome === 'rappeler') && (!opts.at || !/^\d{4}-\d{2}-\d{2}/.test(opts.at))) {
    throw new BusinessError(outcome === 'rdv' ? 'Indiquez la date et l\'heure du rendez-vous.' : 'Indiquez quand rappeler.');
  }
  const companyId = cand.company_id ?? (outcome === 'stop' || outcome === 'pas_interesse' ? null : await promoteCandidate(ctx, cand.id));
  const note = [`Issue : ${CALL_OUTCOMES[outcome]}`, opts.note?.trim()].filter(Boolean).join('\n');
  const name = displayName(cand);

  if (outcome === 'injoignable') {
    const attempts = (Number((() => { try { return JSON.parse(cand.extra ?? '{}').call_attempts; } catch { return 0; } })()) || 0) + 1;
    await db.run("UPDATE prospect_candidates SET extra = json_set(extra, '$.call_attempts', ?), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [attempts, cand.id]);
    if (companyId) await createActivity(db, { type: 'appel', title: `Appel sans réponse (${attempts}/${MAX_CALL_ATTEMPTS})`, notes: opts.note?.trim() || null, company_id: companyId, status: 'fait' });
    if (attempts >= MAX_CALL_ATTEMPTS) {
      await db.run("UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [draftId]);
      return { message: `${name} : ${MAX_CALL_ATTEMPTS} appels sans réponse, retiré de la liste (les emails prévus continuent).` };
    }
    const next = workday(addDays(day, 2));
    await db.run("UPDATE outreach_drafts SET status = 'planifie', scheduled_for = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [next, draftId]);
    return { message: `${name} : nouvel essai prévu le ${next.split('-').reverse().join('/')}.` };
  }

  await db.run("UPDATE prospect_candidates SET extra = json_set(extra, '$.call_attempts', 0) WHERE id = ?", [cand.id]);
  if (companyId) await markDraftSent(ctx, draftId, { note });
  else await db.run("UPDATE outreach_drafts SET status = 'envoye', sent_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [draftId]);

  if (outcome === 'rappeler') {
    const when = workday(opts.at!.slice(0, 10));
    await db.run("INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, status, scheduled_for) VALUES (?, ?, 'appel', ?, ?, NULL, ?, ?, ?)",
      [cand.id, companyId, Math.max(d.step, CALL_STEP_BASE), d.recipient ?? cand.phone, `RAPPEL CONVENU${opts.note?.trim() ? ` — ${opts.note.trim()}` : ''}\n\n${d.body}`, when <= day ? 'brouillon' : 'planifie', when]);
    await createActivity(db, { type: 'relance', title: `Relance prospection : appel (rappel convenu) — ${name}`, company_id: companyId, due_at: opts.at!.length > 10 ? opts.at!.slice(0, 16) + ':00' : `${when}T10:00:00`, notes: opts.note?.trim() || null });
    return { message: `${name} : rappel prévu le ${when.split('-').reverse().join('/')}.` };
  }
  if (outcome === 'rdv') {
    await recordReply(ctx, cand.id, 'rdv', { rdvAt: opts.at, note: opts.note });
    return { message: `${name} : rendez-vous enregistré. Confirmation prête dans Messages.` };
  }
  await recordReply(ctx, cand.id, outcome === 'stop' ? 'stop' : 'pas_interesse', { note: opts.note });
  return { message: outcome === 'stop' ? `${name} : ajouté à la liste d'opposition.` : `${name} : noté comme pas intéressé, relances annulées.` };
}
