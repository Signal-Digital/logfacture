/**
 * Messagerie (V2) : files de travail, conversations et actions.
 *
 * Une conversation regroupe, pour une piste (« p<id> ») ou une entreprise sans
 * piste (« e<id> »), les emails envoyés et reçus, les appels, les rendez-vous,
 * les notes et les changements d'étape (vue v_interactions), dans l'ordre
 * chronologique.
 *
 * Aucun envoi autonome : tout envoi passe par le moteur existant
 * (sendDraftBySmtp → assertCanSend, validateur, opposition, plafonds,
 * suspension). Les moteurs de prospection ne sont utilisés qu'en lecture ou via
 * leurs fonctions publiques ; seul l'état des conversations (report, traitée)
 * est propre à ce module (table conversation_states, migration 17).
 */
import { receivedAtSql } from '@/domain/prospecting/dsn';
import type { Db } from '@/lib/db';
import { BusinessError, assert, type Ctx } from '@/domain/context';
import { createActivity } from '@/domain/activities';
import { createOpportunity } from '@/domain/pipeline';
import { stageForStatus } from '@/domain/prospectStatus';
import { addOptout, findOptout } from '@/domain/prospecting/compliance';
import { cancelPending, executivesOf, getCandidate, recordReply, type Draft } from '@/domain/prospecting/candidates';
import { REPLY_CATEGORIES, prepareReplyDraft, type ReplyCategory } from '@/domain/prospecting/replies';
import { sendDraftBySmtp, type SendResult } from '@/domain/prospecting/smtp';
import { displayName } from '@/domain/prospecting/sirene';
import { freshText } from '@/domain/prospecting/inbox';
import { addDays, toLocalIsoDate } from '@/lib/format';
import { amountKnown } from './model';
import { callsPerDay, collectPriorities, hiddenThread, localStamp, threadStates, type PriorityItem, type ThreadState } from './priorities';

export type QueueId = 'prioritaires' | 'reponses' | 'a_approuver' | 'relances' | 'appels' | 'reportees' | 'traitees' | 'historique';

export const QUEUES: { id: QueueId; label: string; help: string }[] = [
  { id: 'prioritaires', label: 'Prioritaires', help: 'Conversations des rangs 1 à 5 de la règle unique : urgence puis valeur' },
  { id: 'reponses', label: 'Réponses reçues', help: 'Réponses de prospects à lire et traiter' },
  { id: 'a_approuver', label: 'À approuver', help: 'Premiers messages et messages de rendez-vous préparés, rien ne part sans vous' },
  { id: 'relances', label: 'Relances', help: 'Relances de prospection dues et relances commerciales du jour' },
  { id: 'appels', label: 'Appels', help: 'Appels proposés aujourd’hui (nombre réglable)' },
  { id: 'reportees', label: 'Reportées', help: 'Conversations reportées : elles reviennent dans « Prioritaires » à la date choisie' },
  { id: 'traitees', label: 'Traitées', help: 'Conversations marquées traitées' },
  { id: 'historique', label: 'Historique', help: 'Tout ce qui a été envoyé ou reçu' },
];

export const QUEUE_IDS = QUEUES.map((q) => q.id);
export function isQueue(s: string | null | undefined): s is QueueId {
  return !!s && (QUEUE_IDS as string[]).includes(s);
}

export type Tone = 'ok' | 'warn' | 'err' | 'info' | 'acc' | '';
const CATEGORY_TONE: Record<string, Tone> = { success: 'ok', info: 'info', warning: 'warn', danger: 'err', neutral: '' };
export function categoryTone(c: ReplyCategory | null | undefined): Tone {
  return c && REPLY_CATEGORIES[c] ? CATEGORY_TONE[REPLY_CATEGORIES[c].tone] ?? '' : '';
}

export interface ThreadRow {
  key: string;
  candidateId: number | null;
  companyId: number | null;
  name: string;
  score: number | null;
  lastAt: string | null;
  preview: string;
  tag: { label: string; tone: Tone } | null;
  context: string | null;
  queues: QueueId[];
  /** Position dans la règle unique (file « Prioritaires »), sinon null. */
  priority: number | null;
  snoozedUntil: string | null;
  doneAt: string | null;
}

export interface Overview {
  threads: ThreadRow[];
  counts: Record<QueueId, number>;
  callsCap: number;
}

interface CandRow { id: number; name: string; enseigne: string | null; company_id: number | null; score: number | null; status: string; campaign: string | null }

