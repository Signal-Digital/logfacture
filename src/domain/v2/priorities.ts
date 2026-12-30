/**
 * Règle unique de priorisation (FUNCTIONAL_ARCHITECTURE § 4), commune à
 * l'Accueil et à la Messagerie (file « Prioritaires »).
 *
 * Rang de catégorie, puis valeur, puis ancienneté :
 *   1. réponses positives et demandes entrantes ;
 *   2. rendez-vous imminents (préparation sous 24 h, qualification après la tenue) ;
 *   3. opportunités proches de la signature (offre envoyée, négociation) dont la relance est due ;
 *   4. échéances clients et financières (facture échue, devis qui expire sous 3 jours, URSSAF sous 7 jours) ;
 *   5. prospection et relances (messages à valider, relances dues, appels, réponses à lire, conversations reportées revenues) ;
 *   6. administratif non urgent (tâches internes, dépenses à catégoriser).
 *
 * Exceptions critiques, remontées au rang 1 et placées en tête : URSSAF échue ou
 * sous 48 h, facture échue depuis plus de 30 jours au-dessus du seuil, sauvegarde
 * absente depuis plus de 7 jours, erreur bloquante de l'agent (dernière exécution
 * en erreur, ou rebonds anormaux).
 *
 * Dans un même rang : montant connu (de l'opportunité ou de la facture) décroissant,
 * sinon score commercial de la piste décroissant, puis ancienneté (le plus ancien d'abord).
 *
 * Lecture seule : aucune écriture en base, aucun appel réseau.
 */
import { countedBounceSql, receivedAtSql } from '@/domain/prospecting/dsn';
import { lastAutoSuspension } from '@/domain/prospecting/addressSafety';
import type { Db } from '@/lib/db';
import { amountKnown } from './model';
import { displayStatus, listInvoices } from '@/domain/invoices';
import { microBoard } from '@/domain/micro';
import { getAllSettings, getSetting } from '@/domain/settings';
import { REPLY_CATEGORIES, type ReplyCategory } from '@/domain/prospecting/replies';
import { displayName } from '@/domain/prospecting/sirene';
import { addDays, daysBetween, formatEuro, toLocalIsoDate } from '@/lib/format';

export type Rank = 1 | 2 | 3 | 4 | 5 | 6;

export const RANK_LABELS: Record<Rank, string> = {
  1: 'Réponses positives et demandes entrantes',
  2: 'Rendez-vous imminents',
  3: 'Opportunités proches de la signature',
  4: 'Échéances clients et financières',
  5: 'Prospection et relances',
  6: 'Administratif non urgent',
};

export type PriorityKind =
  | 'reponse' | 'rdv_preparer' | 'rdv_qualifier' | 'opportunite' | 'facture' | 'devis' | 'urssaf'
  | 'premiers_messages' | 'relances_prospection' | 'relance' | 'appels' | 'pistes' | 'message_a_lire' | 'reprise'
  | 'tache' | 'depenses' | 'sauvegarde' | 'agent';

export interface PriorityItem {
  /** Clé stable (sert aussi à vérifier qu'une action traitée disparaît). */
  key: string;
  rank: Rank;
  /** Exception critique : remontée au rang 1, avant les autres actions. */
  critical: boolean;
  kind: PriorityKind;
  title: string;
  detail: string;
  /** Pourquoi maintenant (urgence, ancienneté). */
  why: string;
  /** Libellé du bouton d'action. */
  cta: string;
  /** Adresse exacte de l'élément concerné. */
  route: string;
  /** Montant connu (centimes), sinon null : jamais 0 par défaut. */
  amountCents: number | null;
  /** Score commercial de la piste, sinon null. */
  score: number | null;
  /** Date de référence pour l'ancienneté (ISO). */
  since: string | null;
  /** Conversation de la Messagerie concernée (« p<id> » piste, « e<id> » entreprise). */
  threadKey: string | null;
}

