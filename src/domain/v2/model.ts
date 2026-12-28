/**
 * Modèle fonctionnel unifié de la V2 (lecture). S'appuie sur les tables
 * existantes et sur les colonnes ajoutées par la migration 15, sans modifier
 * les moteurs existants (agent, facturation).
 */
import type { Db } from '@/lib/db';

export type Relationship = 'prospect' | 'client' | 'ancien_client' | 'partenaire';
export const RELATIONSHIP_LABELS: Record<Relationship, string> = {
  prospect: 'Prospect', client: 'Client', ancien_client: 'Ancien client', partenaire: 'Partenaire',
};

/** Statut de relation : choix explicite (colonne V2) sinon déduit du type existant. */
export function relationshipOf(c: { kind: string; relationship_status?: string | null }): Relationship {
  return (c.relationship_status ?? c.kind) as Relationship;
}

/** Montant connu : choix explicite (colonne V2) sinon déduit d'un montant non nul. */
export function amountKnown(o: { amount_cents: number; amount_known?: number | null }): boolean {
  return o.amount_known == null ? o.amount_cents > 0 : o.amount_known === 1;
}

export interface Interaction {
  source: 'activite' | 'email_envoye' | 'email_recu' | 'journal' | 'signature' | 'document';
  source_id: number;
  company_id: number | null;
  candidate_id: number | null;
  opportunity_id: number | null;
  kind: string;
  title: string;
  detail: string | null;
  at: string;
}

/** Historique unifié d'une entreprise (vue v_interactions), du plus récent au plus ancien. */
export function listInteractions(db: Db, companyId: number, limit = 200): Promise<Interaction[]> {
  return db.all<Interaction>('SELECT * FROM v_interactions WHERE company_id = ? ORDER BY at DESC LIMIT ?', [companyId, limit]);
}