/** Files et conversations, avec des compteurs exacts (un compteur = nombre de conversations de la file). */
export async function messagerieOverview(db: Db, opts: { now?: Date; priorities?: PriorityItem[] } = {}): Promise<Overview> {
  const now = opts.now ?? new Date();
  const day = toLocalIsoDate(now);
  const stamp = localStamp(now);
  const states = await threadStates(db);
  const prios = opts.priorities ?? (await collectPriorities(db, { now }));
  const cap = await callsPerDay(db);

  const cands = await db.all<CandRow>(
    `SELECT c.id, c.name, c.enseigne, c.company_id, COALESCE(c.score_v2, c.score) AS score, c.status, k.name AS campaign
       FROM prospect_candidates c LEFT JOIN campaigns k ON k.id = c.campaign_id
      WHERE EXISTS (SELECT 1 FROM inbox_messages m WHERE m.candidate_id = c.id)
         OR EXISTS (SELECT 1 FROM outreach_drafts d WHERE d.candidate_id = c.id AND d.status IN ('brouillon','approuve','envoye'))`,
  );
  const byCompany = new Map<number, number>();
  for (const c of await db.all<{ id: number; company_id: number }>('SELECT id, company_id FROM prospect_candidates WHERE company_id IS NOT NULL ORDER BY id')) byCompany.set(c.company_id, c.id);

  const threads = new Map<string, ThreadRow & { lastInbound: string | null }>();
  const ensureCand = (c: CandRow) => {
    const key = `p${c.id}`;
    if (!threads.has(key)) {
      threads.set(key, { key, candidateId: c.id, companyId: c.company_id, name: displayName(c), score: c.score, lastAt: null, preview: '', tag: null, context: c.campaign, queues: [], priority: null, snoozedUntil: null, doneAt: null, lastInbound: null });
    }
    return threads.get(key)!;
  };
  const candById = new Map(cands.map((c) => [c.id, c]));
  for (const c of cands) ensureCand(c);

  const touch = (t: ThreadRow, at: string | null, preview: string, tag?: ThreadRow['tag']) => {
    if (at && (!t.lastAt || at > t.lastAt)) {
      t.lastAt = at;
      t.preview = preview;
      if (tag !== undefined) t.tag = tag;
    } else if (!t.preview) {
      t.preview = preview;
      if (tag !== undefined && !t.tag) t.tag = tag;
    }
  };
  const addQ = (t: ThreadRow, q: QueueId) => { if (!t.queues.includes(q)) t.queues.push(q); };

  // Messages reçus.
  const inbox = await db.all<{ id: number; candidate_id: number; snippet: string; subject: string; category: ReplyCategory | null; kind: string; status: string; at: string }>(
    `SELECT id, candidate_id, snippet, subject, category, kind, status, ${receivedAtSql()} AS at FROM inbox_messages WHERE candidate_id IS NOT NULL`,
  );
  for (const m of inbox) {
    const t = threads.get(`p${m.candidate_id}`);
    if (!t) continue;
    const label = m.category && REPLY_CATEGORIES[m.category] ? REPLY_CATEGORIES[m.category].label : 'Réponse';
    touch(t, m.at, (m.snippet || m.subject).replace(/\s+/g, ' ').slice(0, 160), { label, tone: categoryTone(m.category) });
    if (!t.lastInbound || m.at > t.lastInbound) t.lastInbound = m.at;
    addQ(t, 'historique');
    if (m.status === 'a_traiter') addQ(t, 'reponses');
  }
  // Messages préparés et envoyés.
  const drafts = await db.all<{ id: number; candidate_id: number; channel: string; step: number; status: string; subject: string | null; body: string; sent_at: string | null; created_at: string; scheduled_for: string | null }>(
    `SELECT id, candidate_id, channel, step, status, subject, body, sent_at, created_at, scheduled_for FROM outreach_drafts
      WHERE candidate_id IS NOT NULL AND status IN ('brouillon','approuve','envoye')`,
  );
  for (const d of drafts) {
    const t = threads.get(`p${d.candidate_id}`);
    if (!t) continue;
    const text = (d.subject ? `${d.subject} — ` : '') + d.body.replace(/\s+/g, ' ');
    if (d.status === 'envoye') {
      touch(t, d.sent_at, `Vous : ${text.slice(0, 150)}`);
      addQ(t, 'historique');
      continue;
    }
    if (d.channel === 'appel') continue; // file « Appels » ci-dessous (plafond du jour)
    if (d.step === 0 || d.step === 20 || d.step === 21) {
      addQ(t, 'a_approuver');
      touch(t, null, `À approuver : ${text.slice(0, 150)}`, { label: d.step === 0 ? 'Premier message' : 'Rendez-vous', tone: 'info' });
    } else if (d.channel === 'email' && d.step >= 1 && d.step <= 9) {
      addQ(t, 'relances');
      touch(t, null, `Relance prête : ${text.slice(0, 150)}`, { label: `Relance ${d.step}`, tone: 'info' });
    }
  }
  // Appels du jour (plafond réglable), dans l'ordre de la session d'appels.
  const paused = await isPaused(db);
  const callRows = await db.all<{ candidate_id: number }>(
    `SELECT d.candidate_id FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
      WHERE d.channel = 'appel' AND c.status IN ('qualifie','ajoute_crm') AND c.outcome IS NULL AND IFNULL(trim(IFNULL(d.recipient, c.phone)), '') <> ''
        AND (d.status IN ('brouillon','approuve') ${paused ? '' : "OR (d.status = 'planifie' AND d.scheduled_for <= ?)"})
      ORDER BY CASE WHEN d.step >= 10 THEN 0 ELSE 1 END, IFNULL(d.scheduled_for, ''), IFNULL(c.score, 0) DESC, d.id`,
    paused ? [] : [day],
  );
  const callCands: number[] = [];
  for (const r of callRows) {
    if (!callCands.includes(r.candidate_id)) callCands.push(r.candidate_id);
  }
  // Relances commerciales (activités) dues aujourd'hui ou en retard.
  const acts = await db.all<{ id: number; company_id: number; company_name: string; title: string; due_at: string }>(
    `SELECT a.id, a.company_id, c.name AS company_name, a.title, a.due_at FROM activities a JOIN companies c ON c.id = a.company_id
      WHERE a.type IN ('relance','appel','email') AND a.status IN ('a_faire','en_cours') AND a.due_at IS NOT NULL AND a.due_at <= ?
        AND a.title NOT LIKE 'Relance prospection%'`,
    [`${day}T23:59:59`],
  );
  for (const a of acts) {
    const candId = byCompany.get(a.company_id);
    let t: (ThreadRow & { lastInbound: string | null }) | undefined;
    if (candId) {
      const c = candById.get(candId) ?? (await db.get<CandRow>('SELECT c.id, c.name, c.enseigne, c.company_id, COALESCE(c.score_v2, c.score) AS score, c.status, NULL AS campaign FROM prospect_candidates c WHERE c.id = ?', [candId]));
      if (c) { candById.set(c.id, c); t = ensureCand(c); }
    }
    if (!t) {
      const key = `e${a.company_id}`;
      if (!threads.has(key)) threads.set(key, { key, candidateId: null, companyId: a.company_id, name: a.company_name, score: null, lastAt: null, preview: '', tag: null, context: null, queues: [], priority: null, snoozedUntil: null, doneAt: null, lastInbound: null });
      t = threads.get(key)!;
    }
    addQ(t, 'relances');
    touch(t, null, `Relance prévue : ${a.title}`, { label: 'Relance', tone: 'warn' });
  }
  // Conversations des appels du jour (plafonnées).
  let calls = 0;
  for (const id of callCands) {
    const key = `p${id}`;
    const c = candById.get(id) ?? (await db.get<CandRow>('SELECT c.id, c.name, c.enseigne, c.company_id, COALESCE(c.score_v2, c.score) AS score, c.status, NULL AS campaign FROM prospect_candidates c WHERE c.id = ?', [id]));
    if (!c) continue;
    candById.set(id, c);
    const t = ensureCand(c);
    if (hiddenThread(states.get(key), t.lastInbound, stamp)) continue;
    if (calls >= cap) break;
    calls++;
    addQ(t, 'appels');
    touch(t, null, 'Appel à passer aujourd’hui', { label: 'Appel', tone: 'acc' });
  }
  // Règle unique : file « Prioritaires » (rangs 1 à 5, conversations seulement).
  prios.forEach((p, i) => {
    if (!p.threadKey || p.rank > 5) return;
    const t = threads.get(p.threadKey);
    if (!t) return;
    if (t.priority == null) t.priority = i;
    addQ(t, 'prioritaires');
  });
  // Report et « traitée » : la conversation quitte les files de travail.
  const WORK: QueueId[] = ['prioritaires', 'reponses', 'a_approuver', 'relances', 'appels'];
  for (const t of threads.values()) {
    const st: ThreadState | undefined = states.get(t.key);
    t.snoozedUntil = st?.snoozed_until ?? null;
    t.doneAt = st?.done_at ?? null;
    if (st?.snoozed_until && st.snoozed_until > stamp) {
      t.queues = t.queues.filter((q) => !WORK.includes(q));
      addQ(t, 'reportees');
    } else if (hiddenThread(st, t.lastInbound, stamp)) {
      t.queues = t.queues.filter((q) => !WORK.includes(q));
      addQ(t, 'traitees');
    }
  }
  const list = [...threads.values()].map(({ lastInbound: _l, ...t }) => t).filter((t) => t.queues.length);
  const counts = Object.fromEntries(QUEUE_IDS.map((q) => [q, list.filter((t) => t.queues.includes(q)).length])) as Record<QueueId, number>;
  return { threads: list, counts, callsCap: cap };
}

