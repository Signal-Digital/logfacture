/**
 * Audit SEO et technique d'un site (quelques pages, robots.txt respecté),
 * complété par Google PageSpeed Insights (gratuit) quand il répond.
 * Chaque constat est relié à l'une de vos prestations et dispose d'une
 * formulation simple, reprise dans les messages.
 */
import type { Db } from '@/lib/db';
import type { Ctx } from '../context';
import type { ProspectingSettings } from '../settings';
import { agentFetch } from './net';
import { detectCms, jsDependence, outdatedCms, parseRobots, robotsAllows, parseHtml } from './html';
import type { FetchedPage } from './website';

export type FindingCategory = 'seo' | 'technique' | 'performance' | 'mobile' | 'securite' | 'legal' | 'contenu';
export type Severity = 'info' | 'mineur' | 'important' | 'critique';

export interface FindingDef {
  category: FindingCategory;
  severity: Severity;
  label: string;
  /** Formulation pour le prospect (commence par une minuscule, sans point final). */
  pitch: string;
  service: string;
}

export const FINDINGS: Record<string, FindingDef> = {
  no_website: { category: 'contenu', severity: 'critique', label: 'Aucun site Internet trouvé', pitch: "je n'ai pas trouvé de site Internet pour votre entreprise : un site simple aiderait vos futurs clients à vous trouver sur Google", service: 'Création de site' },
  site_down: { category: 'technique', severity: 'critique', label: 'Site inaccessible ou en erreur', pitch: "votre site ne s'affiche pas correctement (erreur à l'ouverture)", service: 'Maintenance et sécurité' },
  no_https: { category: 'securite', severity: 'important', label: 'Pas de HTTPS', pitch: 'votre site n\'est pas sécurisé (pas de HTTPS) : les navigateurs affichent « Non sécurisé » à vos visiteurs', service: 'Maintenance et sécurité' },
  no_https_redirect: { category: 'securite', severity: 'mineur', label: 'Pas de redirection automatique vers HTTPS', pitch: 'la version non sécurisée de votre site reste accessible', service: 'Maintenance et sécurité' },
  mixed_content: { category: 'securite', severity: 'mineur', label: 'Contenu mixte (ressources en http)', pitch: 'certains éléments de votre site sont chargés de façon non sécurisée', service: 'Maintenance et sécurité' },
  no_viewport: { category: 'mobile', severity: 'critique', label: "Site non adapté aux mobiles (pas de balise viewport)", pitch: "votre site n'est pas adapté aux téléphones, alors que la majorité de vos visiteurs viennent d'un mobile", service: 'Refonte du site' },
  slow_server: { category: 'performance', severity: 'important', label: 'Temps de réponse élevé', pitch: 'votre site met du temps à répondre, ce qui fait partir une partie des visiteurs', service: 'Performance' },
  heavy_page: { category: 'performance', severity: 'mineur', label: "Page d'accueil très lourde", pitch: "votre page d'accueil est lourde à charger", service: 'Performance' },
  psi_perf_low: { category: 'performance', severity: 'important', label: 'Performance mobile faible (PageSpeed)', pitch: 'Google attribue une note de performance mobile faible à votre site', service: 'Performance' },
  psi_seo_low: { category: 'seo', severity: 'mineur', label: 'Score SEO PageSpeed perfectible', pitch: 'Google relève des défauts de référencement de base sur votre site', service: 'Optimisation SEO' },
  noindex: { category: 'seo', severity: 'critique', label: 'Page bloquée pour Google (noindex)', pitch: "votre page d'accueil demande à Google de ne pas l'afficher dans ses résultats", service: 'Optimisation SEO' },
  no_title: { category: 'seo', severity: 'important', label: 'Titre de page absent', pitch: "votre page d'accueil n'a pas de titre pour Google", service: 'Optimisation SEO' },
  bad_title: { category: 'seo', severity: 'mineur', label: 'Titre de page trop court ou trop long', pitch: "le titre de votre page d'accueil n'est pas optimisé pour Google (ni votre métier ni votre ville)", service: 'Optimisation SEO' },
  no_meta_description: { category: 'seo', severity: 'mineur', label: 'Description (meta) absente', pitch: "votre site n'a pas de description pour les résultats Google", service: 'Optimisation SEO' },
  no_h1: { category: 'seo', severity: 'mineur', label: 'Titre principal (H1) absent', pitch: "votre page d'accueil n'a pas de titre principal lisible par Google", service: 'Optimisation SEO' },
  many_h1: { category: 'seo', severity: 'info', label: 'Plusieurs titres H1', pitch: 'la structure des titres de votre page est confuse pour Google', service: 'Optimisation SEO' },
  thin_content: { category: 'seo', severity: 'important', label: 'Très peu de texte sur la page d\'accueil', pitch: "votre page d'accueil contient très peu de texte, Google a du mal à comprendre ce que vous proposez", service: 'Optimisation SEO' },
  no_local_signal: { category: 'seo', severity: 'mineur', label: 'Ville absente du titre et du texte', pitch: "votre ville n'apparaît pas clairement sur votre site, ce qui pénalise les recherches locales (« votre métier + ville »)", service: 'Optimisation SEO' },
  img_alt: { category: 'seo', severity: 'mineur', label: 'Images sans texte alternatif', pitch: 'vos images ne sont pas décrites pour Google', service: 'Optimisation SEO' },
  no_sitemap: { category: 'seo', severity: 'mineur', label: 'Plan du site (sitemap.xml) absent', pitch: "Google ne dispose pas d'un plan de votre site pour l'indexer", service: 'Optimisation SEO' },
  no_structured_data: { category: 'seo', severity: 'info', label: 'Pas de données structurées', pitch: 'vos informations (adresse, horaires, avis) ne sont pas balisées pour Google', service: 'Optimisation SEO' },
  no_canonical: { category: 'seo', severity: 'info', label: 'Balise canonical absente', pitch: 'des doublons de pages peuvent gêner votre référencement', service: 'Optimisation SEO' },
  no_lang: { category: 'seo', severity: 'info', label: 'Langue de la page non déclarée', pitch: 'la langue de votre site n\'est pas déclarée', service: 'Optimisation SEO' },
  old_copyright: { category: 'contenu', severity: 'info', label: 'Mention de copyright ancienne', pitch: "la mention de copyright de votre site indique une année ancienne (simple détail à actualiser)", service: 'Refonte du site' },
  outdated_cms: { category: 'securite', severity: 'important', label: 'CMS ancien (failles de sécurité possibles)', pitch: 'votre site tourne sur une version ancienne de son logiciel, exposée aux failles de sécurité', service: 'Maintenance et sécurité' },
  site_builder: { category: 'technique', severity: 'info', label: 'Site réalisé avec un outil en ligne', pitch: 'votre site est construit avec un outil en ligne qui limite le référencement et les évolutions', service: 'Refonte du site' },
  no_contact: { category: 'contenu', severity: 'important', label: 'Ni formulaire ni email de contact', pitch: "il n'est pas simple de vous contacter depuis votre site (ni formulaire ni email visible)", service: 'Refonte du site' },
  no_legal: { category: 'legal', severity: 'important', label: 'Mentions légales introuvables', pitch: 'je ne trouve pas de mentions légales sur votre site, pourtant obligatoires', service: 'Mise en conformité' },
  no_cookie_consent: { category: 'legal', severity: 'important', label: 'Mesure d\'audience sans bandeau de consentement', pitch: 'votre site utilise des cookies de mesure d\'audience sans demander le consentement des visiteurs (obligation CNIL)', service: 'Mise en conformité' },
  no_favicon: { category: 'contenu', severity: 'info', label: 'Pas d\'icône de site (favicon)', pitch: "votre site n'a pas d'icône dans les onglets et les résultats Google", service: 'Refonte du site' },
  google_few_reviews: { category: 'contenu', severity: 'mineur', label: "Peu d'avis Google", pitch: "votre fiche Google compte encore peu d'avis, alors que c'est l'un des premiers critères de choix de vos futurs clients", service: 'Optimisation SEO' },
  google_low_rating: { category: 'contenu', severity: 'important', label: 'Note Google perfectible', pitch: 'votre note Google pourrait être valorisée en sollicitant davantage vos clients satisfaits et en répondant aux avis', service: 'Optimisation SEO' },
  no_og: { category: 'contenu', severity: 'info', label: 'Partage sur les réseaux non optimisé', pitch: 'le partage de votre site sur Facebook ou LinkedIn n\'affiche pas d\'aperçu soigné', service: 'Optimisation SEO' },
};

