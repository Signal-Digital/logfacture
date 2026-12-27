/**
 * Partenariats (agences, studios, consultants SEO) : leur site n'est PAS
 * audité pour leur vendre une refonte. On y lit seulement des indices de
 * collaboration, chacun avec la page où il a été relevé :
 * - recrutement (et s'il concerne un profil technique) ;
 * - mention de partenaires, de freelances, de sous-traitance ou de marque blanche ;
 * - prestations affichées : création / communication / SEO, avec ou sans développement.
 *
 * Ce sont des indices, jamais la preuve d'un besoin.
 */
import type { Ctx } from '../context';
import type { FetchedPage } from './website';
import { getPage } from './website';

export interface PartnerSignal {
  code: 'recrutement' | 'recrutement_tech' | 'partenaires' | 'marque_blanche' | 'complementaire' | 'fait_du_dev';
  label: string;
  url: string;
  excerpt: string;
}

export interface PartnerSignals {
  read_at: string;
  pages: string[];
  signals: PartnerSignal[];
  /** Prestations repérées sur le site (pour la justification). */
  services: string[];
}

const RECRUIT = /recrut|nous rejoindre|rejoignez|offres? d'emploi|offres? d emploi|carri[eè]res?\b|on recrute|nous recrutons|we.?re hiring|\bjobs?\b/i;
const TECH = /d[ée]veloppeu|int[ée]grat|front.?end|back.?end|full.?stack|wordpress|webmaster|d[ée]veloppement web/i;
const PARTNERS = /\bpartenaires?\b|freelances?\b|ind[ée]pendants?\b|r[ée]seau d'experts|collaborat/i;
const WHITE_LABEL = /marque blanche|white.?label|sous.?trait/i;
const DESIGN = /design|graphi|identit[ée] visuelle|\blogos?\b|print|communication|marketing|r[ée]seaux sociaux|community|vid[ée]o|photo|branding|strat[ée]gie de marque/i;
const DEV = /d[ée]veloppement|wordpress|prestashop|shopify|woocommerce|application|int[ée]gration|site sur mesure|\breact\b|\bphp\b|symfony|laravel|cr[ée]ation de sites?/i;
const SEO = /r[ée]f[ée]rencement|\bseo\b/i;
const LINK_HINT = /recrut|carri|rejoindre|emploi|jobs?|partenaire|services|expertise|prestations|savoir-faire|agence|a-propos|about|qui-sommes/i;

function excerpt(text: string, re: RegExp): string {
  const m = re.exec(text);
  if (!m) return '';
  const i = m.index;
  return text.slice(Math.max(0, i - 60), i + 80).replace(/\s+/g, ' ').trim();
}

/** Indices relevés dans les pages lues (fonction pure, testable). */
export function partnerSignals(pages: { url: string; text: string; title?: string }[], now = new Date().toISOString()): PartnerSignals {
  const signals: PartnerSignal[] = [];
  const services = new Set<string>();
  let design = false;
  let dev = false;
  for (const p of pages) {
    const t = `${p.title ?? ''}\n${p.text}`;
    const isRecruitPage = RECRUIT.test(p.url) || RECRUIT.test(p.title ?? '');
    if (RECRUIT.test(t)) {
      const tech = (isRecruitPage && TECH.test(t)) || new RegExp(`(${RECRUIT.source})[^.]{0,120}(${TECH.source})`, 'i').test(t);
      signals.push({ code: tech ? 'recrutement_tech' : 'recrutement', label: tech ? 'Recrute un profil technique (développement, intégration)' : 'Mentionne un recrutement', url: p.url, excerpt: excerpt(t, RECRUIT) });
    }
    if (WHITE_LABEL.test(t)) signals.push({ code: 'marque_blanche', label: 'Mentionne la marque blanche ou la sous-traitance', url: p.url, excerpt: excerpt(t, WHITE_LABEL) });
    else if (PARTNERS.test(t)) signals.push({ code: 'partenaires', label: 'Travaille avec des partenaires ou des indépendants', url: p.url, excerpt: excerpt(t, PARTNERS) });
    if (DESIGN.test(t)) { design = true; services.add('création / communication'); }
    if (DEV.test(t)) { dev = true; services.add('développement'); }
    if (SEO.test(t)) services.add('référencement');
  }
  const first = pages[0]?.url ?? '';
  if (design && !dev) signals.push({ code: 'complementaire', label: 'Spécialité complémentaire : création ou communication, sans développement affiché', url: first, excerpt: '' });
  if (dev) signals.push({ code: 'fait_du_dev', label: 'Affiche déjà du développement (renfort ponctuel possible)', url: first, excerpt: '' });
  // Un indice par code (le premier relevé).
  const seen = new Set<string>();
  const unique = signals.filter((s) => (seen.has(s.code) ? false : (seen.add(s.code), true)));
  // Recrutement technique : remplace le recrutement générique.
  const out = unique.some((s) => s.code === 'recrutement_tech') ? unique.filter((s) => s.code !== 'recrutement') : unique;
  return { read_at: now, pages: pages.map((p) => p.url), signals: out, services: [...services] };
}

/** Lit la page d'accueil et jusqu'à 3 pages utiles (recrutement, services, partenaires). */
export async function readPartnerPages(ctx: Ctx, home: FetchedPage, max = 3): Promise<{ url: string; text: string; title: string; emails: string[]; phones: string[] }[]> {
  const out = [{ url: home.url, text: home.page.text, title: home.page.title, emails: home.page.emails, phones: home.page.phones }];
  const origin = (() => { try { return new URL(home.url).origin; } catch { return ''; } })();
  const seen = new Set<string>([home.url]);
  const links = home.page.links
    .map((l) => { try { return { href: new URL(l.href, home.url).toString().split('#')[0], text: l.text }; } catch { return null; } })
    .filter((l): l is { href: string; text: string } => !!l && l.href.startsWith(origin) && LINK_HINT.test(`${l.href} ${l.text}`));
  for (const l of links) {
    if (out.length > max || seen.has(l.href)) continue;
    seen.add(l.href);
    const p = await getPage(ctx, l.href, 'Partenariat : lecture des pages (recrutement, services)');
    if ('error' in p || p.res.status !== 200) continue;
    out.push({ url: p.url, text: p.page.text, title: p.page.title, emails: p.page.emails, phones: p.page.phones });
  }
  return out;
}
