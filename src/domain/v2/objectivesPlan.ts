/**
 * Objectifs (V2, lot 3c) : calculateur d'effort, rythme sur les jours ouvrés
 * restants, hypothèses avec leur provenance, pipeline pondéré déduit et
 * garde-fou du plafond d'envoi. LECTURE SEULE : aucun réglage de l'agent
 * (plafonds compris) n'est jamais modifié par ce module.
 */
import type { Db } from '@/lib/db';
import { getSetting } from '@/domain/settings';
import { REPLY_CATEGORIES, type ReplyCategory } from '@/domain/prospecting/replies';
import { periodBounds, type PeriodKind } from './objectives';

/** Seuil de fiabilité : une valeur mesurée sur moins d'observations n'est pas proposée (AC-OBJ-06, 21). */
export const RELIABILITY_THRESHOLD = 10;

// ---------------------------------------------------------------- jours ouvrés (France)

function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addD = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

export function frenchHolidays(y: number): Set<string> {
  const e = easter(y);
  return new Set([
    `${y}-01-01`, `${y}-05-01`, `${y}-05-08`, `${y}-07-14`, `${y}-08-15`, `${y}-11-01`, `${y}-11-11`, `${y}-12-25`,
    iso(addD(e, 1)), iso(addD(e, 39)), iso(addD(e, 50)),
  ]);
}

/** Jours ouvrés (lundi-vendredi, hors jours fériés) entre `from` inclus et `to` exclu (AAAA-MM-JJ). */
export function workingDays(from: string, to: string): number {
  let n = 0;
  const cache = new Map<number, Set<string>>();
  for (let d = new Date(from + 'T00:00:00Z'); iso(d) < to; d = addD(d, 1)) {
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const y = d.getUTCFullYear();
    if (!cache.has(y)) cache.set(y, frenchHolidays(y));
    if (cache.get(y)!.has(iso(d))) continue;
    n++;
  }
  return n;
}

/** Jours ouvrés restants de la période, aujourd'hui compris (AC-OBJ-03). */
export function remainingWorkingDays(kind: PeriodKind, start: string, today: string): number {
  const b = periodBounds(kind, start);
  if (today >= b.end) return 0;
  return workingDays(today > b.start ? today : b.start, b.end);
}

// ---------------------------------------------------------------- calculateur d'effort

export type Provenance = 'reel' | 'saisi' | 'estimation';
export interface Hypothesis { value: number; source: 'saisie' | 'calculee'; detail: string }
export interface EffortInput {
  targetCents: number;
  signedCents: number;
  /** Pipeline pondéré déduit (0 dans le scénario « sans déduction »). */
  pipelineCents: number;
  basketCents: number;
  /** Conversion des RDV qualifiés en signature (gagnées ÷ opportunités avec RDV qualifié), entre 0 et 1. */
  rdvConversion: number;
  replyToRdv: number;
  positiveReplyRate: number;
  workingDaysLeft: number;
  /** RDV planifiés mais pas encore qualifiés : affichés à part, jamais décomptés (AC-OBJ-12). */
  plannedUnqualifiedRdv: number;
  dailyCap: number;
}
export interface EffortResult {
  reached: boolean;
  remainingCents: number;
  clients: number;
  qualifiedRdv: number;
  positiveReplies: number;
  firstMessages: number;
  perDay: number | null;
  plannedUnqualifiedRdv: number;
  overCap: boolean;
  levers: string[];
  steps: { label: string; value: string; formula: string }[];
}