/** Catégories de réponse classées au rang 1 (mêmes que les « réponses positives » des indicateurs). */
export const POSITIVE_CATEGORIES: ReplyCategory[] = ['interet', 'renseignements', 'tarif', 'references'];

/** Facture échue depuis plus de 30 jours au-dessus de ce montant restant dû (TTC) : exception critique. */
export const CRITICAL_INVOICE_CENTS = 100_000;
export const CRITICAL_INVOICE_DAYS = 30;
/** Rebonds anormaux sur 7 jours : au moins ce nombre ET au moins ce taux des emails envoyés. */
export const ABNORMAL_BOUNCES = { min: 3, rate: 0.1 };
/** Plafond d'affichage de l'Accueil. */
export const HOME_LIMIT = 7;

/** Ordre de la règle unique (tri stable et total). */
export function comparePriorities(a: PriorityItem, b: PriorityItem): number {
  const ra = a.critical ? 0 : a.rank;
  const rb = b.critical ? 0 : b.rank;
  if (ra !== rb) return ra - rb;
  // Valeur : montant connu d'abord (décroissant), sinon score de la piste (décroissant).
  if ((a.amountCents != null) !== (b.amountCents != null)) return a.amountCents != null ? -1 : 1;
  if (a.amountCents != null && b.amountCents != null && a.amountCents !== b.amountCents) return b.amountCents - a.amountCents;
  if ((a.score != null) !== (b.score != null)) return a.score != null ? -1 : 1;
  if (a.score != null && b.score != null && a.score !== b.score) return b.score - a.score;
  // Ancienneté : le plus ancien d'abord ; sans date, en dernier.
  if ((a.since != null) !== (b.since != null)) return a.since != null ? -1 : 1;
  if (a.since && b.since && a.since !== b.since) return a.since < b.since ? -1 : 1;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

export function sortPriorities(items: PriorityItem[]): PriorityItem[] {
  return [...items].sort(comparePriorities);
}

// ---------- Collecte ----------

const pad = (n: number) => String(n).padStart(2, '0');
/** Date et heure locales sans fuseau (format des échéances d'activités). */
export function localStamp(d: Date): string {
  return `${toLocalIsoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const frDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const hm = (iso: string) => iso.slice(11, 16).replace(':', ' h ').replace(/ h 00$/, ' h');
function ago(iso: string, now: Date): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return 'il y a moins d’une heure';
  if (h < 24) return `il y a ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hier' : `il y a ${d} jours`;
}
const excerpt = (s: string, n = 90) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trim()}…` : t;
};

export interface ThreadState { thread_key: string; snoozed_until: string | null; done_at: string | null }

export async function threadStates(db: Db): Promise<Map<string, ThreadState>> {
  const rows = await db.all<ThreadState>('SELECT thread_key, snoozed_until, done_at FROM conversation_states');
  return new Map(rows.map((r) => [r.thread_key, r]));
}

/** Conversation masquée des files de travail : reportée (date future) ou traitée après le dernier événement. */
export function hiddenThread(st: ThreadState | undefined, lastEventAt: string | null, nowStamp: string): boolean {
  if (!st) return false;
  if (st.snoozed_until && st.snoozed_until > nowStamp) return true;
  if (st.done_at && (!lastEventAt || lastEventAt <= st.done_at)) return true;
  return false;
}

/** Montant connu de l'opportunité ouverte la plus importante de chaque entreprise. */
async function companyAmounts(db: Db): Promise<Map<number, number>> {
  const rows = await db.all<{ company_id: number; amount_cents: number; amount_known: number | null }>(
    "SELECT company_id, amount_cents, amount_known FROM opportunities WHERE status = 'open' AND archived_at IS NULL",
  );
  const m = new Map<number, number>();
  for (const r of rows) if (amountKnown(r)) m.set(r.company_id, Math.max(m.get(r.company_id) ?? 0, r.amount_cents));
  return m;
}

/** Conversation d'une entreprise : celle de la piste rattachée la plus récente, sinon l'entreprise. */
async function companyThreads(db: Db): Promise<Map<number, { key: string; candidateId: number; score: number | null }>> {
  const rows = await db.all<{ id: number; company_id: number; score: number | null }>(
    'SELECT id, company_id, COALESCE(score_v2, score) AS score FROM prospect_candidates WHERE company_id IS NOT NULL ORDER BY id',
  );
  const m = new Map<number, { key: string; candidateId: number; score: number | null }>();
  for (const r of rows) m.set(r.company_id, { key: `p${r.id}`, candidateId: r.id, score: r.score });
  return m;
}

export function threadKeyForCompany(threads: Map<number, { key: string }>, companyId: number | null): string | null {
  if (companyId == null) return null;
  return threads.get(companyId)?.key ?? `e${companyId}`;
}

export async function collectPriorities(db: Db, opts: { now?: Date } = {}): Promise<PriorityItem[]> {
  const now = opts.now ?? new Date();
  const day = toLocalIsoDate(now);
  const stamp = localStamp(now);
  const nowIso = now.toISOString();
  const settings = await getAllSettings(db);
  const states = await threadStates(db);
  const amounts = await companyAmounts(db);
  const cThreads = await companyThreads(db);
  const out: PriorityItem[] = [];
  const add = (p: Omit<PriorityItem, 'critical' | 'amountCents' | 'score' | 'since' | 'threadKey'> & Partial<PriorityItem>) =>
    out.push({ critical: false, amountCents: null, score: null, since: null, threadKey: null, ...p });

  // --- Rang 1 et 5 : réponses reçues à traiter (une action par conversation : le dernier message).
  const replies = await db.all<{ id: number; candidate_id: number; subject: string; snippet: string; category: ReplyCategory | null; kind: string; at: string; name: string; enseigne: string | null; score: number | null; company_id: number | null }>(
    `SELECT m.id, m.candidate_id, m.subject, m.snippet, m.category, m.kind, ${receivedAtSql('m')} AS at,
            c.name, c.enseigne, COALESCE(c.score_v2, c.score) AS score, c.company_id
       FROM inbox_messages m JOIN prospect_candidates c ON c.id = m.candidate_id
      WHERE m.status = 'a_traiter' ORDER BY ${receivedAtSql('m')} DESC, m.id DESC`,
  );
  const seen = new Set<string>();
  const withItem = new Set<string>();
  for (const r of replies) {
    const key = `p${r.candidate_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (hiddenThread(states.get(key), r.at, stamp)) continue;
    const name = displayName(r);
    const cat = r.category && REPLY_CATEGORIES[r.category] ? r.category : null;
    const positive = !!cat && POSITIVE_CATEGORIES.includes(cat);
    const label = cat ? REPLY_CATEGORIES[cat].label : 'Réponse';
    withItem.add(key);
    add({
      key: `reponse:${r.id}`, rank: positive ? 1 : 5, kind: positive ? 'reponse' : 'message_a_lire',
      title: positive ? `Répondre à ${name}` : `Lire la réponse de ${name}`,
      detail: `${label} : « ${excerpt(r.snippet || r.subject)} »`,
      why: `Reçue ${ago(r.at, now)}${r.score != null ? ` · piste ${r.score}` : ''}`,
      cta: positive ? 'Répondre' : 'Ouvrir', route: `/messagerie?fil=${key}`, threadKey: key,
      amountCents: r.company_id ? amounts.get(r.company_id) ?? null : null, score: r.score, since: r.at,
    });
  }

  // --- Rang 2 : rendez-vous à préparer (sous 24 h) ou à qualifier (tenus, encore ouverts, 14 derniers jours).
  const soon = localStamp(new Date(now.getTime() + 24 * 3_600_000));
  const past = `${addDays(day, -14)}T00:00:00`;
  const rdvs = await db.all<{ id: number; title: string; due_at: string; duration_min: number | null; company_id: number | null; company_name: string | null; meeting_mode: string | null; location: string | null }>(
    `SELECT a.id, a.title, a.due_at, a.duration_min, a.company_id, c.name AS company_name, a.meeting_mode, a.location
       FROM activities a LEFT JOIN companies c ON c.id = a.company_id
      WHERE a.type IN ('rdv','reunion') AND a.status IN ('a_faire','en_cours') AND a.due_at IS NOT NULL AND a.due_at >= ? AND a.due_at <= ?`,
    [past, soon],
  );
  for (const a of rdvs) {
    const upcoming = a.due_at >= stamp;
    const who = a.company_name ?? a.title;
    const thread = threadKeyForCompany(cThreads, a.company_id);
    add({
      key: `rdv:${a.id}`, rank: 2, kind: upcoming ? 'rdv_preparer' : 'rdv_qualifier',
      title: upcoming ? `Préparer le rendez-vous avec ${who}` : `Qualifier le rendez-vous tenu avec ${who}`,
      detail: `${a.due_at.slice(0, 10) === day ? 'Aujourd’hui' : frDate(a.due_at)} ${hm(a.due_at)}${a.meeting_mode ? ` · ${MODE_LABELS[a.meeting_mode] ?? a.meeting_mode}` : ''}${a.location ? ` · ${a.location}` : ''}`,
      why: upcoming ? 'Dans moins de 24 h' : 'Rendez-vous passé, compte rendu et qualification à saisir',
      cta: upcoming ? 'Préparer' : 'Qualifier',
      route: a.company_id ? `/clients/${a.company_id}` : '/messagerie/activites',
      amountCents: a.company_id ? amounts.get(a.company_id) ?? null : null,
      score: a.company_id ? cThreads.get(a.company_id)?.score ?? null : null,
      since: a.due_at, threadKey: thread,
    });
  }

  // --- Rang 3 : opportunités à l'étape « Devis envoyé » ou « Négociation », relance due
  // (aucune activité depuis 7 jours, ou signature prévue sous 7 jours).
  const opps = await db.all<{ id: number; title: string; company_id: number; company_name: string; amount_cents: number; amount_known: number | null; stage: string; expected_close_date: string | null; last_at: string | null; created_at: string }>(
    `SELECT o.id, o.title, o.company_id, c.name AS company_name, o.amount_cents, o.amount_known, s.name AS stage, o.expected_close_date, o.created_at,
            (SELECT MAX(COALESCE(a.done_at, a.created_at)) FROM activities a WHERE a.company_id = o.company_id AND a.status = 'fait') AS last_at
       FROM opportunities o JOIN pipeline_stages s ON s.id = o.stage_id JOIN companies c ON c.id = o.company_id
      WHERE o.status = 'open' AND o.archived_at IS NULL AND s.kind = 'open' AND s.status_key = 'devis_envoye'`,
  );
  for (const o of opps) {
    const ref = (o.last_at ?? o.created_at).slice(0, 10);
    const idle = daysBetween(ref, day);
    const closing = !!o.expected_close_date && o.expected_close_date <= addDays(day, 7);
    if (idle < 7 && !closing) continue;
    const known = amountKnown(o);
    add({
      key: `opportunite:${o.id}`, rank: 3, kind: 'opportunite',
      title: `Relancer ${o.company_name}`,
      detail: `${o.stage} · ${known ? `${formatEuro(o.amount_cents)} HT` : 'montant inconnu'} · ${o.title}`,
      why: closing && o.expected_close_date ? `Signature prévue le ${frDate(o.expected_close_date)}` : `Aucune activité depuis ${idle} jours`,
      cta: 'Relancer', route: `/clients/${o.company_id}`,
      amountCents: known ? o.amount_cents : null, since: o.last_at ?? o.created_at,
      threadKey: threadKeyForCompany(cThreads, o.company_id),
    });
  }

  // --- Rang 4 : factures échues (exception critique au-delà de 30 jours et du seuil).
  for (const i of await listInvoices(db, {})) {
    if (i.kind === 'avoir' || displayStatus(i, i.due_cents, day) !== 'en_retard' || !i.due_date) continue;
    const late = daysBetween(i.due_date, day);
    const critical = late > CRITICAL_INVOICE_DAYS && i.due_cents >= CRITICAL_INVOICE_CENTS;
    add({
      key: `facture:${i.id}`, rank: critical ? 1 : 4, critical, kind: 'facture',
      title: `Relancer la facture ${i.number ?? ''}`.trim(),
      detail: `${i.company_name} · ${formatEuro(i.due_cents)} restant dû`,
      why: `Échue depuis ${late} jour${late > 1 ? 's' : ''}${critical ? ' (plus de 30 jours)' : ''}`,
      cta: 'Préparer la relance', route: `/facturation/factures/${i.id}`,
      amountCents: i.due_cents, since: i.due_date,
    });
  }
  // Devis qui expirent sous 3 jours.
  const quotes = await db.all<{ id: number; number: string | null; company_name: string; total_ht_cents: number; validity_date: string }>(
    `SELECT q.id, q.number, c.name AS company_name, q.total_ht_cents, q.validity_date FROM quotes q JOIN companies c ON c.id = q.company_id
      WHERE q.status IN ('envoye','attente_signature') AND q.archived_at IS NULL AND q.validity_date BETWEEN ? AND ?`,
    [day, addDays(day, 3)],
  );
  for (const q of quotes) {
    const left = daysBetween(day, q.validity_date);
    add({
      key: `devis:${q.id}`, rank: 4, kind: 'devis',
      title: `Relancer le devis ${q.number ?? ''} avant expiration`.replace('  ', ' '),
      detail: `${q.company_name} · ${formatEuro(q.total_ht_cents)} HT`,
      why: left === 0 ? 'Expire aujourd’hui' : `Expire dans ${left} jour${left > 1 ? 's' : ''} (${frDate(q.validity_date)})`,
      cta: 'Ouvrir le devis', route: `/facturation/devis/${q.id}`, amountCents: q.total_ht_cents, since: q.validity_date,
    });
  }
  // Déclaration URSSAF (micro-entreprise configurée) : sous 7 jours ; échue ou sous 48 h = critique.
  if (settings.micro.activity) {
    const mb = await microBoard(db, day);
    const t = mb.toDeclare;
    if (t && !t.declared && t.days <= 7) {
      const critical = t.days <= 2;
      add({
        key: `urssaf:${t.key}`, rank: critical ? 1 : 4, critical, kind: 'urssaf',
        title: `Déclarer le chiffre d’affaires du ${t.label} à l’URSSAF`,
        detail: `Échéance le ${frDate(t.deadline)} · ${formatEuro(t.revenue)} encaissés sur la période`,
        why: t.days < 0 ? `Échéance dépassée depuis ${-t.days} jour${-t.days > 1 ? 's' : ''}` : t.days === 0 ? 'Échéance aujourd’hui' : `Dans ${t.days} jour${t.days > 1 ? 's' : ''}`,
        cta: 'Ouvrir', route: '/finances/micro-entreprise', since: t.deadline,
      });
    }
  }

  // --- Rang 5 : prospection et relances.
  const firsts = await db.all<{ candidate_id: number; score: number | null; at: string }>(
    `SELECT d.candidate_id, COALESCE(c.score_v2, c.score) AS score, d.created_at AS at FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
      WHERE d.channel <> 'appel' AND d.step = 0 AND d.status IN ('brouillon','approuve') AND c.status <> 'oppose'`,
  );
  if (firsts.length) {
    add({
      key: 'premiers_messages', rank: 5, kind: 'premiers_messages',
      title: `Valider ${firsts.length} premier${firsts.length > 1 ? 's' : ''} message${firsts.length > 1 ? 's' : ''}`,
      detail: settings.prospecting.sending_paused ? 'Prospection · les envois restent suspendus' : 'Prospection · relecture avant tout envoi',
      why: 'Préparés par l’agent, aucun envoi sans votre validation', cta: 'Valider', route: '/messagerie?file=a_approuver',
      score: Math.max(...firsts.map((f) => f.score ?? 0)), since: firsts.map((f) => f.at).sort()[0],
    });
  }
  const followUps = await db.all<{ n: number; at: string | null }>(
    `SELECT COUNT(*) AS n, MIN(COALESCE(d.scheduled_for, d.created_at)) AS at FROM outreach_drafts d
      WHERE d.channel = 'email' AND d.step BETWEEN 1 AND 9 AND d.status IN ('brouillon','approuve')`,
  );
  if (followUps[0]?.n) {
    const n = followUps[0].n;
    add({
      key: 'relances_prospection', rank: 5, kind: 'relances_prospection',
      title: `Envoyer ${n} relance${n > 1 ? 's' : ''} de prospection`, detail: 'Relances arrivées à échéance, à relire',
      why: settings.prospecting.sending_paused ? 'Envois de prospection suspendus : elles partiront à la reprise' : 'Dues aujourd’hui',
      cta: 'Relire', route: '/messagerie?file=relances', since: followUps[0].at,
    });
  }
  const calls = await callsDueCount(db, day);
  if (calls) {
    const cap = await callsPerDay(db);
    const n = Math.min(calls, cap);
    add({
      key: 'appels', rank: 5, kind: 'appels', title: `Passer ${n} appel${n > 1 ? 's' : ''}`,
      detail: `Session d’appels du jour${calls > cap ? ` (${calls} prêts, ${cap} proposés par jour)` : ''}`,
      why: 'Relances téléphoniques après email, puis premiers contacts', cta: 'Appeler', route: '/messagerie?file=appels',
    });
  }
  const acts = await db.all<{ id: number; type: string; title: string; due_at: string; company_id: number | null; company_name: string | null; project_id: number | null; opportunity_id: number | null }>(
    `SELECT a.id, a.type, a.title, a.due_at, a.company_id, c.name AS company_name, a.project_id, a.opportunity_id
       FROM activities a LEFT JOIN companies c ON c.id = a.company_id
      WHERE a.status IN ('a_faire','en_cours') AND a.due_at IS NOT NULL AND a.due_at <= ? AND a.type IN ('relance','appel','email','tache','audit')
        AND a.title NOT LIKE 'Relance prospection%'`,
    [`${day}T23:59:59`],
  );
  for (const a of acts) {
    const commercial = a.type !== 'tache' && a.type !== 'audit';
    const thread = commercial ? threadKeyForCompany(cThreads, a.company_id) : null;
    if (thread && hiddenThread(states.get(thread), null, stamp)) continue;
    const late = a.due_at.slice(0, 10) < day;
    add({
      key: `activite:${a.id}`, rank: commercial ? 5 : 6, kind: commercial ? 'relance' : 'tache',
      title: a.title, detail: [a.company_name, a.due_at.slice(11, 16) !== '00:00' ? `${frDate(a.due_at)} ${hm(a.due_at)}` : frDate(a.due_at)].filter(Boolean).join(' · '),
      why: late ? `En retard depuis le ${frDate(a.due_at)}` : 'Prévue aujourd’hui',
      cta: 'Ouvrir',
      route: thread ? `/messagerie?fil=${thread}` : a.project_id ? `/projets/${a.project_id}` : a.company_id ? `/clients/${a.company_id}` : '/messagerie/ancienne/activites',
      amountCents: a.company_id ? amounts.get(a.company_id) ?? null : null, since: a.due_at, threadKey: thread,
    });
    if (thread) withItem.add(thread);
  }
  // Conversations reportées dont la date est arrivée : elles reviennent en « Prioritaires ».
  for (const st of states.values()) {
    // Report et « traitée » s'excluent (chaque action efface l'autre).
    if (!st.snoozed_until || st.snoozed_until > stamp || st.done_at || withItem.has(st.thread_key)) continue;
    const name = await threadName(db, st.thread_key);
    if (!name) continue;
    add({
      key: `reprise:${st.thread_key}`, rank: 5, kind: 'reprise', title: `Reprendre la conversation avec ${name}`,
      detail: 'Conversation reportée', why: `Reportée au ${frDate(st.snoozed_until)}`, cta: 'Reprendre',
      route: `/messagerie?fil=${st.thread_key}`, since: st.snoozed_until, threadKey: st.thread_key,
    });
  }
  if (settings.prospecting.enabled) {
    const pistes = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'qualifie'"))?.n ?? 0;
    if (pistes) add({ key: 'pistes', rank: 5, kind: 'pistes', title: `Examiner ${pistes} piste${pistes > 1 ? 's' : ''} qualifiée${pistes > 1 ? 's' : ''}`, detail: 'Prospection · validation humaine avant tout contact', why: 'Pistes prêtes à valider', cta: 'Examiner', route: '/prospection' });
  }

  // --- Rang 6 : administratif.
  const exp = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM expenses WHERE category IS NULL OR trim(category) = ''"))?.n ?? 0;
  if (exp) add({ key: 'depenses', rank: 6, kind: 'depenses', title: `Catégoriser ${exp} dépense${exp > 1 ? 's' : ''}`, detail: 'Finances', why: 'Sans catégorie', cta: 'Ouvrir', route: '/finances' });

  // --- Exceptions critiques : sauvegarde et agent.
  const backup = await backupState(db, settings.backup.last_auto_at, now);
  if (backup.stale) {
    add({
      key: 'sauvegarde', rank: 1, critical: true, kind: 'sauvegarde',
      title: 'Faire une sauvegarde', detail: backup.last ? `Dernière sauvegarde le ${frDate(backup.last)}` : 'Aucune sauvegarde effectuée',
      why: 'Aucune sauvegarde depuis plus de 7 jours', cta: 'Sauvegarder', route: '/parametres/sauvegardes', since: backup.last,
    });
  }
  const agent = await agentFailure(db, now);
  if (agent) add({ key: 'agent', rank: 1, critical: true, kind: 'agent', title: 'Vérifier l’agent de prospection', detail: agent, why: 'Erreur bloquante de l’agent', cta: 'Ouvrir', route: '/prospection', since: nowIso });

  return sortPriorities(out);
}

