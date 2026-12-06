import { describe, expect, it } from 'vitest';
import { newCtx, clientInput } from './helpers';
import { createCompany, getCompany, createContact } from '@/domain/companies';
import { getSetting, patchSetting, DEFAULT_SETTINGS } from '@/domain/settings';
import { migrations } from '@/lib/db/migrations';
import { agentFetch, testConnection, listHttpLog, purgeHttpLog } from '@/domain/prospecting/net';
import {
  addOptout, findOptout, listExpiredCandidates, listOptouts, normalizeOptout, purgeDateFrom, purgeExpiredCandidates, removeOptout,
} from '@/domain/prospecting/compliance';
import { agentOverview, setupChecklist } from '@/domain/prospecting/overview';
import type { NetClient, NetRequest, NetResponse } from '@/lib/net';

function fakeNet(handler: (req: NetRequest) => Partial<NetResponse> | Error): NetClient & { calls: NetRequest[] } {
  const calls: NetRequest[] = [];
  return {
    calls,
    async fetch(req) {
      calls.push(req);
      const r = handler(req);
      if (r instanceof Error) throw r;
      return { status: 200, url: req.url, redirects: [], headers: {}, body: '', bytes: (r.body ?? '').length, truncated: false, elapsed_ms: 12, ...r };
    },
  };
}

