/** Avancement commercial dans la liste Clients (V2) : filtres et compteurs. Données fictives. */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { createCompany } from '@/domain/companies';
import { setCommercialStatus } from '@/domain/prospectStatus';
import { getRelation, listRelations, progressCounts } from '@/domain/v2/relations';

describe('Clients : avancement des prospects et partenaires', () => {
  it('filtre par statut, « en cours » exclut perdus et gagnés, compteurs par vue', async () => {
    const ctx = await newCtx();
    const a = await createCompany(ctx.db, { name: 'Alpha Exemple', kind: 'prospect' });
    const b = await createCompany(ctx.db, { name: 'Beta Exemple', kind: 'prospect' });
    const c = await createCompany(ctx.db, { name: 'Gamma Exemple', kind: 'prospect' });
    const p = await createCompany(ctx.db, { name: 'Partenaire Exemple', kind: 'partenaire' });
    await setCommercialStatus(ctx.db, b, 'contacte');
    await setCommercialStatus(ctx.db, c, 'perdu', { reason: 'Pas de besoin actuellement' });
    await setCommercialStatus(ctx.db, p, 'a_contacter');

    const names = async (f: Parameters<typeof listRelations>[1]) => (await listRelations(ctx.db, f)).map((r) => r.name);
    expect(await names({ view: 'prospects', progress: 'contacte' })).toEqual(['Beta Exemple']);
    const enCours = await names({ view: 'prospects', progress: 'en_cours' });
    expect(enCours).toContain('Alpha Exemple');
    expect(enCours).not.toContain('Gamma Exemple');
    expect(await names({ view: 'partenaires', progress: 'a_contacter' })).toEqual(['Partenaire Exemple']);
    expect((await listRelations(ctx.db, { view: 'prospects' })).find((r) => r.id === a)?.commercial_status).toBe('nouveau');

    const counts = await progressCounts(ctx.db, 'prospects');
    expect(counts.contacte).toBe(1);
    expect(counts.perdu).toBe(1);
    expect(counts.a_contacter ?? 0).toBe(0);
    expect((await progressCounts(ctx.db, 'partenaires')).a_contacter).toBe(1);
    expect((await getRelation(ctx.db, b))?.commercial_status).toBe('contacte');
  });
});
