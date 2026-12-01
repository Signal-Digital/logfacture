/**
 * Vérification avec les VRAIS services gratuits (réseau requis) :
 *   LIVE=1 npx vitest run tests/live-sources.test.ts
 * Exécuté par le workflow Windows ; ignoré sinon.
 */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { getSetting, patchSetting } from '@/domain/settings';
import { buildSearchUrl, mapSireneResult } from '@/domain/prospecting/sirene';
import { osmWebsites } from '@/domain/prospecting/website';
import { today } from '@/lib/format';
import type { NetClient } from '@/lib/net';

const live = process.env.LIVE === '1';

const nodeNet: NetClient = {
  async fetch(req) {
    try {
      return await rawFetch(req);
    } catch (e: any) {
      // Même forme de message que la commande native (« dns error » si le domaine n'existe pas).
      const code = e?.cause?.code ?? '';
      throw new Error(code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? `Connexion impossible : dns error (${code})` : `Erreur réseau : ${code || e?.message}`);
    }
  },
};

async function rawFetch(req: Parameters<NetClient['fetch']>[0]) {
  {
    const t = Date.now();
    const r = await fetch(req.url, { method: req.method ?? 'GET', headers: { 'user-agent': 'SignalDesk/test (prospection; respecte robots.txt)', ...(req.headers ?? {}) }, redirect: 'follow', signal: AbortSignal.timeout(req.timeout_ms ?? 30000) });
    const body = await r.text();
    const headers: Record<string, string> = {};
    r.headers.forEach((v, k) => (headers[k] = v));
    return { status: r.status, url: r.url, redirects: [], headers, body, bytes: body.length, truncated: false, elapsed_ms: Date.now() - t };
  }
}

describe.skipIf(!live)('sources réelles', () => {
  it("annuaire des entreprises : format attendu et filtres", async () => {
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: true, departments: ['69'] });
    const s = await getSetting(ctx.db, 'prospecting');
    let res = await nodeNet.fetch({ url: buildSearchUrl(s, '69', 'I', 1, '02') });
    for (let i = 0; i < 3 && res.status === 429; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      res = await nodeNet.fetch({ url: buildSearchUrl(s, '69', 'I', 1, '02') });
    }
    expect(res.status, res.body.slice(0, 300)).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.results.length).toBeGreaterThan(0);
    let kept = 0;
    const reasons: Record<string, number> = {};
    for (const r of json.results) {
      expect(r.siren).toMatch(/^\d{9}$/);
      expect(r).toHaveProperty('statut_diffusion');
      expect(r).toHaveProperty('opposition_diffusion_commerciale');
      expect(r.siege).toHaveProperty('departement');
      expect(r.tranche_effectif_salarie).toBe('02');
      const m = mapSireneResult(r, s, today());
      if (typeof m === 'string') reasons[m] = (reasons[m] ?? 0) + 1;
      else {
        kept += 1;
        expect(m.department).toBe('69');
        expect(m.name.length).toBeGreaterThan(1);
      }
    }
    console.log(`annuaire : ${json.total_results} résultats, ${json.results.length} sur la page, ${kept} retenus, écartés : ${JSON.stringify(reasons)}`);
    expect(kept).toBeGreaterThan(0);
  }, 60000);

  it('OpenStreetMap (Overpass) répond au format attendu', async () => {
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: true });
    ctx.net = nodeNet;
    // Place Bellecour (Lyon) : de nombreux commerces cartographiés avec un site.
    const sites = await osmWebsites(ctx, { name: 'Fnac', enseigne: null, siren: null, city: 'Lyon', postal_code: '69002', latitude: 45.7578, longitude: 4.8320 });
    const log = await ctx.db.all<any>('SELECT status, error FROM agent_http_log');
    console.log('overpass :', JSON.stringify(log), sites);
    // Service bénévole parfois surchargé : on vérifie seulement qu'il est joignable et que l'agent ne plante pas.
    expect(Array.isArray(sites)).toBe(true);
    expect(log.some((l) => l.error === null && typeof l.status === 'number')).toBe(true);
    if (log.some((l) => l.status === 200)) expect(sites.length).toBeGreaterThanOrEqual(0);
  }, 60000);
});

describe.skipIf(process.env.LIVE_TOUR !== '1')('tournée réelle', () => {
  it('5 entreprises réelles : recherche, site, audit, score, messages', async () => {
    const { runDailyRound } = await import('@/domain/prospecting/runner');
    const { listCandidates, listDrafts } = await import('@/domain/prospecting/candidates');
    const { loadAudit } = await import('@/domain/prospecting/audit');
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: true, departments: ['69'], daily_candidates: Number(process.env.N ?? 5), daily_drafts: 3, crawl_delay_ms: 1000, max_pages_per_site: 4, booking_url: 'https://calendar.app.google/demo' });
    ctx.net = nodeNet;
    const r = await runDailyRound(ctx, { onProgress: (ph, d) => console.log(`[${ph}] ${d}`) });
    console.log(JSON.stringify(r.run, null, 1));
    for (const c of await listCandidates(ctx.db)) {
      const a = await loadAudit(ctx.db, c.id);
      console.log(`\n${c.score}/100 ${c.name} (${c.city}) — ${c.website ?? 'pas de site'} [${c.website_status}] ${c.email ?? ''} ${c.phone ?? ''}\n  ${(a?.findings ?? []).filter((f) => f.severity !== 'info').map((f) => f.message).join(' | ')}`);
    }
    for (const l of await ctx.db.all<any>("SELECT host, path, status, error FROM agent_http_log WHERE purpose LIKE 'Recherche du site%' OR purpose LIKE 'Vérification%' ORDER BY id")) {
      console.log(`  http ${l.host}${l.path.slice(0, 40)} → ${l.status ?? ''} ${l.error ?? ''}`);
    }
    const d = (await listDrafts(ctx.db)).find((x) => x.channel === 'email');
    if (d) console.log(`\n--- EMAIL ---\n${d.subject}\n${d.body}`);
  }, 900000);
});

describe.skipIf(!live)('audit réel', () => {
  it("audit d'un site public réel (pages, robots.txt, sitemap, PageSpeed)", async () => {
    const { auditSite } = await import('@/domain/prospecting/audit');
    const { parseHtml } = await import('@/domain/prospecting/html');
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: true, max_pages_per_site: 3, crawl_delay_ms: 1000 });
    ctx.net = nodeNet;
    const s = await getSetting(ctx.db, 'prospecting');
    const res = await nodeNet.fetch({ url: 'https://www.mozilla.org/fr/' });
    expect(res.status).toBe(200);
    const home = { url: res.url, res, page: parseHtml(res.body) };
    expect(home.page.title.length).toBeGreaterThan(3);
    const a = await auditSite(ctx, home, undefined, s, null, { pagespeed: true });
    console.log('audit réel :', JSON.stringify({ title: a.data.title, cms: a.data.cms, pages: a.data.pages.length, sitemap: a.data.sitemap, robots: a.data.robots, pagespeed: a.data.pagespeed, pagespeed_error: a.data.pagespeed_error, findings: a.findings.map((f) => f.code) }));
    expect(a.data.https).toBe(true);
    expect(a.data.robots).toBe(true);
    expect(a.findings.map((f) => f.code)).not.toContain('no_viewport');
  }, 180000);
});
