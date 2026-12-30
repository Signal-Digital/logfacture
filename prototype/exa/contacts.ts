/**
 * Coordonnées professionnelles publiées sur le site officiel (phase D).
 *
 * - Seules les pages du site vérifié sont lues : accueil, mentions légales, page
 *   Contact (au plus 2 pages supplémentaires, même domaine, avec le délai de politesse).
 * - Chaque coordonnée garde sa provenance (URL) et sa date de constat.
 * - Aucune adresse n'est jamais déduite d'un nom de domaine (pas de « contact@domaine » inventé).
 * - « Publiée » n'est pas « délivrable » : le seul contrôle fait est la présence d'un
 *   serveur de messagerie (enregistrement MX) pour le domaine, sans interroger la boîte.
 */
import type { Ctx } from '@/domain/context';
import { getPage, type FetchedPage } from '@/domain/prospecting/website';
import { formatPhoneFr } from '@/domain/prospecting/candidates';
import { hostOf, isGenericMailbox, PROVIDER_DOMAINS } from './directories';

export type EmailKind = 'domaine_du_site' | 'messagerie_grand_public' | 'tiers';

export interface SourcedEmail {
  value: string;
  kind: EmailKind;
  generic: boolean;
  source_url: string;
  seen_at: string;
  /** Le domaine possède un serveur de messagerie (MX) : null si non vérifié. */
  mx: boolean | null;
}

export interface SourcedPhone {
  value: string;
  source_url: string;
  seen_at: string;
}

export interface ContactResult {
  emails: SourcedEmail[];
  phones: SourcedPhone[];
  /** Adresses vues mais écartées (domaine d'un tiers : agence web, hébergeur…). */
  rejected: string[];
  pages_read: string[];
  /** Raison explicite si aucune coordonnée exploitable n'a été trouvée. */
  failure: string | null;
}

const CONTACT_LINK = /contact|nous-joindre|nous-contacter|coordonn|devis|mentions|legal|a-propos|qui-sommes/i;
const BAD_EMAIL = /\.(png|jpe?g|gif|webp|svg)$|@(sentry|wixpress|example|exemple|domain|votre-?domaine|email)\.|^(nom|votre|your|name|prenom)[.@]/i;

export function emailKind(email: string, siteHost: string): EmailKind {
  const d = email.split('@')[1]?.toLowerCase() ?? '';
  const site = siteHost.replace(/^www\./, '');
  if (d === site || d.endsWith(`.${site}`) || site.endsWith(`.${d}`)) return 'domaine_du_site';
  if (PROVIDER_DOMAINS.has(d)) return 'messagerie_grand_public';
  return 'tiers';
}

/** Ordre de préférence : boîte générique du domaine > autre adresse du domaine > générique grand public > autre. */
export function rankEmails(list: SourcedEmail[]): SourcedEmail[] {
  const w = (e: SourcedEmail) => (e.kind === 'domaine_du_site' ? 0 : 2) + (e.generic ? 0 : 1);
  return [...list].sort((a, b) => w(a) - w(b) || a.value.localeCompare(b.value));
}

export function contactLinks(home: FetchedPage, max = 2): string[] {
  const host = hostOf(home.res.url);
  const out: string[] = [];
  for (const l of home.page.links) {
    let u: URL;
    try { u = new URL(l.href, home.res.url); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || hostOf(u.href) !== host) continue;
    if (!CONTACT_LINK.test(`${u.pathname} ${l.text}`)) continue;
    u.hash = '';
    if (u.href === home.res.url || out.includes(u.href)) continue;
    out.push(u.href);
  }
  // La page Contact d'abord, puis les mentions légales.
  return out.sort((a, b) => Number(!/contact|joindre/i.test(a)) - Number(!/contact|joindre/i.test(b))).slice(0, max);
}

export async function collectContacts(
  ctx: Ctx,
  home: FetchedPage,
  legal: FetchedPage | undefined,
  opts: { now?: string; mx?: (domain: string) => Promise<boolean | null> } = {},
): Promise<ContactResult> {
  const now = opts.now ?? new Date().toISOString();
  const siteHost = hostOf(home.res.url);
  const pages: FetchedPage[] = [home];
  if (legal) pages.push(legal);
  for (const url of contactLinks(home)) {
    if (pages.some((p) => p.res.url === url)) continue;
    const r = await getPage(ctx, url, 'Coordonnées (page Contact)');
    if (!('error' in r) && r.res.status < 400) pages.push(r);
  }
  const emails = new Map<string, SourcedEmail>();
  const phones = new Map<string, SourcedPhone>();
  const rejected = new Set<string>();
  for (const p of pages) {
    for (const raw of p.page.emails) {
      const e = raw.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e) || BAD_EMAIL.test(e)) continue;
      const kind = emailKind(e, siteHost);
      if (kind === 'tiers') { rejected.add(e); continue; }
      if (!emails.has(e)) emails.set(e, { value: e, kind, generic: isGenericMailbox(e), source_url: p.res.url, seen_at: now, mx: null });
    }
    for (const raw of p.page.phones) {
      const f = formatPhoneFr(raw);
      if (!f || !/^0[1-9]/.test(f.replace(/\s/g, ''))) continue;
      if (!phones.has(f)) phones.set(f, { value: f, source_url: p.res.url, seen_at: now });
    }
  }
  const list = rankEmails([...emails.values()]);
  if (opts.mx) {
    const cache = new Map<string, boolean | null>();
    for (const e of list) {
      const d = e.value.split('@')[1];
      if (!cache.has(d)) cache.set(d, await opts.mx(d).catch(() => null));
      e.mx = cache.get(d) ?? null;
    }
  }
  const usable = list.filter((e) => e.mx !== false);
  const failure = usable.length || phones.size
    ? null
    : list.length
      ? 'adresse publiée mais domaine sans serveur de messagerie'
      : rejected.size
        ? `seules des adresses de tiers sont publiées (${[...rejected].slice(0, 2).join(', ')})`
        : `aucune adresse ni téléphone publiés sur les ${pages.length} page(s) lue(s) (formulaire seul ou coordonnées en image)`;
  return { emails: usable, phones: [...phones.values()], rejected: [...rejected], pages_read: pages.map((p) => p.res.url), failure };
}
