/**
 * Méthode 1 (enrichissement) et méthode 2 (découverte complémentaire) avec Exa.
 * Un résultat de moteur de recherche n'est jamais une preuve : chaque site est
 * ouvert et rattaché à l'entreprise par son SIREN (mentions légales) ou par son
 * nom et sa ville (vérification existante du moteur, `verifySite`).
 */
import type { Ctx } from '@/domain/context';
import { getPage, legalLink, verifySite, type FetchedPage } from '@/domain/prospecting/website';
import { agentFetch, SIRENE_API } from '@/domain/prospecting/net';
import { mapSireneResult, displayName, type CandidateDraft } from '@/domain/prospecting/sirene';
import type { ProspectingSettings } from '@/domain/settings';
import { today } from '@/lib/format';
import { BudgetExceeded, type ExaClient } from './exa';
import { hostOf, isDirectory } from './directories';

export interface Identity {
  name: string;
  enseigne: string | null;
  city: string | null;
  postal_code: string | null;
  siren: string | null;
}

export interface ExaSiteResult {
  state: 'confirme' | 'probable' | 'non_trouve';
  url: string | null;
  how: string;
  home?: FetchedPage;
  legal?: FetchedPage;
  directories: string[];
  tried: string[];
  exaResults: number;
  exaUnavailable: boolean;
}

/** Requête : uniquement des données d'entreprise publiques (nom, métier, ville). */
export function siteQuery(c: Identity, metier: string): string {
  return `${displayName(c)} ${metier} ${c.city ?? ''}`.replace(/\s+/g, ' ').trim();
}

export async function findSiteWithExa(ctx: Ctx, exa: ExaClient, c: Identity, metier: string, maxTries = 4): Promise<ExaSiteResult> {
  const results = await exa.search(siteQuery(c, metier), { purpose: 'Méthode 1 : site officiel', numResults: 10 });
  if (results == null) return { state: 'non_trouve', url: null, how: 'moteur de recherche Exa indisponible', directories: [], tried: [], exaResults: 0, exaUnavailable: true };
  const directories = [...new Set(results.filter((r) => isDirectory(r.url)).map((r) => hostOf(r.url)))];
  const hosts: string[] = [];
  const tried: string[] = [];
  for (const r of results) {
    if (isDirectory(r.url)) continue;
    const h = hostOf(r.url);
    if (!h || hosts.includes(h)) continue;
    hosts.push(h);
    if (hosts.length > maxTries) break;
    for (const url of [...new Set([r.url, new URL(r.url).origin + '/'])]) {
      tried.push(url);
      const home = await getPage(ctx, url, 'Méthode 1 : vérification du site');
      if ('error' in home || home.res.status >= 400) continue;
      const v = await verifySite(ctx, { name: c.name, enseigne: c.enseigne, city: c.city, postal_code: c.postal_code, siren: c.siren } as any, home);
      if (v.status) {
        return { state: v.status === 'verifie' ? 'confirme' : 'probable', url: home.res.url, how: `moteur de recherche Exa — ${v.how}`, home, legal: v.legal, directories, tried, exaResults: results.length, exaUnavailable: false };
      }
      if (v.failure === 'homonyme' || v.failure === 'non_correspondant') break;
    }
  }
  return {
    state: 'non_trouve', url: null,
    how: results.length
      ? `aucun des ${hosts.length} site(s) proposés ne correspond à l'entreprise${directories.length ? ` ; référencée sur ${directories.slice(0, 3).join(', ')}` : ''}`
      : 'aucun résultat',
    directories, tried, exaResults: results.length, exaUnavailable: false,
  };
}

// ---------- Méthode 2 : découverte ----------

const SIREN_NEAR = /(?:siren|siret|rcs|r\.c\.s\.?|immatricul[ée]e?)[^0-9]{0,40}((?:\d[\s.\u00a0]?){9}(?:(?:\d[\s.\u00a0]?){5})?)/gi;

export function sirensIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(SIREN_NEAR)) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length >= 9) out.add(digits.slice(0, 9));
  }
  return [...out];
}

export interface Discovered {
  siren: string;
  draft: CandidateDraft;
  url: string;
  home: FetchedPage;
  legal?: FetchedPage;
  query: string;
}

