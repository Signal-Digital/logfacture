/**
 * Conversion (phase 3) : qualification des rendez-vous, briefing avant
 * rendez-vous, tableau de bord commercial (global et par campagne), campagnes
 * pilotes à validation manuelle et diagnostic de délivrabilité en lecture seule.
 *
 * Aucune de ces fonctions n'envoie d'email, ne modifie le DNS ni n'appelle de
 * service payant.
 */
import { countedBounceSql, receivedAtSql } from './dsn';
import type { Db } from '@/lib/db';
import type { Ctx } from '../context';
import { BusinessError, assert } from '../context';
import { getAllSettings, getSetting } from '../settings';
import { logEvent } from '../audit';
import { checkDraft, getCandidate } from './candidates';
import { displayName } from './sirene';
import { scoreV2Of, type V2Result } from './scoringV2';
import { conversationOf, REPLY_CATEGORIES, type ReplyCategory } from './replies';
import { createCampaign, getCampaign, type CampaignInput } from './campaigns';
import { diagnoseDomain, type DiagItem } from './deliverability';

// ---------- 1. Qualification des rendez-vous ----------

export type DecisionMaker = 'oui' | 'non' | 'inconnu';

export interface MeetingQualification {
  candidate_id: number;
  need: string | null;
  service_type: string | null;
  current_situation: string | null;
  /** Budget annoncé par le prospect (texte libre) ; jamais estimé. */
  budget: string | null;
  budget_known: number;
  deadline: string | null;
  decision_maker: DecisionMaker;
  next_action: string | null;
  meeting_at: string | null;
  notes: string | null;
  updated_at?: string;
}

export const QUALIFICATION_FIELDS: { key: keyof MeetingQualification; label: string; required: boolean }[] = [
  { key: 'need', label: 'Besoin exprimé', required: true },
  { key: 'service_type', label: 'Type de prestation', required: true },
  { key: 'current_situation', label: 'Situation actuelle', required: false },
  { key: 'budget', label: 'Budget annoncé', required: false },
  { key: 'deadline', label: 'Échéance', required: true },
  { key: 'decision_maker', label: 'Décisionnaire', required: true },
  { key: 'next_action', label: 'Prochaine action', required: false },
  { key: 'meeting_at', label: 'Date du rendez-vous', required: true },
];

function filled(v: unknown): boolean {
  return typeof v === 'string' ? v.trim().length > 0 : v != null;
}

/**
 * Un rendez-vous n'est « qualifié » que si le besoin, le type de prestation,
 * l'échéance et la date sont renseignés ET que l'interlocuteur est décisionnaire.
 * Le budget est affiché (annoncé ou inconnu) mais n'est pas exigé.
 */
export function qualificationStatus(q: Partial<MeetingQualification> | null): { qualified: boolean; missing: string[]; budget: string } {
  const missing: string[] = [];
  for (const f of QUALIFICATION_FIELDS) {
    if (!f.required) continue;
    if (f.key === 'decision_maker') {
      if (q?.decision_maker !== 'oui') missing.push(q?.decision_maker === 'non' ? 'Décisionnaire : non (identifier le décideur)' : 'Décisionnaire : inconnu');
    } else if (!filled(q?.[f.key])) missing.push(f.label);
  }
  return { qualified: missing.length === 0, missing, budget: q?.budget_known && filled(q?.budget) ? `Annoncé : ${q!.budget}` : 'Inconnu (non annoncé)' };
}

export async function getQualification(db: Db, candidateId: number): Promise<MeetingQualification> {
  const row = await db.get<MeetingQualification>('SELECT * FROM meeting_qualifications WHERE candidate_id = ?', [candidateId]);
  if (row) return row;
  // Préremplissage : date du rendez-vous déjà enregistrée (aucune autre donnée supposée).
  const rdv = await db.get<{ meeting_at: string | null }>("SELECT meeting_at FROM outreach_drafts WHERE candidate_id = ? AND meeting_at IS NOT NULL ORDER BY meeting_at DESC LIMIT 1", [candidateId]);
  return { candidate_id: candidateId, need: null, service_type: null, current_situation: null, budget: null, budget_known: 0, deadline: null, decision_maker: 'inconnu', next_action: null, meeting_at: rdv?.meeting_at ?? null, notes: null };
}