export const SEVERITY_ORDER: Record<Severity, number> = { critique: 4, important: 3, mineur: 2, info: 1 };

/**
 * Fiabilité d'un constat :
 * - confirme : mesuré ou lu directement (balise présente ou absente du HTML servi, PageSpeed mobile…) ;
 * - probable : déduit (texte, ville du siège…) ;
 * - non_confirme : mesure inadaptée (lenteur mesurée une fois depuis votre connexion), indice faible
 *   (année de copyright) ou audit partiel (site affiché par JavaScript).
 * Seuls les constats « confirme » d'un site confirmé peuvent servir dans un message commercial.
 */
export type FindingConfidence = 'confirme' | 'probable' | 'non_confirme';

export const CONFIDENCE_LABELS: Record<FindingConfidence, string> = { confirme: 'confirmé', probable: 'probable', non_confirme: 'non confirmé' };

export interface Finding {
  code: string;
  category: FindingCategory;
  severity: Severity;
  message: string;
  evidence?: string;
  service: string;
  /** Page où le constat a été fait. */
  url?: string | null;
  /** Date du constat (ISO). */
  observed_at?: string | null;
  /** NULL pour les constats antérieurs à cette information : inconnue, donc non exploitable. */
  confidence?: FindingConfidence | null;
}

/** Constats dont la mesure ne permet jamais d'affirmer quoi que ce soit au prospect. */
const NEVER_CONFIRMED = new Set(['slow_server', 'heavy_page', 'old_copyright']);
/** Constats déduits (indices), jamais certains. */
const INFERRED = new Set(['no_local_signal', 'no_legal', 'no_contact', 'no_cookie_consent', 'thin_content', 'img_alt']);
/** Constats qui portent sur le contenu affiché : faux si la page est construite par JavaScript. */
const RENDERED_CONTENT = new Set(['thin_content', 'no_h1', 'many_h1', 'no_contact', 'no_legal', 'img_alt', 'no_local_signal', 'no_structured_data', 'no_og', 'no_canonical', 'no_cookie_consent']);