export const MODE_LABELS: Record<string, string> = { visio: 'Visio', physique: 'Sur place', telephone: 'Téléphone' };

async function threadName(db: Db, key: string): Promise<string | null> {
  const id = Number(key.slice(1));
  if (key.startsWith('p')) {
    const c = await db.get<{ name: string; enseigne: string | null }>('SELECT name, enseigne FROM prospect_candidates WHERE id = ?', [id]);
    return c ? displayName(c) : null;
  }
  return (await db.get<{ name: string }>('SELECT name FROM companies WHERE id = ?', [id]))?.name ?? null;
}

/** Sauvegarde absente depuis plus de 7 jours (une base de moins de 7 jours n'est pas en défaut). */
export async function backupState(db: Db, lastAuto: string, now: Date): Promise<{ last: string | null; stale: boolean }> {
  const row = await db.get<{ at: string | null }>("SELECT MAX(at) AS at FROM audit_log WHERE entity_type = 'sauvegarde' AND action = 'creation'");
  const last = row?.at ?? (lastAuto || null);
  const week = 7 * 86_400_000;
  if (last) return { last, stale: now.getTime() - new Date(last).getTime() > week };
  const born = (await db.get<{ at: string | null }>('SELECT MIN(applied_at) AS at FROM schema_migrations'))?.at;
  return { last: null, stale: !!born && now.getTime() - new Date(born).getTime() > week };
}

