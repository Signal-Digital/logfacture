/**
 * Sales Studio (lot 4) — sessions, préparation, découverte, conclusion, historique.
 *
 * Une session est rattachée à une opportunité (et donc à une entreprise). Elle
 * est enregistrée en continu : étape courante, liste de préparation, réponses
 * de découverte, propositions d'offre, conclusion. Une session interrompue
 * reste « en cours » et se reprend à la dernière étape.
 *
 * Aucune donnée n'est inventée : le briefing ne montre que des informations de
 * la base, chacune avec sa source ; une donnée absente est signalée comme
 * inconnue. Sans IA, toutes les étapes fonctionnent (modèles déterministes).
 *
 * Les champs fixes de la phase 3 (`meeting_qualifications`) restent alimentés
 * par `saveQualification` quand l'opportunité vient d'une piste de prospection.
 */
import type { Db } from '@/lib/db';
import type { Ctx } from '../context';
import { BusinessError, assert } from '../context';
import { logEvent } from '../audit';
import { formatDate, formatEuro } from '@/lib/format';
import { createActivity } from '../activities';
import { listStages, moveOpportunity, updateOpportunity, type Stage } from '../pipeline';
import { getQualification, meetingBriefing, qualificationStatus, saveQualification, type MeetingQualification } from '../prospecting/conversion';
import { FINDINGS, CONFIDENCE_LABELS, loadAudit } from '../prospecting/audit';
import { amountKnown, listInteractions } from './model';
import { chosenOfferConfig, computeOffer, discountLimitBp, listOfferConfigs, snapshotOffer } from './studioOffer';

// ---------- Étapes ----------

export type StudioStep = 'preparation' | 'decouverte' | 'presentation' | 'offre' | 'devis' | 'conclusion';
export const STUDIO_STEPS: { key: StudioStep; label: string; available: boolean }[] = [
  { key: 'preparation', label: 'Préparation', available: true },
  { key: 'decouverte', label: 'Découverte', available: true },
  { key: 'presentation', label: 'Présentation', available: true },
  { key: 'offre', label: 'Offre', available: true },
  { key: 'devis', label: 'Devis', available: true },
  { key: 'conclusion', label: 'Conclusion', available: true },
];
export type WorkStep = Exclude<StudioStep, 'presentation'>;
export const WORK_STEPS: WorkStep[] = ['preparation', 'decouverte', 'offre', 'devis', 'conclusion'];
export function isWorkStep(s: string | undefined | null): s is WorkStep {
  return !!s && (WORK_STEPS as string[]).includes(s);
}

/** Statut enregistré (contrainte de la migration 15) correspondant à l'étape. */
const STATUS_OF: Record<WorkStep, string> = { preparation: 'preparation', decouverte: 'decouverte', offre: 'offre', devis: 'offre', conclusion: 'conclusion' };

export type SessionStatus = 'preparation' | 'decouverte' | 'offre' | 'conclusion' | 'terminee' | 'annulee';
export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  preparation: 'En cours', decouverte: 'En cours', offre: 'En cours', conclusion: 'En cours', terminee: 'Terminée', annulee: 'Annulée',
};