export async function saveQualification(db: Db, candidateId: number, p: Partial<MeetingQualification>): Promise<MeetingQualification> {
  const c = await db.get<{ id: number }>('SELECT id FROM prospect_candidates WHERE id = ?', [candidateId]);
  assert(c, 'Prospect introuvable.');
  if (p.decision_maker && !['oui', 'non', 'inconnu'].includes(p.decision_maker)) throw new BusinessError('Décisionnaire : oui, non ou inconnu.');
  if (p.meeting_at && !/^\d{4}-\d{2}-\d{2}/.test(p.meeting_at)) throw new BusinessError('Date du rendez-vous invalide.');
  const cur = await getQualification(db, candidateId);
  const t = (v: string | null | undefined, old: string | null) => (v === undefined ? old : v?.trim() || null);
  const n: MeetingQualification = {
    candidate_id: candidateId,
    need: t(p.need, cur.need),
    service_type: t(p.service_type, cur.service_type),
    current_situation: t(p.current_situation, cur.current_situation),
    budget: t(p.budget, cur.budget),
    budget_known: 0,
    deadline: t(p.deadline, cur.deadline),
    decision_maker: p.decision_maker ?? cur.decision_maker,
    next_action: t(p.next_action, cur.next_action),
    meeting_at: t(p.meeting_at, cur.meeting_at),
    notes: t(p.notes, cur.notes),
  };
  n.budget_known = n.budget ? 1 : 0;
  await db.run(
    `INSERT INTO meeting_qualifications (candidate_id, need, service_type, current_situation, budget, budget_known, deadline, decision_maker, next_action, meeting_at, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(candidate_id) DO UPDATE SET need = excluded.need, service_type = excluded.service_type, current_situation = excluded.current_situation, budget = excluded.budget,
       budget_known = excluded.budget_known, deadline = excluded.deadline, decision_maker = excluded.decision_maker, next_action = excluded.next_action, meeting_at = excluded.meeting_at,
       notes = excluded.notes, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    [candidateId, n.need, n.service_type, n.current_situation, n.budget, n.budget_known, n.deadline, n.decision_maker, n.next_action, n.meeting_at, n.notes],
  );
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'modification', summary: `Qualification du rendez-vous : ${qualificationStatus(n).qualified ? 'qualifié' : 'non qualifié'}` });
  return n;
}

export interface Briefing {
  title: string;
  verified: string[];
  clues: string[];
  unknowns: string[];
  exchanges: { at: string | null; who: string; text: string }[];
  questions: string[];
  qualification: ReturnType<typeof qualificationStatus>;
}

/** Briefing avant rendez-vous : faits vérifiés, indices, inconnues, échanges et questions à poser. Sans IA. */
export async function meetingBriefing(ctx: Ctx, candidateId: number): Promise<Briefing> {
  const c = await getCandidate(ctx.db, candidateId);
  assert(c, 'Prospect introuvable.');
  const v2: V2Result | null = scoreV2Of(c);
  const q = await getQualification(ctx.db, candidateId);
  const st = qualificationStatus(q);
  const items = v2?.parts.flatMap((p) => p.items) ?? [];
  const verified = [
    `${displayName(c)}${c.city ? `, ${c.city}` : ''}${c.naf_label ? ` — ${c.naf_label}` : ''}`,
    ...items.filter((i) => i.kind === 'fait' && i.points > 0).map((i) => `${i.label}${i.source ? ` (source : ${i.source})` : ''}`),
  ];
  const clues = items.filter((i) => i.kind === 'indice' && i.points > 0).map((i) => `${i.label}${i.source ? ` (source : ${i.source})` : ''}`);
  const unknowns = items.filter((i) => i.kind === 'inconnu').map((i) => i.label);
  const history = await conversationOf(ctx, candidateId);
  const exchanges = history.map((h) => ({ at: h.at, who: h.direction === 'envoye' ? 'Vous' : `Prospect${h.category ? ` (${REPLY_CATEGORIES[h.category as ReplyCategory]?.label ?? h.category})` : ''}`, text: h.text.slice(0, 600) }));
  const partner = c.family === 'partenaire';
  const questions: string[] = [];
  if (!q.need) questions.push(partner ? 'Sur quels types de projets avez-vous besoin de renfort, et à quelle fréquence ?' : "Qu'attendez-vous en priorité de votre présence en ligne (demandes de devis, image, recrutement…) ?");
  if (!q.current_situation) questions.push(partner ? 'Comment gérez-vous aujourd’hui les pics de charge (interne, freelances, refus de projets) ?' : 'Comment vos clients vous trouvent-ils aujourd’hui ?');
  if (!q.service_type) questions.push(partner ? 'Quelles tâches souhaiteriez-vous confier (intégration, développement, SEO technique, maintenance) ?' : 'Quel type de site ou de prestation imaginez-vous ?');
  if (!q.deadline) questions.push('Avez-vous une échéance en tête ?');
  if (q.decision_maker !== 'oui') questions.push('Qui d’autre participe à la décision ?');
  if (!q.budget) questions.push('Avez-vous une enveloppe budgétaire en tête, même approximative ?');
  if (partner) questions.push('Comment fonctionnez-vous avec vos prestataires (devis par projet, régie, marque blanche, délais de paiement) ?');
  return { title: `Briefing — ${displayName(c)}`, verified, clues, unknowns, exchanges, questions, qualification: st };
}

// ---------- 2. Tableau de bord commercial ----------

export interface Rate {
  label: string;
  num: number;
  den: number;
  /** null quand le dénominateur est nul (taux non calculable). */
  pct: number | null;
}

function rate(label: string, num: number, den: number): Rate {
  return { label, num, den, pct: den > 0 ? Math.round((num / den) * 1000) / 10 : null };
}

export interface DashboardCounts {
  analysed: number;
  eligible: number;
  contacted: number;
  emailsSent: number;
  smtpRejected: number;
  bounces: number;
  humanReplies: number;
  positive: number;
  negative: number;
  oppositions: number;
  meetings: number;
  qualifiedMeetings: number;
  quotesSent: number;
  quotesSigned: number;
  signedCents: number;
}

export interface VariantStats {
  variant: 'A' | 'B';
  contacted: number;
  humanReplies: number;
  positive: number;
  meetings: number;
  replyRate: Rate;
  positiveRate: Rate;
}

export interface CommercialDashboard {
  scope: string;
  counts: DashboardCounts;
  rates: Rate[];
  ab: { variants: VariantStats[]; conclusive: boolean; note: string };
  notes: string[];
}

/** Minimum de premiers emails par variante avant toute conclusion sur l'A/B. */
export const AB_MIN_SAMPLE = 30;

const POSITIVE: ReplyCategory[] = ['interet', 'renseignements', 'tarif', 'references'];
const NEGATIVE: ReplyCategory[] = ['refus', 'deja_accompagne'];
const inList = (xs: string[]) => xs.map((x) => `'${x}'`).join(',');

/**
 * Indicateurs commerciaux, globaux ou pour une campagne. Les taux affichent leur
 * numérateur et leur dénominateur. « Emails envoyés » = acceptés par votre serveur
 * d'envoi : cela ne prouve ni la réception, ni l'arrivée en boîte principale.
 */
export async function commercialDashboard(db: Db, opts: { campaignId?: number | null } = {}): Promise<CommercialDashboard> {
  const camp = opts.campaignId ? await getCampaign(db, opts.campaignId) : null;
  if (opts.campaignId && !camp) throw new BusinessError('Campagne introuvable.');
  const cand = camp ? 'c.campaign_id = ?' : '1 = 1';
  const p = camp ? [camp.id] : [];
  const one = async (sql: string, params: (string | number)[] = p) => (await db.get<{ n: number }>(sql, params))?.n ?? 0;
  // Réponses reçues avant la phase 3 : pas de catégorie, on se fonde sur leur type d'origine.
  const cat = `COALESCE(m.category, CASE m.kind WHEN 'reponse' THEN 'ambigue' WHEN 'pas_interesse' THEN 'refus' WHEN 'stop' THEN 'opposition' WHEN 'absence' THEN 'auto' ELSE m.kind END)`;
  const human = `${cat} NOT IN ('auto','rebond')`;
  const counts: DashboardCounts = {
    analysed: await one(`SELECT COUNT(*) AS n FROM prospect_candidates c WHERE ${cand} AND (c.score_v2 IS NOT NULL OR c.score IS NOT NULL OR c.analysed_at IS NOT NULL)`),
    eligible: await one(`SELECT COUNT(*) AS n FROM prospect_candidates c WHERE ${cand} AND c.score_v2_tier IN ('prioritaire','eligible')`),
    contacted: await one(`SELECT COUNT(DISTINCT d.candidate_id) AS n FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id WHERE ${cand} AND d.channel = 'email' AND d.step = 0 AND d.status = 'envoye'`),
    emailsSent: await one(`SELECT COUNT(*) AS n FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id WHERE ${cand} AND d.channel = 'email' AND d.step BETWEEN 0 AND 9 AND d.status = 'envoye'`),
    smtpRejected: await one(`SELECT COUNT(*) AS n FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id WHERE ${cand} AND d.channel = 'email' AND d.smtp_status = 'echec'`),
    bounces: await one(`SELECT COUNT(DISTINCT m.candidate_id) AS n FROM inbox_messages m JOIN prospect_candidates c ON c.id = m.candidate_id WHERE ${cand} AND ${countedBounceSql('m')}`),
    humanReplies: await one(`SELECT COUNT(DISTINCT m.candidate_id) AS n FROM inbox_messages m JOIN prospect_candidates c ON c.id = m.candidate_id WHERE ${cand} AND ${human}`),
    positive: await one(`SELECT COUNT(DISTINCT m.candidate_id) AS n FROM inbox_messages m JOIN prospect_candidates c ON c.id = m.candidate_id WHERE ${cand} AND ${cat} IN (${inList(POSITIVE)})`),
    negative: await one(`SELECT COUNT(DISTINCT m.candidate_id) AS n FROM inbox_messages m JOIN prospect_candidates c ON c.id = m.candidate_id WHERE ${cand} AND ${cat} IN (${inList(NEGATIVE)})`),
    oppositions: await one(`SELECT COUNT(*) AS n FROM prospect_candidates c WHERE ${cand} AND (c.status = 'oppose' OR c.outcome = 'stop') AND EXISTS (SELECT 1 FROM outreach_drafts d WHERE d.candidate_id = c.id AND d.status = 'envoye')`),
    meetings: await one(`SELECT COUNT(*) AS n FROM prospect_candidates c WHERE ${cand} AND (c.outcome = 'rdv' OR EXISTS (SELECT 1 FROM outreach_drafts d WHERE d.candidate_id = c.id AND d.meeting_at IS NOT NULL) OR EXISTS (SELECT 1 FROM meeting_qualifications q WHERE q.candidate_id = c.id AND q.meeting_at IS NOT NULL))`),
    qualifiedMeetings: 0,
    quotesSent: await one(`SELECT COUNT(*) AS n FROM quotes q WHERE q.sent_at IS NOT NULL AND q.company_id IN (SELECT c.company_id FROM prospect_candidates c WHERE ${cand} AND c.company_id IS NOT NULL)`),
    quotesSigned: await one(`SELECT COUNT(*) AS n FROM quotes q WHERE q.accepted_at IS NOT NULL AND q.company_id IN (SELECT c.company_id FROM prospect_candidates c WHERE ${cand} AND c.company_id IS NOT NULL)`),
    signedCents: await one(`SELECT COALESCE(SUM(q.total_ht_cents), 0) AS n FROM quotes q WHERE q.accepted_at IS NOT NULL AND q.company_id IN (SELECT c.company_id FROM prospect_candidates c WHERE ${cand} AND c.company_id IS NOT NULL)`),
  };
  const quals = await db.all<MeetingQualification>(`SELECT q.* FROM meeting_qualifications q JOIN prospect_candidates c ON c.id = q.candidate_id WHERE ${cand}`, p);
  counts.qualifiedMeetings = quals.filter((q) => qualificationStatus(q).qualified).length;
  const rates = [
    rate('Éligibles / prospects notés au score commercial', counts.eligible, await one(`SELECT COUNT(*) AS n FROM prospect_candidates c WHERE ${cand} AND c.score_v2 IS NOT NULL`)),
    rate('Rejets SMTP / tentatives d’envoi', counts.smtpRejected, counts.emailsSent + counts.smtpRejected),
    rate('Rebonds / nouveaux contactés', counts.bounces, counts.contacted),
    rate('Réponses humaines / nouveaux contactés', counts.humanReplies, counts.contacted),
    rate('Réponses positives / réponses humaines', counts.positive, counts.humanReplies),
    rate('Oppositions / nouveaux contactés', counts.oppositions, counts.contacted),
    rate('RDV pris / nouveaux contactés', counts.meetings, counts.contacted),
    rate('RDV qualifiés / RDV pris', counts.qualifiedMeetings, counts.meetings),
    rate('Devis signés / devis envoyés', counts.quotesSigned, counts.quotesSent),
  ];
  const variants: VariantStats[] = [];
  for (const v of ['A', 'B'] as const) {
    const pv = [...p, v];
    const base = `FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id WHERE ${cand} AND d.channel = 'email' AND d.step = 0 AND d.status = 'envoye' AND d.ab_variant = ?`;
    const contacted = await one(`SELECT COUNT(DISTINCT d.candidate_id) AS n ${base}`, pv);
    const humanReplies = await one(`SELECT COUNT(DISTINCT d.candidate_id) AS n ${base} AND EXISTS (SELECT 1 FROM inbox_messages m WHERE m.candidate_id = d.candidate_id AND ${human})`, pv);
    const positive = await one(`SELECT COUNT(DISTINCT d.candidate_id) AS n ${base} AND EXISTS (SELECT 1 FROM inbox_messages m WHERE m.candidate_id = d.candidate_id AND ${cat} IN (${inList(POSITIVE)}))`, pv);
    const meetings = await one(`SELECT COUNT(DISTINCT d.candidate_id) AS n ${base} AND (c.outcome = 'rdv' OR EXISTS (SELECT 1 FROM meeting_qualifications q WHERE q.candidate_id = d.candidate_id AND q.meeting_at IS NOT NULL))`, pv);
    variants.push({ variant: v, contacted, humanReplies, positive, meetings, replyRate: rate(`Réponses humaines / contactés (${v})`, humanReplies, contacted), positiveRate: rate(`Réponses positives / contactés (${v})`, positive, contacted) });
  }
  const minN = Math.min(...variants.map((x) => x.contacted));
  const conclusive = minN >= AB_MIN_SAMPLE;
  const abNote = conclusive
    ? `Au moins ${AB_MIN_SAMPLE} premiers emails par variante : la comparaison devient indicative (un écart de quelques réponses reste fragile).`
    : `Échantillon trop faible pour conclure (${variants.map((x) => `${x.variant} : ${x.contacted}`).join(', ')} ; il faut au moins ${AB_MIN_SAMPLE} premiers emails par variante). Ne changez pas d'approche sur ces chiffres.`;
  return {
    scope: camp ? `Campagne « ${camp.name} »` : 'Toutes les campagnes et la tournée',
    counts,
    rates,
    ab: { variants, conclusive, note: abNote },
    notes: [
      "« Emails envoyés » = emails acceptés par votre serveur d'envoi. Cela ne prouve pas qu'ils soient arrivés en boîte de réception principale (ils peuvent être classés en indésirables ou dans un onglet secondaire).",
      'Réponses : classement automatique en 12 catégories, que vous pouvez corriger ; les réponses automatiques et les rebonds ne comptent pas comme réponses humaines.',
      'Chiffre d’affaires signé : devis acceptés (montant HT) des entreprises issues de la prospection.',
    ],
  };
}

// ---------- 3. Campagnes pilotes ----------

export const PILOT_CAMPAIGNS: CampaignInput[] = [
  { name: 'Pilote 1 — Partenaires France', family: 'partenaire', segments: ['agence_com', 'agence_web', 'studio', 'consultant_seo'], objective: 'Obtenir des rendez-vous avec des agences et consultants qui sous-traitent le développement', zone: { mode: 'france' }, daily_new_cap: 10, offer_key: 'marque_blanche', template_key: 'partenaire-standard' },
  { name: 'Pilote 2 — Clients directs Bourgogne', family: 'direct', segments: ['couvreur', 'pisciniste', 'renovation'], objective: 'Obtenir des rendez-vous avec des artisans du bâtiment de Bourgogne', zone: { mode: 'region', region: 'bourgogne' }, daily_new_cap: 10, offer_key: 'site_artisan', template_key: 'direct-standard' },
];

/**
 * Crée les deux campagnes pilotes en BROUILLON (rien n'est activé ni envoyé), avec
 * validation manuelle de chaque prospect et de chaque premier email. Une campagne
 * du même nom déjà présente n'est pas recréée.
 */
export async function preparePilotCampaigns(db: Db): Promise<number[]> {
  const ids: number[] = [];
  for (const input of PILOT_CAMPAIGNS) {
    const existing = await db.get<{ id: number }>('SELECT id FROM campaigns WHERE name = ?', [input.name]);
    const id = existing?.id ?? (await createCampaign(db, input));
    await db.run('UPDATE campaigns SET manual_review = 1 WHERE id = ?', [id]);
    ids.push(id);
  }
  return ids;
}

/** Validation humaine d'un prospect de campagne (exigée avant son premier email pendant le pilote). */
export async function reviewCandidate(db: Db, candidateId: number, ok = true): Promise<void> {
  const c = await db.get<{ id: number; status: string }>('SELECT id, status FROM prospect_candidates WHERE id = ?', [candidateId]);
  assert(c, 'Prospect introuvable.');
  if (ok && c.status === 'oppose') throw new BusinessError('Opposition enregistrée : ce prospect ne peut pas être validé.');
  await db.run(`UPDATE prospect_candidates SET reviewed_at = ${ok ? "strftime('%Y-%m-%dT%H:%M:%fZ','now')" : 'NULL'}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [candidateId]);
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'modification', summary: ok ? 'Prospect validé pour la campagne pilote' : 'Validation du prospect retirée' });
}

/** Campagne à validation manuelle (pilote) dont relève ce message, sinon null. */
export async function manualReviewCampaign(db: Db, d: { campaign_id?: number | null; step: number }): Promise<{ id: number; name: string } | null> {
  if (d.step !== 0 || !d.campaign_id) return null;
  return (await db.get<{ id: number; name: string }>('SELECT id, name FROM campaigns WHERE id = ? AND manual_review = 1', [d.campaign_id])) ?? null;
}

/** Approbation humaine d'un premier email après relecture (pilote). Le validateur doit l'accepter. */
export async function approveFirstEmail(db: Db, draftId: number): Promise<void> {
  const d = await db.get<{ id: number; status: string; channel: string; step: number }>('SELECT id, status, channel, step FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d, 'Message introuvable.');
  if (d.status !== 'brouillon') throw new BusinessError('Seul un message à relire peut être approuvé.');
  const g = await checkDraft(db, draftId);
  if (!g.ok) throw new BusinessError(`Message refusé par le validateur : ${g.errors.join(' ')}`);
  await db.run("UPDATE outreach_drafts SET status = 'approuve', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [draftId]);
}

/**
 * Contrôle avant un premier email de campagne à validation manuelle : prospect
 * validé et message approuvé par vous. Appelé par assertCanSend.
 */
export async function pilotReviewBlock(db: Db, d: { candidate_id: number | null; campaign_id?: number | null; status: string; step: number }): Promise<string | null> {
  if (d.step !== 0 || !d.campaign_id || !d.candidate_id) return null;
  const camp = await db.get<{ manual_review: number }>('SELECT manual_review FROM campaigns WHERE id = ?', [d.campaign_id]);
  if (!camp?.manual_review) return null;
  const c = await db.get<{ reviewed_at: string | null }>('SELECT reviewed_at FROM prospect_candidates WHERE id = ?', [d.candidate_id]);
  if (!c?.reviewed_at) return 'Campagne pilote : validez d’abord ce prospect (« Valider le prospect »).';
  if (d.status !== 'approuve') return 'Campagne pilote : approuvez ce premier email après relecture avant de l’envoyer.';
  return null;
}

// ---------- 4. Délivrabilité : diagnostic en lecture seule ----------

export interface DeliverabilityCheck {
  label: string;
  level: 'ok' | 'warn' | 'bad' | 'info';
  detail: string;
}

export interface DeliverabilityReport {
  domain: string | null;
  dns: DiagItem[] | null;
  dnsError: string | null;
  checks: DeliverabilityCheck[];
  history: { sent30: number; smtpFailures30: number; bounces30: number; lastErrors: string[] };
  testProcedure: string[];
  notes: string[];
}

function domainOf(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  if (s.includes('@')) return s.split('@')[1] || null;
  try {
    return new URL(/^https?:/.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Diagnostic de délivrabilité : DNS (SPF, DKIM, DMARC, MX) en lecture seule,
 * configuration SMTP/IMAP, cohérence des domaines, historique des rejets et
 * rebonds, et procédure de test vers vos propres adresses Gmail et Outlook.
 * Rien n'est modifié ; aucun email n'est envoyé.
 */
export async function deliverabilityReport(ctx: Ctx): Promise<DeliverabilityReport> {
  const s = await getAllSettings(ctx.db);
  const e = s.email;
  const from = e.smtp_from || e.smtp_user;
  const domain = domainOf(from);
  const checks: DeliverabilityCheck[] = [];
  let dns: DiagItem[] | null = null;
  let dnsError: string | null = null;
  if (domain) {
    try {
      dns = await diagnoseDomain(ctx, domain);
    } catch (err) {
      dnsError = err instanceof Error ? err.message : String(err);
    }
  } else dnsError = "Adresse d'expédition non renseignée.";
  // Configuration
  checks.push(e.smtp_enabled && e.smtp_host ? { label: 'Serveur d’envoi (SMTP)', level: 'ok', detail: `${e.smtp_host}:${e.smtp_port} (${e.smtp_security === 'tls' ? 'TLS' : 'STARTTLS'})` } : { label: 'Serveur d’envoi (SMTP)', level: 'bad', detail: 'Non configuré ou désactivé.' });
  checks.push(e.imap_enabled && e.imap_host ? { label: 'Lecture des réponses (IMAP)', level: 'ok', detail: `${e.imap_host}:${e.imap_port}` } : { label: 'Lecture des réponses (IMAP)', level: 'warn', detail: 'Désactivée : les réponses et rebonds ne sont pas détectés automatiquement, et les relances ne sont pas interrompues.' });
  const hasPw = ctx.services ? await ctx.services.secretHas('smtp_password') : false;
  checks.push({ label: 'Mot de passe de la boîte', level: hasPw ? 'ok' : 'bad', detail: hasPw ? 'Enregistré dans le trousseau du système (jamais affiché).' : ctx.services ? 'Non enregistré.' : "Vérifiable dans l'application de bureau uniquement." });
  // Cohérence des domaines
  const userDom = domainOf(e.smtp_user);
  const companyDom = domainOf(s.company.email);
  const siteDom = domainOf(s.company.website || null);
  if (domain && userDom && userDom !== domain) checks.push({ label: 'Cohérence expéditeur / identifiant', level: 'warn', detail: `L'adresse d'expédition (${domain}) diffère de l'identifiant SMTP (${userDom}) : risque de rejet (SPF/DMARC).` });
  else if (domain) checks.push({ label: 'Cohérence expéditeur / identifiant', level: 'ok', detail: `Même domaine : ${domain}.` });
  if (domain && companyDom && companyDom !== domain) checks.push({ label: 'Adresse de l’entreprise', level: 'warn', detail: `L'adresse de l'entreprise (${companyDom}) diffère de l'expéditeur (${domain}) : la mention d'opposition renvoie vers une autre adresse.` });
  if (domain && siteDom && siteDom !== domain) checks.push({ label: 'Site de l’entreprise', level: 'info', detail: `Le site (${siteDom}) n'est pas sur le domaine d'expédition (${domain}).` });
  if (domain && /^(gmail|outlook|hotmail|yahoo|orange|free|laposte|sfr|wanadoo)\./.test(domain)) checks.push({ label: 'Domaine d’expédition', level: 'bad', detail: 'Adresse de messagerie grand public : à éviter pour la prospection (domaine professionnel recommandé).' });
  // Historique (30 jours)
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const n = async (sql: string) => (await ctx.db.get<{ n: number }>(sql, [since]))?.n ?? 0;
  const sent30 = await n("SELECT COUNT(*) AS n FROM outreach_drafts WHERE channel = 'email' AND status = 'envoye' AND sent_via = 'smtp' AND sent_at >= ?");
  const smtpFailures30 = await n("SELECT COUNT(*) AS n FROM outreach_drafts WHERE channel = 'email' AND smtp_status = 'echec' AND updated_at >= ?");
  const bounces30 = await n(`SELECT COUNT(DISTINCT COALESCE(bounce_recipient, 'c' || candidate_id)) AS n FROM inbox_messages WHERE ${countedBounceSql()} AND ${receivedAtSql()} >= ?`);
  const lastErrors = (await ctx.db.all<{ smtp_error: string }>("SELECT smtp_error FROM outreach_drafts WHERE smtp_status = 'echec' AND smtp_error IS NOT NULL ORDER BY updated_at DESC LIMIT 5")).map((r) => r.smtp_error.slice(0, 200));
  if (sent30 > 0 && bounces30 / sent30 > 0.05) checks.push({ label: 'Taux de rebond (30 jours)', level: 'bad', detail: `${bounces30} rebond(s) pour ${sent30} envoi(s) : au-delà de 5 %, vérifiez la qualité des adresses avant d'envoyer davantage.` });
  else if (sent30 > 0) checks.push({ label: 'Taux de rebond (30 jours)', level: 'ok', detail: `${bounces30} rebond(s) pour ${sent30} envoi(s).` });
  const sendDate = new Date().toISOString().slice(0, 10).split('-').reverse().join('/');
  return {
    domain,
    dns,
    dnsError,
    checks,
    history: { sent30, smtpFailures30, bounces30, lastErrors },
    testProcedure: [
      'Créez ou utilisez une adresse Gmail et une adresse Outlook personnelles (jamais celles d’un prospect).',
      "Dans Paramètres de l'agent → Envoi direct des emails, utilisez « Envoyer un email de test » vers chacune d'elles, avec un exemple de premier email.",
      'Dans Gmail : notez si le message arrive dans « Principale », « Promotions », « Mises à jour » ou « Spam ». Ouvrez « Afficher l’original » et relevez SPF, DKIM et DMARC (PASS ou FAIL).',
      'Dans Outlook : notez si le message arrive dans « Courrier prioritaire », « Autres » ou « Courrier indésirable ». Ouvrez « Afficher la source du message » et relevez la ligne Authentication-Results.',
      `Notez les résultats avec la date (par exemple ${sendDate}) : ils ne valent que pour ce jour et ce contenu. Recommencez après chaque changement de DNS, d'adresse ou de modèle.`,
      'Si SPF, DKIM ou DMARC échouent : corrigez les enregistrements DNS chez votre hébergeur (IONOS) vous-même ; Signal Desk ne modifie jamais votre DNS.',
    ],
    notes: [
      'Diagnostic en lecture seule : aucun enregistrement DNS n’est modifié et aucun email n’est envoyé.',
      'Un email accepté par le serveur SMTP n’est pas un email reçu en boîte de réception principale : seul un test réel vers vos propres adresses permet de le constater, et uniquement pour ce test.',
    ],
  };
}

/** Réglage : seuils du score (pour l'interface). */
export async function scoreThresholds(db: Db): Promise<{ priority: number; eligible: number }> {
  const c = await getSetting(db, 'commercial');
  return { priority: c.score_priority_min, eligible: c.score_eligible_min };
}