const up = (x: number) => (x <= 0 ? 0 : Math.ceil(x - 1e-9));
const eur = (c: number) => (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
const pc = (r: number) => `${(r * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;

export function computeEffort(i: EffortInput): EffortResult {
  const remaining = Math.max(0, i.targetCents - i.signedCents - i.pipelineCents);
  const reached = i.targetCents > 0 && i.signedCents >= i.targetCents;
  const valid = i.basketCents > 0 && i.rdvConversion > 0 && i.replyToRdv > 0 && i.positiveReplyRate > 0;
  const clients = valid ? up(remaining / i.basketCents) : 0;
  const rdv = valid ? up(clients / i.rdvConversion) : 0;
  const replies = valid ? up(rdv / i.replyToRdv) : 0;
  const messages = valid ? up(replies / i.positiveReplyRate) : 0;
  const perDay = i.workingDaysLeft > 0 ? up(messages / i.workingDaysLeft) : null;
  const overCap = perDay != null && perDay > i.dailyCap;
  const levers = overCap
    ? [
        'Relancer les devis en cours et les opportunités sans activité récente.',
        'Recontacter les anciens clients et les partenaires (sans passer par l’envoi de prospection).',
        'Viser un panier plus élevé (site et maintenance, offres groupées).',
        'Proposer des offres récurrentes (maintenance, hébergement).',
        'Décaler l’échéance de l’objectif.',
      ]
    : [];
  const steps = [
    { label: 'Reste à signer', value: eur(remaining), formula: `${eur(i.targetCents)} − ${eur(i.signedCents)} signés${i.pipelineCents ? ` − ${eur(i.pipelineCents)} de pipeline pondéré` : ''}` },
    { label: 'Clients', value: String(clients), formula: `⌈${eur(remaining)} ÷ ${eur(i.basketCents)}⌉` },
    { label: 'RDV qualifiés', value: String(rdv), formula: `⌈${clients} ÷ ${pc(i.rdvConversion)}⌉` },
    { label: 'Réponses positives', value: String(replies), formula: `⌈${rdv} ÷ ${pc(i.replyToRdv)}⌉` },
    { label: 'Premiers messages', value: String(messages), formula: `⌈${replies} ÷ ${pc(i.positiveReplyRate)}⌉` },
    { label: 'Par jour ouvré', value: perDay == null ? '—' : String(perDay), formula: perDay == null ? 'période terminée' : `${messages} ÷ ${i.workingDaysLeft} j · plafond ${i.dailyCap}${overCap ? ' dépassé' : ''}` },
  ];
  return { reached, remainingCents: remaining, clients, qualifiedRdv: rdv, positiveReplies: replies, firstMessages: messages, perDay, plannedUnqualifiedRdv: i.plannedUnqualifiedRdv, overCap, levers, steps };
}

// ---------------------------------------------------------------- mesures sur les données

export interface Measure { value: number | null; numerator: number; denominator: number; reliable: boolean; detail: string }
const measure = (num: number, den: number, what: string): Measure => ({
  value: den > 0 ? num / den : null, numerator: num, denominator: den, reliable: den >= RELIABILITY_THRESHOLD,
  detail: den > 0 ? `calculée : ${num} sur ${den} ${what}` : `aucune donnée (${what})`,
});

/** Taux de signature : gagnées ÷ clôturées (AC-OBJ-11). */
export async function signatureRate(db: Db): Promise<Measure> {
  const r = await db.get<{ won: number; closed: number }>("SELECT SUM(status = 'won') AS won, SUM(status IN ('won','lost')) AS closed FROM opportunities WHERE archived_at IS NULL");
  return measure(r?.won ?? 0, r?.closed ?? 0, 'opportunités clôturées');
}

/** Conversion des RDV : gagnées ÷ opportunités clôturées avec un RDV qualifié (AC-OBJ-11). Sert au calcul de l'objectif. */
export async function rdvConversionRate(db: Db): Promise<Measure> {
  const r = await db.get<{ won: number; total: number }>(
    `SELECT SUM(o.status = 'won') AS won, COUNT(*) AS total FROM opportunities o
      WHERE o.archived_at IS NULL AND o.status IN ('won','lost') AND EXISTS (
        SELECT 1 FROM meeting_qualifications q WHERE q.opportunity_id = o.id
           OR (o.candidate_id IS NOT NULL AND q.candidate_id = o.candidate_id))`,
  );
  return measure(r?.won ?? 0, r?.total ?? 0, 'opportunités avec RDV qualifié');
}

/** Panier moyen des affaires gagnées. */
export async function averageBasket(db: Db): Promise<Measure & { cents: number | null }> {
  const r = await db.get<{ n: number; s: number | null }>("SELECT COUNT(*) AS n, SUM(amount_cents) AS s FROM opportunities WHERE status = 'won' AND amount_cents > 0");
  const n = r?.n ?? 0;
  return { value: n ? (r!.s ?? 0) / n : null, cents: n ? Math.round((r!.s ?? 0) / n) : null, numerator: r?.s ?? 0, denominator: n, reliable: n >= RELIABILITY_THRESHOLD, detail: n ? `calculée : ${n} affaires gagnées` : 'aucune affaire gagnée' };
}

/** Taux de réponse positive sur les premiers emails envoyés. */
export async function positiveReplyRate(db: Db): Promise<Measure> {
  const sent = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE channel = 'email' AND step = 0 AND status = 'envoye'"))?.n ?? 0;
  const positive = (Object.keys(REPLY_CATEGORIES) as ReplyCategory[]).filter((k) => REPLY_CATEGORIES[k].interesting);
  const pos = (await db.get<{ n: number }>(`SELECT COUNT(DISTINCT candidate_id) AS n FROM inbox_messages WHERE category IN (${positive.map(() => '?').join(',')})`, positive))?.n ?? 0;
  return measure(Math.min(pos, sent), sent, 'premiers emails envoyés');
}

/** Pipeline pondéré déduit : affaires ouvertes à l'offre ou en négociation, signature prévue dans la période, montant connu. */
export async function deductiblePipeline(db: Db, kind: PeriodKind, start: string): Promise<{ cents: number; items: { id: number; title: string; company: string; stage: string; probability: number; weighted: number; close: string }[] }> {
  const b = periodBounds(kind, start);
  const rows = await db.all<{ id: number; title: string; company: string; stage: string; probability: number; amount_cents: number; close: string }>(
    `SELECT o.id, o.title, c.name AS company, s.name AS stage, s.default_probability AS probability, o.amount_cents, o.expected_close_date AS close
       FROM opportunities o JOIN pipeline_stages s ON s.id = o.stage_id JOIN companies c ON c.id = o.company_id
      WHERE o.status = 'open' AND o.archived_at IS NULL AND s.kind = 'open' AND s.status_key IN ('devis_en_cours','devis_envoye')
        AND o.amount_cents > 0 AND COALESCE(o.amount_known, 1) = 1
        AND date(o.expected_close_date) >= ? AND date(o.expected_close_date) < ?
      ORDER BY o.amount_cents * s.default_probability DESC`,
    [b.start, b.end],
  );
  const items = rows.map((r) => ({ ...r, weighted: Math.round((r.amount_cents * r.probability) / 100) }));
  return { cents: items.reduce((s, x) => s + x.weighted, 0), items };
}

/** RDV planifiés non encore qualifiés dans la période (affichés à part). */
export async function plannedUnqualifiedRdv(db: Db, kind: PeriodKind, start: string): Promise<number> {
  const b = periodBounds(kind, start);
  return (await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM activities a WHERE a.type = 'rdv' AND a.status IN ('a_faire','en_cours')
       AND date(a.due_at) >= ? AND date(a.due_at) < ?
       AND NOT EXISTS (SELECT 1 FROM meeting_qualifications q WHERE q.opportunity_id IS NOT NULL AND q.opportunity_id = a.opportunity_id)`,
    [b.start, b.end],
  ))?.n ?? 0;
}

