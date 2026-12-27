/**
 * Analyse légère du HTML (sans navigateur ni dépendance) : suffisante pour
 * un audit SEO / technique. Fonctionne à l'identique dans l'application et
 * dans les tests.
 */

export interface PageLink {
  href: string;
  text: string;
}

export interface ParsedPage {
  title: string;
  metaDescription: string;
  metaRobots: string;
  viewport: string;
  canonical: string;
  lang: string;
  generator: string;
  h1: string[];
  h2Count: number;
  images: number;
  imagesWithoutAlt: number;
  links: PageLink[];
  scripts: string[];
  hasJsonLd: boolean;
  jsonLdTypes: string[];
  hasOpenGraph: boolean;
  hasForm: boolean;
  emails: string[];
  phones: string[];
  text: string;
  wordCount: number;
  copyrightYear: number | null;
  mixedContent: number;
  hasFavicon: boolean;
  /** Nombre de balises <script> (externes et intégrées). */
  scriptTags: number;
  /** Signature d'une application dont le contenu est affiché par JavaScript (racine vide, « activez JavaScript »…). */
  appShell: boolean;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', copy: '©', hellip: '…', ndash: '–', mdash: '—', oelig: 'œ', Eacute: 'É' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m;
  });
}

function clean(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '').trim() : '';
}

function tags(html: string, name: string): string[] {
  return html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];
}

