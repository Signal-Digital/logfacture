/**
 * Lot 2 — clé PageSpeed dans le trousseau du système (AC-NR-11, AC-NR-12).
 * Trousseau et réseau SIMULÉS : aucune clé réelle, aucune requête.
 */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { fakeServices } from './fakeServices';
import { getSetting, patchSetting } from '@/domain/settings';
import { pageSpeed } from '@/domain/prospecting/audit';
import { deletePageSpeedKey, migratePageSpeedKey, pageSpeedKeyStatus, savePageSpeedKey } from '@/domain/v2/prospection';
import type { NetRequest, NetResponse } from '@/lib/net';

const KEY = 'AIzaFICTIVE-cle-de-test_123';
const PSI_BODY = JSON.stringify({ lighthouseResult: { categories: { performance: { score: 0.42 }, seo: { score: 0.9 }, accessibility: { score: 0.8 } }, audits: {} } });
const resp = (req: NetRequest): NetResponse => ({ status: 200, url: req.url, redirects: [], headers: {}, body: PSI_BODY, bytes: PSI_BODY.length, truncated: false, elapsed_ms: 5 });

async function setup(opts: { verify?: 'ok' | 'ko' | 'absent' } = {}) {
  const ctx = await newCtx();
  const svc = fakeServices();
  const netCalls: string[] = [];
  const nativeCalls: string[] = [];
  ctx.net = { async fetch(req) { netCalls.push(req.url); return resp(req); } };
  const services: any = { ...svc, async pageSpeedFetch(req: NetRequest) { nativeCalls.push(req.url); return resp(req); } };
  if (opts.verify === 'ko') services.secretVerify = async () => false;
  if (opts.verify === 'absent') delete services.secretVerify;
  ctx.services = services;
  await patchSetting(ctx.db, 'prospecting', { enabled: true });
  return { ctx, svc, netCalls, nativeCalls };
}

describe('migration de la clé PageSpeed vers le trousseau', () => {
  it('copie, vérifie la relecture, puis efface la copie en clair (réglages et journal réseau)', async () => {
    const { ctx, svc, netCalls, nativeCalls } = await setup();
    await patchSetting(ctx.db, 'prospecting', { pagespeed_api_key: KEY });
    // Avant migration : la clé passe en clair dans l'adresse et apparaît dans le journal réseau.
    await pageSpeed(ctx, 'https://exemple.invalid/', KEY);
    expect(netCalls[0]).toContain(KEY);
    expect(await pageSpeedKeyStatus(ctx)).toEqual({ state: 'en_clair', keychain: true });

    expect(await migratePageSpeedKey(ctx)).toBe('migree');
    expect(svc.secrets.get('pagespeed_api_key')).toBe(KEY);
    expect((await getSetting(ctx.db, 'prospecting')).pagespeed_api_key).toBe('');
    expect(await pageSpeedKeyStatus(ctx)).toEqual({ state: 'trousseau' });
    // Aucune trace de la clé en base (réglages, journal réseau, journal d'audit).
    const dump = JSON.stringify([
      await ctx.db.all('SELECT * FROM settings'),
      await ctx.db.all('SELECT * FROM agent_http_log'),
      await ctx.db.all('SELECT * FROM audit_log'),
    ]);
    expect(dump).not.toContain(KEY);

    // Toujours fonctionnelle : la mesure passe par le natif, sans clé dans l'adresse côté interface.
    const s = await getSetting(ctx.db, 'prospecting');
    const r = await pageSpeed(ctx, 'https://exemple.invalid/', s.pagespeed_api_key.trim());
    expect(r.data?.performance).toBe(42);
    expect(nativeCalls).toHaveLength(1);
    expect(nativeCalls[0]).not.toContain('key=');
    expect(netCalls).toHaveLength(1);
    expect(await migratePageSpeedKey(ctx)).toBe('rien_a_migrer');
  });

  it('relecture du trousseau en échec : la copie en clair est conservée (la mesure reste possible)', async () => {
    const { ctx } = await setup({ verify: 'ko' });
    await patchSetting(ctx.db, 'prospecting', { pagespeed_api_key: KEY });
    expect(await migratePageSpeedKey(ctx)).toBe('verification_echouee');
    expect((await getSetting(ctx.db, 'prospecting')).pagespeed_api_key).toBe(KEY);
  });

  it('sans trousseau (démonstration navigateur) : rien n’est effacé', async () => {
    const { ctx } = await setup({ verify: 'absent' });
    await patchSetting(ctx.db, 'prospecting', { pagespeed_api_key: KEY });
    expect(await migratePageSpeedKey(ctx)).toBe('trousseau_indisponible');
    expect((await getSetting(ctx.db, 'prospecting')).pagespeed_api_key).toBe(KEY);
  });

  it('nouvelle clé : enregistrée dans le trousseau, jamais en clair ; suppression complète', async () => {
    const { ctx, svc } = await setup();
    expect(await savePageSpeedKey(ctx, ` ${KEY} `)).toBe('trousseau');
    expect((await getSetting(ctx.db, 'prospecting')).pagespeed_api_key).toBe('');
    expect(svc.secrets.get('pagespeed_api_key')).toBe(KEY);
    await expect(savePageSpeedKey(ctx, 'deux mots')).rejects.toThrow();
    await deletePageSpeedKey(ctx);
    expect(svc.secrets.has('pagespeed_api_key')).toBe(false);
    expect(await pageSpeedKeyStatus(ctx)).toEqual({ state: 'absente', keychain: true });
  });
});