/** Fiabilité d'un constat d'audit selon sa nature et l'état de l'audit. */
export function findingConfidence(code: string, opts: { partial: boolean }): FindingConfidence {
  if (NEVER_CONFIRMED.has(code)) return 'non_confirme';
  if (opts.partial && RENDERED_CONTENT.has(code)) return 'non_confirme';
  if (INFERRED.has(code)) return 'probable';
  return 'confirme';
}

/**
 * Constats utilisables dans un message commercial : confirmés, sur un site confirmé.
 * Les constats sans niveau de confiance connu (audits antérieurs) ne sont jamais utilisés.
 */
export function exploitableFindings<T extends Pick<Finding, 'confidence'>>(findings: T[], siteState: string | null | undefined): T[] {
  if (siteState !== 'confirme') return [];
  return findings.filter((f) => f.confidence === 'confirme');
}

export interface AuditData {
  url: string;
  final_url: string;
  http_status: number;
  https: boolean;
  response_ms: number;
  bytes: number;
  cms: string | null;
  mobile_viewport: boolean;
  title: string;
  meta_description: string;
  h1: string[];
  word_count: number;
  pages: { url: string; status: number; title: string }[];
  emails: string[];
  phones: string[];
  sitemap: boolean | null;
  robots: boolean | null;
  pagespeed: { performance: number | null; seo: number | null; accessibility: number | null; lcp_ms: number | null; cls: number | null } | null;
  pagespeed_error?: string;
  /** Audit partiel (contenu affiché par JavaScript, non lu) : raison. */
  partial?: string | null;
  social: { facebook?: string; instagram?: string; linkedin?: string };
}

export function finding(code: string, evidence?: string): Finding {
  const d = FINDINGS[code];
  return { code, category: d.category, severity: d.severity, message: d.label, evidence, service: d.service };
}