async function isPaused(db: Db): Promise<boolean> {
  const r = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'prospecting'");
  try { return JSON.parse(r?.value ?? '{}').sending_paused !== false; } catch { return true; }
}

/** Conversations d'une file, triées (règle unique pour « Prioritaires », sinon plus récent d'abord), filtrées par la recherche. */
export function queueThreads(o: Overview, queue: QueueId, search = ''): ThreadRow[] {
  const s = search.trim().toLowerCase();
  const rows = o.threads.filter((t) => t.queues.includes(queue) && (!s || `${t.name} ${t.preview} ${t.context ?? ''}`.toLowerCase().includes(s)));
  if (queue === 'prioritaires') return rows.sort((a, b) => (a.priority ?? 1e9) - (b.priority ?? 1e9));
  if (queue === 'appels' || queue === 'a_approuver') return rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  if (queue === 'reportees') return rows.sort((a, b) => (a.snoozedUntil ?? '').localeCompare(b.snoozedUntil ?? ''));
  return rows.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));
}

/** File à ouvrir pour une conversation demandée directement (lien de l'Accueil). */
export function queueFor(o: Overview, key: string): QueueId {
  const t = o.threads.find((x) => x.key === key);
  if (!t) return 'prioritaires';
  return (QUEUE_IDS.find((q) => t.queues.includes(q)) ?? 'historique');
}