async function addCandidate(db: any, c: Record<string, unknown>) {
  const keys = Object.keys(c);
  const r = await db.run(`INSERT INTO prospect_candidates (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => c[k]));
  return r.lastInsertId as number;
}

describe('agent de prospection — fondations', () => {
  it('la migration v5 ajoute les tables sans toucher aux données existantes', async () => {
    const { db } = await newCtx();
    const id = await createCompany(db, clientInput);
    const before = await getCompany(db, id);
    expect(migrations[migrations.length - 1].version).toBeGreaterThanOrEqual(5);
    const tables = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((t) => t.name);
    for (const t of ['prospect_searches', 'prospect_candidates', 'site_audits', 'audit_findings', 'outreach_drafts', 'agent_runs', 'agent_daily_reports', 'prospecting_optout', 'agent_http_log']) {
      expect(tables).toContain(t);
    }
    expect(await getCompany(db, id)).toEqual(before);
    // Un même SIREN ne peut pas être détecté deux fois.
    await addCandidate(db, { name: 'A', siren: '123456789', source: 'sirene' });
    await expect(addCandidate(db, { name: 'B', siren: '123456789', source: 'sirene' })).rejects.toThrow(/UNIQUE/);
  });

  it("les réglages par défaut ciblent les TPE/PME de toute la France, réseau coupé", async () => {
    const { db } = await newCtx();
    const s = await getSetting(db, 'prospecting');
    expect(s.enabled).toBe(false);
    expect(s.departments).toEqual([]);
    expect(s.headcount_ranges).toEqual(['01', '02', '03', '11', '12', '21', '22', '31']);
    expect(s.retention_months).toBe(36);
    expect(s.excluded_naf).toContain('68.20B');
    expect(DEFAULT_SETTINGS.prospecting.booking_url).toBe('');
    const steps = setupChecklist(s, null);
    expect(steps.find((x) => x.key === 'enabled')!.done).toBe(false);
  });

  it('aucune requête réseau tant que l’agent est désactivé ; chaque requête est journalisée', async () => {
    const ctx = await newCtx();
    const net = fakeNet(() => ({ body: JSON.stringify({ results: [], total_results: 1234 }) }));
    ctx.net = net;
    await expect(testConnection(ctx)).rejects.toThrow(/désactivé/);
    expect(net.calls).toHaveLength(0);
    await patchSetting(ctx.db, 'prospecting', { enabled: true });
    const t = await testConnection(ctx);
    expect(t.ok).toBe(true);
    expect(t.message).toMatch(/1\s234/);
    expect(net.calls[0].url).toMatch(/^https:\/\/recherche-entreprises\.api\.gouv\.fr\/search\?/);
    const log = await listHttpLog(ctx.db);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ method: 'GET', host: 'recherche-entreprises.api.gouv.fr', status: 200, purpose: 'Test de connexion' });

    ctx.net = fakeNet(() => new Error('Adresse refusée : réseau privé ou local.'));
    await expect(agentFetch(ctx, { url: 'http://192.168.1.1/' }, 'essai')).rejects.toThrow(/réseau privé/);
    expect((await listHttpLog(ctx.db))[0]).toMatchObject({ host: '192.168.1.1', error: 'Adresse refusée : réseau privé ou local.' });

    const ov = await agentOverview(ctx.db, '2000-01-01');
    expect(ov.httpToday).toBe(2);
    expect(ov.httpErrorsToday).toBe(1);
    expect(await purgeHttpLog(ctx.db, 30, new Date(Date.now() + 40 * 86400000))).toBe(2);
  });

  it('sans accès réseau (mode navigateur), message clair', async () => {
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: true });
    await expect(testConnection(ctx)).rejects.toThrow(/application de bureau/);
  });

  it('opposition RGPD : normalisation, annulation des messages, CRM signalé sans modification', async () => {
    const { db } = await newCtx();
    expect(normalizeOptout('email', ' Contact@Garage.FR ')).toBe('contact@garage.fr');
    expect(normalizeOptout('domaine', 'https://www.garage-durand.fr/contact')).toBe('garage-durand.fr');
    expect(normalizeOptout('siren', '552 100 554 00012')).toBe('552100554');
    expect(() => normalizeOptout('siren', '12')).toThrow(/SIREN/);
    expect(() => normalizeOptout('email', 'pas-un-email')).toThrow(/email/);

    const crmId = await createCompany(db, { name: 'Garage Durand', website: 'https://www.garage-durand.fr', kind: 'prospect' });
    const crmBefore = await getCompany(db, crmId);
    const c1 = await addCandidate(db, { name: 'Garage Durand', website: 'http://garage-durand.fr', source: 'sirene', siren: '111111118' });
    const c2 = await addCandidate(db, { name: 'Autre', email: 'patron@garage-durand.fr', source: 'sirene', siren: '222222226' });
    const c3 = await addCandidate(db, { name: 'Sans lien', website: 'https://boulangerie.fr', source: 'sirene', siren: '333333334' });
    await db.run("INSERT INTO outreach_drafts (candidate_id, channel, body, recipient) VALUES (?, 'email', 'Bonjour', 'patron@garage-durand.fr')", [c2]);
    await db.run("INSERT INTO outreach_drafts (candidate_id, channel, body, status) VALUES (?, 'linkedin', 'Bonjour', 'envoye')", [c1]);

    const r = await addOptout(db, 'domaine', 'garage-durand.fr', 'Demande par téléphone');
    expect(r.candidatesFlagged).toBe(2);
    expect(r.draftsCancelled).toBe(1); // le message déjà envoyé reste dans l'historique
    expect(r.crmMatches).toEqual([{ id: crmId, name: 'Garage Durand' }]);
    expect(await getCompany(db, crmId)).toEqual(crmBefore);
    const statuses = await db.all<{ id: number; status: string }>('SELECT id, status FROM prospect_candidates ORDER BY id');
    expect(statuses).toEqual([{ id: c1, status: 'oppose' }, { id: c2, status: 'oppose' }, { id: c3, status: 'nouveau' }]);
    await expect(addOptout(db, 'domaine', 'www.garage-durand.fr')).rejects.toThrow(/déjà/);

    expect(await findOptout(db, { website: 'https://garage-durand.fr/' })).not.toBeNull();
    expect(await findOptout(db, { email: 'x@garage-durand.fr' })).not.toBeNull();
    expect(await findOptout(db, { website: 'https://boulangerie.fr' })).toBeNull();

    const k = await createCompany(db, { name: 'Fleuriste Rose', kind: 'prospect' });
    await createContact(db, { company_id: k, first_name: 'Rose', last_name: 'Lebrun', email: 'rose@fleuriste.fr' });
    const r2 = await addOptout(db, 'email', 'rose@fleuriste.fr');
    expect(r2.crmMatches).toEqual([{ id: k, name: 'Fleuriste Rose' }]);
    expect(await listOptouts(db)).toHaveLength(2);
    await removeOptout(db, r2.id);
    expect(await listOptouts(db)).toHaveLength(1);
    const journal = await db.all<{ action: string }>("SELECT action FROM audit_log WHERE entity_type = 'prospection' ORDER BY id");
    expect(journal.map((j) => j.action)).toEqual(['opposition', 'opposition', 'opposition_retiree']);
  });

  it('conservation : seuls les prospects non convertis et expirés sont proposés, puis purgés sur demande', async () => {
    const { db } = await newCtx();
    expect(purgeDateFrom('2023-01-31T10:00:00Z', 36)).toBe('2026-01-31');
    const crm = await createCompany(db, clientInput);
    const old = await addCandidate(db, { name: 'Ancien', source: 'sirene', purge_after: '2026-01-31' });
    const converted = await addCandidate(db, { name: 'Converti', source: 'sirene', purge_after: '2026-01-31', status: 'ajoute_crm', company_id: crm });
    await addCandidate(db, { name: 'Récent', source: 'sirene', purge_after: '2029-01-01' });
    const auditId = (await db.run("INSERT INTO site_audits (candidate_id, url) VALUES (?, 'https://ancien.fr')", [old])).lastInsertId;
    await db.run("INSERT INTO audit_findings (audit_id, code, category, severity, message) VALUES (?, 'no_https', 'securite', 'important', 'Pas de HTTPS')", [auditId]);
    const expired = await listExpiredCandidates(db, '2026-12-01');
    expect(expired.map((e) => e.name)).toEqual(['Ancien']);
    // Même si on le demande, un prospect ajouté au CRM n'est jamais purgé.
    expect(await purgeExpiredCandidates(db, [old, converted], '2026-12-01')).toBe(1);
    expect((await db.all('SELECT name FROM prospect_candidates ORDER BY id')).map((r: any) => r.name)).toEqual(['Converti', 'Récent']);
    expect(await db.all('SELECT * FROM site_audits')).toHaveLength(0);
    expect(await db.all('SELECT * FROM audit_findings')).toHaveLength(0);
    expect(await getCompany(db, crm)).toBeTruthy();
  });
});
