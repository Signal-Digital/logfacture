/**
 * PROTOTYPE EXA — recette commerciale réelle (phases B et F).
 *
 * Exécuté UNIQUEMENT à la demande, sur le Mac de l'utilisateur :
 *   EXA_RECETTE=1 PROD_DB=… npx vitest run tests/prototype-exa-recette.test.ts
 *
 * - Base de travail en mémoire : la base de production n'est ouverte qu'en LECTURE
 *   (registre d'opposition, entreprises du CRM, contacts récents).
 * - Aucun email n'est envoyé, aucun message n'est préparé.
 * - Clé Exa lue dans le trousseau (Signal Desk Dev), jamais écrite ni journalisée.
 * - Budget Exa plafonné (EXA_CAP, 2 $ par défaut), vérifié avant chaque appel.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promises as dns } from 'node:dns';
import { newCtx } from './helpers';
import { getSetting, patchSetting } from '@/domain/settings';
import { addCandidate, buildSearchUrl, displayName, mapSireneResult, type CandidateDraft } from '@/domain/prospecting/sirene';
import { agentFetch, SIRENE_API } from '@/domain/prospecting/net';
import { analyseCandidate, getCandidate } from '@/domain/prospecting/candidates';
import { createCampaign } from '@/domain/prospecting/campaigns';
import { auditSite, loadAudit, type Finding } from '@/domain/prospecting/audit';
import { findOptout } from '@/domain/prospecting/compliance';
import { getPage, legalLink, resetOsmBreaker, type FetchedPage } from '@/domain/prospecting/website';
import { today } from '@/lib/format';
import { createNodeNet } from '../prototype/exa/nodeNet';
import { BudgetExceeded, EXA_BASE, ExaClient } from '../prototype/exa/exa';
import { collectContacts, type ContactResult } from '../prototype/exa/contacts';
import { qualify, type Qualification } from '../prototype/exa/qualify';
import { discoverWithExa, findSiteWithExa } from '../prototype/exa/methods';

const run = process.env.EXA_RECETTE === '1';

const SEGMENTS = [
  { key: 'couvreur', label: 'Couvreurs', codes: ['43.91A', '43.91B'], metier: 'couvreur', plural: 'couvreurs', oldSegment: 'couvreur', offer: 'site_artisan' },
  { key: 'menuisier', label: 'Menuisiers', codes: ['43.32A'], metier: 'menuisier', plural: 'menuisiers', oldSegment: 'renovation', offer: 'refonte' },
] as const;
const TOWNS = ['Dijon', 'Beaune', 'Chenôve', 'Auxonne', 'Montbard', 'Semur-en-Auxois', 'Châtillon-sur-Seine', 'Nuits-Saint-Georges', 'Is-sur-Tille', 'Genlis'];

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

interface Row {
  segment: string;
  siren: string;
  name: string;
  city: string | null;
  naf: string | null;
  legalForm: string;
  candidateId: number;
  old: { site: string | null; url: string | null; email: string | null; emailStatus: string | null; phone: string | null; score: number | null; tier: string | null; status: string; blockers: string[] };
  m1?: { site: string; url: string | null; how: string; via: 'ancien moteur' | 'Exa' | 'aucun'; directories: string[]; contacts: ContactResult | null; q: Qualification };
}

describe.skipIf(!run)('prototype Exa : recette sur 100 entreprises réelles', () => {
  it('compare l’ancien moteur, la méthode 1 (enrichissement) et la méthode 2 (découverte)', async () => {
    const started = Date.now();
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const outDir = process.env.RECETTE_OUT || join(homedir(), 'SignalDesk-migration', 'recette-exa', stamp);
    mkdirSync(outDir, { recursive: true });
    const log = (m: string) => console.log(`[${new Date().toLocaleTimeString('fr-FR')}] ${m}`);
    const cap = Number(process.env.EXA_CAP || 2);
    // Trousseau macOS (Signal Desk Dev). EXA_DRY_RUN : essai à blanc sans clé réelle (contrôle du déroulé, appels Exa refusés).
    const key = process.env.EXA_DRY_RUN === '1'
      ? 'cle-factice-essai-a-blanc'
      : execFileSync('security', ['find-generic-password', '-s', 'fr.signaldigital.signaldesk.dev', '-a', 'exa_api_key', '-w'], { encoding: 'utf8' }).trim();
    const perSegment = Math.min(50, Math.max(1, Number(process.env.RECETTE_N || 50)));
    const dryFetch = async () => ({ status: 200, text: async () => JSON.stringify({ results: [], costDollars: { total: 0.004 } }) });
    const exa = process.env.EXA_DRY_RUN === '1' ? new ExaClient(key, cap, dryFetch) : new ExaClient(key, cap, undefined, process.env.EXA_BASE || EXA_BASE);
    // Entrepreneurs individuels : leur raison sociale est le nom d'une personne. Par défaut,
    // seule leur enseigne (nom commercial) est envoyée à Exa ; sans enseigne, pas de recherche Exa.
    const sendPersonNames = process.env.EXA_EI === 'oui';
    let skippedPersonNames = 0;
    // Contrôle immédiat de la clé et du serveur (1 requête, 0,004 $) avant les étapes longues.
    await exa.search("couvreur Côte-d'Or", { purpose: 'Contrôle de la clé', numResults: 1 });
    log(`Clé Exa acceptée par ${exa.base}.`);

    const ctx = await newCtx();
    const net = createNodeNet();
    ctx.net = net;
    await patchSetting(ctx.db, 'prospecting', { enabled: true, departments: ['21'], pagespeed_enabled: false });
    const s = await getSetting(ctx.db, 'prospecting');
    const prod = readProd(process.env.PROD_DB);
    for (const o of prod.optout) await ctx.db.run('INSERT OR IGNORE INTO prospecting_optout (kind, value, reason) VALUES (?, ?, ?)', [o.kind, o.value, o.reason]);
    log(`Base de production lue en lecture seule : ${prod.loaded ? `${prod.optout.length} opposition(s), ${prod.crmSirens.size} entreprise(s) du CRM, ${prod.recent.size / 2} contact(s) récent(s)` : 'NON FOURNIE'}`);
    const httpCount = async () => (await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM agent_http_log'))!.n;

    // ---------- 1. Échantillon : 50 couvreurs + 50 menuisiers distincts (annuaire officiel) ----------
    const day = today();
    const sample: { seg: (typeof SEGMENTS)[number]; d: CandidateDraft }[] = [];
    const skipped: Record<string, number> = {};
    const seen = new Set<string>();
    for (const seg of SEGMENTS) {
      let n = 0;
      for (let page = 1; page <= 20 && n < perSegment; page++) {
        const res = await agentFetch(ctx, { url: buildSearchUrl(s, { label: 'Côte-d’Or', departement: '21' }, { section: 'F', codes: [...seg.codes] }, page), headers: { accept: 'application/json' }, min_interval_ms: 400, timeout_ms: 20000 }, 'Échantillon (annuaire)');
        if (res.status !== 200) { await new Promise((r) => setTimeout(r, 3000)); page--; continue; }
        const j = JSON.parse(res.body);
        for (const r of j.results ?? []) {
          if (n >= perSegment) break;
          const m = mapSireneResult(r, s, day, { ignoreMinAge: true });
          if (typeof m === 'string') { skipped[m] = (skipped[m] ?? 0) + 1; continue; }
          if (seen.has(m.siren)) { skipped.doublon = (skipped.doublon ?? 0) + 1; continue; }
          if (prod.crmSirens.has(m.siren)) { skipped.deja_crm = (skipped.deja_crm ?? 0) + 1; continue; }
          seen.add(m.siren);
          sample.push({ seg, d: m });
          n++;
        }
        if (page >= Number(j.total_pages ?? 0)) break;
      }
    }
    log(`Échantillon : ${sample.length} entreprises distinctes (écartées par l'annuaire : ${JSON.stringify(skipped)})`);
    expect(new Set(sample.map((x) => x.d.siren)).size).toBe(sample.length);

    // ---------- 2. Ancien moteur (code actuel, inchangé) ----------
    const camp: Record<string, number> = {};
    for (const seg of SEGMENTS) camp[seg.key] = await createCampaign(ctx.db, { name: `${seg.label} (recette)`, family: 'direct', segments: [seg.oldSegment], zone: { mode: 'departements', departments: ['21'] }, daily_new_cap: 50, offer_key: seg.offer });
    const rows: Row[] = [];
    const blockedAtEntry: Record<string, number> = {};
    for (const { seg, d } of sample) {
      const id = await addCandidate(ctx, d, `Recette ${seg.label}`, s, null, { id: camp[seg.key], family: 'direct', segment: seg.oldSegment });
      if (typeof id === 'string') { blockedAtEntry[id] = (blockedAtEntry[id] ?? 0) + 1; continue; }
      rows.push({ segment: seg.key, siren: d.siren, name: displayName(d), city: d.city, naf: d.naf_code, legalForm: d.legal_form, candidateId: id, old: null as any });
    }
    const t0 = Date.now();
    const h0 = await httpCount();
    resetOsmBreaker();
    await pool(rows, 4, async (r, i) => {
      try {
        await analyseCandidate(ctx, r.candidateId, { pagespeed: false });
      } catch (e) {
        log(`Ancien moteur, erreur sur ${r.name} : ${e instanceof Error ? e.message : e}`);
      }
      const c = (await getCandidate(ctx.db, r.candidateId))!;
      let blockers: string[] = [];
      try { blockers = JSON.parse(c.score_v2_detail ?? '{}').blockers ?? []; } catch { /* vide */ }
      r.old = { site: c.site_state ?? null, url: c.website, email: c.email, emailStatus: c.email_status ?? null, phone: c.phone, score: (c as any).score_v2 ?? null, tier: (c as any).score_v2_tier ?? null, status: c.status, blockers };
      if ((i + 1) % 10 === 0) log(`Ancien moteur : ${i + 1}/${rows.length}`);
    });
    const oldMs = Date.now() - t0;
    const oldHttp = (await httpCount()) - h0;
    const osmUp = !!(await ctx.db.get("SELECT 1 FROM agent_http_log WHERE host LIKE 'overpass%' AND status = 200"));
    log(`Ancien moteur terminé en ${Math.round(oldMs / 1000)} s (${oldHttp} requêtes ; OpenStreetMap ${osmUp ? 'disponible' : 'indisponible'})`);

    // ---------- 3. Méthode 1 : enrichissement (ancien moteur + Exa + pages Contact + nouvelle qualification) ----------
    const mx = async (d: string) => { try { return (await dns.resolveMx(d)).length > 0; } catch (e: any) { return e?.code === 'ENOTFOUND' || e?.code === 'ENODATA' ? false : null; } };
    const t1 = Date.now();
    const h1 = await httpCount();
    let budgetStop = false;
    await pool(rows, 4, async (r, i) => {
      const seg = SEGMENTS.find((x) => x.key === r.segment)!;
      const c = (await getCandidate(ctx.db, r.candidateId))!;
      let home: FetchedPage | undefined;
      let legal: FetchedPage | undefined;
      let site = r.old.site ?? 'non_trouve';
      let url = r.old.url;
      let how = 'ancien moteur';
      let via: 'ancien moteur' | 'Exa' | 'aucun' = 'aucun';
      let directories: string[] = [];
      let findings: Finding[] = (await loadAudit(ctx.db, r.candidateId))?.findings ?? [];
      const searchedWith = ['annuaire', 'domaines probables', ...(osmUp ? ['OpenStreetMap'] : [])];
      if ((site === 'confirme' || site === 'probable') && url) {
        const p = await getPage(ctx, url, 'Méthode 1 : relecture du site');
        if (!('error' in p) && p.res.status < 400) {
          home = p;
          const l = legalLink(p);
          if (l) { const lp = await getPage(ctx, l, 'Méthode 1 : mentions légales'); if (!('error' in lp) && lp.res.status < 400) legal = lp; }
          via = 'ancien moteur';
        }
      } else if (!budgetStop && site !== 'inaccessible' && r.legalForm === 'Entrepreneur individuel' && !sendPersonNames && !(c.enseigne && c.enseigne.length >= 3)) {
        skippedPersonNames += 1;
        how = 'entrepreneur individuel sans enseigne : nom de personne non envoyé au moteur de recherche';
      } else if (!budgetStop && site !== 'inaccessible') {
        try {
          // La requête utilise l'enseigne quand elle existe (displayName) ; le nom complet ne sert qu'à la vérification locale.
          const f = await findSiteWithExa(ctx, exa, { name: c.name, enseigne: c.enseigne, city: c.city, postal_code: c.postal_code, siren: c.siren }, seg.metier);
          if (!f.exaUnavailable) searchedWith.push('moteur de recherche Exa');
          directories = f.directories;
          if (f.state !== 'non_trouve' && f.home) {
            site = f.state; url = f.url; how = f.how; home = f.home; legal = f.legal; via = 'Exa';
            const a = await auditSite(ctx, f.home, f.legal, s, c.city, { pagespeed: false });
            findings = a.findings.map((x) => ({ ...x, url: x.url ?? f.url, observed_at: x.observed_at ?? new Date().toISOString(), confidence: x.confidence ?? 'confirme' }));
          } else how = f.how;
        } catch (e) {
          if (e instanceof BudgetExceeded) { budgetStop = true; log(e.message); } else throw e;
        }
      }
      const contacts = home ? await collectContacts(ctx, home, legal, { mx }) : null;
      const emails = contacts?.emails ?? [];
      let optedOut = !!(await findOptout(ctx.db, { siren: r.siren, website: url }));
      for (const e of emails) if (await findOptout(ctx.db, { email: e.value })) optedOut = true;
      const recentContact = emails.some((e) => prod.recent.has(e.value) || prod.recent.has(`@${e.value.split('@')[1]}`));
      const unknowns = home ? ['Performance mobile non mesurée (PageSpeed sans clé : quota anonyme épuisé)'] : [];
      const q = qualify({
        registryOk: true,
        segmentMatch: (seg.codes as readonly string[]).includes(r.naf ?? ''),
        siteState: site as any,
        searchedWith,
        directories,
        findings,
        unknowns,
        emails,
        phones: contacts?.phones ?? [],
        optedOut,
        recentContact,
      });
      r.m1 = { site, url, how, via, directories, contacts, q };
      if ((i + 1) % 10 === 0) log(`Méthode 1 : ${i + 1}/${rows.length} — Exa ${exa.spent.toFixed(3)} $`);
    });
    const m1Ms = Date.now() - t1;
    const m1Http = (await httpCount()) - h1;
    const m1ExaCalls = exa.calls.length;
    const m1Cost = exa.spent;

    // ---------- 4. Méthode 2 : découverte par Exa puis rapprochement avec l'annuaire ----------
    const t2 = Date.now();
    const h2 = await httpCount();
    const sampleSirens = new Set(rows.map((r) => r.siren));
    const m2: { segment: string; siren: string; name: string; city: string | null; inSample: boolean; q: Qualification; url: string; contacts: ContactResult }[] = [];
    const m2Stats: Record<string, unknown> = {};
    for (const seg of SEGMENTS) {
      if (budgetStop) break;
      const d = await discoverWithExa(ctx, exa, s, { segment: seg.key, plural: seg.plural, codes: [...seg.codes], towns: TOWNS }, { maxHosts: 60, onProgress: () => undefined });
      m2Stats[seg.key] = { requetes: d.queries, sites: d.hosts, avec_siren: d.withSiren, verifiees: d.verified.length, ecartes: d.rejected, arret_budget: d.stoppedByBudget };
      if (d.stoppedByBudget) budgetStop = true;
      for (const v of d.verified) {
        if (m2.some((x) => x.siren === v.siren)) continue;
        const a = await auditSite(ctx, v.home, v.legal, s, v.draft.city, { pagespeed: false });
        const findings = a.findings.map((x) => ({ ...x, url: x.url ?? v.url, observed_at: x.observed_at ?? new Date().toISOString(), confidence: x.confidence ?? 'confirme' }));
        const contacts = await collectContacts(ctx, v.home, v.legal, { mx });
        let optedOut = !!(await findOptout(ctx.db, { siren: v.siren, website: v.url })) || prod.crmSirens.has(v.siren);
        for (const e of contacts.emails) if (await findOptout(ctx.db, { email: e.value })) optedOut = true;
        const recentContact = contacts.emails.some((e) => prod.recent.has(e.value) || prod.recent.has(`@${e.value.split('@')[1]}`));
        const q = qualify({ registryOk: true, segmentMatch: true, siteState: 'confirme', searchedWith: ['moteur de recherche Exa'], directories: [], findings, unknowns: ['Performance mobile non mesurée (PageSpeed sans clé)'], emails: contacts.emails, phones: contacts.phones, optedOut, recentContact });
        m2.push({ segment: seg.key, siren: v.siren, name: displayName(v.draft), city: v.draft.city, inSample: sampleSirens.has(v.siren), q, url: v.url, contacts });
      }
    }
    const m2Ms = Date.now() - t2;
    const m2Http = (await httpCount()) - h2;
    const m2ExaCalls = exa.calls.length - m1ExaCalls;
    const m2Cost = Math.round((exa.spent - m1Cost) * 1e6) / 1e6;

    // ---------- 5. Contre-vérification d'un échantillon sur les sources publiques ----------
    const eligibles = rows.filter((r) => r.m1?.q.eligible);
    const toCheck = [...eligibles.slice(0, 6), ...m2.filter((x) => x.q.eligible && !x.inSample).slice(0, 4)];
    const checks: { name: string; siren: string; registre: string; coordonnee: string; source: string; retrouvee: boolean }[] = [];
    for (const x of toCheck) {
      const siren = x.siren;
      const res = await agentFetch(ctx, { url: `${SIRENE_API}/search?q=${siren}&per_page=1`, headers: { accept: 'application/json' }, min_interval_ms: 400, timeout_ms: 20000 }, 'Contre-vérification (annuaire)');
      const hit = res.status === 200 ? (JSON.parse(res.body).results ?? []).find((y: any) => String(y.siren) === siren) : null;
      const contacts = 'm1' in x ? (x as Row).m1!.contacts! : (x as any).contacts as ContactResult;
      const c = contacts.emails[0] ?? contacts.phones[0];
      const p = await getPage(ctx, c.source_url, 'Contre-vérification (source)');
      const isEmail = c.value.includes('@');
      const found = 'error' in p
        ? false
        : isEmail
          ? p.page.emails.map((e) => e.toLowerCase()).includes(c.value) || p.res.body.toLowerCase().includes(c.value)
          : p.res.body.replace(/\D/g, '').includes(c.value.replace(/\D/g, '').slice(1));
      checks.push({ name: x.name, siren, registre: hit ? (hit.etat_administratif === 'A' ? 'active' : 'fermée') : 'introuvable', coordonnee: c.value, source: c.source_url, retrouvee: found });
    }

    // ---------- 6. Tableau de comparaison ----------
    const n = rows.length;
    const pct = (k: number, d = n) => (d ? `${k} (${Math.round((k / d) * 100)} %)` : `${k}`);
    const oldSites = rows.filter((r) => r.old.site === 'confirme' || r.old.site === 'probable').length;
    const m1Sites = rows.filter((r) => r.m1 && (r.m1.site === 'confirme' || r.m1.site === 'probable')).length;
    const oldContacts = rows.filter((r) => r.old.email || r.old.phone).length;
    const m1Contacts = rows.filter((r) => r.m1 && (r.m1.contacts?.emails.length || r.m1.contacts?.phones.length)).length;
    const oldEmails = rows.filter((r) => r.old.email).length;
    const m1Emails = rows.filter((r) => r.m1?.contacts?.emails.length).length;
    const oldMax = Math.max(0, ...rows.map((r) => r.old.score ?? 0));
    const m1Observed = rows.filter((r) => r.m1?.q.motive && r.m1.q.offer === 'refonte').length;
    const m1Presumed = rows.filter((r) => r.m1?.q.motive && r.m1.q.offer === 'creation').length;
    const oldElig = rows.filter((r) => r.old.tier === 'prioritaire' || r.old.tier === 'eligible').length;
    const m1Elig = eligibles.length;
    const m2New = m2.filter((x) => !x.inSample);
    const m2Elig = m2New.filter((x) => x.q.eligible).length;
    const blockCount = (list: { q: Qualification }[]) => {
      const out: Record<string, number> = {};
      for (const x of list) for (const b of [...x.q.blockers, ...x.q.missing]) out[b.replace(/\(.*\)/, '').trim()] = (out[b.replace(/\(.*\)/, '').trim()] ?? 0) + 1;
      return out;
    };
    const oldBlocks: Record<string, number> = {};
    for (const r of rows) for (const b of r.old.blockers) oldBlocks[b.split(':')[0]] = (oldBlocks[b.split(':')[0]] ?? 0) + 1;
    const usd = (v: number) => `${v.toFixed(3)} $`;
    const perQualified = (cost: number, k: number) => (k ? usd(cost / k) : '—');
    const table = [
      ['Indicateur', 'Ancien moteur', 'Méthode 1 (enrichissement Exa)', 'Méthode 2 (découverte Exa)'],
      ['Entreprises détectées (distinctes)', `${n}`, `${n} (même échantillon)`, `${m2.length} vérifiées dans l'annuaire, dont ${m2New.length} hors échantillon`],
      ['Correspondant réellement au segment', `${n} (échantillon tiré par code exact ; en production, « Menuisiers » ne contenait que 2 menuisiers sur 20)`, `${rows.filter((r) => r.m1?.q.missing.every((m) => !m.startsWith('Activité')) ).length}`, `${m2.length}`],
      ['Sites officiels identifiés', pct(oldSites), pct(m1Sites), `${m2.length} (SIREN lu sur le site)`],
      ['Coordonnées pro trouvées et sourcées (email ou tél.)', pct(oldContacts), pct(m1Contacts), `${m2New.filter((x) => x.contacts.emails.length || x.contacts.phones.length).length}`],
      ['… dont email publié', pct(oldEmails), pct(m1Emails), `${m2New.filter((x) => x.contacts.emails.length).length}`],
      ['Besoin constaté sur le site (défauts datés et sourcés)', `non distingué (score V2 maximal : ${oldMax}/100, seuil 50)`, pct(m1Observed), `${m2New.filter((x) => x.q.motive).length}`],
      ['Besoin présumé (aucun site trouvé après recherche approfondie, absence NON confirmée)', '—', pct(m1Presumed), '—'],
      ['Prospects éligibles', `${oldElig}`, `${m1Elig}`, `${m2Elig} (nouveaux)`],
      ['Temps d’exécution', `${Math.round(oldMs / 60000)} min`, `+${Math.round(m1Ms / 60000)} min (après l'ancien moteur)`, `${Math.round(m2Ms / 60000)} min`],
      ['Appels réseau (sites + annuaire)', `${oldHttp}`, `${m1Http}`, `${m2Http}`],
      ['Appels Exa', '0', `${m1ExaCalls}`, `${m2ExaCalls}`],
      ['Coût réel Exa', '0 $', usd(m1Cost), usd(m2Cost)],
      ['Coût par prospect éligible', '—', perQualified(m1Cost, m1Elig), perQualified(m2Cost, m2Elig)],
    ];
    const md = [
      `# Recette Exa — ${new Date().toLocaleString('fr-FR')}`,
      '',
      `Échantillon : ${n} entreprises distinctes de Côte-d'Or (${rows.filter((r) => r.segment === 'couvreur').length} couvreurs 43.91A/B, ${rows.filter((r) => r.segment === 'menuisier').length} menuisiers 43.32A). Base de production lue : ${prod.loaded ? 'oui (lecture seule)' : 'NON'}. Entrées refusées à l'ajout : ${JSON.stringify(blockedAtEntry)}. Aucun email envoyé. Claude : 0 appel. Serveur Exa : ${exa.base}. Entrepreneurs individuels sans enseigne non recherchés dans Exa (nom de personne) : ${skippedPersonNames}.`,
      '',
      ...table.map((r, i) => `| ${r.join(' | ')} |${i === 0 ? `\n|${r.map(() => '---').join('|')}|` : ''}`),
      '',
      '## Motifs de blocage ou de non-éligibilité',
      `- Ancien moteur : ${JSON.stringify(oldBlocks)}`,
      `- Méthode 1 : ${JSON.stringify(blockCount(rows.filter((r) => r.m1).map((r) => r.m1!)))}`,
      `- Méthode 2 (nouveaux) : ${JSON.stringify(blockCount(m2New))}`,
      `- Méthode 2, détail de la découverte : ${JSON.stringify(m2Stats)}`,
      '',
      '## Prospects éligibles (méthode 1)',
      ...eligibles.map((r) => `- ${r.name} (${r.city ?? '?'}, SIREN ${r.siren}, ${r.segment}) — ${r.m1!.q.offer} — ${r.m1!.q.motive} — contact : ${r.m1!.contacts!.emails[0]?.value ?? r.m1!.contacts!.phones[0]?.value} (source : ${(r.m1!.contacts!.emails[0] ?? r.m1!.contacts!.phones[0]).source_url}) — potentiel ${r.m1!.q.potential}, fiabilité ${r.m1!.q.reliability}`),
      '',
      '## Prospects éligibles (méthode 2, hors échantillon)',
      ...m2New.filter((x) => x.q.eligible).map((x) => `- ${x.name} (${x.city ?? '?'}, SIREN ${x.siren}, ${x.segment}) — ${x.q.motive} — contact : ${x.contacts.emails[0]?.value ?? x.contacts.phones[0]?.value} (source : ${(x.contacts.emails[0] ?? x.contacts.phones[0]).source_url})`),
      '',
      '## Contre-vérification sur les sources publiques',
      ...checks.map((c) => `- ${c.name} (SIREN ${c.siren}) : annuaire ${c.registre} ; ${c.coordonnee} ${c.retrouvee ? 'retrouvé' : 'NON retrouvé'} sur ${c.source}`),
      '',
      '## Recherches de site infructueuses (méthode 1)',
      ...Object.entries(rows.filter((r) => r.m1?.site === 'non_trouve').reduce((a: Record<string, number>, r) => { const k = r.m1!.how.replace(/\d+/g, 'N').slice(0, 100); a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([k, v]) => `- ${v} × ${k}`),
      '',
      '## Coordonnées non trouvées sur un site officiel (méthode 1)',
      ...Object.entries(rows.filter((r) => r.m1?.contacts?.failure).reduce((a: Record<string, number>, r) => { const k = r.m1!.contacts!.failure!.replace(/\(.*\)/, '').replace(/\d+/g, 'N'); a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([k, v]) => `- ${v} × ${k}`),
      '',
      `Durée totale : ${Math.round((Date.now() - started) / 60000)} min. Budget Exa : ${usd(exa.spent)} sur ${cap} $ autorisés${budgetStop ? ' (ARRÊT : plafond atteint)' : ''}.`,
    ].join('\n');
    writeFileSync(join(outDir, 'rapport.md'), md);
    writeFileSync(join(outDir, 'resultats.json'), JSON.stringify({ rows, m2, checks, m2Stats, skipped, blockedAtEntry }, null, 1));
    writeFileSync(join(outDir, 'appels-exa.json'), JSON.stringify(exa.calls, null, 1));
    console.log(`\n${table.map((r) => r.join(' | ')).join('\n')}\n`);
    log(`Rapport : ${join(outDir, 'rapport.md')}`);
    expect(exa.spent).toBeLessThanOrEqual(cap);
  }, 4 * 3600 * 1000);
});