// ---------- Conversation ----------

export interface TimelineItem {
  id: string;
  at: string | null;
  dir: 'out' | 'in' | 'call' | 'rdv' | 'note' | 'sys';
  title: string;
  body: string | null;
  category?: ReplyCategory | null;
  inboxId?: number;
  reason?: string | null;
  status?: string;
}

export interface InboxInfo { id: number; subject: string; snippet: string; category: ReplyCategory | null; category_reason: string | null; kind: string; status: string; reply_draft_id: number | null; at: string; from_email: string }

export interface ThreadDetail {
  key: string;
  candidateId: number | null;
  companyId: number | null;
  name: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  score: number | null;
  campaign: string | null;
  campaignId: number | null;
  inCrm: boolean;
  optedOut: boolean;
  opportunities: { id: number; title: string; amount: number | null; stage: string }[];
  timeline: TimelineItem[];
  /** Dernière réponse reçue (à traiter en priorité, sinon la plus récente). */
  reply: InboxInfo | null;
  replyDraft: Draft | null;
  /** Messages préparés non envoyés (hors réponse), le plus ancien d'abord. */
  pending: Draft[];
  call: Draft | null;
  /** Relances, appels et emails à faire (activités dues aujourd'hui ou en retard). */
  tasks: { id: number; type: string; title: string; dueAt: string | null; notes: string | null }[];
  rdvProposal: RdvProposal | null;
  stopped: boolean;
  snoozedUntil: string | null;
  doneAt: string | null;
}

const STEP_LABEL = (d: { channel: string; step: number }) =>
  d.channel === 'appel' ? 'appel' : d.channel === 'linkedin' ? 'message LinkedIn' : d.step === 0 ? 'premier email' : d.step === 30 ? 'réponse' : d.step === 20 ? 'confirmation de rendez-vous' : d.step === 21 ? 'rappel de rendez-vous' : `relance ${d.step}`;

