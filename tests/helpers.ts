import { createDb, type Db } from '@/lib/db';
import { nodeDriver } from '@/lib/db/nodeDriver';
import { MemoryFileStore } from '@/lib/files';
import { initDatabase } from '@/domain/seed';
import { patchSetting } from '@/domain/settings';
import type { Ctx } from '@/domain/context';

export async function newCtx(path = ':memory:'): Promise<Ctx & { close(): void }> {
  const driver = nodeDriver(path);
  const db = createDb(driver);
  await initDatabase(db);
  return { db, files: new MemoryFileStore(), close: () => driver.close() };
}

/** Complète les informations administratives obligatoires (adresse, régime de TVA). */
export async function completeSetup(db: Db, regime: 'franchise' | 'reel_simplifie' = 'reel_simplifie') {
  await patchSetting(db, 'company', { address_line1: '12 rue de la Paix', postal_code: '75002', city: 'Paris', vat_number: regime === 'franchise' ? '' : 'FR12944784891' });
  await patchSetting(db, 'vat', { regime });
  await patchSetting(db, 'payment', { iban: 'FR76 3000 6000 0112 3456 7890 189', bic: 'AGRIFRPP' });
}

export const clientInput = {
  name: 'Boulangerie Martin',
  kind: 'prospect' as const,
  address_line1: '3 place du Marché',
  postal_code: '69001',
  city: 'Lyon',
  email: 'contact@boulangerie-martin.fr',
  phone: '04 78 00 00 00',
  siren: '552100554',
};

/**
 * Tests d'envoi (services simulés, aucun email réel) : envois réactivés, sans
 * espacement, horloge fixée un mercredi à 10 h (jours ouvrés), lecture IMAP
 * simulée configurée (vérification des réponses avant relance).
 */
/**
 * Données de test : une adresse fictive de prospect marquée « confirmée » ou « saisie
 * par vous » est traitée comme confirmée par vous, avec une source (preuve de
 * l'adresse exacte exigée avant tout envoi de prospection).
 */
export async function trustCandidateEmails(db: Db): Promise<void> {
  for (const ev of ['INSERT', 'UPDATE OF email, email_status']) {
    await db.run(`CREATE TEMP TRIGGER IF NOT EXISTS trust_test_email_${ev.startsWith('I') ? 'ins' : 'upd'} AFTER ${ev} ON prospect_candidates
      WHEN NEW.email IS NOT NULL AND NEW.email_status IN ('manuelle','confirmee')
      BEGIN INSERT OR IGNORE INTO email_confirmations (email, candidate_id, source) VALUES (lower(trim(NEW.email)), NEW.id, 'test : adresse fictive confirmée'); END`);
  }
  await db.run("INSERT OR IGNORE INTO email_confirmations (email, candidate_id, source) SELECT lower(trim(email)), id, 'test : adresse fictive confirmée' FROM prospect_candidates WHERE email IS NOT NULL AND email_status IN ('manuelle','confirmee')");
}

export async function allowTestSending(db: Db, opts: { imap?: boolean; at?: string } = {}): Promise<void> {
  const { vi } = await import('vitest');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(opts.at ?? '2026-12-23T10:00:00'));
  await patchSetting(db, 'prospecting', { sending_paused: false, send_spacing_seconds: 0 });
  await trustCandidateEmails(db);
  if (opts.imap !== false) await patchSetting(db, 'email', { imap_enabled: true, imap_host: 'imap.ionos.fr' });
}