function meta(html: string, key: string, by: 'name' | 'property' = 'name'): string {
  for (const t of tags(html, 'meta')) if (attr(t, by).toLowerCase() === key) return attr(t, 'content');
  return '';
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONE_RE = /(?:\+33\s?[1-9]|\b0[1-9])(?:[\s.-]?\d{2}){4}\b/g;
const IGNORED_EMAIL = /\.(png|jpe?g|gif|webp|svg)$|@(sentry|example|exemple|domain|email|wixpress)\.|^(no-?reply|nepasrepondre)/i;

const APP_SHELL = /<div[^>]+id\s*=\s*["'](root|app|__next|__nuxt|q-app|svelte)["'][^>]*>\s*<\/div>|\sng-version=|data-reactroot|<noscript[^>]*>[^<]{0,300}(javascript|js)[^<]{0,300}<\/noscript>|window\.__NUXT__|__NEXT_DATA__/i;

/**
 * Le contenu de la page dépend-il de JavaScript (non exécuté par l'analyse) ?
 * Dans ce cas, l'audit du contenu est partiel : texte, titres, formulaires et liens peuvent manquer.
 */
export function jsDependence(p: Pick<ParsedPage, 'wordCount' | 'scriptTags' | 'appShell' | 'h1'>): string | null {
  if (p.appShell && p.wordCount < 300) return 'page construite par JavaScript (application) : contenu non lu par l\'analyse';
  if (p.wordCount < 80 && p.scriptTags >= 3) return `très peu de texte (${p.wordCount} mots) et ${p.scriptTags} scripts : contenu probablement affiché par JavaScript`;
  if (p.wordCount < 30 && !p.h1.length && p.scriptTags >= 1) return 'page presque vide en HTML : contenu probablement affiché par JavaScript';
  return null;
}

export function parseHtml(html: string): ParsedPage {
  const noComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const scriptsSrc = tags(noComments, 'script').map((t) => attr(t, 'src')).filter(Boolean);
  const jsonLdBlocks = [...noComments.matchAll(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const jsonLdTypes: string[] = [];
  for (const b of jsonLdBlocks) for (const m of b.matchAll(/"@type"\s*:\s*"([^"]+)"/g)) jsonLdTypes.push(m[1]);
  const body = noComments
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
  const titleM = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => clean(m[1])).filter(Boolean);
  const imgs = tags(body, 'img');
  const links: PageLink[] = [...body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: attr(`<a ${m[1]}>`, 'href'), text: clean(m[2]).slice(0, 120) })).filter((l) => l.href);
  const bodyOnly = (body.match(/<body[\s\S]*<\/body>/i)?.[0] ?? body).replace(/<head[\s\S]*?<\/head>/i, ' ');
  const text = clean(bodyOnly);
  const emails = new Set<string>();
  for (const l of links) if (/^mailto:/i.test(l.href)) emails.add(decodeURIComponent(l.href.slice(7).split('?')[0]).trim().toLowerCase());
  for (const m of text.matchAll(EMAIL_RE)) emails.add(m[0].toLowerCase());
  const phones = new Set<string>();
  for (const l of links) if (/^tel:/i.test(l.href)) phones.add(l.href.slice(4).replace(/[^\d+]/g, ''));
  for (const m of text.matchAll(PHONE_RE)) phones.add(m[0].replace(/[^\d+]/g, ''));
  const years = [...text.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?((?:19|20)\d{2})/gi)].map((m) => Number(m[1]));
  const htmlTag = tags(noComments, 'html')[0] ?? '';
  const linkTags = tags(noComments, 'link');
  return {
    title: titleM ? clean(titleM[1]) : '',
    metaDescription: meta(noComments, 'description'),
    metaRobots: meta(noComments, 'robots').toLowerCase(),
    viewport: meta(noComments, 'viewport'),
    canonical: attr(linkTags.find((t) => attr(t, 'rel').toLowerCase() === 'canonical') ?? '', 'href'),
    lang: attr(htmlTag, 'lang'),
    generator: meta(noComments, 'generator'),
    h1,
    h2Count: (body.match(/<h2\b/gi) ?? []).length,
    images: imgs.length,
    imagesWithoutAlt: imgs.filter((t) => !/\salt\s*=/i.test(t)).length,
    links,
    scripts: scriptsSrc,
    hasJsonLd: jsonLdBlocks.length > 0,
    jsonLdTypes,
    hasOpenGraph: !!meta(noComments, 'og:title', 'property'),
    hasForm: /<form\b/i.test(body),
    emails: [...emails].filter((e) => !IGNORED_EMAIL.test(e)).slice(0, 10),
    phones: [...phones].filter((p) => p.replace(/\D/g, '').length >= 10).slice(0, 5),
    text: text.slice(0, 20000),
    wordCount: text ? text.split(/\s+/).length : 0,
    copyrightYear: years.length ? Math.max(...years) : null,
    mixedContent: (noComments.match(/\s(?:src|href)\s*=\s*["']http:\/\/[^"']+\.(?:js|css|png|jpe?g|gif|webp)/gi) ?? []).length,
    hasFavicon: linkTags.some((t) => /icon/i.test(attr(t, 'rel'))),
    scriptTags: tags(noComments, 'script').length,
    appShell: APP_SHELL.test(noComments),
  };
}

/** Plateforme ou CMS détecté à partir des signatures connues. */
export function detectCms(html: string, headers: Record<string, string>, generator: string): string | null {
  const g = generator.toLowerCase();
  const h = html.slice(0, 300000);
  const checks: [string, RegExp][] = [
    ['WordPress', /wp-content\/|wp-includes\//i],
    ['Wix', /static\.wixstatic\.com|wix\.com\/|X-Wix/i],
    ['Shopify', /cdn\.shopify\.com/i],
    ['Squarespace', /squarespace\.com|static1\.squarespace/i],
    ['Jimdo', /jimdo/i],
    ['Webflow', /webflow\.(com|io)|data-wf-page/i],
    ['PrestaShop', /prestashop/i],
    ['Joomla', /\/media\/jui\/|joomla/i],
    ['Drupal', /drupal\.settings|\/sites\/default\/files/i],
    ['Weebly', /weebly\.com/i],
    ['Site123', /site123/i],
    ['GoDaddy', /img1\.wsimg\.com/i],
    ['Duda', /dudaone|multiscreensite/i],
  ];
  if (g) {
    const named = checks.find(([n]) => g.includes(n.toLowerCase()));
    if (named) return generator;
  }
  for (const [name, re] of checks) if (re.test(h)) return name;
  if (headers['x-powered-by'] && /wix/i.test(headers['x-powered-by'])) return 'Wix';
  return generator || null;
}

/** Version majeure de WordPress / Joomla trop ancienne d'après la balise generator. */
export function outdatedCms(generator: string): string | null {
  const wp = generator.match(/wordpress\s+(\d+)\.(\d+)/i);
  if (wp && (Number(wp[1]) < 6)) return `WordPress ${wp[1]}.${wp[2]}`;
  const jo = generator.match(/joomla!?\s*(\d+(?:\.\d+)?)/i);
  if (jo && Number(jo[1]) < 4) return `Joomla ${jo[1]}`;
  return null;
}

/** Règles robots.txt applicables à notre agent (groupe « * » ou « SignalDesk »). */
export function parseRobots(txt: string): { disallow: string[]; allow: string[]; sitemaps: string[]; crawlDelay: number | null } {
  const groups: { agents: string[]; disallow: string[]; allow: string[]; delay: number | null }[] = [];
  const sitemaps: string[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'sitemap') { sitemaps.push(val); continue; }
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], disallow: [], allow: [], delay: null }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'disallow' && val) cur.disallow.push(val);
    if (key === 'allow' && val) cur.allow.push(val);
    if (key === 'crawl-delay' && Number.isFinite(Number(val))) cur.delay = Number(val);
  }
  const mine = groups.find((g) => g.agents.some((a) => a.includes('signaldesk'))) ?? groups.find((g) => g.agents.includes('*'));
  return { disallow: mine?.disallow ?? [], allow: mine?.allow ?? [], sitemaps, crawlDelay: mine?.delay ?? null };
}

export function robotsAllows(rules: { disallow: string[]; allow: string[] }, path: string): boolean {
  const match = (pattern: string) => {
    const re = new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    return re.test(path);
  };
  let best = { len: -1, allow: true };
  for (const p of rules.allow) if (match(p) && p.length > best.len) best = { len: p.length, allow: true };
  for (const p of rules.disallow) if (match(p) && p.length > best.len) best = { len: p.length, allow: false };
  return best.allow;
}

/** Page « parking » ou nom de domaine à vendre : ce n'est pas le site de l'entreprise. */
export function isParkedPage(page: ParsedPage, html: string): boolean {
  const t = (page.title + ' ' + page.text.slice(0, 3000)).toLowerCase();
  return (
    /domaine (est )?(à|a) vendre|nom de domaine (est )?(à|a) vendre|this domain (is|may be) for sale|buy this domain|domain parking|parked (free|domain)|site en construction chez|ce domaine a été réservé|ce nom de domaine a été réservé|hébergé par ovh.*bienvenue|domaine réservé/i.test(t) ||
    /sedoparking|parkingcrew|bodis\.com|dan\.com|afternic|godaddy\.com\/domainsearch/i.test(html.slice(0, 50000))
  );
}

/** Supprime accents et ponctuation (comparaisons de noms). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