export async function threadDetail(db: Db, key: string, opts: { now?: Date } = {}): Promise<ThreadDetail | null> {
  const id = Number(key.slice(1));
  if (!Number.isInteger(id) || id <= 0) return null;
  const isCand = key.startsWith('p');
  const st = (await threadStates(db)).get(key);
  let cand = null as Awaited<ReturnType<typeof getCandidate>> | null;
  let companyId: number | null;
  if (isCand) {
    cand = (await getCandidate(db, id)) ?? null;
    if (!cand) return null;
    companyId = cand.company_id;
  } else {
    companyId = id;
  }
  const company = companyId ? await db.get<{ name: string; email: string | null; phone: string | null; do_not_contact: number | null; siren: string | null }>('SELECT name, email, phone, do_not_contact, siren FROM companies WHERE id = ?', [companyId]) : null;
  if (!cand && !company) return null;
  const exec = cand ? executivesOf(cand)[0] : null;
  const primary = companyId ? await db.get<{ first_name: string | null; last_name: string; email: string | null; phone: string | null }>('SELECT first_name, last_name, email, phone FROM contacts WHERE company_id = ? ORDER BY is_primary DESC, id LIMIT 1', [companyId]) : null;
  const camp = cand?.campaign_id ? await db.get<{ name: string }>('SELECT name FROM campaigns WHERE id = ?', [cand.campaign_id]) : null;

  // Historique unifié (v_interactions), enrichi des messages et des envois.
  const rows = await db.all<{ source: string; source_id: number; kind: string; title: string; detail: string | null; at: string | null }>(
    `SELECT source, source_id, kind, title, detail, at FROM v_interactions WHERE ${isCand ? 'candidate_id = ? OR (company_id IS NOT NULL AND company_id = ?)' : 'company_id = ?'} ORDER BY at, source, source_id`,
    isCand ? [id, companyId ?? -1] : [id],
  );
  const draftIds = rows.filter((r) => r.source === 'email_envoye').map((r) => r.source_id);
  const draftMap = new Map<number, Draft>();
  if (draftIds.length) for (const d of await db.all<Draft>(`SELECT * FROM outreach_drafts WHERE id IN (${draftIds.join(',')})`)) draftMap.set(d.id, d);
  const inboxRows = isCand ? await db.all<InboxInfo>(`SELECT id, subject, snippet, category, category_reason, kind, status, reply_draft_id, ${receivedAtSql()} AS at, from_email FROM inbox_messages WHERE candidate_id = ? ORDER BY ${receivedAtSql()}, id`, [id]) : [];
  const inboxMap = new Map(inboxRows.map((m) => [m.id, m]));
  const timeline: TimelineItem[] = [];
  for (const r of rows) {
    if (r.source === 'email_envoye') {
      const d = draftMap.get(r.source_id);
      if (!d) continue;
      if (d.channel === 'appel') continue; // l'appel est retracé par son activité (issue, notes)
      timeline.push({ id: `d${d.id}`, at: r.at, dir: 'out', title: `Vous · ${STEP_LABEL(d)}`, body: d.body.split('\n—\n')[0].trim(), status: d.sent_via === 'smtp' ? 'accepté par le serveur' : 'envoi confirmé par vous' });
    } else if (r.source === 'email_recu') {
      const m = inboxMap.get(r.source_id);
      timeline.push({ id: `m${r.source_id}`, at: r.at, dir: 'in', title: m?.from_email ?? 'Message reçu', body: r.detail, category: (m?.category ?? null) as ReplyCategory | null, inboxId: r.source_id, reason: m?.category_reason ?? null, status: m?.status });
    } else if (r.source === 'activite') {
      // Les emails sont déjà retracés par les envois et les messages reçus.
      if (isCand && r.kind === 'email') continue;
      const dir: TimelineItem['dir'] = r.kind === 'appel' ? 'call' : r.kind === 'rdv' || r.kind === 'reunion' ? 'rdv' : 'note';
      timeline.push({ id: `a${r.source_id}`, at: r.at, dir, title: r.title, body: r.detail });
    } else if (r.source === 'journal') {
      if (!/^statut|^validation|^modification$/.test(r.kind) || !/statut|étape|ajouté au CRM|Opportunité/i.test(r.title)) continue;
      timeline.push({ id: `j${r.source_id}`, at: r.at, dir: 'sys', title: r.title, body: null });
    } else {
      timeline.push({ id: `${r.source[0]}${r.source_id}`, at: r.at, dir: 'sys', title: r.title, body: r.detail });
    }
  }
  timeline.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));

  const toTreat = [...inboxRows].reverse().find((m) => m.status === 'a_traiter');
  const reply = toTreat ?? inboxRows[inboxRows.length - 1] ?? null;
  const replyDraft = reply?.reply_draft_id ? (await db.get<Draft>("SELECT * FROM outreach_drafts WHERE id = ? AND status IN ('brouillon','approuve','envoye')", [reply.reply_draft_id])) ?? null : null;
  const pending = isCand
    ? await db.all<Draft>("SELECT * FROM outreach_drafts WHERE candidate_id = ? AND channel <> 'appel' AND status IN ('brouillon','approuve') AND step <> 30 ORDER BY step = 0 DESC, id", [id])
    : [];
  const call = isCand ? (await db.get<Draft>("SELECT * FROM outreach_drafts WHERE candidate_id = ? AND channel = 'appel' AND status IN ('brouillon','approuve','planifie') ORDER BY CASE status WHEN 'planifie' THEN 1 ELSE 0 END, scheduled_for, id LIMIT 1", [id])) ?? null : null;
  const nowD = opts.now ?? new Date();
  const tasks = companyId
    ? (await db.all<{ id: number; type: string; title: string; due_at: string | null; notes: string | null }>(
      `SELECT id, type, title, due_at, notes FROM activities WHERE company_id = ? AND type IN ('relance','appel','email') AND status IN ('a_faire','en_cours')
          AND due_at IS NOT NULL AND substr(due_at, 1, 10) <= ? AND title NOT LIKE 'Relance prospection%' ORDER BY due_at, id`,
      [companyId, toLocalIsoDate(nowD)],
    )).map((t) => ({ id: t.id, type: t.type, title: t.title, dueAt: t.due_at, notes: t.notes }))
    : [];
  const opportunities = companyId
    ? (await db.all<{ id: number; title: string; amount_cents: number; amount_known: number | null; stage: string }>(
      "SELECT o.id, o.title, o.amount_cents, o.amount_known, s.name AS stage FROM opportunities o JOIN pipeline_stages s ON s.id = o.stage_id WHERE o.company_id = ? AND o.status = 'open' AND o.archived_at IS NULL ORDER BY o.id DESC",
      [companyId],
    )).map((o) => ({ id: o.id, title: o.title, amount: amountKnown(o) ? o.amount_cents : null, stage: o.stage }))
    : [];
  const optedOut = !!(cand?.status === 'oppose' || company?.do_not_contact || (await findOptout(db, { siren: cand?.siren ?? company?.siren ?? null, email: cand?.email ?? company?.email ?? null })));
  const hasRdv = companyId ? !!(await db.get("SELECT id FROM activities WHERE company_id = ? AND type = 'rdv' AND status <> 'annule' AND created_at >= ?", [companyId, reply?.at ?? '9999'])) : false;
  const rdvProposal = reply && reply.status === 'a_traiter' && !hasRdv && reply.kind === 'reponse' ? detectRdvProposal(reply.snippet, opts.now ?? new Date()) : null;
  const hasPlanned = isCand ? !!(await db.get("SELECT id FROM outreach_drafts WHERE candidate_id = ? AND status = 'annule' AND step BETWEEN 1 AND 19", [id])) : false;
  return {
    key, candidateId: cand?.id ?? null, companyId,
    name: cand ? displayName(cand) : company!.name,
    contact: exec ? [exec.first_name, exec.last_name].filter(Boolean).join(' ') || null : primary ? [primary.first_name, primary.last_name].filter(Boolean).join(' ') : null,
    email: cand?.email ?? primary?.email ?? company?.email ?? null,
    phone: cand?.phone ?? primary?.phone ?? company?.phone ?? null,
    score: cand ? cand.score_v2 ?? cand.score : null,
    campaign: camp?.name ?? null, campaignId: cand?.campaign_id ?? null,
    inCrm: !!companyId, optedOut, opportunities, timeline, reply, replyDraft, pending, call, tasks, rdvProposal,
    stopped: !!reply && hasPlanned,
    snoozedUntil: st?.snoozed_until ?? null, doneAt: st?.done_at ?? null,
  };
}

