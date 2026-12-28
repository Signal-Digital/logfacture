/**
 * Jeu de données de référence (tests unitaires et parcours Playwright) — ENTIÈREMENT FICTIF.
 * Le cœur CRM/facturation vit dans src/domain/v2/demoDataset.ts (adresses en .invalid) ;
 * le pilote de prospection dans src/domain/v2/demoPilot.ts.
 */
import type { Db } from '@/lib/db';
import { seedDemoCrm, seedDemoSettings, type DemoCrm } from '@/domain/v2/demoDataset';
import { seedPilot } from './pilot';

export interface ReferenceDataset extends DemoCrm {
  pilot: { direct: number; partner: number; ids: Record<string, number> };
}

export const seedReferenceSettings = seedDemoSettings;

export async function seedReferenceDataset(db: Db): Promise<ReferenceDataset> {
  const crm = await seedDemoCrm(db);
  const pilot = await seedPilot(db);
  return { ...crm, pilot };
}
