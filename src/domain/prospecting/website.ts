/**
 * Identification du site d'une entreprise, sans service payant :
 * 1. site déjà connu (saisi à la main) ;
 * 2. OpenStreetMap (commerces cartographiés autour de l'adresse du siège) ;
 * 3. déduction du nom de domaine à partir du nom ou de l'enseigne.
 * Un site n'est retenu que s'il est vérifié : SIREN présent sur le site
 * (mentions légales, obligatoires) → « vérifié » ; sinon nom + ville → « probable ».
 */
import type { NetResponse } from '@/lib/net';
import { BusinessError, type Ctx } from '../context';
import { agentFetch } from './net';
import { fold, isParkedPage, parseHtml, type ParsedPage } from './html';
import { domainResembles, hostOf, isDirectory, isRootish, sirensIn } from './ownership';

export interface FetchedPage {
  url: string;
  res: NetResponse;
  page: ParsedPage;
}

/**
 * Situation du site, distinguée explicitement :
 * - confirme : SIREN présent sur le site (ou confirmé par vous) ;
 * - probable : nom et ville (ou nom distinctif) présents, sans preuve formelle ;
 * - non_trouve : aucun site retrouvé — ce n'est PAS la preuve qu'il n'en existe pas ;
 * - inaccessible : une adresse connue (saisie, Google, OpenStreetMap) répond en erreur ;
 * - parking : le nom de domaine connu n'affiche qu'une page d'attente ou de parking ;
 * - contradictoire : une source annonce un site qui ne correspond pas à l'entreprise ;
 * - protege : le site refuse les robots, à vérifier soi-même.
 */
export type SiteState = 'confirme' | 'probable' | 'non_trouve' | 'inaccessible' | 'parking' | 'contradictoire' | 'protege';
export type SiteSource = 'manuel' | 'google' | 'openstreetmap' | 'domaine_deduit' | 'aucune';
export type Confidence = 'haute' | 'moyenne' | 'faible';

export const SITE_STATE_LABELS: Record<SiteState, string> = {
  confirme: 'Site confirmé',
  probable: 'Site probable',
  non_trouve: 'Site non trouvé',
  inaccessible: 'Site inaccessible',
  parking: 'Domaine en attente (parking)',
  contradictoire: 'Informations contradictoires',
  protege: 'Site protégé (à vérifier)',
};

export const SITE_SOURCE_LABELS: Record<SiteSource, string> = {
  manuel: 'saisi à la main',
  google: 'fiche Google',
  openstreetmap: 'OpenStreetMap',
  domaine_deduit: 'nom de domaine déduit',
  aucune: 'aucune source',
};

/** Statut historique (contraint par la base) correspondant à chaque situation. */
export function legacyWebsiteStatus(state: SiteState): 'verifie' | 'trouve' | 'a_verifier' | 'absent' | 'hors_ligne' {
  return ({ confirme: 'verifie', probable: 'trouve', protege: 'a_verifier', contradictoire: 'a_verifier', inaccessible: 'hors_ligne', parking: 'absent', non_trouve: 'absent' } as const)[state];
}

export interface WebsiteResult {
  /** « a_verifier » : le domaine répond mais refuse les robots (protection anti-robots) : vérification manuelle. */
  status: 'verifie' | 'trouve' | 'a_verifier' | 'absent' | 'hors_ligne';
  state: SiteState;
  source: SiteSource;
  confidence: Confidence;
  url: string | null;
  how: string;
  home?: FetchedPage;
  legal?: FetchedPage;
  attempts: number;
  /** Coordonnées trouvées dans OpenStreetMap (même sans site). */
  osm?: OsmContact;
}

export interface OsmContact {
  websites: string[];
  phones: string[];
  emails: string[];
}

export interface CandidateIdentity {
  name: string;
  enseigne: string | null;
  siren: string | null;
  city: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  website?: string | null;
  /** Origine de `website` (saisie manuelle ou fiche Google). */
  websiteSource?: 'manuel' | 'google';
}