// ---------- Rendez-vous détecté dans une réponse (proposition seulement) ----------

export interface RdvProposal { at: string; label: string; evidence: string }

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const SHORT_DAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

/**
 * Repère une proposition de rendez-vous dans le texte d'une réponse (jour de la
 * semaine ou date, heure ou moment de la journée). C'est une PROPOSITION : le
 * rendez-vous n'est créé qu'après un clic explicite sur « Créer le rendez-vous ».
 */
export function detectRdvProposal(text: string, now: Date): RdvProposal | null {
  const t = freshText(text).toLowerCase();
  let date: Date | null = null;
  let evidence = '';
  const explicit = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  const dayRe = new RegExp(`\\b(${DAYS.join('|')})\\b`);
  const named = t.match(dayRe);
  if (named) {
    const target = DAYS.indexOf(named[1]);
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let diff = (target - d.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    d.setDate(d.getDate() + diff);
    date = d;
    evidence = named[0];
  } else if (explicit) {
    const dd = Number(explicit[1]);
    const mm = Number(explicit[2]);
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
      let y = explicit[3] ? Number(explicit[3].length === 2 ? `20${explicit[3]}` : explicit[3]) : now.getFullYear();
      let d = new Date(y, mm - 1, dd);
      if (!explicit[3] && d.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) { y += 1; d = new Date(y, mm - 1, dd); }
      date = d;
      evidence = explicit[0];
    }
  } else if (/\bdemain\b/.test(t)) {
    date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    evidence = 'demain';
  }
  if (!date) return null;
  let h = 10;
  let min = 0;
  const hour = t.match(/\b(\d{1,2})\s?h(?:eures?)?\s?(\d{2})?\b/);
  if (hour && Number(hour[1]) >= 7 && Number(hour[1]) <= 20) {
    h = Number(hour[1]);
    min = hour[2] ? Number(hour[2]) : 0;
    evidence += ` · ${hour[0]}`;
  } else if (/fin de matin[ée]e/.test(t)) { h = 11; evidence += ' · fin de matinée'; }
  else if (/fin d'apr[èe]s-midi|fin d’apr[èe]s-midi/.test(t)) { h = 17; evidence += ' · fin d’après-midi'; }
  else if (/apr[èe]s-midi/.test(t)) { h = 14; evidence += ' · après-midi'; }
  else if (/\bmidi\b/.test(t)) { h = 12; evidence += ' · midi'; }
  else if (/\bmatin\b/.test(t)) { h = 9; evidence += ' · matin'; }
  const pad = (n: number) => String(n).padStart(2, '0');
  const at = `${toLocalIsoDate(date)}T${pad(h)}:${pad(min)}`;
  return { at, label: `${SHORT_DAYS[date.getDay()]} ${pad(date.getDate())}/${pad(date.getMonth() + 1)} · ${pad(h)}:${pad(min)}`, evidence: evidence.trim() };
}

// ---------- Actions ----------

async function upsertState(db: Db, key: string, p: { snoozed_until?: string | null; done_at?: string | null; done_inbox_ids?: string }): Promise<void> {
  await db.run("INSERT INTO conversation_states (thread_key) VALUES (?) ON CONFLICT(thread_key) DO NOTHING", [key]);
  const sets = Object.keys(p).map((k) => `${k} = ?`);
  await db.run(`UPDATE conversation_states SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE thread_key = ?`, [...Object.values(p), key]);
}

function checkKey(key: string) {
  if (!/^[pe]\d+$/.test(key)) throw new BusinessError('Conversation inconnue.');
}

/** Reporte la conversation : elle quitte les files et revient dans « Prioritaires » à la date choisie. */
export async function snoozeThread(db: Db, key: string, until: string, now = new Date()): Promise<void> {
  checkKey(key);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(until)) throw new BusinessError('Indiquez la date et l’heure du report.');
  const stamp = until.length === 16 ? `${until}:00` : until.slice(0, 19);
  if (stamp <= localStamp(now)) throw new BusinessError('La date du report doit être dans le futur.');
  await upsertState(db, key, { snoozed_until: stamp, done_at: null });
}