/** Erreur bloquante de l'agent : dernière exécution en erreur, ou rebonds anormaux sur 7 jours. */
export async function agentFailure(db: Db, now: Date): Promise<string | null> {
  const last = await db.get<{ status: string; error: string | null; started_at: string }>('SELECT status, error, started_at FROM agent_runs ORDER BY id DESC LIMIT 1');
  if (last?.status === 'erreur') return `Dernière exécution en erreur le ${frDate(last.started_at)}${last.error ? ` : ${excerpt(last.error, 120)}` : ''}`;
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  // Suspension automatique en cours (seuil d'échecs dépassé) : motif exact.
  const auto = await lastAutoSuspension(db);
  if (auto && (await getSetting(db, 'prospecting')).sending_paused) return `Envois suspendus automatiquement le ${frDate(auto.at)} : ${auto.reason}`;
  // Rebonds réels sur 7 jours : adresses distinctes en échec (doublons, retards et accusés de lecture exclus).
  const bounces = (await db.get<{ n: number }>(
    `SELECT COUNT(DISTINCT COALESCE(bounce_recipient, 'c' || candidate_id)) AS n FROM inbox_messages WHERE ${countedBounceSql()} AND duplicate_of IS NULL AND ${receivedAtSql()} >= ?`,
    [since],
  ))?.n ?? 0;
  const sent = (await db.get<{ n: number }>("SELECT COUNT(DISTINCT lower(trim(recipient))) AS n FROM outreach_drafts WHERE channel = 'email' AND status = 'envoye' AND sent_at >= ?", [since]))?.n ?? 0;
  if (bounces >= ABNORMAL_BOUNCES.min && bounces >= ABNORMAL_BOUNCES.rate * Math.max(sent, 1)) return `${bounces} adresse${bounces > 1 ? 's' : ''} en échec sur 7 jours pour ${sent} destinataire${sent > 1 ? 's' : ''} : vérifiez les adresses et la délivrabilité`;
  return null;
}

