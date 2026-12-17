/**
 * Signatures commerciales, comptées une seule fois chacune, pour le chiffre
 * signé (objectifs, tableau de bord, célébrations) :
 * - devis acceptés ;
 * - contrats signés (trame de contrat ou contrat importé) qui ne viennent pas
 *   d'un devis déjà accepté : paiement unique = prix total, à la signature ;
 *   récurrent = chaque échéance (prix par période) comptée à sa date, pendant
 *   la durée d'engagement : un contrat mensuel compte son seul montant
 *   mensuel dans l'objectif du mois ;
 * - affaires gagnées sans devis ni contrat (statut « Gagné » avec montant).
 * Lecture seule.
 */
import type { Db } from '@/lib/db';
import { WON_WITHOUT_QUOTE } from './pipeline';

export interface SignatureEvent {
  kind: 'devis' | 'contrat' | 'affaire';
  id: number;
  company: string;
  cents: number;
  /** Date et heure de la signature ou de l'échéance (ISO). */
  at: string;
  label: string;
  /** false : échéance d'un contrat récurrent (ce n'est pas une nouvelle signature). */
  isSignature: boolean;
}

const PERIOD_MONTHS: Record<string, number> = { mensuel: 1, trimestriel: 3, semestriel: 6, annuel: 12 };

/** Valeur signée d'un contrat généré depuis la trame (null : montant inconnu). */
export function agreementValue(data: string | null, fallbackCents: number | null): number | null {
  try {
    const p = data ? JSON.parse(data) : null;
    if (p && Number.isFinite(p.priceCents)) {
      if (p.kind === 'recurrent') {
        const per = PERIOD_MONTHS[p.periodicity] ?? 1;
        const periods = Math.max(1, Math.ceil((Number(p.engagementMonths) || per) / per));
        return Math.round(p.priceCents * periods);
      }
      return Math.round(p.priceCents);
    }
  } catch {
    /* données illisibles : montant de repli */
  }
  return fallbackCents;
}

function addMonthsIso(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Échéances d'un contrat signé : un seul montant (paiement unique ou montant
 * inconnu) à la signature, ou une échéance par période d'engagement à partir
 * de la date de début du contrat (à défaut, la date de signature).
 */
export function agreementInstallments(data: string | null, fallbackCents: number | null, signedAt: string): { day: string; cents: number; index: number; count: number }[] {
  const signedDay = localDay(signedAt);
  try {
    const p = data ? JSON.parse(data) : null;
    if (p && Number.isFinite(p.priceCents) && p.kind === 'recurrent') {
      const per = PERIOD_MONTHS[p.periodicity] ?? 1;
      const count = Math.max(1, Math.ceil((Number(p.engagementMonths) || per) / per));
      const start = typeof p.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.startDate) ? p.startDate : signedDay;
      return Array.from({ length: count }, (_, k) => ({ day: addMonthsIso(start, k * per), cents: Math.round(p.priceCents), index: k + 1, count }));
    }
  } catch {
    /* données illisibles : montant de repli */
  }
  const v = agreementValue(data, fallbackCents);
  return v == null ? [] : [{ day: signedDay, cents: v, index: 1, count: 1 }];
}

/** Signatures (et échéances des contrats récurrents) entre deux dates locales incluses (AAAA-MM-JJ). */
export async function signatureEvents(db: Db, from: string, to: string): Promise<SignatureEvent[]> {
  const out: SignatureEvent[] = [];
  const quotes = await db.all<any>(
    "SELECT q.id, q.number, q.total_ht_cents, q.accepted_at, c.name FROM quotes q JOIN companies c ON c.id = q.company_id WHERE q.accepted_at IS NOT NULL AND date(q.accepted_at, 'localtime') BETWEEN ? AND ?",
    [from, to],
  );
  for (const q of quotes) out.push({ kind: 'devis', id: q.id, company: q.name, cents: q.total_ht_cents ?? 0, at: q.accepted_at, label: `Devis ${q.number}`, isSignature: true });
  const agreements = await db.all<any>(
    `SELECT g.id, g.title, g.data, g.signed_at, c.name, ct.amount_cents AS periodic_cents
     FROM agreements g JOIN companies c ON c.id = g.company_id LEFT JOIN contracts ct ON ct.id = g.periodic_contract_id
     WHERE g.status = 'signe' AND g.archived_at IS NULL AND g.signed_at IS NOT NULL AND date(g.signed_at, 'localtime') <= ?
       AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.id = g.quote_id AND q.accepted_at IS NOT NULL)`,
    [to],
  );
  for (const g of agreements) {
    const signedDay = localDay(g.signed_at);
    const due = agreementInstallments(g.data, g.periodic_cents ?? null, g.signed_at).filter((x) => x.day >= from && x.day <= to);
    // La signature elle-même (comptée comme une signature, même si la première échéance tombe plus tard).
    const signedHere = signedDay >= from && signedDay <= to;
    let marked = false;
    for (const x of due) {
      const sig = signedHere && !marked && x.day === signedDay;
      if (sig) marked = true;
      out.push({ kind: 'contrat', id: g.id, company: g.name, cents: x.cents, at: x.day === signedDay ? g.signed_at : `${x.day}T12:00:00`, label: x.count > 1 ? `${g.title} — échéance ${x.index}/${x.count}` : g.title, isSignature: sig });
    }
    if (signedHere && !marked) out.push({ kind: 'contrat', id: g.id, company: g.name, cents: 0, at: g.signed_at, label: g.title, isSignature: true });
  }
  const wins = await db.all<any>(`SELECT o.id, o.title, o.amount_cents, o.closed_at, c.name ${WON_WITHOUT_QUOTE} AND date(o.closed_at, 'localtime') BETWEEN ? AND ?`, [from, to]);
  for (const w of wins) out.push({ kind: 'affaire', id: w.id, company: w.name, cents: w.amount_cents ?? 0, at: w.closed_at, label: w.title, isSignature: true });
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

export async function signedTotal(db: Db, from: string, to: string): Promise<{ count: number; cents: number }> {
  const ev = await signatureEvents(db, from, to);
  return { count: ev.filter((e) => e.isSignature).length, cents: ev.reduce((a, e) => a + e.cents, 0) };
}