export interface SalesSession {
  id: number;
  company_id: number | null;
  opportunity_id: number | null;
  candidate_id: number | null;
  title: string;
  status: SessionStatus;
  meeting_at: string | null;
  mode: 'visio' | 'physique' | 'telephone' | null;
  quote_id: number | null;
  outcome: string | null;
  current_step: WorkStep | null;
  checklist_json: string | null;
  conclusion_json: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export function isOpen(s: Pick<SalesSession, 'status'>): boolean {
  return s.status !== 'terminee' && s.status !== 'annulee';
}

// ---------- Sessions ----------

export async function getSession(db: Db, id: number): Promise<SalesSession | undefined> {
  return db.get<SalesSession>('SELECT * FROM sales_sessions WHERE id = ?', [id]);
}

/** Session en cours de l'opportunité (la plus récente), s'il y en a une. */
export async function activeSession(db: Db, opportunityId: number): Promise<SalesSession | undefined> {
  return db.get<SalesSession>("SELECT * FROM sales_sessions WHERE opportunity_id = ? AND status NOT IN ('terminee','annulee') ORDER BY id DESC LIMIT 1", [opportunityId]);
}

export interface SessionListRow extends SalesSession {
  company_name: string | null;
  opportunity_title: string | null;
  quote_number: string | null;
  quote_status: string | null;
}

export async function listSessions(db: Db, opts: { opportunityId?: number; companyId?: number } = {}): Promise<SessionListRow[]> {
  const where: string[] = [];
  const p: number[] = [];
  if (opts.opportunityId) { where.push('s.opportunity_id = ?'); p.push(opts.opportunityId); }
  if (opts.companyId) { where.push('s.company_id = ?'); p.push(opts.companyId); }
  return db.all<SessionListRow>(
    `SELECT s.*, c.name AS company_name, o.title AS opportunity_title, q.number AS quote_number, q.status AS quote_status
       FROM sales_sessions s LEFT JOIN companies c ON c.id = s.company_id LEFT JOIN opportunities o ON o.id = s.opportunity_id LEFT JOIN quotes q ON q.id = s.quote_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.created_at DESC, s.id DESC`,
    p,
  );
}

/** Prochain rendez-vous planifié lié à l'opportunité (ou à l'entreprise). */
export async function nextMeeting(db: Db, opportunityId: number, companyId: number): Promise<{ id: number; title: string; due_at: string | null; meeting_mode: string | null; location: string | null } | undefined> {
  return db.get(
    `SELECT id, title, due_at, meeting_mode, location FROM activities
      WHERE type = 'rdv' AND status IN ('a_faire','en_cours') AND (opportunity_id = ? OR (opportunity_id IS NULL AND company_id = ?))
      ORDER BY CASE WHEN opportunity_id = ? THEN 0 ELSE 1 END, due_at IS NULL, due_at LIMIT 1`,
    [opportunityId, companyId, opportunityId],
  );
}

/**
 * Démarre une session pour l'opportunité, ou renvoie celle qui est en cours
 * (jamais deux sessions ouvertes pour la même opportunité).
 */
export async function startSession(db: Db, opportunityId: number): Promise<SalesSession> {
  const cur = await activeSession(db, opportunityId);
  if (cur) return cur;
  const o = await db.get<{ id: number; company_id: number; title: string; candidate_id: number | null; status: string; company_name: string }>(
    'SELECT o.*, c.name AS company_name FROM opportunities o JOIN companies c ON c.id = o.company_id WHERE o.id = ?', [opportunityId],
  );
  assert(o, 'Opportunité introuvable.');
  const rdv = await nextMeeting(db, opportunityId, o.company_id);
  const mode = rdv?.meeting_mode && ['visio', 'physique', 'telephone'].includes(rdv.meeting_mode) ? rdv.meeting_mode : null;
  const r = await db.run(
    `INSERT INTO sales_sessions (company_id, opportunity_id, candidate_id, title, status, meeting_at, mode, current_step) VALUES (?, ?, ?, ?, 'preparation', ?, ?, 'preparation')`,
    [o.company_id, opportunityId, o.candidate_id ?? null, `${o.company_name} — ${o.title}`, rdv?.due_at ?? null, mode],
  );
  await logEvent(db, { entity: 'opportunite', id: opportunityId, action: 'sales_studio', summary: `Sales Studio : session démarrée pour « ${o.title} »`, companyId: o.company_id });
  return (await getSession(db, r.lastInsertId))!;
}

async function openSession(db: Db, id: number): Promise<SalesSession> {
  const s = await getSession(db, id);
  assert(s, 'Session introuvable.');
  if (!isOpen(s)) throw new BusinessError('Session terminée : elle reste consultable mais n’est plus modifiable.');
  return s;
}

/** Enregistre l'étape courante (reprise à cette étape). */
export async function setStep(db: Db, id: number, step: WorkStep): Promise<void> {
  const s = await getSession(db, id);
  assert(s, 'Session introuvable.');
  if (!isOpen(s)) return;
  await db.run("UPDATE sales_sessions SET current_step = ?, status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [step, STATUS_OF[step], id]);
}

export async function updateSessionMeeting(db: Db, id: number, p: { meeting_at?: string | null; mode?: SalesSession['mode'] }): Promise<void> {
  await openSession(db, id);
  if (p.meeting_at && !/^\d{4}-\d{2}-\d{2}/.test(p.meeting_at)) throw new BusinessError('Date du rendez-vous invalide.');
  if (p.mode && !['visio', 'physique', 'telephone'].includes(p.mode)) throw new BusinessError('Mode de rendez-vous invalide.');
  const sets: string[] = [];
  const vals: (string | null)[] = [];
  if ('meeting_at' in p) { sets.push('meeting_at = ?'); vals.push(p.meeting_at || null); }
  if ('mode' in p) { sets.push('mode = ?'); vals.push(p.mode ?? null); }
  if (!sets.length) return;
  await db.run(`UPDATE sales_sessions SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [...vals, id]);
  await syncMeetingActivity(db, id);
}

/**
 * Le rendez-vous de l'agenda (activité « rdv » à faire de l'opportunité) suit
 * la date, l'heure et le mode saisis dans la session : une seule source pour la
 * fiche opportunité, l'agenda, l'accueil et le Sales Studio. Sans rendez-vous
 * planifié, une date à venir en crée un (une seule fois : il est retrouvé
 * ensuite). Une date passée ne crée rien.
 */
async function syncMeetingActivity(db: Db, sessionId: number): Promise<void> {
  const s = await getSession(db, sessionId);
  if (!s?.opportunity_id || !s.company_id || !s.meeting_at) return;
  const at = s.meeting_at.length === 16 ? `${s.meeting_at}:00` : s.meeting_at;
  const rdv = await db.get<{ id: number; due_at: string | null; meeting_mode: string | null }>(
    "SELECT id, due_at, meeting_mode FROM activities WHERE type = 'rdv' AND status IN ('a_faire','en_cours') AND opportunity_id = ? ORDER BY due_at IS NULL, due_at LIMIT 1",
    [s.opportunity_id],
  );
  if (rdv) {
    if (rdv.due_at === at && (rdv.meeting_mode ?? null) === (s.mode ?? null)) return;
    await db.run("UPDATE activities SET due_at = ?, meeting_mode = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [at, s.mode ?? null, rdv.id]);
    if (rdv.due_at !== at) await logEvent(db, { entity: 'opportunite', id: s.opportunity_id, action: 'rdv_deplace', summary: `Rendez-vous déplacé au ${at.slice(8, 10)}/${at.slice(5, 7)}/${at.slice(0, 4)} à ${at.slice(11, 16).replace(':', ' h ')} (Sales Studio)`, companyId: s.company_id });
    return;
  }
  if (at.slice(0, 16) <= new Date().toISOString().slice(0, 16)) return;
  const o = await db.get<{ title: string; contact_id: number | null }>('SELECT title, contact_id FROM opportunities WHERE id = ?', [s.opportunity_id]);
  const r = await db.run(
    "INSERT INTO activities (type, title, company_id, contact_id, opportunity_id, due_at, duration_min, meeting_mode, status) VALUES ('rdv', ?, ?, ?, ?, ?, 60, ?, 'a_faire')",
    [`Rendez-vous — ${o?.title ?? s.title}`, s.company_id, o?.contact_id ?? null, s.opportunity_id, at, s.mode ?? null],
  );
  await logEvent(db, { entity: 'opportunite', id: s.opportunity_id, action: 'rdv_planifie', summary: `Rendez-vous planifié depuis le Sales Studio (activité ${r.lastInsertId})`, companyId: s.company_id });
}

export async function cancelSession(db: Db, id: number): Promise<void> {
  const s = await openSession(db, id);
  await db.run("UPDATE sales_sessions SET status = 'annulee', completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [id]);
  await logEvent(db, { entity: 'opportunite', id: s.opportunity_id, action: 'sales_studio', summary: 'Sales Studio : session abandonnée', companyId: s.company_id });
}

// ---------- Préparation : liste de contrôle ----------

export const CHECKLIST: { key: string; label: string }[] = [
  { key: 'brief', label: 'Briefing relu (faits, échanges, audit)' },
  { key: 'questions', label: 'Questions de découverte relues' },
  { key: 'acces', label: 'Lien de visio, adresse ou numéro vérifiés' },
  { key: 'offre', label: 'Prix du catalogue et offre envisagée vérifiés' },
];

export function parseChecklist(s: Pick<SalesSession, 'checklist_json'>): Record<string, boolean> {
  try { return s.checklist_json ? JSON.parse(s.checklist_json) : {}; } catch { return {}; }
}

export async function setChecklistItem(db: Db, id: number, key: string, done: boolean): Promise<void> {
  const s = await openSession(db, id);
  assert(CHECKLIST.some((c) => c.key === key), 'Élément de préparation inconnu.');
  const cur = parseChecklist(s);
  cur[key] = done;
  await db.run("UPDATE sales_sessions SET checklist_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [JSON.stringify(cur), id]);
}

// ---------- Préparation : briefing ----------

export interface BriefItem { text: string; source: string }
export interface Brief {
  opportunity: { id: number; title: string; stage: string | null; amount: string | null; expected_close_date: string | null; need: string | null; status: string };
  company: { id: number; name: string };
  contact: string | null;
  meeting: { at: string | null; title: string; mode: string | null; location: string | null } | null;
  facts: BriefItem[];
  said: BriefItem[];
  history: BriefItem[];
  audit: { available: boolean; items: BriefItem[]; note: string | null };
  unknowns: string[];
  questions: string[];
  previousObjections: BriefItem[];
  qualification: { fields: Partial<MeetingQualification>; status: ReturnType<typeof qualificationStatus> } | null;
}

const MODE_LABELS: Record<string, string> = { visio: 'visio', physique: 'en présentiel', telephone: 'téléphone' };

export async function buildBrief(ctx: Ctx, opportunityId: number): Promise<Brief> {
  const db = ctx.db;
  const o = await db.get<any>('SELECT o.*, st.name AS stage_name FROM opportunities o LEFT JOIN pipeline_stages st ON st.id = o.stage_id WHERE o.id = ?', [opportunityId]);
  assert(o, 'Opportunité introuvable.');
  const c = await db.get<any>('SELECT * FROM companies WHERE id = ?', [o.company_id]);
  assert(c, 'Entreprise introuvable.');
  const contact = o.contact_id
    ? await db.get<any>('SELECT * FROM contacts WHERE id = ?', [o.contact_id])
    : await db.get<any>('SELECT * FROM contacts WHERE company_id = ? AND archived_at IS NULL ORDER BY is_primary DESC, id LIMIT 1', [o.company_id]);
  const facts: BriefItem[] = [];
  const unknowns: string[] = [];
  const fiche = 'fiche entreprise';
  const place = [c.address_line1, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  facts.push({ text: `${c.name}${c.sector ? ` — ${c.sector}` : ''}`, source: fiche });
  if (place) facts.push({ text: `Adresse : ${place}`, source: fiche }); else unknowns.push('Adresse de l’entreprise');
  if (c.siren) facts.push({ text: `SIREN ${c.siren}`, source: fiche });
  if (c.website) facts.push({ text: `Site : ${c.website}`, source: fiche }); else unknowns.push('Site Internet (non renseigné sur la fiche)');
  if (c.gbp_url) facts.push({ text: `Fiche Google : ${c.gbp_url}`, source: fiche });
  if (c.phone || c.email) facts.push({ text: `Contact entreprise : ${[c.phone, c.email].filter(Boolean).join(' · ')}`, source: fiche });
  if (contact) facts.push({ text: `Interlocuteur : ${[contact.first_name, contact.last_name].filter(Boolean).join(' ')}${contact.job_title ? ` (${contact.job_title})` : ''}`, source: 'contacts' });
  else unknowns.push('Interlocuteur (aucun contact enregistré)');
  const known = amountKnown(o);
  if (o.need) facts.push({ text: `Besoin noté : ${o.need}`, source: 'fiche opportunité' });
  if (!known) unknowns.push('Montant de l’affaire (inconnu, non compté comme zéro)');

  const said: BriefItem[] = [];
  const questions: string[] = [];
  let qualification: Brief['qualification'] = null;
  if (o.candidate_id) {
    try {
      const b = await meetingBriefing(ctx, o.candidate_id);
      for (const v of b.verified.slice(1)) facts.push({ text: v, source: 'piste de prospection (analyse)' });
      for (const v of b.clues) facts.push({ text: `Indice : ${v}`, source: 'piste de prospection (analyse)' });
      unknowns.push(...b.unknowns);
      for (const e of b.exchanges.filter((x) => x.who !== 'Vous').slice(-3)) said.push({ text: `« ${e.text.slice(0, 280)} »`, source: `${e.who}${e.at ? `, ${formatDate(e.at)}` : ''}` });
      questions.push(...b.questions);
      const q = await getQualification(db, o.candidate_id);
      qualification = { fields: q, status: qualificationStatus(q) };
    } catch {
      unknowns.push('Analyse de la piste de prospection indisponible');
    }
  }

  const history: BriefItem[] = (await listInteractions(db, o.company_id, 8)).map((h) => ({ text: h.title || h.kind, source: `${SOURCE_LABELS[h.source] ?? h.source}, ${formatDate(h.at)}` }));

  const audit: Brief['audit'] = { available: false, items: [], note: null };
  if (o.candidate_id) {
    const a = await loadAudit(db, o.candidate_id);
    if (a) {
      audit.available = true;
      audit.items = a.findings.filter((f) => FINDINGS[f.code]).slice(0, 6).map((f) => ({
        text: FINDINGS[f.code].label,
        source: `audit du ${formatDate(a.audit.created_at)}, ${f.confidence ? CONFIDENCE_LABELS[f.confidence] : 'fiabilité inconnue'}`,
      }));
      if (!audit.items.length) audit.note = 'Audit enregistré sans constat exploitable.';
    } else audit.note = 'Aucun audit du site n’a été réalisé pour cette piste.';
  } else audit.note = 'Opportunité sans piste de prospection : pas d’audit disponible.';

  // Questions : celles du briefing, sinon les premières questions de découverte.
  if (!questions.length) questions.push(...(await discoveryQuestions(db)).slice(0, 4).map((q) => q.label));

  const previousObjections: BriefItem[] = [];
  const prev = await db.all<{ conclusion_json: string; completed_at: string | null; updated_at: string }>(
    "SELECT conclusion_json, completed_at, updated_at FROM sales_sessions WHERE company_id = ? AND conclusion_json IS NOT NULL ORDER BY id DESC LIMIT 5", [o.company_id],
  );
  for (const p of prev) {
    const cc = parseConclusion(p.conclusion_json);
    if (cc.objections.trim()) previousObjections.push({ text: cc.objections.trim(), source: `session Sales Studio du ${formatDate(p.completed_at ?? p.updated_at)}` });
  }

  const rdv = await nextMeeting(db, opportunityId, o.company_id);
  return {
    opportunity: { id: o.id, title: o.title, stage: o.stage_name ?? null, amount: known ? formatEuro(o.amount_cents) : null, expected_close_date: o.expected_close_date, need: o.need ?? null, status: o.status },
    company: { id: c.id, name: c.name },
    contact: contact ? [contact.first_name, contact.last_name].filter(Boolean).join(' ') : null,
    meeting: rdv ? { at: rdv.due_at, title: rdv.title, mode: rdv.meeting_mode ? MODE_LABELS[rdv.meeting_mode] ?? rdv.meeting_mode : null, location: rdv.location } : null,
    facts, said, history, audit, unknowns: [...new Set(unknowns)], questions, previousObjections, qualification,
  };
}

const SOURCE_LABELS: Record<string, string> = { activite: 'activité', email_envoye: 'email envoyé', email_recu: 'email reçu', journal: 'journal', signature: 'signature', document: 'document' };

// ---------- Découverte ----------

export type QuestionKind = 'texte' | 'choix' | 'choix_multiple';
export interface DiscoveryQuestion { key: string; label: string; kind: QuestionKind; options?: string[]; feeds?: string }

/** D-6 : questionnaire par défaut (FUNCTIONAL_ARCHITECTURE § 6.4), personnalisable. */
export const DEFAULT_QUESTIONS: DiscoveryQuestion[] = [
  { key: 'activite', label: 'Activité et clientèle cible', kind: 'texte' },
  { key: 'presence', label: 'Présence en ligne actuelle et satisfaction', kind: 'choix_multiple', options: ['Aucun site', 'Page d’attente', 'Site ancien', 'Site récent', 'Fiche Google', 'Réseaux sociaux'] },
  { key: 'origine', label: 'Origine des clients aujourd’hui', kind: 'texte' },
  { key: 'objectif', label: 'Objectif principal', kind: 'choix_multiple', options: ['Plus d’appels', 'Plus de demandes de devis', 'Image professionnelle', 'Recrutement'], feeds: 'l’offre' },
  { key: 'delai', label: 'Délai souhaité', kind: 'choix', options: ['Moins d’un mois', '1 à 3 mois', 'Plus tard', 'Ne sait pas'], feeds: 'la date de signature prévue' },
  { key: 'budget', label: 'Budget envisagé (fourchette)', kind: 'choix', options: ['Moins de 1 000 €', '1 000 à 2 000 €', '2 000 à 4 000 €', 'Plus de 4 000 €', 'Ne sait pas'], feeds: 'le configurateur' },
  { key: 'decideur', label: 'Décisionnaire et autres intervenants', kind: 'texte' },
  { key: 'contenus', label: 'Contenus disponibles (textes, photos, logo)', kind: 'choix_multiple', options: ['Textes', 'Photos', 'Logo', 'Rien pour l’instant'] },
  { key: 'contraintes', label: 'Contraintes (nom de domaine, hébergement, outils existants)', kind: 'texte' },
  { key: 'criteres', label: 'Critères de choix d’un prestataire', kind: 'texte' },
];

/** Champs fixes de la phase 3 (`meeting_qualifications`). */
export const FIXED_FIELDS: { key: keyof MeetingQualification; label: string; kind: 'texte' | 'decision' }[] = [
  { key: 'need', label: 'Besoin exprimé', kind: 'texte' },
  { key: 'service_type', label: 'Type de prestation', kind: 'texte' },
  { key: 'current_situation', label: 'Situation actuelle', kind: 'texte' },
  { key: 'budget', label: 'Budget annoncé par le prospect', kind: 'texte' },
  { key: 'deadline', label: 'Échéance', kind: 'texte' },
  { key: 'decision_maker', label: 'Interlocuteur décisionnaire', kind: 'decision' },
  { key: 'next_action', label: 'Prochaine action', kind: 'texte' },
];
export const FIXED_PREFIX = 'fixe.';

async function readStudioSettings(db: Db): Promise<Record<string, any>> {
  const row = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'sales_studio'");
  try { return row ? JSON.parse(row.value) ?? {} : {}; } catch { return {}; }
}

export async function discoveryQuestions(db: Db): Promise<DiscoveryQuestion[]> {
  const s = await readStudioSettings(db);
  const qs = Array.isArray(s.questions) ? (s.questions as DiscoveryQuestion[]).filter((q) => q && q.key && q.label) : null;
  return qs && qs.length ? qs : DEFAULT_QUESTIONS;
}

/** Personnalise le questionnaire (les réponses déjà données restent liées à leur clé). */
export async function saveDiscoveryQuestions(db: Db, questions: DiscoveryQuestion[]): Promise<void> {
  const clean: DiscoveryQuestion[] = [];
  const keys = new Set<string>();
  for (const q of questions) {
    const label = String(q.label ?? '').trim();
    if (!label) throw new BusinessError('Chaque question doit avoir un intitulé.');
    if (!['texte', 'choix', 'choix_multiple'].includes(q.kind)) throw new BusinessError('Type de question invalide.');
    let key = String(q.key ?? '').trim() || label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'question';
    if (key.startsWith(FIXED_PREFIX)) key = key.slice(FIXED_PREFIX.length);
    let k = key;
    for (let i = 2; keys.has(k); i++) k = `${key}_${i}`;
    keys.add(k);
    const options = q.kind === 'texte' ? undefined : (q.options ?? []).map((o) => String(o).trim()).filter(Boolean);
    if (q.kind !== 'texte' && !options?.length) throw new BusinessError(`« ${label} » : indiquez au moins un choix.`);
    clean.push({ key: k, label, kind: q.kind, ...(options ? { options } : {}), ...(q.feeds ? { feeds: q.feeds } : {}) });
  }
  if (!clean.length) throw new BusinessError('Le questionnaire doit contenir au moins une question.');
  const cur = await readStudioSettings(db);
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES ('sales_studio', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [JSON.stringify({ ...cur, questions: clean })],
  );
}

export interface DiscoveryState {
  questions: DiscoveryQuestion[];
  /** Réponses par clé (texte, ou JSON d'une liste pour les choix multiples). */
  answers: Record<string, string>;
  /** Champs fixes (phase 3) : réponse de la session, sinon qualification existante. */
  fixed: Partial<Record<keyof MeetingQualification, string>>;
  linkedToCandidate: boolean;
  privateNote: string;
  lastSavedAt: string | null;
  answered: number;
  total: number;
}

export function parseChoice(answer: string | undefined | null): string[] {
  if (!answer) return [];
  try { const v = JSON.parse(answer); return Array.isArray(v) ? v.map(String) : [String(v)]; } catch { return [answer]; }
}

function filled(v: string | undefined | null): boolean {
  if (v == null) return false;
  const t = v.trim();
  return t !== '' && t !== '[]' && t !== 'inconnu';
}

export async function getDiscovery(db: Db, sessionId: number): Promise<DiscoveryState> {
  const s = await getSession(db, sessionId);
  assert(s, 'Session introuvable.');
  const questions = await discoveryQuestions(db);
  const rows = await db.all<{ question_key: string; answer: string | null; updated_at: string }>('SELECT question_key, answer, updated_at FROM sales_discovery_answers WHERE session_id = ?', [sessionId]);
  const answers: Record<string, string> = {};
  const fixed: DiscoveryState['fixed'] = {};
  let last: string | null = null;
  for (const r of rows) {
    if (!last || r.updated_at > last) last = r.updated_at;
    if (r.question_key.startsWith(FIXED_PREFIX)) (fixed as any)[r.question_key.slice(FIXED_PREFIX.length)] = r.answer ?? '';
    else answers[r.question_key] = r.answer ?? '';
  }
  if (s.candidate_id) {
    const q = await getQualification(db, s.candidate_id);
    for (const f of FIXED_FIELDS) if ((fixed as any)[f.key] === undefined && q[f.key] != null) (fixed as any)[f.key] = String(q[f.key]);
  }
  const note = await db.get<{ body: string; created_at: string }>('SELECT body, created_at FROM sales_notes WHERE session_id = ? AND private = 1 ORDER BY id LIMIT 1', [sessionId]);
  const answered = questions.filter((q) => filled(answers[q.key])).length + FIXED_FIELDS.filter((f) => filled(fixed[f.key])).length;
  return { questions, answers, fixed, linkedToCandidate: !!s.candidate_id, privateNote: note?.body ?? '', lastSavedAt: last, answered, total: questions.length + FIXED_FIELDS.length };
}

/**
 * Enregistre une réponse (sauvegarde automatique, à chaque modification).
 * Champ fixe : également reporté dans `meeting_qualifications` quand
 * l'opportunité vient d'une piste de prospection.
 */
export async function saveAnswer(db: Db, sessionId: number, key: string, answer: string): Promise<string> {
  const s = await openSession(db, sessionId);
  let question: string;
  if (key.startsWith(FIXED_PREFIX)) {
    const f = FIXED_FIELDS.find((x) => x.key === key.slice(FIXED_PREFIX.length));
    assert(f, 'Champ de qualification inconnu.');
    if (f.kind === 'decision' && !['oui', 'non', 'inconnu'].includes(answer)) throw new BusinessError('Décisionnaire : oui, non ou inconnu.');
    question = f.label;
  } else {
    const q = (await discoveryQuestions(db)).find((x) => x.key === key);
    question = q?.label ?? (await db.get<{ question: string }>('SELECT question FROM sales_discovery_answers WHERE session_id = ? AND question_key = ?', [sessionId, key]))?.question ?? '';
    assert(question, 'Question inconnue.');
  }
  await db.run(
    `INSERT INTO sales_discovery_answers (session_id, question_key, question, answer) VALUES (?, ?, ?, ?)
     ON CONFLICT(session_id, question_key) DO UPDATE SET question = excluded.question, answer = excluded.answer, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    [sessionId, key, question, answer],
  );
  if (key.startsWith(FIXED_PREFIX) && s.candidate_id) {
    const field = key.slice(FIXED_PREFIX.length) as keyof MeetingQualification;
    const cur = await getQualification(db, s.candidate_id);
    const next = answer.trim() || null;
    if ((cur[field] ?? null) !== next) {
      await saveQualification(db, s.candidate_id, { [field]: field === 'decision_maker' ? (next ?? 'inconnu') : next, ...(cur.meeting_at || !s.meeting_at ? {} : { meeting_at: s.meeting_at }) } as Partial<MeetingQualification>);
      if (s.opportunity_id) await db.run('UPDATE meeting_qualifications SET opportunity_id = ? WHERE candidate_id = ? AND opportunity_id IS NULL', [s.opportunity_id, s.candidate_id]);
    }
  }
  await db.run("UPDATE sales_sessions SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [sessionId]);
  const row = await db.get<{ updated_at: string }>('SELECT updated_at FROM sales_discovery_answers WHERE session_id = ? AND question_key = ?', [sessionId, key]);
  return row!.updated_at;
}

/** Notes privées de la session (jamais affichées en vue client). */
export async function savePrivateNote(db: Db, sessionId: number, body: string): Promise<void> {
  await openSession(db, sessionId);
  const cur = await db.get<{ id: number }>('SELECT id FROM sales_notes WHERE session_id = ? AND private = 1 ORDER BY id LIMIT 1', [sessionId]);
  if (cur) await db.run('UPDATE sales_notes SET body = ? WHERE id = ?', [body, cur.id]);
  else if (body.trim()) await db.run('INSERT INTO sales_notes (session_id, body, private) VALUES (?, ?, 1)', [sessionId, body]);
}

/** Texte des réponses (pour la proposition d'offre et le compte rendu). */
export function discoveryText(d: DiscoveryState): string {
  const parts: string[] = [];
  for (const f of FIXED_FIELDS) if (filled(d.fixed[f.key])) parts.push(String(d.fixed[f.key]));
  for (const q of d.questions) if (filled(d.answers[q.key])) parts.push(q.kind === 'texte' ? d.answers[q.key] : parseChoice(d.answers[q.key]).join(', '));
  return parts.join(' · ');
}

// ---------- Conclusion ----------

export interface FollowUp { title: string; due_date: string; activity_id?: number | null }
export interface Conclusion {
  summary: string;
  objections: string;
  decisions: string;
  next_steps: string;
  criteria: { need: boolean; decider: boolean; budget: boolean; deadline: boolean };
  budget_confirmed: string;
  follow_ups: FollowUp[];
  outcome: '' | 'qualifie' | 'a_relancer' | 'sans_suite';
  saved_at?: string;
}

export const OUTCOMES: { key: Conclusion['outcome']; label: string }[] = [
  { key: 'qualifie', label: 'RDV qualifié' },
  { key: 'a_relancer', label: 'À relancer' },
  { key: 'sans_suite', label: 'Sans suite' },
];

export const EMPTY_CONCLUSION: Conclusion = {
  summary: '', objections: '', decisions: '', next_steps: '', criteria: { need: false, decider: false, budget: false, deadline: false }, budget_confirmed: '', follow_ups: [], outcome: '',
};

export function parseConclusion(json: string | null | undefined): Conclusion {
  try {
    const v = json ? JSON.parse(json) : null;
    return v ? { ...EMPTY_CONCLUSION, ...v, criteria: { ...EMPTY_CONCLUSION.criteria, ...(v.criteria ?? {}) }, follow_ups: Array.isArray(v.follow_ups) ? v.follow_ups : [] } : { ...EMPTY_CONCLUSION };
  } catch {
    return { ...EMPTY_CONCLUSION };
  }
}

/** Conclusion pré-remplie depuis la découverte (sans IA). */
export async function draftConclusion(db: Db, sessionId: number): Promise<Conclusion> {
  const s = await getSession(db, sessionId);
  assert(s, 'Session introuvable.');
  if (s.conclusion_json) return parseConclusion(s.conclusion_json);
  const d = await getDiscovery(db, sessionId);
  const lines: string[] = [];
  for (const f of FIXED_FIELDS) if (f.kind === 'texte' && filled(d.fixed[f.key]) && f.key !== 'next_action') lines.push(`${f.label} : ${d.fixed[f.key]}.`);
  for (const q of d.questions) if (filled(d.answers[q.key])) lines.push(`${q.label} : ${q.kind === 'texte' ? d.answers[q.key] : parseChoice(d.answers[q.key]).join(', ')}.`);
  const c = await chosenOfferConfig(db, sessionId);
  if (c && c.lines.length) lines.push(`Offre étudiée : ${c.lines.map((l) => l.designation).join(', ')}.`);
  return {
    ...EMPTY_CONCLUSION,
    summary: lines.join('\n'),
    next_steps: d.fixed.next_action ?? '',
    criteria: { need: filled(d.fixed.need), decider: d.fixed.decision_maker === 'oui', budget: filled(d.fixed.budget), deadline: filled(d.fixed.deadline) },
    budget_confirmed: d.fixed.budget ?? '',
  };
}

/** Brouillon de conclusion (sauvegarde automatique) : aucune relance n'est créée avant l'enregistrement. */
export async function saveConclusionDraft(db: Db, sessionId: number, c: Conclusion): Promise<void> {
  // Session terminée entre-temps : la conclusion enregistrée fait foi, rien n'est réécrit.
  await db.run("UPDATE sales_sessions SET conclusion_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status NOT IN ('terminee','annulee')", [JSON.stringify(c), sessionId]);
}

/** Les 4 critères cochés = RDV qualifié (le budget exige une enveloppe annoncée par le prospect). */
export function conclusionQualified(c: Conclusion): boolean {
  const k = c.criteria;
  return k.need && k.decider && k.budget && k.deadline && c.budget_confirmed.trim().length > 0;
}

/**
 * Enregistre la conclusion : compte rendu, objections, décisions, prochaines
 * étapes, relances (activités datées, créées une seule fois), instantané de
 * l'offre retenue. `complete` marque la session terminée.
 */
export async function saveConclusion(db: Db, sessionId: number, input: Conclusion, opts: { complete?: boolean } = {}): Promise<Conclusion> {
  const s = await openSession(db, sessionId);
  const c: Conclusion = { ...EMPTY_CONCLUSION, ...input, criteria: { ...EMPTY_CONCLUSION.criteria, ...input.criteria } };
  if (c.criteria.budget && !c.budget_confirmed.trim()) throw new BusinessError('Critère « Budget » : indiquez l’enveloppe annoncée par le prospect (une offre seulement présentée ne qualifie pas le RDV).');
  const follow: FollowUp[] = [];
  for (const f of c.follow_ups) {
    if (!f.title?.trim() && !f.due_date) continue;
    if (!f.title?.trim()) throw new BusinessError('Chaque relance doit avoir un intitulé.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.due_date ?? '')) throw new BusinessError(`Relance « ${f.title} » : date invalide.`);
    let activity_id = f.activity_id ?? null;
    if (!activity_id) {
      activity_id = await createActivity(db, {
        type: 'relance', title: f.title.trim(), due_at: `${f.due_date}T09:00:00`, company_id: s.company_id, opportunity_id: s.opportunity_id,
        quote_id: s.quote_id, notes: 'Créée depuis la conclusion Sales Studio.',
      });
    }
    follow.push({ title: f.title.trim(), due_date: f.due_date, activity_id });
  }
  c.follow_ups = follow;
  c.saved_at = new Date().toISOString();
  const chosen = await chosenOfferConfig(db, sessionId);
  if (chosen && chosen.lines.length) await snapshotOffer(db, chosen.id, 'conclusion', s.quote_id);
  const outcome = c.outcome || (conclusionQualified(c) ? 'qualifie' : null);
  if (opts.complete && s.opportunity_id) {
    // Le rendez-vous de la session a eu lieu (heure passée) : il est marqué fait, la prochaine action
    // devient la relance. Un rendez-vous encore à venir n'est jamais clôturé par une session de préparation.
    const d = new Date();
    const nowLocal = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:59`;
    const at = s.meeting_at ? (s.meeting_at.length === 16 ? `${s.meeting_at}:00` : s.meeting_at) : null;
    const held = await db.all<{ id: number }>(
      `SELECT id FROM activities WHERE type = 'rdv' AND status IN ('a_faire','en_cours') AND opportunity_id = ? AND due_at IS NOT NULL AND due_at <= ?${at ? ' AND due_at = ?' : ''}`,
      at ? [s.opportunity_id, nowLocal, at] : [s.opportunity_id, nowLocal],
    );
    for (const a of held) await db.run("UPDATE activities SET status = 'fait', done_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [a.id]);
  }
  await db.run(
    `UPDATE sales_sessions SET conclusion_json = ?, outcome = ?, current_step = 'conclusion', status = ?, completed_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    [JSON.stringify(c), outcome, opts.complete ? 'terminee' : 'conclusion', opts.complete ? new Date().toISOString() : null, sessionId],
  );
  // Une seule entrée de journal par session : à la clôture (les enregistrements intermédiaires restent dans la session).
  if (opts.complete) {
    await logEvent(db, {
      entity: 'opportunite', id: s.opportunity_id, action: 'sales_studio',
      summary: `Sales Studio : session terminée${conclusionQualified(c) ? ' · RDV qualifié' : ''}${follow.length ? ` · ${follow.length} relance(s)` : ''}`,
      companyId: s.company_id,
    });
  }
  return c;
}

// ---------- Propositions (à confirmer, AC-SS-27) ----------

export interface Proposals {
  stage: { from: string | null; to: Stage } | null;
  amount: { from: string | null; to_cents: number; recurring_monthly_cents: number } | null;
}

/** Propositions de changement d'étape et de montant : appliquées seulement après confirmation. */
export async function conclusionProposals(db: Db, sessionId: number, qualified: boolean): Promise<Proposals> {
  const s = await getSession(db, sessionId);
  assert(s?.opportunity_id, 'Session sans opportunité.');
  const o = await db.get<any>('SELECT o.*, st.name AS stage_name, st.position AS stage_position FROM opportunities o LEFT JOIN pipeline_stages st ON st.id = o.stage_id WHERE o.id = ?', [s.opportunity_id]);
  assert(o, 'Opportunité introuvable.');
  const stages = (await listStages(db)).filter((x) => x.kind === 'open');
  let stage: Proposals['stage'] = null;
  if (o.status === 'open') {
    const q = s.quote_id ? await db.get<{ status: string }>('SELECT status FROM quotes WHERE id = ?', [s.quote_id]) : undefined;
    // « Devis envoyé » n'est proposé qu'après l'envoi réel du devis.
    const sent = q && ['envoye', 'attente_signature'].includes(q.status);
    const target = sent
      ? stages.find((x) => x.status_key === 'devis_envoye')
      : qualified ? stages.find((x) => x.status_key === 'devis_en_cours') : undefined;
    if (target && target.id !== o.stage_id && target.position > (o.stage_position ?? 0)) stage = { from: o.stage_name ?? null, to: target };
  }
  let amount: Proposals['amount'] = null;
  const c = await chosenOfferConfig(db, sessionId);
  if (c && c.lines.length) {
    const sum = computeOffer(c.lines, c.settings, await discountLimitBp(db));
    if (sum.ht_cents > 0 && (!amountKnown(o) || o.amount_cents !== sum.ht_cents)) amount = { from: amountKnown(o) ? formatEuro(o.amount_cents) : null, to_cents: sum.ht_cents, recurring_monthly_cents: sum.recurring.monthly_ht_cents };
  }
  return { stage, amount };
}

export async function applyStageProposal(db: Db, sessionId: number, stageId: number): Promise<void> {
  const s = await getSession(db, sessionId);
  assert(s?.opportunity_id, 'Session sans opportunité.');
  await moveOpportunity(db, s.opportunity_id, stageId);
}

export async function applyAmountProposal(db: Db, sessionId: number, amountCents: number): Promise<void> {
  const s = await getSession(db, sessionId);
  assert(s?.opportunity_id, 'Session sans opportunité.');
  await updateOpportunity(db, s.opportunity_id, { amount_cents: amountCents });
  await db.run('UPDATE opportunities SET amount_known = 1 WHERE id = ?', [s.opportunity_id]);
}

// ---------- Avancement des étapes (vide, partiel, complet) ----------

export type StepState = 'vide' | 'partiel' | 'complet';

export async function sessionProgress(db: Db, sessionId: number): Promise<Record<WorkStep, StepState>> {
  const s = await getSession(db, sessionId);
  assert(s, 'Session introuvable.');
  const cl = parseChecklist(s);
  const done = CHECKLIST.filter((c) => cl[c.key]).length;
  const d = await getDiscovery(db, sessionId);
  const keyFixed = (['need', 'service_type', 'deadline'] as const).every((k) => filled(d.fixed[k])) && d.fixed.decision_maker && d.fixed.decision_maker !== 'inconnu';
  const configs = await listOfferConfigs(db, sessionId);
  const chosen = configs.find((c) => c.chosen) ?? (configs.length === 1 ? configs[0] : undefined);
  const limit = await discountLimitBp(db);
  const offerOk = !!chosen && chosen.lines.length > 0 && !computeOffer(chosen.lines, chosen.settings, limit).needs_discount_confirmation;
  const q = s.quote_id ? await db.get<{ status: string }>('SELECT status FROM quotes WHERE id = ?', [s.quote_id]) : undefined;
  return {
    preparation: done === 0 ? 'vide' : done === CHECKLIST.length ? 'complet' : 'partiel',
    decouverte: d.answered === 0 ? 'vide' : keyFixed && d.answered >= Math.ceil(d.total / 2) ? 'complet' : 'partiel',
    offre: !configs.length || !configs.some((c) => c.lines.length) ? 'vide' : offerOk ? 'complet' : 'partiel',
    devis: !q ? 'vide' : q.status === 'brouillon' ? 'partiel' : 'complet',
    conclusion: s.status === 'terminee' ? 'complet' : s.conclusion_json ? 'partiel' : 'vide',
  };
}

// ---------- État commercial affiché (P1.4 de la recette) ----------

/**
 * État commercial de la session, distinct de l'étape du pipeline : un brouillon
 * de devis n'est jamais présenté (ni compté) comme un devis envoyé.
 */
export async function commercialState(db: Db, sessionId: number): Promise<{ key: string; label: string }> {
  const s = await getSession(db, sessionId);
  if (!s) return { key: 'aucun', label: 'Offre à préparer' };
  const q = s.quote_id ? await db.get<{ status: string }>('SELECT status FROM quotes WHERE id = ?', [s.quote_id]) : undefined;
  if (q) {
    if (q.status === 'accepte') return { key: 'devis_accepte', label: 'Devis accepté' };
    if (q.status === 'refuse') return { key: 'devis_refuse', label: 'Devis refusé' };
    if (['envoye', 'attente_signature'].includes(q.status)) return { key: 'devis_envoye', label: 'Devis envoyé' };
    if (q.status === 'brouillon') return { key: 'devis_prepare', label: 'Devis préparé (brouillon, non envoyé)' };
  }
  const shown = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales_offer_snapshots WHERE session_id = ? AND reason = 'vue_client'", [sessionId]);
  if ((shown?.n ?? 0) > 0) return { key: 'offre_presentee', label: 'Offre présentée' };
  const cfg = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales_offer_configs WHERE session_id = ? AND lines_json <> '[]'", [sessionId]);
  if ((cfg?.n ?? 0) > 0) return { key: 'offre_preparee', label: 'Offre préparée' };
  return { key: 'aucun', label: 'Offre à préparer' };
}
