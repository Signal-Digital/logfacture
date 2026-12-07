import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup } from './helpers';
import { addOptout, agentResetPreview, findOptout, resetAgentData } from '@/domain/prospecting/compliance';
import { generateDrafts, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { getCompany } from '@/domain/companies';

describe('agent : repartir de zéro', () => {
  it('supprime les prospects non retenus et leurs données, conserve CRM et opposition', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const add = async (siren: string, name: string) => (await ctx.db.run(
      "INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, website_status) VALUES (?, ?, 'Lyon', 'sirene', 'qualifie', 70, ?, 'absent')", [name, siren, `contact@${siren}.fr`],
    )).lastInsertId;
    const kept = await add('811111111', 'Garage Retenu');
    const gone = await add('822222222', 'Boulangerie Ecartee');
    await generateDrafts(ctx.db, kept);
    await generateDrafts(ctx.db, gone);
    const companyId = await promoteCandidate(ctx, kept, { force: true });
    await ctx.db.run("INSERT INTO site_audits (candidate_id, url) VALUES (?, 'https://x.fr')", [gone]);
    await ctx.db.run("INSERT INTO agent_runs (kind, status) VALUES ('tournee', 'termine')");
    await ctx.db.run("INSERT INTO prospect_searches (name, criteria, cursor) VALUES ('Tournée automatique', '{}', '{\"d\":5}')");
    await addOptout(ctx.db, 'email', 'stop@x.fr', 'STOP');
    const p = await agentResetPreview(ctx.db);
    expect(p).toMatchObject({ candidates: 1, keptInCrm: 1, optouts: 1 });
    expect(p.drafts).toBeGreaterThan(0);
    await resetAgentData(ctx.db);
    expect(await ctx.db.get('SELECT id FROM prospect_candidates WHERE id = ?', [gone])).toBeUndefined();
    expect(await ctx.db.get('SELECT id FROM prospect_candidates WHERE id = ?', [kept])).toBeTruthy();
    expect((await listDrafts(ctx.db, { candidateId: kept })).length).toBeGreaterThan(0);
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM site_audits'))!.n).toBe(0);
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM agent_runs'))!.n).toBe(0);
    expect((await ctx.db.get<{ cursor: string }>('SELECT cursor FROM prospect_searches'))!.cursor).toBe('{}');
    expect(await getCompany(ctx.db, companyId)).toBeTruthy();
    expect(await findOptout(ctx.db, { email: 'stop@x.fr' })).toBeTruthy();
  });
});