export async function unsnoozeThread(db: Db, key: string): Promise<void> {
  checkKey(key);
  await upsertState(db, key, { snoozed_until: null });
}

/** Marque la conversation traitée (les réponses à traiter passent en « traité ») ; annulable. */
export async function markThreadDone(db: Db, key: string, now = new Date()): Promise<void> {
  checkKey(key);
  const ids = key.startsWith('p') ? (await db.all<{ id: number }>("SELECT id FROM inbox_messages WHERE candidate_id = ? AND status = 'a_traiter'", [Number(key.slice(1))])).map((r) => r.id) : [];
  if (ids.length) await db.run(`UPDATE inbox_messages SET status = 'traite' WHERE id IN (${ids.join(',')})`);
  await upsertState(db, key, { done_at: now.toISOString(), snoozed_until: null, done_inbox_ids: JSON.stringify(ids) });
}

export async function undoThreadDone(db: Db, key: string): Promise<void> {
  checkKey(key);
  const st = await db.get<{ done_inbox_ids: string }>('SELECT done_inbox_ids FROM conversation_states WHERE thread_key = ?', [key]);
  const ids: number[] = (() => { try { return (JSON.parse(st?.done_inbox_ids ?? '[]') as unknown[]).filter((x): x is number => Number.isInteger(x)); } catch { return []; } })();
  if (ids.length) await db.run(`UPDATE inbox_messages SET status = 'a_traiter' WHERE status = 'traite' AND id IN (${ids.join(',')})`);
  await upsertState(db, key, { done_at: null, done_inbox_ids: '[]' });
}

/** Prépare (sans envoyer) la réponse au dernier message reçu ; « proposer avec l'IA » écarte d'abord la proposition non envoyée. */
export async function prepareReply(ctx: Ctx, inboxId: number, opts: { fresh?: boolean; onAiSkip?: (why: string) => void } = {}): Promise<{ draftId: number | null; generator: string | null }> {
  if (opts.fresh) {
    const m = await ctx.db.get<{ reply_draft_id: number | null }>('SELECT reply_draft_id FROM inbox_messages WHERE id = ?', [inboxId]);
    if (m?.reply_draft_id) {
      await ctx.db.run("UPDATE outreach_drafts SET status = 'rejete', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status IN ('brouillon','approuve')", [m.reply_draft_id]);
      await ctx.db.run('UPDATE inbox_messages SET reply_draft_id = NULL WHERE id = ?', [inboxId]);
    }
  }
  const id = await prepareReplyDraft(ctx, inboxId, { onAiSkip: opts.onAiSkip });
  const g = id ? await ctx.db.get<{ generator: string | null }>('SELECT generator FROM outreach_drafts WHERE id = ?', [id]) : null;
  return { draftId: id, generator: g?.generator ?? null };
}

/** Envoi direct d'un message préparé : TOUJOURS via le moteur existant et ses garde-fous (sendGuard). */
export function sendPrepared(ctx: Ctx, draftId: number): Promise<SendResult> {
  return sendDraftBySmtp(ctx, draftId);
}

export type OpportunityChoice = 'nouvelle' | 'aucune' | number;

export interface RdvInput {
  candidateId: number;
  /** Date et heure locales « AAAA-MM-JJTHH:MM ». */
  at: string;
  durationMin: number;
  mode: 'visio' | 'physique' | 'telephone';
  location?: string | null;
  opportunity: OpportunityChoice;
  opportunityTitle?: string | null;
  note?: string | null;
  /** Message reçu à l'origine du rendez-vous (marqué traité). */
  inboxId?: number | null;
}

/**
 * Crée le rendez-vous depuis une conversation, après votre clic explicite :
 * règle existante « Rendez-vous pris » (piste ajoutée au CRM, relances arrêtées,
 * confirmation et rappel préparés sans envoi), puis précise le mode, le lieu ou
 * le lien et la durée, et rattache ou crée l'opportunité choisie.
 */