const ANALYTICS = /googletagmanager\.com|google-analytics\.com|gtag\(|analytics\.js|facebook\.net\/.*fbevents|connect\.facebook\.net|hotjar/i;
const CONSENT = /tarteaucitron|cookiebot|axeptio|didomi|onetrust|cookieyes|complianz|cookie-law-info|cookie-notice|iubenda|quantcast|klaro|orejime|cmplz|cookie_consent|consentmanager|termly|usercentrics|borlabs|moove_gdpr|gdpr-cookie|rgpd/i;

/** Analyse la page d'accueil (et pages complémentaires) déjà téléchargées. Pure : sans réseau. */
export function analysePages(home: FetchedPage, extra: FetchedPage[], ctx: { city: string | null; todayYear: number; httpsRedirect: boolean | null; sitemap: boolean | null; now?: string }): { findings: Finding[]; data: Omit<AuditData, 'pagespeed' | 'sitemap' | 'robots'>; partial: string | null } {
  const p = home.page;
  const f: Finding[] = [];
  const url = home.res.url;
  const partial = jsDependence(p);
  const https = url.startsWith('https://');
  if (home.res.status >= 400) f.push(finding('site_down', `code ${home.res.status}`));
  if (!https) f.push(finding('no_https', url));
  else if (ctx.httpsRedirect === false) f.push(finding('no_https_redirect'));
  if (https && p.mixedContent > 0) f.push(finding('mixed_content', `${p.mixedContent} ressource(s)`));
  if (!/width\s*=\s*device-width/i.test(p.viewport)) f.push(finding('no_viewport'));
  if (home.res.elapsed_ms > 2500) f.push(finding('slow_server', `${(home.res.elapsed_ms / 1000).toFixed(1)} s`));
  if (home.res.bytes > 3_000_000) f.push(finding('heavy_page', `${Math.round(home.res.bytes / 1_000_000)} Mo de HTML`));
  if (/noindex/.test(p.metaRobots) || /noindex/i.test(home.res.headers['x-robots-tag'] ?? '')) f.push(finding('noindex'));
  if (!p.title) f.push(finding('no_title'));
  else if (p.title.length < 15 || p.title.length > 70) f.push(finding('bad_title', `« ${p.title} » (${p.title.length} caractères)`));
  if (!p.metaDescription) f.push(finding('no_meta_description'));
  if (!p.h1.length) f.push(finding('no_h1'));
  else if (p.h1.length > 1) f.push(finding('many_h1', `${p.h1.length} titres H1`));
  if (p.wordCount < 250) f.push(finding('thin_content', `${p.wordCount} mots`));
  if (ctx.city) {
    const c = ctx.city.toLowerCase();
    if (!p.title.toLowerCase().includes(c) && !p.text.toLowerCase().includes(c)) f.push(finding('no_local_signal', ctx.city));
  }
  if (p.images >= 3 && p.imagesWithoutAlt / p.images > 0.3) f.push(finding('img_alt', `${p.imagesWithoutAlt} image(s) sur ${p.images}`));
  if (ctx.sitemap === false) f.push(finding('no_sitemap'));
  if (!p.hasJsonLd) f.push(finding('no_structured_data'));
  if (!p.canonical) f.push(finding('no_canonical'));
  if (!p.lang) f.push(finding('no_lang'));
  if (p.copyrightYear && p.copyrightYear <= ctx.todayYear - 3) f.push(finding('old_copyright', `© ${p.copyrightYear}`));
  const cms = detectCms(home.res.body, home.res.headers, p.generator);
  const old = outdatedCms(p.generator);
  if (old) f.push(finding('outdated_cms', old));
  if (cms && /wix|jimdo|weebly|site123|godaddy|duda/i.test(cms)) f.push(finding('site_builder', cms));
  const all = [home, ...extra];
  const emails = [...new Set(all.flatMap((x) => x.page.emails))];
  const phones = [...new Set(all.flatMap((x) => x.page.phones))];
  if (!all.some((x) => x.page.hasForm) && !emails.length) f.push(finding('no_contact'));
  const hasLegal = all.some((x) => /mentions\s+l[ée]gales|informations\s+l[ée]gales|[ée]diteur\s+du\s+site|h[ée]bergeur/i.test(x.page.text)) || p.links.some((l) => /mentions|l[ée]gal/i.test(`${l.text} ${l.href}`));
  if (!hasLegal) f.push(finding('no_legal'));
  const rawAll = all.map((x) => x.res.body.slice(0, 400000)).join('\n');
  if (ANALYTICS.test(rawAll) && !CONSENT.test(rawAll)) f.push(finding('no_cookie_consent'));
  if (!p.hasFavicon) f.push(finding('no_favicon'));
  if (!p.hasOpenGraph) f.push(finding('no_og'));
  const social: AuditData['social'] = {};
  for (const l of p.links) {
    if (!social.facebook && /facebook\.com\/(?!sharer|share|dialog)/i.test(l.href)) social.facebook = l.href;
    if (!social.instagram && /instagram\.com\//i.test(l.href)) social.instagram = l.href;
    if (!social.linkedin && /linkedin\.com\/(company|in)\//i.test(l.href)) social.linkedin = l.href;
  }
  const at = ctx.now ?? new Date().toISOString();
  for (const x of f) {
    x.url = x.url ?? url;
    x.observed_at = at;
    x.confidence = findingConfidence(x.code, { partial: !!partial });
  }
  return {
    partial,
    findings: f,
    data: {
      url: home.url,
      final_url: url,
      http_status: home.res.status,
      https,
      response_ms: home.res.elapsed_ms,
      bytes: home.res.bytes,
      cms,
      mobile_viewport: /width\s*=\s*device-width/i.test(p.viewport),
      title: p.title,
      meta_description: p.metaDescription,
      h1: p.h1.slice(0, 3),
      word_count: p.wordCount,
      pages: all.map((x) => ({ url: x.res.url, status: x.res.status, title: x.page.title })),
      emails,
      phones,
      social,
    },
  };
}

/** Pages internes les plus utiles à analyser (contact, services, à propos). */
export function pickInternalLinks(home: FetchedPage, max: number): string[] {
  const base = new URL(home.res.url);
  const scored: { url: string; score: number }[] = [];
  for (const l of home.page.links) {
    let u: URL;
    try {
      u = new URL(l.href, base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) continue;
    if (/\.(pdf|jpe?g|png|gif|webp|zip|docx?|xlsx?|mp4|svg)$/i.test(u.pathname)) continue;
    u.hash = '';
    const s = `${l.text} ${u.pathname}`.toLowerCase();
    let score = 0;
    if (/contact/.test(s)) score += 5;
    if (/mentions|l[ée]gal/.test(s)) score += 4;
    if (/service|prestation|offre|tarif|produit|savoir|activit|nos-/.test(s)) score += 3;
    if (/propos|qui-sommes|equipe|histoire|about/.test(s)) score += 2;
    if (score === 0) continue;
    if (u.toString() === base.toString()) continue;
    scored.push({ url: u.toString(), score });
  }
  const seen = new Set<string>();
  return scored
    .sort((a, b) => b.score - a.score)
    .filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true)))
    .slice(0, max)
    .map((x) => x.url);
}

async function fetchText(ctx: Ctx, url: string, purpose: string, s: ProspectingSettings) {
  try {
    return await agentFetch(ctx, { url, headers: { 'accept-language': 'fr-FR,fr;q=0.9' }, timeout_ms: 12000, max_bytes: 2_000_000, min_interval_ms: s.crawl_delay_ms }, purpose);
  } catch {
    return null;
  }
}

/** PageSpeed Insights (gratuit, sans clé, quota limité) : performance, SEO, accessibilité en mobile. */
export async function pageSpeed(ctx: Ctx, url: string, key = ''): Promise<{ data: AuditData['pagespeed']; error?: string }> {
  const api = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=mobile&category=performance&category=seo&category=accessibility&locale=fr${key ? `&key=${encodeURIComponent(key)}` : ''}`;
  try {
    // V2 (lot 2) : clé enregistrée dans le trousseau du système, ajoutée côté natif (jamais lue par l'interface).
    const viaKeychain = !key && !!ctx.services?.pageSpeedFetch && (await ctx.services.secretHas('pagespeed_api_key').catch(() => false));
    const net = viaKeychain ? { ...ctx, net: { fetch: ctx.services!.pageSpeedFetch! } } : ctx;
    const res = await agentFetch(net, { url: api, headers: { accept: 'application/json' }, timeout_ms: 60000, max_bytes: 5_000_000, min_interval_ms: 1500 }, 'Mesure PageSpeed (Google)');
    if (res.status === 429) return { data: null, error: 'quota gratuit PageSpeed atteint' };
    if (res.status !== 200) return { data: null, error: `PageSpeed : code ${res.status}` };
    const j = JSON.parse(res.body);
    const cat = j.lighthouseResult?.categories ?? {};
    const au = j.lighthouseResult?.audits ?? {};
    const pct = (x: any) => (typeof x?.score === 'number' ? Math.round(x.score * 100) : null);
    return {
      data: {
        performance: pct(cat.performance),
        seo: pct(cat.seo),
        accessibility: pct(cat.accessibility),
        lcp_ms: typeof au['largest-contentful-paint']?.numericValue === 'number' ? Math.round(au['largest-contentful-paint'].numericValue) : null,
        cls: typeof au['cumulative-layout-shift']?.numericValue === 'number' ? Math.round(au['cumulative-layout-shift'].numericValue * 1000) / 1000 : null,
      },
    };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message.slice(0, 200) : 'PageSpeed indisponible' };
  }
}

export interface AuditResult {
  findings: Finding[];
  data: AuditData;
}

/** Audit complet d'un site dont la page d'accueil a déjà été téléchargée. */
export async function auditSite(ctx: Ctx, home: FetchedPage, legal: FetchedPage | undefined, s: ProspectingSettings, city: string | null, opts: { pagespeed?: boolean; onProgress?: (m: string) => void } = {}): Promise<AuditResult> {
  const origin = new URL(home.res.url).origin;
  opts.onProgress?.('Lecture de robots.txt et du plan du site');
  const robotsRes = await fetchText(ctx, `${origin}/robots.txt`, 'Audit du site (robots.txt)', s);
  const robots = robotsRes && robotsRes.status === 200 && !/<html/i.test(robotsRes.body.slice(0, 500)) ? parseRobots(robotsRes.body) : { disallow: [], allow: [], sitemaps: [], crawlDelay: null };
  let sitemap: boolean | null = robots.sitemaps.length > 0 ? true : null;
  if (!sitemap) {
    const sm = await fetchText(ctx, `${origin}/sitemap.xml`, 'Audit du site (sitemap)', s);
    sitemap = sm ? sm.status === 200 && /<(urlset|sitemapindex)/i.test(sm.body.slice(0, 3000)) : null;
    if (sitemap === false) {
      const smi = await fetchText(ctx, `${origin}/sitemap_index.xml`, 'Audit du site (sitemap)', s);
      if (smi && smi.status === 200 && /<(urlset|sitemapindex)/i.test(smi.body.slice(0, 3000))) sitemap = true;
    }
  }
  let httpsRedirect: boolean | null = null;
  if (home.res.url.startsWith('https://')) {
    const plain = await fetchText(ctx, home.res.url.replace(/^https:/, 'http:'), 'Audit du site (redirection HTTPS)', s);
    if (plain) httpsRedirect = plain.url.startsWith('https://');
  }
  const extra: FetchedPage[] = legal ? [legal] : [];
  const max = Math.max(0, s.max_pages_per_site - 1 - extra.length);
  for (const u of pickInternalLinks(home, max + 2)) {
    if (extra.length >= max + (legal ? 1 : 0)) break;
    if (extra.some((x) => x.res.url === u)) continue;
    if (!robotsAllows(robots, new URL(u).pathname)) continue;
    opts.onProgress?.(`Analyse de ${new URL(u).pathname}`);
    const r = await fetchText(ctx, u, 'Audit du site (page)', s);
    if (r && r.status < 400 && /html/i.test(r.headers['content-type'] ?? 'text/html')) extra.push({ url: u, res: r, page: parseHtml(r.body) });
  }
  const base = analysePages(home, extra, { city, todayYear: new Date().getFullYear(), httpsRedirect, sitemap });
  const findings = [...base.findings];
  let ps: AuditData['pagespeed'] = null;
  let psErr: string | undefined;
  if (opts.pagespeed && s.pagespeed_enabled) {
    opts.onProgress?.('Mesure PageSpeed (Google)');
    const r = await pageSpeed(ctx, home.res.url, s.pagespeed_api_key.trim());
    ps = r.data;
    psErr = r.error;
    const at = new Date().toISOString();
    const psi = (code: string, evidence: string): Finding => ({ ...finding(code, evidence), url: home.res.url, observed_at: at, confidence: 'confirme' });
    if (ps?.performance != null && ps.performance < 50) findings.push(psi('psi_perf_low', `${ps.performance}/100 sur mobile (PageSpeed)${ps.lcp_ms != null ? `, affichage principal en ${(ps.lcp_ms / 1000).toFixed(1)} s` : ''}`));
    if (ps?.seo != null && ps.seo < 80) findings.push(psi('psi_seo_low', `${ps.seo}/100 (PageSpeed)`));
  }
  findings.sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity]);
  return { findings, data: { ...base.data, sitemap, robots: robotsRes ? robotsRes.status === 200 : null, pagespeed: ps, pagespeed_error: psErr, partial: base.partial } };
}

export async function saveAudit(db: Db, candidateId: number, a: AuditResult | null, noSiteUrl?: string): Promise<number> {
  return db.tx(async (t) => {
    const old = await t.all<{ id: number }>('SELECT id FROM site_audits WHERE candidate_id = ?', [candidateId]);
    for (const o of old) await t.run('DELETE FROM site_audits WHERE id = ?', [o.id]);
    const findings = a?.findings ?? [finding('no_website')];
    const d = a?.data;
    const r = await t.run(
      'INSERT INTO site_audits (candidate_id, url, final_url, http_status, https, response_ms, cms, mobile_viewport, data, pagespeed, partial, partial_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [candidateId, d?.url ?? noSiteUrl ?? '', d?.final_url ?? null, d?.http_status ?? null, d ? (d.https ? 1 : 0) : null, d?.response_ms ?? null, d?.cms ?? null, d ? (d.mobile_viewport ? 1 : 0) : null, JSON.stringify(d ?? {}), d?.pagespeed ? JSON.stringify(d.pagespeed) : null, d ? (d.partial ? 1 : 0) : null, d?.partial ?? null],
    );
    for (const f of findings) await insertFinding(t, r.lastInsertId, f);
    return r.lastInsertId;
  });
}

/** Ajoute des constats à l'audit le plus récent (signaux Google). */
export async function addFindings(db: Db, candidateId: number, findings: Finding[]): Promise<void> {
  const a = await db.get<{ id: number }>('SELECT id FROM site_audits WHERE candidate_id = ? ORDER BY id DESC LIMIT 1', [candidateId]);
  if (!a) return;
  for (const f of findings) await insertFinding(db, a.id, f);
}

async function insertFinding(db: Db, auditId: number, f: Finding): Promise<void> {
  await db.run(
    'INSERT INTO audit_findings (audit_id, code, category, severity, message, evidence, service, url, observed_at, confidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [auditId, f.code, f.category, f.severity, f.message, f.evidence ?? null, f.service, f.url ?? null, f.observed_at ?? null, f.confidence ?? null],
  );
}

export async function loadAudit(db: Db, candidateId: number): Promise<{ audit: any; data: AuditData | null; findings: Finding[] } | null> {
  const audit = await db.get<any>('SELECT * FROM site_audits WHERE candidate_id = ? ORDER BY id DESC LIMIT 1', [candidateId]);
  if (!audit) return null;
  const findings = await db.all<Finding>('SELECT code, category, severity, message, evidence, service, url, observed_at, confidence FROM audit_findings WHERE audit_id = ? ORDER BY id', [audit.id]);
  let data: AuditData | null = null;
  try {
    const d = JSON.parse(audit.data);
    data = d && d.url ? d : null;
  } catch {
    data = null;
  }
  findings.sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity]);
  return { audit, data, findings };
}
