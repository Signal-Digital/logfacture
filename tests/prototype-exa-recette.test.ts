/**
 * PROTOTYPE EXA — seconde recette (décision définitive).
 *
 * Exécuté UNIQUEMENT à la demande, sur le Mac de l'utilisateur :
 *   EXA_RECETTE=1 PROD_DB=… npx vitest run tests/prototype-exa-recette.test.ts
 *
 * - 8 métiers × 5 départements, entreprises tirées au hasard dans l'annuaire officiel.
 * - Base de travail en mémoire ; la base de production n'est lue qu'en LECTURE (copie).
 * - Aucun email envoyé, aucun message préparé, Claude non appelé.
 * - Clés Exa et PageSpeed lues dans le trousseau (Signal Desk Dev), jamais écrites ni journalisées.
 * - Budget Exa plafonné (EXA_CAP, 0,50 $ par défaut), vérifié avant chaque appel.
 * - Annuaires et plateformes : présence notée, contenu jamais lu ni exploité.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promises as dns } from 'node:dns';
import { newCtx } from './helpers';
import { getSetting, patchSetting } from '@/domain/settings';
import { addCandidate, buildSearchUrl, displayName, mapSireneResult, type CandidateDraft } from '@/domain/prospecting/sirene';
import { agentFetch, SIRENE_API } from '@/domain/prospecting/net';
import { analyseCandidate, getCandidate } from '@/domain/prospecting/candidates';
import { createCampaign } from '@/domain/prospecting/campaigns';
import { auditSite, type Finding } from '@/domain/prospecting/audit';
import { findOptout } from '@/domain/prospecting/compliance';
import { getPage, legalLink, resetOsmBreaker, type FetchedPage } from '@/domain/prospecting/website';
import { today } from '@/lib/format';
import { createNodeNet } from '../prototype/exa/nodeNet';
import { BudgetExceeded, EXA_BASE, ExaClient } from '../prototype/exa/exa';
import { collectContacts, type ContactResult } from '../prototype/exa/contacts';
import { qualify, type Qualification, type SiteFinding } from '../prototype/exa/qualify';
import { searchSiteCandidates } from '../prototype/exa/methods';
import { assessOwnership, platformHostsFrom, sharedValues, type Ownership } from '../prototype/exa/official';
import { hostOf } from '../prototype/exa/directories';

const run = process.env.EXA_RECETTE === '1';

/** Codes d'activité exacts (NAF) par métier. */
export const TRADES = [
  { key: 'couvreur', label: 'Couvreurs', codes: ['43.91B'], metier: 'couvreur' },
  { key: 'charpentier', label: 'Charpentiers', codes: ['43.91A'], metier: 'charpentier' },
  { key: 'menuisier', label: 'Menuisiers', codes: ['43.32A', '43.32B'], metier: 'menuisier' },
  { key: 'plombier', label: 'Plombiers', codes: ['43.22A'], metier: 'plombier' },
  { key: 'chauffagiste', label: 'Chauffagistes', codes: ['43.22B'], metier: 'chauffagiste' },
  { key: 'electricien', label: 'Électriciens', codes: ['43.21A'], metier: 'électricien' },
  { key: 'macon', label: 'Maçons', codes: ['43.99C'], metier: 'maçon' },
  { key: 'paysagiste', label: 'Paysagistes', codes: ['81.30Z'], metier: 'paysagiste' },
] as const;
export const DEPTS = [
  { code: '21', label: "Côte-d'Or" },
  { code: '71', label: 'Saône-et-Loire' },
  { code: '39', label: 'Jura' },
  { code: '25', label: 'Doubs' },
  { code: '70', label: 'Haute-Saône' },
] as const;

async function pool<T>(items: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  }));
}

function readProd(path: string | undefined) {
  const empty = { optout: [] as { kind: string; value: string; reason: string | null }[], crmSirens: new Set<string>(), recent: new Set<string>(), loaded: false };
  if (!path) return empty;
  const { DatabaseSync } = (globalThis as any).process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const optout = db.prepare('SELECT kind, value, reason FROM prospecting_optout').all();
    const crmSirens = new Set<string>(db.prepare("SELECT siren FROM companies WHERE siren IS NOT NULL AND siren <> ''").all().map((r: any) => String(r.siren).replace(/\s/g, '').slice(0, 9)));
    const recent = new Set<string>();
    for (const r of db.prepare("SELECT lower(recipient) AS e FROM outreach_drafts WHERE status = 'envoye' AND recipient IS NOT NULL AND sent_at >= date('now', '-90 day')").all() as any[]) {
      recent.add(r.e);
      recent.add(`@${String(r.e).split('@')[1]}`);
    }
    return { optout, crmSirens, recent, loaded: true };
  } finally {
    db.close();
  }
}

