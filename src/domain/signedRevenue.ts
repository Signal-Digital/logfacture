/**
 * Signatures commerciales, comptées une seule fois chacune, pour le chiffre
 * signé (objectifs, tableau de bord, célébrations) :
 * - devis acceptés ;
 * - contrats signés (trame de contrat ou contrat importé) qui ne viennent pas
 *   d'un devis déjà accepté : paiement unique = prix total ; récurrent =
 *   valeur de l'engagement (prix par période × nombre de périodes engagées) ;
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
  /** Date et heure de la signature (ISO, UTC). */
  at: string;
  label: string;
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

/** Signatures entre deux dates locales incluses (AAAA-MM-JJ). */
export async function signatureEvents(db: Db, from: string, to: string): Promise<SignatureEvent[]> {
  const out: SignatureEvent[] = [];
  const quotes = await db.all<any>(
    "SELECT q.id, q.number, q.total_ht_cents, q.accepted_at, c.name FROM quotes q JOIN companies c ON c.id = q.company_id WHERE q.accepted_at IS NOT NULL AND date(q.accepted_at, 'localtime') BETWEEN ? AND ?",
    [from, to],
  );
  for (const q of quotes) out.push({ kind: 'devis', id: q.id, company: q.name, cents: q.total_ht_cents ?? 0, at: q.accepted_at, label: `Devis ${q.number}` });
  const agreements = await db.all<any>(
    `SELECT g.id, g.title, g.data, g.signed_at, c.name, ct.amount_cents AS periodic_cents
     FROM agreements g JOIN companies c ON c.id = g.company_id LEFT JOIN contracts ct ON ct.id = g.periodic_contract_id
     WHERE g.status = 'signe' AND g.archived_at IS NULL AND g.signed_at IS NOT NULL AND date(g.signed_at, 'localtime') BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.id = g.quote_id AND q.accepted_at IS NOT NULL)`,
    [from, to],
  );
  for (const g of agreements) out.push({ kind: 'contrat', id: g.id, company: g.name, cents: agreementValue(g.data, g.periodic_cents ?? null) ?? 0, at: g.signed_at, label: g.title });
  const wins = await db.all<any>(`SELECT o.id, o.title, o.amount_cents, o.closed_at, c.name ${WON_WITHOUT_QUOTE} AND date(o.closed_at, 'localtime') BETWEEN ? AND ?`, [from, to]);
  for (const w of wins) out.push({ kind: 'affaire', id: w.id, company: w.name, cents: w.amount_cents ?? 0, at: w.closed_at, label: w.title });
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

export async function signedTotal(db: Db, from: string, to: string): Promise<{ count: number; cents: number }> {
  const ev = await signatureEvents(db, from, to);
  return { count: ev.length, cents: ev.reduce((a, e) => a + e.cents, 0) };
}