export async function dailyCap(db: Db): Promise<number> {
  return (await getSetting(db, 'prospecting')).daily_new_contacts_cap;
}

// ---------------------------------------------------------------- hypothèses enregistrées avec l'objectif

export interface PlanAssumptions {
  basket_cents?: Hypothesis;
  rdv_conversion?: Hypothesis;
  reply_to_rdv?: Hypothesis;
  positive_reply_rate?: Hypothesis;
}
export const DEFAULT_ASSUMPTIONS: Required<PlanAssumptions> = {
  basket_cents: { value: 150000, source: 'saisie', detail: 'saisie' },
  rdv_conversion: { value: 0.25, source: 'saisie', detail: 'saisie' },
  reply_to_rdv: { value: 0.5, source: 'saisie', detail: 'saisie' },
  positive_reply_rate: { value: 0.03, source: 'saisie', detail: 'saisie' },
};

export function parseAssumptions(json: string | null | undefined): Required<PlanAssumptions> {
  try {
    return { ...DEFAULT_ASSUMPTIONS, ...(json ? JSON.parse(json) : {}) };
  } catch {
    return DEFAULT_ASSUMPTIONS;
  }
}

export async function saveAssumptions(db: Db, objectiveId: number, a: PlanAssumptions): Promise<void> {
  await db.run("UPDATE objectives SET assumptions_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [JSON.stringify(a), objectiveId]);
}