function keychain(account: string): string {
  try {
    return execFileSync('security', ['find-generic-password', '-s', 'fr.signaldigital.signaldesk.dev', '-a', account, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

interface Row {
  trade: string;
  dept: string;
  siren: string;
  name: string;
  enseigne: string | null;
  city: string | null;
  postal_code: string | null;
  naf: string | null;
  legalForm: string;
  candidateId: number;
  oldSite: { state: string | null; url: string | null };
  /** Verdict de propriété sur le site trouvé par l'ancien moteur (faux domaines). */
  oldOwnership: Ownership | null;
  exa: { searched: boolean; skipped: string | null; urls: string[]; directories: string[] };
  site: SiteFinding;
  siteSource: 'ancien moteur' | 'Exa' | null;
  candidatesTried: { url: string; ownership: Ownership | 'inaccessible'; reason: string }[];
  audit: { findings: Finding[]; gaps: string[]; psi: number | null } | null;
  contacts: ContactResult | null;
  droppedShared: string[];
  q?: Qualification;
  check?: { registre: string; source: string; value: string; retrouvee: boolean };
}

describe.skipIf(!run)('prototype Exa : seconde recette (8 métiers × 5 départements)', () => {
  it('mesure le flux de prospects qualifiés, création et refonte séparées', async () => {
    const started = Date.now();
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const outDir = process.env.RECETTE_OUT || join(homedir(), 'SignalDesk-migration', 'recette-exa', `seconde-${stamp}`);
    mkdirSync(outDir, { recursive: true });
    const log = (m: string) => console.log(`[${new Date().toLocaleTimeString('fr-FR')}] ${m}`);
    const cap = Number(process.env.EXA_CAP || 0.5);
    const perStratum = Math.max(1, Number(process.env.PER_STRATUM || 3));
    const dry = process.env.EXA_DRY_RUN === '1';
    const dryFetch = async () => ({ status: 200, text: async () => JSON.stringify({ results: [], costDollars: { total: 0.004 } }) });
    const exaKey = dry ? 'cle-factice-essai-a-blanc' : keychain('exa_api_key');
    const exa = dry ? new ExaClient(exaKey, cap, dryFetch) : new ExaClient(exaKey, cap, undefined, process.env.EXA_BASE || EXA_BASE);
    const psiKey = dry ? '' : keychain('pagespeed_api_key');
    await exa.search("couvreur Côte-d'Or", { purpose: 'Contrôle de la clé', numResults: 1 });
    if (psiKey) {
      // Contrôle immédiat de la clé PageSpeed (sans jamais l'afficher).
      const r = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent('https://example.com/')}&strategy=mobile&category=performance&key=${encodeURIComponent(psiKey)}`, { signal: AbortSignal.timeout(90000) }).catch(() => null);
      if (!r || r.status !== 200) {
        let why = r ? `code ${r.status}` : 'réseau';
        try { why += ` : ${String((await r!.json()).error?.message ?? '').replace(psiKey, '***').slice(0, 160)}`; } catch { /* corps illisible */ }
        throw new Error(`Clé PageSpeed refusée par Google (${why}). Vérifiez que l'API « PageSpeed Insights API » est activée pour la clé.`);
      }
    }
    log(`Clé Exa acceptée. PageSpeed : ${psiKey ? 'clé acceptée par Google' : 'PAS DE CLÉ (performance mobile inconnue)'}.`);

    const ctx = await newCtx();
    const net = createNodeNet();
    ctx.net = net;
    await patchSetting(ctx.db, 'prospecting', { enabled: true, departments: DEPTS.map((d) => d.code), pagespeed_enabled: false });
    const s = await getSetting(ctx.db, 'prospecting');
    const prod = readProd(process.env.PROD_DB);
    for (const o of prod.optout) await ctx.db.run('INSERT OR IGNORE INTO prospecting_optout (kind, value, reason) VALUES (?, ?, ?)', [o.kind, o.value, o.reason]);
    const previous = new Set<string>();
    const prevPath = process.env.PREVIOUS_RESULTS;
    if (prevPath && existsSync(prevPath)) for (const r of JSON.parse(readFileSync(prevPath, 'utf8')).rows ?? []) previous.add(String(r.siren));
    log(`Base de production (lecture seule) : ${prod.loaded ? `${prod.optout.length} opposition(s), ${prod.crmSirens.size} entreprise(s) du CRM, ${prod.recent.size / 2} contact(s) récent(s)` : 'NON FOURNIE'}. Entreprises de la première recette exclues : ${previous.size}.`);

    // ---------- 1. Échantillon aléatoire par métier et département ----------
    const day = today();
    const universe: Record<string, { total: number; seen: number; kept: number }> = {};
    const skipped: Record<string, number> = {};
    const picks: { trade: (typeof TRADES)[number]; dept: string; d: CandidateDraft }[] = [];
    const seen = new Set<string>();
    const registry = async (url: string) => {
      for (let a = 0; a < 4; a++) {
        const res = await agentFetch(ctx, { url, headers: { accept: 'application/json' }, min_interval_ms: 400, timeout_ms: 20000 }, 'Échantillon (annuaire)');
        if (res.status === 200) return JSON.parse(res.body);
        await new Promise((r) => setTimeout(r, 2500));
      }
      return null;
    };
    for (const trade of TRADES) {
      for (const dept of DEPTS) {
        const key = `${trade.key}|${dept.code}`;
        const spec = { section: trade.codes[0].startsWith('81') ? 'N' : 'F', codes: [...trade.codes] };
        const zone = { label: dept.label, departement: dept.code };
        const first = await registry(buildSearchUrl(s, zone, spec, 1));
        if (!first) continue;
        universe[key] = { total: Number(first.total_results ?? 0), seen: 0, kept: 0 };
        const maxPage = Math.max(1, Math.min(Number(first.total_pages ?? 1), 20));
        let n = 0;
        for (let attempt = 0; attempt < 3 && n < perStratum; attempt++) {
          const page = 1 + Math.floor(Math.random() * maxPage);
          const j = page === 1 ? first : await registry(buildSearchUrl(s, zone, spec, page));
          const list = [...(j?.results ?? [])].sort(() => Math.random() - 0.5);
          for (const r of list) {
            universe[key].seen += 1;
            const m = mapSireneResult(r, s, day, { ignoreMinAge: true });
            if (typeof m === 'string') { skipped[m] = (skipped[m] ?? 0) + 1; continue; }
            universe[key].kept += 1;
            if (n >= perStratum || seen.has(m.siren)) continue;
            if (prod.crmSirens.has(m.siren)) { skipped.deja_crm = (skipped.deja_crm ?? 0) + 1; continue; }
            if (previous.has(m.siren)) { skipped.premiere_recette = (skipped.premiere_recette ?? 0) + 1; continue; }
            seen.add(m.siren);
            picks.push({ trade, dept: dept.code, d: m });
            n++;
          }
        }
      }
    }
    log(`Échantillon : ${picks.length} entreprises distinctes (écartées : ${JSON.stringify(skipped)})`);
    expect(new Set(picks.map((p) => p.d.siren)).size).toBe(picks.length);

    // ---------- 2. Ancien moteur : recherche de site gratuite (OpenStreetMap + domaines probables) ----------
    // Une campagne par métier (plafond applicatif : 50 nouveaux contacts par campagne et par jour).
    const campaignIds: Record<string, number> = {};
    for (const t of TRADES) campaignIds[t.key] = await createCampaign(ctx.db, { name: `Recette ${t.label}`, family: 'direct', segments: ['renovation'], zone: { mode: 'departements', departments: DEPTS.map((d) => d.code) }, daily_new_cap: 50, offer_key: 'refonte' });
    const rows: Row[] = [];
    const blockedAtEntry: Record<string, number> = {};
    for (const { trade, dept, d } of picks) {
      const id = await addCandidate(ctx, d, `Recette ${trade.label}`, s, null, { id: campaignIds[trade.key], family: 'direct', segment: 'renovation' });
      if (typeof id === 'string') { blockedAtEntry[id] = (blockedAtEntry[id] ?? 0) + 1; continue; }
      rows.push({ trade: trade.key, dept, siren: d.siren, name: d.name, enseigne: d.enseigne, city: d.city, postal_code: d.postal_code, naf: d.naf_code, legalForm: d.legal_form, candidateId: id, oldSite: { state: null, url: null }, oldOwnership: null, exa: { searched: false, skipped: null, urls: [], directories: [] }, site: { kind: 'inconnu', reason: 'non analysé' }, siteSource: null, candidatesTried: [], audit: null, contacts: null, droppedShared: [] });
    }
    resetOsmBreaker();
    const t0 = Date.now();
    await pool(rows, 4, async (r, i) => {
      try { await analyseCandidate(ctx, r.candidateId, { pagespeed: false }); } catch (e) { log(`Ancien moteur, erreur : ${e instanceof Error ? e.message.slice(0, 120) : e}`); }
      const c = (await getCandidate(ctx.db, r.candidateId))!;
      r.oldSite = { state: (c as any).site_state ?? null, url: c.website };
      if ((i + 1) % 20 === 0) log(`Ancien moteur : ${i + 1}/${rows.length}`);
    });
    const osmUp = !!(await ctx.db.get("SELECT 1 FROM agent_http_log WHERE host LIKE 'overpass%' AND status = 200"));
    log(`Ancien moteur terminé en ${Math.round((Date.now() - t0) / 1000)} s (OpenStreetMap ${osmUp ? 'disponible' : 'indisponible'})`);

    const fetchSite = async (url: string): Promise<{ home: FetchedPage; legal?: FetchedPage } | null> => {
      const home = await getPage(ctx, url, 'Vérification du site');
      if ('error' in home || home.res.status >= 400) return null;
      const l = legalLink(home);
      let legal: FetchedPage | undefined;
      if (l) { const lp = await getPage(ctx, l, 'Mentions légales'); if (!('error' in lp) && lp.res.status < 400) legal = lp; }
      return { home, legal };
    };
    const pages = new Map<number, { home: FetchedPage; legal?: FetchedPage }>();

    // ---------- 3. Contrôle de propriété des sites de l'ancien moteur (faux domaines) ----------
    await pool(rows.filter((r) => r.oldSite.url && ['confirme', 'probable'].includes(r.oldSite.state ?? '')), 4, async (r) => {
      const p = await fetchSite(r.oldSite.url!);
      if (!p) { r.candidatesTried.push({ url: r.oldSite.url!, ownership: 'inaccessible', reason: 'site inaccessible' }); return; }
      const v = assessOwnership(r, p.home, p.legal, new Set());
      r.oldOwnership = v.ownership;
      r.candidatesTried.push({ url: p.home.res.url, ownership: v.ownership, reason: `ancien moteur — ${v.reason}` });
      if (v.ownership === 'officiel_confirme' || v.ownership === 'officiel_probable') {
        r.site = { kind: 'officiel', ownership: v.ownership, url: p.home.res.url };
        r.siteSource = 'ancien moteur';
        pages.set(r.candidateId, p);
      }
    });

    // ---------- 4. Exa : recherche du site (requête : nom ou enseigne, métier, commune) ----------
    let budgetStop = false;
    const tradeOf = (k: string) => TRADES.find((t) => t.key === k)!;
    await pool(rows.filter((r) => r.site.kind !== 'officiel'), 4, async (r) => {
      if (budgetStop) { r.exa.skipped = 'budget Exa atteint'; return; }
      if (r.legalForm === 'Entrepreneur individuel' && !(r.enseigne && r.enseigne.length >= 3)) { r.exa.skipped = 'entrepreneur individuel sans enseigne (nom de personne non envoyé)'; return; }
      try {
        const res = await searchSiteCandidates(exa, { name: r.name, enseigne: r.enseigne, city: r.city, postal_code: r.postal_code, siren: r.siren }, tradeOf(r.trade).metier);
        if (res) { r.exa = { searched: true, skipped: null, urls: res.urls, directories: res.directories }; }
        else r.exa.skipped = 'moteur de recherche indisponible';
      } catch (e) {
        if (e instanceof BudgetExceeded) { budgetStop = true; r.exa.skipped = 'budget Exa atteint'; log(e.message); } else throw e;
      }
    });
    log(`Recherches Exa : ${exa.calls.length - 1} — ${exa.spent.toFixed(3)} $`);
    const platformHosts = platformHostsFrom(rows.filter((r) => r.exa.searched).map((r) => ({ urls: r.exa.urls })));

    // ---------- 5. Vérification de propriété des sites proposés par Exa ----------
    await pool(rows.filter((r) => r.site.kind !== 'officiel' && r.exa.searched), 4, async (r) => {
      const hosts: string[] = [];
      for (const u of r.exa.urls) {
        const h = hostOf(u);
        if (hosts.includes(h)) continue;
        hosts.push(h);
        if (hosts.length > 4) break;
        if (platformHosts.has(h)) { r.candidatesTried.push({ url: u, ownership: 'plateforme', reason: 'domaine proposé pour plusieurs entreprises' }); continue; }
        const p = await fetchSite(new URL(u).origin + '/');
        if (!p) { r.candidatesTried.push({ url: u, ownership: 'inaccessible', reason: 'site inaccessible' }); continue; }
        const v = assessOwnership(r, p.home, p.legal, platformHosts);
        r.candidatesTried.push({ url: p.home.res.url, ownership: v.ownership, reason: v.reason });
        if (v.ownership === 'officiel_confirme' || v.ownership === 'officiel_probable') {
          r.site = { kind: 'officiel', ownership: v.ownership, url: p.home.res.url };
          r.siteSource = 'Exa';
          pages.set(r.candidateId, p);
          break;
        }
      }
    });

    // Issue de la recherche de site : officiel / aucun / inconnu
    for (const r of rows) {
      if (r.site.kind === 'officiel') continue;
      const searchedWith = ['annuaire officiel', 'domaines probables', ...(osmUp ? ['OpenStreetMap'] : []), ...(r.exa.searched ? ['moteur de recherche Exa'] : [])];
      const uncertain = r.candidatesTried.find((c) => c.ownership === 'incertain' || c.ownership === 'inaccessible');
      if (r.exa.skipped) r.site = { kind: 'inconnu', reason: `recherche incomplète : ${r.exa.skipped}` };
      else if (r.oldSite.state === 'protege') r.site = { kind: 'inconnu', reason: 'site protégé contre les robots' };
      else if (uncertain) r.site = { kind: 'inconnu', reason: `site possible non rattaché (${uncertain.reason})` };
      else r.site = { kind: 'aucun', searchedWith, platforms: [...new Set([...r.exa.directories, ...r.candidatesTried.filter((c) => c.ownership === 'plateforme').map((c) => hostOf(c.url))])] };
    }

    // ---------- 6. Audit des sites officiels (PageSpeed si clé) et coordonnées publiées par l'artisan ----------
    if (psiKey) {
      ctx.services = {
        secretHas: async (n: string) => n === 'pagespeed_api_key',
        pageSpeedFetch: (req: any) => net.fetch({ ...req, url: `${req.url}&key=${encodeURIComponent(psiKey)}` }),
      } as any;
    }
    const sPsi = { ...s, pagespeed_enabled: !!psiKey, pagespeed_api_key: '' };
    const mx = async (d: string) => { try { return (await dns.resolveMx(d)).length > 0; } catch (e: any) { return e?.code === 'ENOTFOUND' || e?.code === 'ENODATA' ? false : null; } };
    let psiOk = 0;
    let psiErr = 0;
    const official = rows.filter((r) => r.site.kind === 'officiel');
    await pool(official, 4, async (r, i) => {
      const p = pages.get(r.candidateId)!;
      const a = await auditSite(ctx, p.home, p.legal, sPsi, r.city, { pagespeed: !!psiKey });
      const at = new Date().toISOString();
      const findings = a.findings.map((x) => ({ ...x, url: x.url ?? p.home.res.url, observed_at: x.observed_at ?? at, confidence: x.confidence ?? 'confirme' }));
      const gaps: string[] = [];
      if (!psiKey) gaps.push('performance mobile non mesurée (pas de clé PageSpeed)');
      else if (a.data.pagespeed?.performance == null) { gaps.push(`performance mobile non mesurée (${a.data.pagespeed_error ?? 'erreur PageSpeed'})`); psiErr++; } else psiOk++;
      if (a.data.partial) gaps.push('analyse partielle du site');
      r.audit = { findings, gaps, psi: a.data.pagespeed?.performance ?? null };
      r.contacts = await collectContacts(ctx, p.home, p.legal, { mx });
      if ((i + 1) % 10 === 0) log(`Audit : ${i + 1}/${official.length}`);
    });
    // Coordonnées vues pour plusieurs entreprises : standard d'une plateforme ou d'une agence, pas celles de l'artisan.
    const shared = sharedValues(official.map((r) => [...(r.contacts?.phones ?? []).map((p) => p.value), ...(r.contacts?.emails ?? []).map((e) => e.value)]));
    for (const r of official) {
      if (!r.contacts) continue;
      r.droppedShared = [...r.contacts.phones.map((p) => p.value), ...r.contacts.emails.map((e) => e.value)].filter((v) => shared.has(v));
      r.contacts.phones = r.contacts.phones.filter((p) => !shared.has(p.value));
      r.contacts.emails = r.contacts.emails.filter((e) => !shared.has(e.value));
    }

    // ---------- 7. Qualification ----------
    for (const r of rows) {
      const emails = r.contacts?.emails ?? [];
      const url = r.site.kind === 'officiel' ? r.site.url : null;
      let optedOut = !!(await findOptout(ctx.db, { siren: r.siren, website: url }));
      for (const e of emails) if (await findOptout(ctx.db, { email: e.value })) optedOut = true;
      const recentContact = emails.some((e) => prod.recent.has(e.value) || prod.recent.has(`@${e.value.split('@')[1]}`));
      r.q = qualify({
        registryOk: true,
        segmentMatch: (tradeOf(r.trade).codes as readonly string[]).includes(r.naf ?? ''),
        site: r.site,
        findings: r.audit?.findings ?? [],
        auditGaps: r.audit?.gaps ?? [],
        emails,
        phones: r.contacts?.phones ?? [],
        optedOut,
        recentContact,
      });
    }

    // ---------- 8. Contre-vérification de TOUS les éligibles (annuaire + source de la coordonnée) ----------
    for (const r of rows.filter((x) => x.q!.eligible)) {
      const j = await registry(`${SIRENE_API}/search?q=${r.siren}&per_page=1`);
      const hit = (j?.results ?? []).find((y: any) => String(y.siren) === r.siren);
      const c = r.contacts!.emails[0] ?? r.contacts!.phones[0];
      const p = await getPage(ctx, c.source_url, 'Contre-vérification (source)');
      const ok = !('error' in p) && (c.value.includes('@') ? p.res.body.toLowerCase().includes(c.value) || p.page.emails.includes(c.value) : p.res.body.replace(/\D/g, '').includes(c.value.replace(/\D/g, '').slice(1)));
      r.check = { registre: hit ? (hit.etat_administratif === 'A' ? 'active' : 'fermée') : 'introuvable', source: c.source_url, value: c.value, retrouvee: ok };
    }

    // ---------- 9. Rapport ----------
    const n = rows.length;
    const pct = (k: number, d = n) => (d ? `${k} (${Math.round((k / d) * 100)} %)` : `${k}`);
    const usd = (v: number) => `${v.toFixed(3)} $`;
    const by = <K extends string>(list: Row[], f: (r: Row) => K) => list.reduce((a, r) => ((a[f(r)] = (a[f(r)] ?? 0) + 1), a), {} as Record<string, number>);
    const eligibles = rows.filter((r) => r.q!.eligible);
    const exaEligible = eligibles.filter((r) => r.siteSource === 'Exa');
    const refonte = rows.filter((r) => r.site.kind === 'officiel');
    const creation = rows.filter((r) => r.site.kind === 'aucun');
    const unknownSite = rows.filter((r) => r.site.kind === 'inconnu');
    const withContact = (l: Row[]) => l.filter((r) => (r.contacts?.emails.length ?? 0) + (r.contacts?.phones.length ?? 0) > 0).length;
    const withEmail = (l: Row[]) => l.filter((r) => (r.contacts?.emails.length ?? 0) > 0).length;
    const outcome = (l: Row[], o: string) => l.filter((r) => r.q!.outcome === o).length;
    const fakeOld = rows.filter((r) => r.oldOwnership && !['officiel_confirme', 'officiel_probable'].includes(r.oldOwnership)).length;
    const oldFound = rows.filter((r) => r.oldSite.url && ['confirme', 'probable'].includes(r.oldSite.state ?? '')).length;
    const checksOk = eligibles.filter((r) => r.check?.retrouvee && r.check.registre === 'active').length;
    const exaCost = exa.spent;
    const exaSearches = rows.filter((r) => r.exa.searched).length;

    // Extrapolation : univers diffusable estimé par strate × taux d'éligibilité mesuré par métier
    let stock = 0;
    let universeTotal = 0;
    const perTrade: string[] = [];
    for (const t of TRADES) {
      const tr = rows.filter((r) => r.trade === t.key);
      const rate = tr.length ? tr.filter((r) => r.q!.eligible).length / tr.length : 0;
      let u = 0;
      for (const d of DEPTS) { const x = universe[`${t.key}|${d.code}`]; if (x && x.seen) u += x.total * (x.kept / x.seen); }
      universeTotal += u;
      stock += u * rate;
      perTrade.push(`| ${t.label} | ${tr.length} | ${tr.filter((r) => r.site.kind === 'officiel').length} | ${outcome(tr, 'eligible')} | ${outcome(tr, 'a_verifier')} | ${Math.round(u)} | ${Math.round(u * rate)} |`);
    }
    const perDept = DEPTS.map((d) => { const dr = rows.filter((r) => r.dept === d.code); return `| ${d.label} | ${dr.length} | ${outcome(dr, 'eligible')} | ${outcome(dr, 'a_verifier')} |`; });
    const workingDays = Math.round(stock / 10);
    const exaPerEligible = exaEligible.length ? exaCost / exaEligible.length : Infinity;
    const share = eligibles.length ? exaEligible.length / eligibles.length : 0;
    const precision = eligibles.length ? checksOk / eligibles.length : 0;
    const crit = [
      ['Précision : ≥ 90 % des éligibles confirmés (entreprise active, coordonnée retrouvée sur sa source)', `${checksOk}/${eligibles.length}`, precision >= 0.9 && eligibles.length > 0],
      ['Apport d’Exa : ≥ 30 % des éligibles trouvés grâce à Exa (sinon l’ancien moteur corrigé suffit)', `${exaEligible.length}/${eligibles.length}`, share >= 0.3],
      ['Coût : ≤ 0,05 $ par éligible trouvé grâce à Exa (≈ 10 €/mois pour 210 prospects)', Number.isFinite(exaPerEligible) ? usd(exaPerEligible) : 'aucun', exaPerEligible <= 0.05],
      ['Volume : stock ≥ 630 prospects (10/jour pendant 3 mois), France entière par extrapolation démographique (ces 5 départements ≈ 3,1 % de la population)', `${Math.round(stock)} sur 5 dép. ; ≈ ${Math.round(stock / 0.031)} en France`, stock / 0.031 >= 630],
    ] as const;
    const md = [
      `# Seconde recette Exa — ${new Date().toLocaleString('fr-FR')}`,
      '',
      `Échantillon aléatoire : ${n} entreprises distinctes (8 métiers × 5 départements, ${perStratum} par strate, entreprises de la première recette exclues). Base de production lue : ${prod.loaded ? 'oui (copie, lecture seule)' : 'NON'}. Entrées refusées à l'ajout (doublon, opposition, CRM) : ${JSON.stringify(blockedAtEntry)}. Aucun email envoyé. Claude : 0 appel. PageSpeed : ${psiKey ? `${psiOk} mesures, ${psiErr} échecs` : 'pas de clé'}.`,
      '',
      '## Critères de décision (fixés avant la recette)',
      '| Critère | Mesure | Atteint |', '|---|---|---|',
      ...crit.map(([c, m, ok]) => `| ${c} | ${m} | ${ok ? 'OUI' : 'NON'} |`),
      '',
      '## Création et refonte, mesurées séparément',
      '| | Refonte (site officiel trouvé) | Création (aucun site officiel trouvé) | Site inconnu |', '|---|---|---|---|',
      `| Entreprises | ${pct(refonte.length)} | ${pct(creation.length)} | ${pct(unknownSite.length)} |`,
      `| Besoin | ${refonte.filter((r) => r.q!.motive).length} constatés | ${creation.filter((r) => r.q!.motive).length} présumés (absence NON confirmée) | — |`,
      `| Coordonnée publiée par l’artisan | ${withContact(refonte)} (dont ${withEmail(refonte)} email) | ${withContact(creation)} | — |`,
      `| Éligibles | ${outcome(refonte, 'eligible')} | ${outcome(creation, 'eligible')} | 0 |`,
      `| À vérifier (information inconnue) | ${outcome(refonte, 'a_verifier')} | ${outcome(creation, 'a_verifier')} | ${outcome(unknownSite, 'a_verifier')} |`,
      `| Non retenus (résultat négatif ou blocage) | ${outcome(refonte, 'non_retenu')} | ${outcome(creation, 'non_retenu')} | ${outcome(unknownSite, 'non_retenu')} |`,
      '',
      '## Identification des sites',
      `- Sites officiels : ${refonte.length} (confirmés par SIREN : ${refonte.filter((r) => r.site.kind === 'officiel' && r.site.ownership === 'officiel_confirme').length} ; probables : ${refonte.filter((r) => r.site.kind === 'officiel' && r.site.ownership === 'officiel_probable').length}) — trouvés par l’ancien moteur : ${refonte.filter((r) => r.siteSource === 'ancien moteur').length}, par Exa : ${refonte.filter((r) => r.siteSource === 'Exa').length}`,
      `- Sites de l’ancien moteur rejetés (faux domaines, plateformes, tiers, incertains) : ${fakeOld} sur ${oldFound}`,
      `- Propositions d’Exa écartées : ${JSON.stringify(by(rows.flatMap((r) => r.candidatesTried.filter((c) => !c.ownership.startsWith('officiel')).map(() => r)), () => 'total'))} ; détail : ${JSON.stringify(rows.flatMap((r) => r.candidatesTried).reduce((a: Record<string, number>, c) => ((a[c.ownership] = (a[c.ownership] ?? 0) + 1), a), {}))}`,
      `- Plateformes détectées automatiquement (domaine proposé pour ≥ 3 entreprises) : ${[...platformHosts].slice(0, 15).join(', ') || 'aucune'}`,
      `- Coordonnées écartées car partagées entre plusieurs entreprises (standard de plateforme ou d’agence) : ${rows.reduce((a, r) => a + r.droppedShared.length, 0)}`,
      `- Sites inconnus : ${JSON.stringify(by(unknownSite, (r) => (r.site.kind === 'inconnu' ? r.site.reason.replace(/\(.*\)/, '').trim() : '')))}`,
      '',
      '## Par métier',
      '| Métier | Échantillon | Sites officiels | Éligibles | À vérifier | Univers diffusable estimé (5 dép.) | Stock éligible estimé |', '|---|---|---|---|---|---|---|',
      ...perTrade,
      '',
      '## Par département',
      '| Département | Échantillon | Éligibles | À vérifier |', '|---|---|---|---|',
      ...perDept,
      '',
      '## Volume et coût',
      `- Univers diffusable estimé (8 métiers, 5 départements) : ${Math.round(universeTotal)} entreprises ; stock éligible estimé : ${Math.round(stock)} (≈ ${workingDays} jours ouvrés à 10 par jour). France entière, extrapolation indicative : ≈ ${Math.round(stock / 0.031)} (≈ ${Math.round(stock / 0.031 / 10)} jours ouvrés). Le renouvellement (créations d’entreprises, sites qui vieillissent) n’est pas mesuré.`,
      `- Exa : ${exaSearches} recherches, ${usd(exaCost)} (contrôle de clé compris) ; éligibles trouvés grâce à Exa : ${exaEligible.length} ; coût par éligible Exa : ${Number.isFinite(exaPerEligible) ? usd(exaPerEligible) : '—'}.`,
      `- Coût Exa mensuel estimé pour 210 éligibles (10/jour) : ${Number.isFinite(exaPerEligible) && share > 0 ? usd(exaPerEligible * 210 * share) : '—'}.`,
      '',
      '## Éligibles (avec preuves)',
      ...eligibles.map((r) => { const c = r.contacts!.emails[0] ?? r.contacts!.phones[0]; return `- ${displayName(r)} — ${r.trade}, ${r.city ?? '?'} (${r.dept}), SIREN ${r.siren} — site ${r.site.kind === 'officiel' ? `${r.site.url} (${r.site.ownership}, via ${r.siteSource})` : ''} — besoin : ${r.q!.motive} — contact : ${c.value} (source : ${c.source_url}, ${'kind' in c ? (c as any).kind : 'téléphone'}) — contre-vérification : ${r.check ? `${r.check.registre}, ${r.check.retrouvee ? 'retrouvé' : 'NON retrouvé'}` : '—'} — potentiel ${r.q!.potential}, fiabilité ${r.q!.reliability}`; }),
      '',
      '## Motifs (non retenus et à vérifier)',
      `- Négatifs : ${JSON.stringify(rows.flatMap((r) => r.q!.negatives).reduce((a: Record<string, number>, k) => ((a[k] = (a[k] ?? 0) + 1), a), {}))}`,
      `- Blocages : ${JSON.stringify(rows.flatMap((r) => r.q!.blockers).reduce((a: Record<string, number>, k) => ((a[k] = (a[k] ?? 0) + 1), a), {}))}`,
      `- Inconnus : ${JSON.stringify(rows.flatMap((r) => r.q!.unknowns.map((u) => u.replace(/\(.*\)/, '').trim())).reduce((a: Record<string, number>, k) => ((a[k] = (a[k] ?? 0) + 1), a), {}))}`,
      '',
      '## Sources et conditions de réutilisation',
      '- Annuaire officiel (recherche-entreprises.api.gouv.fr, données SIRENE) : licence ouverte ; entreprises non diffusibles ou opposées à la prospection exclues.',
      '- Sites officiels des artisans : pages publiques lues dans le respect de robots.txt (1 requête par seconde et par site) ; seules les coordonnées professionnelles publiées par l’artisan sont retenues, avec leur page source et leur date.',
      '- Annuaires et plateformes : présence notée, contenu jamais lu ni exploité (leurs conditions d’utilisation n’ont pas été vérifiées une à une ; par prudence, aucune réutilisation).',
      '- Exa : seuls le nom de l’entreprise (ou son enseigne), le métier et la commune sont transmis ; aucun nom de personne pour les entrepreneurs individuels sans enseigne.',
      '- PageSpeed Insights (Google) : mesure de pages d’accueil publiques.',
      '',
      `Durée totale : ${Math.round((Date.now() - started) / 60000)} min. Budget Exa : ${usd(exa.spent)} sur ${cap} $${budgetStop ? ' (ARRÊT : plafond atteint)' : ''}.`,
    ].join('\n');
    writeFileSync(join(outDir, 'rapport.md'), md);
    writeFileSync(join(outDir, 'resultats.json'), JSON.stringify({ rows, universe, skipped, blockedAtEntry, platformHosts: [...platformHosts] }, null, 1));
    writeFileSync(join(outDir, 'appels-exa.json'), JSON.stringify(exa.calls, null, 1));
    console.log(`\n${md.split('## Création')[0]}\n## Création${md.split('## Création')[1].split('## Identification')[0]}`);
    log(`Rapport : ${join(outDir, 'rapport.md')}`);
    expect(exa.spent).toBeLessThanOrEqual(cap);
  }, 4 * 3600 * 1000);
});