const LEGAL_WORDS = new Set(['sarl', 'sas', 'sasu', 'eurl', 'sa', 'sci', 'snc', 'selarl', 'selas', 'scop', 'ets', 'etablissements', 'etablissement', 'entreprise', 'societe', 'ste', 'groupe', 'holding', 'et', 'fils', 'cie', 'compagnie', 'france']);
const STOP_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'en', 'et', 'sur', 'chez']);

function tokens(s: string): string[] {
  return fold(s).split(' ').filter((t) => t && !LEGAL_WORDS.has(t));
}

/** Noms de domaine plausibles, du plus probable au moins probable. */
export function domainGuesses(name: string, enseigne: string | null, max = 6, city?: string | null): string[] {
  const slugs = new Set<string>();
  for (const src of [enseigne, name]) {
    if (!src) continue;
    const t = tokens(src);
    const significant = t.filter((x) => !STOP_WORDS.has(x));
    if (!significant.length) continue;
    const joined = significant.join('');
    const dashed = significant.join('-');
    for (const sl of [joined, dashed, t.join('-')]) if (sl.length >= 4 && sl.length <= 40) slugs.add(sl);
  }
  const out: string[] = [];
  for (const sl of slugs) for (const tld of ['fr', 'com']) out.push(`${sl}.${tld}`);
  // Variantes avec la ville (fréquentes pour les artisans et commerces : « mcrenov-beynost.fr »).
  const citySlug = city ? fold(city).split(' ').filter((x) => !STOP_WORDS.has(x)).join('-') : '';
  if (citySlug) {
    const first = [...slugs][0];
    if (first) for (const v of [`${first}-${citySlug}.fr`, `${first}${citySlug.replace(/-/g, '')}.fr`]) out.push(v);
  }
  return [...new Set(out)].slice(0, max);
}

function sirenRegex(siren: string): RegExp {
  return new RegExp(siren.split('').join('[\\s.\\u00a0]?'));
}

function isDnsError(msg: string): boolean {
  return /dns|lookup|resolve|aucune adresse|name or service|no such host|nodename/i.test(msg);
}

export async function getPage(ctx: Ctx, url: string, purpose: string, timeout = 12000): Promise<FetchedPage | { error: string }> {
  try {
    const res = await agentFetch(ctx, { url, headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'fr-FR,fr;q=0.9' }, timeout_ms: timeout, max_bytes: 2_000_000, min_interval_ms: 1000 }, purpose);
    return { url: res.url, res, page: parseHtml(res.body) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Agent désactivé ou réseau indisponible dans cette version : ce n'est pas un site inaccessible.
    if (e instanceof BusinessError && !msg.startsWith('Accès réseau impossible')) throw e;
    return { error: msg };
  }
}

function sameSite(a: string, b: string): boolean {
  try {
    const h = (u: string) => new URL(u).hostname.replace(/^www\./, '');
    return h(a) === h(b);
  } catch {
    return false;
  }
}

/** Lien vers les mentions légales (ou CGV) d'une page. */
export function legalLink(home: FetchedPage): string | null {
  const l = home.page.links.find((x) => /mentions|l[ée]gal|cgv|cgu|conditions g[ée]n[ée]rales|imprint|informations l[ée]gales/i.test(`${x.text} ${x.href}`));
  if (!l) return null;
  try {
    const u = new URL(l.href, home.url).toString();
    return sameSite(u, home.url) && /^https?:/.test(u) ? u : null;
  } catch {
    return null;
  }
}

/** Le site appartient-il bien à l'entreprise ? */
export type VerifyFailure = 'erreur' | 'parking' | 'homonyme' | 'non_correspondant';

/**
 * Rattache un site à l'entreprise. Règles (recettes de décembre 2026) :
 * - un annuaire ou une plateforme n'est jamais le site de l'entreprise, même s'il affiche son SIREN ;
 * - SIREN dans les mentions légales → confirmé ; SIREN sur la page d'accueil → confirmé seulement si
 *   le domaine porte le nom de l'entreprise (sinon c'est une fiche sur le site d'un tiers) ;
 * - sinon, « probable » exige le nom ET la commune (ou le code postal) sur le site, et un domaine
 *   qui ressemble au nom (sauf adresse saisie par vous) ; un nom seul ne suffit plus (homonymes).
 */
