/**
 * Opportunités (V2, lot 3b) : pipeline, prévisions, fiche, gain et perte.
 * Probabilité unique par étape (D-5, AC-OPP-04) ; montant inconnu jamais compté
 * comme zéro (AC-OPP-02, AC-OPP-13).
 */
import type { Db } from '@/lib/db';

/** Réglage (table `settings`, clé dédiée) : création automatique d'opportunités depuis le statut du prospect. */
export const AUTO_OPPORTUNITY_SETTING = 'v2_opportunities';

/**
 * Création automatique d'opportunités à partir du statut commercial
 * (`syncOpportunity`). Désactivée par défaut en V2 (AC-OPP-01) ; seule une
 * valeur explicite `auto_create_from_status: true` la réactive.
 */
export async function autoOpportunityCreationEnabled(db: Db): Promise<boolean> {
  const row = await db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [AUTO_OPPORTUNITY_SETTING]);
  if (!row) return false;
  try {
    return JSON.parse(row.value)?.auto_create_from_status === true;
  } catch {
    return false;
  }
}

export async function setAutoOpportunityCreation(db: Db, enabled: boolean): Promise<void> {
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [AUTO_OPPORTUNITY_SETTING, JSON.stringify({ auto_create_from_status: enabled })],
  );
}