export interface DiscoveryOutcome {
  queries: number;
  hosts: number;
  withSiren: number;
  verified: Discovered[];
  rejected: Record<string, number>;
  stoppedByBudget: boolean;
}

/** Recherche d'entreprises par métier et commune, puis rapprochement avec l'annuaire officiel. */
export async function discoverWithExa(
  ctx: Ctx,
  exa: ExaClient,
  s: ProspectingSettings,
  plan: { segment: string; plural: string; codes: string[]; towns: string[] },
  opts: { maxHosts?: number; onProgress?: (m: string) => void } = {},
): Promise<DiscoveryOutcome> {
  const out: DiscoveryOutcome = { queries: 0, hosts: 0, withSiren: 0, verified: [], rejected: {}, stoppedByBudget: false };
  const seenHosts = new Set<string>();
  const seenSiren = new Set<string>();
  const reject = (k: string) => (out.rejected[k] = (out.rejected[k] ?? 0) + 1);
  for (const town of plan.towns) {
    const query = `${plan.plural} à ${town} (Côte-d'Or), site de l'entreprise`;
    let results;
    try {
      results = await exa.search(query, { purpose: 'Méthode 2 : découverte', numResults: 10 });
    } catch (e) {
      if (e instanceof BudgetExceeded) { out.stoppedByBudget = true; break; }
      throw e;
    }
    out.queries += 1;
    for (const r of results ?? []) {
      if (isDirectory(r.url)) { reject('annuaire ou réseau social'); continue; }
      const h = hostOf(r.url);
      if (seenHosts.has(h)) continue;
      seenHosts.add(h);
      if (seenHosts.size > (opts.maxHosts ?? 60)) break;
      out.hosts += 1;
      opts.onProgress?.(`Méthode 2 : ${h}`);
      const home = await getPage(ctx, new URL(r.url).origin + '/', 'Méthode 2 : lecture du site');
      if ('error' in home || home.res.status >= 400) { reject('site inaccessible'); continue; }
      let sirens = sirensIn(home.page.text);
      let legal: FetchedPage | undefined;
      if (!sirens.length) {
        const link = legalLink(home);
        if (link) {
          const l = await getPage(ctx, link, 'Méthode 2 : mentions légales');
          if (!('error' in l) && l.res.status < 400) { legal = l; sirens = sirensIn(l.page.text); }
        }
      }
      if (!sirens.length) { reject('aucun SIREN publié sur le site'); continue; }
      out.withSiren += 1;
      const siren = sirens[0];
      if (seenSiren.has(siren)) continue;
      seenSiren.add(siren);
      const res = await agentFetch(ctx, { url: `${SIRENE_API}/search?q=${siren}&per_page=1`, headers: { accept: 'application/json' }, min_interval_ms: 400, timeout_ms: 20000 }, 'Méthode 2 : annuaire officiel');
      const hit = res.status === 200 ? (JSON.parse(res.body).results ?? []).find((x: any) => String(x.siren) === siren) : null;
      if (!hit) { reject('SIREN introuvable dans l’annuaire'); continue; }
      const draft = mapSireneResult(hit, s, today(), { ignoreMinAge: true });
      if (typeof draft === 'string') { reject(`annuaire : ${draft}`); continue; }
      if (draft.department !== '21') { reject('siège hors Côte-d’Or'); continue; }
      if (!plan.codes.includes(draft.naf_code ?? '')) { reject(`activité hors segment (${draft.naf_code})`); continue; }
      out.verified.push({ siren, draft, url: home.res.url, home, legal, query });
    }
  }
  return out;
}

/** Version 2 : recherche seule ; la vérification de propriété est faite ensuite (official.ts). */
export async function searchSiteCandidates(exa: ExaClient, c: Identity, metier: string): Promise<{ urls: string[]; directories: string[] } | null> {
  const results = await exa.search(siteQuery(c, metier), { purpose: 'Site officiel', numResults: 10 });
  if (results == null) return null;
  return {
    urls: results.filter((r) => !isDirectory(r.url)).map((r) => r.url),
    directories: [...new Set(results.filter((r) => isDirectory(r.url)).map((r) => hostOf(r.url)))],
  };
}