export async function verifySite(ctx: Ctx, c: CandidateIdentity, home: FetchedPage, opts: { trusted?: boolean } = {}): Promise<{ status: 'verifie' | 'trouve' | null; legal?: FetchedPage; how: string; failure?: VerifyFailure }> {
  if (home.res.status >= 400 || !/html|^$/i.test(home.res.headers['content-type'] ?? 'text/html')) return { status: null, how: `réponse ${home.res.status}`, failure: 'erreur' };
  const url = home.res.url || home.url;
  if (isDirectory(url)) return { status: null, how: `annuaire ou plateforme (${hostOf(url)}) : ce n'est pas le site de l'entreprise`, failure: 'non_correspondant' };
  if (isParkedPage(home.page, home.res.body)) return { status: null, how: 'nom de domaine non utilisé (page parking)', failure: 'parking' };
  const resembles = opts.trusted || domainResembles(url, [c.enseigne, c.name]);
  const sirenOnHome = !!c.siren && sirenRegex(c.siren).test(home.page.text);
  if (sirenOnHome && resembles && isRootish(url)) return { status: 'verifie', how: 'SIREN présent sur la page d\'accueil' };
  if (sirenOnHome && !resembles) return { status: null, how: `fiche de l'entreprise sur un site tiers (${hostOf(url)})`, failure: 'non_correspondant' };
  let legal: FetchedPage | undefined;
  const link = legalLink(home);
  if (link) {
    const r = await getPage(ctx, link, 'Vérification du site (mentions légales)');
    if (!('error' in r) && r.res.status < 400) {
      legal = r;
      if (c.siren && sirenRegex(c.siren).test(r.page.text)) return { status: 'verifie', legal, how: 'SIREN présent dans les mentions légales' };
      if (!resembles && sirensIn(r.page.text).length) return { status: null, legal, how: `mentions légales d'une autre entreprise (${hostOf(url)})`, failure: 'non_correspondant' };
    }
  }
  const hay = fold(`${home.page.title} ${home.page.text.slice(0, 15000)} ${legal?.page.text.slice(0, 15000) ?? ''}`);
  const nameOk = [c.enseigne, c.name].some((n) => {
    const t = n ? tokens(n).filter((x) => !STOP_WORDS.has(x) && x.length >= 3) : [];
    return t.length > 0 && t.every((x) => hay.includes(x));
  });
  const placeOk = (c.city && hay.includes(fold(c.city))) || (c.postal_code && hay.includes(c.postal_code));
  // Cohérence : si le site n'affiche que des codes postaux d'un autre département, c'est probablement un homonyme.
  const dept = c.postal_code ? c.postal_code.slice(0, c.postal_code.startsWith('97') ? 3 : 2) : '';
  const shownCodes = [...new Set((`${home.page.text} ${legal?.page.text ?? ''}`.match(/\b(?:0[1-9]|[1-8]\d|9[0-8])\d{3}\b/g) ?? []))];
  if (dept && !placeOk && shownCodes.length && !shownCodes.some((x) => x.startsWith(dept))) {
    return { status: null, legal, how: `adresse affichée dans un autre département (${shownCodes.slice(0, 3).join(', ')}) : homonyme probable`, failure: 'homonyme' };
  }
  if (nameOk && placeOk && resembles) return { status: 'trouve', legal, how: 'nom et ville présents sur le site' };
  if (nameOk && placeOk) return { status: null, legal, how: `nom et ville présents, mais le domaine (${hostOf(url)}) ne porte pas le nom de l'entreprise : plateforme possible`, failure: 'non_correspondant' };
  // Un nom seul ne suffit plus, même « distinctif » : les recettes ont montré des domaines de
  // nom de famille ou de mot courant sans rapport avec l'entreprise. La commune est exigée.
  if (nameOk && resembles) return { status: null, legal, how: "nom présent mais commune absente du site : homonyme possible", failure: 'homonyme' };
  return { status: null, legal, how: 'le site ne correspond pas à l\'entreprise', failure: 'non_correspondant' };
}