// ---------- Appels ----------

export const CALLS_PER_DAY_DEFAULT = 10;
const MSG_SETTINGS_KEY = 'v2_messagerie';

/** Nombre d'appels proposés par jour (réglable dans la file « Appels »). */
export async function callsPerDay(db: Db): Promise<number> {
  const r = await db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [MSG_SETTINGS_KEY]);
  try {
    const n = Number(JSON.parse(r?.value ?? '{}').calls_per_day);
    return Number.isInteger(n) && n > 0 ? n : CALLS_PER_DAY_DEFAULT;
  } catch {
    return CALLS_PER_DAY_DEFAULT;
  }
}

export async function setCallsPerDay(db: Db, n: number): Promise<void> {
  if (!Number.isInteger(n) || n < 1 || n > 80) throw new Error('Indiquez un nombre d’appels entre 1 et 80.');
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [MSG_SETTINGS_KEY, JSON.stringify({ calls_per_day: n })]);
}

/** Appels prêts aujourd'hui (même périmètre que la session d'appels), sans rien modifier. */
export async function callsDueCount(db: Db, day: string): Promise<number> {
  const paused = (await getAllSettings(db)).prospecting.sending_paused;
  return (await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
      WHERE d.channel = 'appel' AND c.status IN ('qualifie','ajoute_crm') AND c.outcome IS NULL
        AND IFNULL(trim(IFNULL(d.recipient, c.phone)), '') <> ''
        AND (d.status IN ('brouillon','approuve') ${paused ? '' : "OR (d.status = 'planifie' AND d.scheduled_for <= ?)"})`,
    paused ? [] : [day],
  ))?.n ?? 0;
}

/** Actions prioritaires de l'Accueil : 7 au maximum, et le nombre total. */
export async function homePriorities(db: Db, opts: { now?: Date; limit?: number } = {}): Promise<{ items: PriorityItem[]; total: number }> {
  const all = await collectPriorities(db, opts);
  return { items: all.slice(0, opts.limit ?? HOME_LIMIT), total: all.length };
}