export async function createRdvFromThread(ctx: Ctx, input: RdvInput): Promise<{ activityId: number; opportunityId: number | null; companyId: number }> {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.at)) throw new BusinessError('Indiquez la date et l’heure du rendez-vous.');
  if (!['visio', 'physique', 'telephone'].includes(input.mode)) throw new BusinessError('Mode du rendez-vous : visio, sur place ou téléphone.');
  if (!Number.isInteger(input.durationMin) || input.durationMin < 5 || input.durationMin > 600) throw new BusinessError('Durée du rendez-vous invalide.');
  const c = await getCandidate(ctx.db, input.candidateId);
  assert(c, 'Piste introuvable.');
  if (typeof input.opportunity === 'number' && c.company_id) {
    const o = await ctx.db.get<{ company_id: number }>("SELECT company_id FROM opportunities WHERE id = ? AND status = 'open'", [input.opportunity]);
    if (!o || o.company_id !== c.company_id) throw new BusinessError('Opportunité introuvable pour cette entreprise.');
  }
  await recordReply(ctx, input.candidateId, 'rdv', { rdvAt: input.at, note: input.note ?? undefined });
  const fresh = await getCandidate(ctx.db, input.candidateId);
  const companyId = fresh?.company_id;
  assert(companyId, 'Entreprise introuvable après l’ajout au CRM.');
  const due = `${input.at}:00`;
  const act = await ctx.db.get<{ id: number }>("SELECT id FROM activities WHERE company_id = ? AND type = 'rdv' AND due_at = ? ORDER BY id DESC LIMIT 1", [companyId, due]);
  assert(act, 'Rendez-vous introuvable après sa création.');
  let oppId: number | null = null;
  if (input.opportunity === 'nouvelle') {
    const stage = await stageForStatus(ctx.db, 'rdv');
    oppId = await createOpportunity(ctx.db, { company_id: companyId, title: input.opportunityTitle?.trim() || `Rendez-vous découverte : ${displayName(c)}`, stage_id: stage?.id });
  } else if (typeof input.opportunity === 'number') {
    oppId = input.opportunity;
  }
  if (oppId) await ctx.db.run('UPDATE opportunities SET candidate_id = COALESCE(candidate_id, ?), source_campaign_id = COALESCE(source_campaign_id, ?) WHERE id = ?', [c.id, c.campaign_id ?? null, oppId]);
  await ctx.db.run(
    "UPDATE activities SET meeting_mode = ?, location = ?, duration_min = ?, opportunity_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
    [input.mode, input.location?.trim() || null, input.durationMin, oppId, act.id],
  );
  if (input.inboxId) await ctx.db.run("UPDATE inbox_messages SET status = 'traite', action = COALESCE(action, '') || ' ; rendez-vous créé' WHERE id = ? AND status = 'a_traiter'", [input.inboxId]);
  return { activityId: act.id, opportunityId: oppId, companyId };
}

/**
 * Opposition : arrête toutes les relances programmées de l'entreprise (emails,
 * appels, activités de relance), l'inscrit au registre et la marque « ne plus contacter ».
 */
export async function markOpposition(ctx: Ctx, key: string, reason = 'Opposition signalée depuis la Messagerie'): Promise<{ cancelled: number }> {
  checkKey(key);
  const db = ctx.db;
  const id = Number(key.slice(1));
  let companyId: number | null = null;
  if (key.startsWith('p')) {
    const c = await getCandidate(db, id);
    assert(c, 'Piste introuvable.');
    companyId = c.company_id;
    await recordReply(ctx, id, 'stop', { note: reason });
  } else {
    companyId = id;
  }
  let cancelled = 0;
  if (companyId) {
    const co = await db.get<{ email: string | null; siren: string | null }>('SELECT email, siren FROM companies WHERE id = ?', [companyId]);
    if (co?.siren && !(await findOptout(db, { siren: co.siren }))) await addOptout(db, 'siren', co.siren, reason);
    else if (co?.email && !(await findOptout(db, { email: co.email }))) await addOptout(db, 'email', co.email, reason);
    for (const c of await db.all<{ id: number }>('SELECT id FROM prospect_candidates WHERE company_id = ?', [companyId])) cancelled += await cancelPending(db, c.id);
    cancelled += (await db.run("UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE company_id = ? AND status IN ('planifie','brouillon','approuve')", [companyId])).changes;
    cancelled += (await db.run("UPDATE activities SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE company_id = ? AND type IN ('relance','appel') AND status IN ('a_faire','en_cours')", [companyId])).changes;
    await db.run('UPDATE companies SET do_not_contact = 1 WHERE id = ?', [companyId]);
  }
  return { cancelled };
}

/** Planifie une relance commerciale (activité datée, visible dans « Relances » et sur l'Accueil le jour venu). */
export async function planFollowUp(db: Db, input: { companyId: number; at: string; title?: string | null; note?: string | null }): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}/.test(input.at)) throw new BusinessError('Indiquez la date de la relance.');
  const co = await db.get<{ name: string; do_not_contact: number | null }>('SELECT name, do_not_contact FROM companies WHERE id = ?', [input.companyId]);
  assert(co, 'Entreprise introuvable.');
  if (co.do_not_contact) throw new BusinessError('Opposition enregistrée : aucune relance possible.');
  const due = input.at.length === 10 ? `${input.at}T09:00:00` : `${input.at.slice(0, 16)}:00`;
  return createActivity(db, { type: 'relance', title: input.title?.trim() || `Relancer ${co.name}`, notes: input.note ?? null, company_id: input.companyId, due_at: due });
}

/** Dates proposées pour « Reporter » (09:00 locale). */
export function snoozePresets(now: Date): { label: string; at: string }[] {
  const day = toLocalIsoDate(now);
  const nextMonday = (() => { const d = new Date(now); const diff = ((8 - d.getDay()) % 7) || 7; d.setDate(d.getDate() + diff); return toLocalIsoDate(d); })();
  return [
    { label: 'Demain matin', at: `${addDays(day, 1)}T09:00` },
    { label: 'Lundi prochain', at: `${nextMonday}T09:00` },
    { label: 'Dans un mois', at: `${addDays(day, 30)}T09:00` },
  ];
}