export const OVERPASS_HOSTS = ['overpass-api.de', 'overpass.private.coffee'];

/** Cherche les sites cartographiés dans OpenStreetMap à proximité du siège. */
/** Coupe-circuit : OpenStreetMap (service bénévole) est souvent saturé ; après 2 échecs, on ne l'interroge plus pendant 30 minutes. */
const osmBreaker = { failures: 0, until: 0 };

export function resetOsmBreaker() {
  osmBreaker.failures = 0;
  osmBreaker.until = 0;
}

export async function osmWebsites(ctx: Ctx, c: CandidateIdentity): Promise<string[]> {
  return (await osmLookup(ctx, c)).websites;
}

/** Commerces cartographiés autour du siège portant le nom de l'entreprise : site, téléphone, email. */
export async function osmLookup(ctx: Ctx, c: CandidateIdentity): Promise<OsmContact> {
  const none: OsmContact = { websites: [], phones: [], emails: [] };
  if (c.latitude == null || c.longitude == null) return none;
  if (Date.now() < osmBreaker.until) return none;
  const q = `[out:json][timeout:20];nwr(around:250,${c.latitude.toFixed(6)},${c.longitude.toFixed(6)})["name"][~"^(contact:)?(website|phone|email|mobile)$"~"."];out tags 60;`;
  let res: NetResponse | null = null;
  // Serveur principal, puis serveur miroir si le premier est surchargé (fréquent aux heures de pointe).
  for (const host of OVERPASS_HOSTS) {
    try {
      res = await agentFetch(ctx, { url: `https://${host}/api/interpreter?data=${encodeURIComponent(q)}`, headers: { accept: 'application/json' }, timeout_ms: 12000, min_interval_ms: 2000 }, 'Recherche du site (OpenStreetMap)');
    } catch {
      res = null;
      break; // délai dépassé : inutile d'insister sur le miroir
    }
    if (res.status === 200) break;
  }
  if (!res || res.status !== 200) {
    osmBreaker.failures += 1;
    if (osmBreaker.failures >= 2) {
      osmBreaker.until = Date.now() + 30 * 60000;
      osmBreaker.failures = 0;
    }
    return none;
  }
  osmBreaker.failures = 0;
  let json: any;
  try {
    json = JSON.parse(res.body);
  } catch {
    return none;
  }
  const want = [c.enseigne, c.name].filter(Boolean).map((n) => tokens(n!).filter((x) => !STOP_WORDS.has(x) && x.length >= 3));
  const out: OsmContact = { websites: [], phones: [], emails: [] };
  for (const el of json.elements ?? []) {
    const t = el.tags ?? {};
    const site = t.website ?? t['contact:website'];
    const label = fold(`${t.name ?? ''} ${t.brand ?? ''} ${t.operator ?? ''} ${site ?? ''}`);
    if (!want.some((w) => w.length > 0 && w.every((x) => label.includes(x)))) continue;
    if (site) out.websites.push(/^https?:\/\//.test(site) ? site : `https://${site}`);
    for (const k of ['phone', 'contact:phone', 'mobile', 'contact:mobile']) if (t[k]) out.phones.push(String(t[k]).split(';')[0].trim());
    for (const k of ['email', 'contact:email']) if (t[k]) out.emails.push(String(t[k]).split(';')[0].trim().toLowerCase());
  }
  return { websites: [...new Set(out.websites)].slice(0, 3), phones: [...new Set(out.phones)].slice(0, 2), emails: [...new Set(out.emails)].slice(0, 2) };
}

export async function findWebsite(ctx: Ctx, c: CandidateIdentity, opts: { maxGuesses?: number; onProgress?: (m: string) => void } = {}): Promise<WebsiteResult> {
  let attempts = 0;
  let blocked: { url: string; source: SiteSource } | null = null;
  /** Problèmes rencontrés sur des adresses annoncées par une source (saisie, Google, OpenStreetMap). */
  const issues: { source: SiteSource; url: string; failure: VerifyFailure; how: string }[] = [];
  const found = (v: { status: 'verifie' | 'trouve'; how: string; legal?: FetchedPage }, home: FetchedPage, how: string, source: SiteSource): WebsiteResult => {
    const state: SiteState = v.status === 'verifie' ? 'confirme' : 'probable';
    return { status: v.status, state, source, confidence: v.status === 'verifie' ? 'haute' : 'moyenne', url: home.res.url, how: `${how} — ${v.how}`, home, legal: v.legal, attempts };
  };
  const tryUrl = async (url: string, how: string, source: SiteSource): Promise<WebsiteResult | null | 'dns'> => {
    attempts += 1;
    const home = await getPage(ctx, url, 'Recherche du site');
    const known = source !== 'domaine_deduit';
    if ('error' in home) {
      if (isDnsError(home.error)) {
        if (known) issues.push({ source, url, failure: 'erreur', how: `${how} : nom de domaine introuvable` });
        return 'dns';
      }
      if (known) issues.push({ source, url, failure: 'erreur', how: `${how} : ${home.error.slice(0, 120)}` });
      return null;
    }
    if ([401, 403, 429].includes(home.res.status)) {
      if (!blocked) blocked = { url: home.res.url, source };
      return null;
    }
    const v = await verifySite(ctx, c, home, { trusted: source === 'manuel' });
    if (!v.status) {
      if (known && v.failure) issues.push({ source, url: home.res.url, failure: v.failure, how: `${how} : ${v.how}` });
      return null;
    }
    return found({ status: v.status, how: v.how, legal: v.legal }, home, how, source);
  };
  if (c.website) {
    const src: SiteSource = c.websiteSource === 'google' ? 'google' : 'manuel';
    const r = await tryUrl(/^https?:\/\//.test(c.website) ? c.website : `https://${c.website}`, src === 'google' ? 'site de la fiche Google' : 'site saisi', src);
    if (r && r !== 'dns') return r;
  }
  opts.onProgress?.('Recherche du site dans OpenStreetMap');
  const osm = await osmLookup(ctx, c);
  for (const url of osm.websites) {
    const r = await tryUrl(url, 'OpenStreetMap', 'openstreetmap');
    if (r && r !== 'dns') return { ...r, osm };
  }
  for (const domain of domainGuesses(c.name, c.enseigne, opts.maxGuesses ?? 8, c.city)) {
    opts.onProgress?.(`Essai du domaine ${domain}`);
    let r = await tryUrl(`https://www.${domain}/`, 'nom de domaine déduit', 'domaine_deduit');
    if (r === 'dns') {
      r = await tryUrl(`https://${domain}/`, 'nom de domaine déduit', 'domaine_deduit');
      if (r === 'dns') continue;
    }
    if (!r) r = await tryUrl(`http://${domain}/`, 'nom de domaine déduit', 'domaine_deduit');
    if (r && r !== 'dns') return { ...r, osm };
  }
  const b = blocked as { url: string; source: SiteSource } | null;
  if (b) return { status: 'a_verifier', state: 'protege', source: b.source, confidence: 'faible', url: b.url, how: "le site existe mais refuse les robots : vérifiez-le vous-même", attempts, osm };
  const first = (f: VerifyFailure) => issues.find((i) => i.failure === f);
  const parked = first('parking');
  if (parked) return { status: 'absent', state: 'parking', source: parked.source, confidence: 'moyenne', url: parked.url, how: `${parked.how} (domaine réservé, site pas encore en ligne)`, attempts, osm };
  const contra = first('homonyme') ?? first('non_correspondant');
  if (contra) return { status: 'a_verifier', state: 'contradictoire', source: contra.source, confidence: 'faible', url: contra.url, how: `${contra.how} : vérifiez vous-même`, attempts, osm };
  const err = first('erreur');
  if (err) return { status: 'hors_ligne', state: 'inaccessible', source: err.source, confidence: 'moyenne', url: err.url, how: err.how, attempts, osm };
  return { status: 'absent', state: 'non_trouve', source: 'aucune', confidence: 'faible', url: null, how: "aucun site retrouvé (OpenStreetMap et noms de domaine probables) : ce n'est pas la preuve qu'il n'en existe pas", attempts, osm };
}
