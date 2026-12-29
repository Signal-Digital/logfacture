/**
 * À qui appartient ce site ? (correction de la première recette)
 *
 * La première recette a pris des fiches d'annuaires (qui affichent le SIREN de
 * l'artisan) pour des sites officiels, et l'ancien moteur a accepté des domaines
 * devinés à partir d'un nom de famille (ex. un « nom.com » étranger).
 *
 * Règles, de la plus sûre à la moins sûre :
 *  - annuaire connu, ou domaine proposé pour plusieurs entreprises différentes → plateforme ;
 *  - SIREN de l'entreprise dans les mentions légales du site → officiel confirmé ;
 *  - mentions légales portant uniquement le SIREN d'une AUTRE entreprise, domaine sans rapport
 *    avec le nom → site d'un tiers ;
 *  - domaine qui ressemble au nom + nom ET commune (ou code postal) sur le site + page en
 *    français → officiel probable ;
 *  - sinon → incertain (inconnu, pas négatif).
 * Un SIREN affiché sur une page intérieure (fiche) ne suffit jamais.
 */
import type { FetchedPage } from '@/domain/prospecting/website';
import { hostOf, isDirectory } from './directories';
import { sirensIn } from './methods';

export type Ownership = 'officiel_confirme' | 'officiel_probable' | 'plateforme' | 'tiers' | 'incertain';

export interface OwnershipVerdict {
  ownership: Ownership;
  reason: string;
}

const LEGAL_WORDS = new Set(['sarl', 'sas', 'sasu', 'eurl', 'sa', 'snc', 'sci', 'ets', 'etablissements', 'entreprise', 'ent', 'ste', 'societe', 'soc', 'nouv', 'nouvelle', 'ei', 'eirl', 'freres', 'fils', 'pere', 'et', 'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'en', 'abrege']);
const TRADE_WORDS = new Set(['couverture', 'couvreur', 'toiture', 'toitures', 'zinguerie', 'charpente', 'charpentier', 'charpentes', 'menuiserie', 'menuiseries', 'menuisier', 'ebenisterie', 'plomberie', 'plombier', 'chauffage', 'chauffagiste', 'sanitaire', 'electricite', 'electricien', 'elec', 'maconnerie', 'macon', 'renovation', 'batiment', 'construction', 'travaux', 'services', 'service', 'habitat', 'bois', 'paysage', 'paysagiste', 'paysages', 'jardin', 'jardins', 'espaces', 'verts', 'energie', 'energies', 'isolation', 'amenagement', 'atelier', 'ateliers', 'solutions', 'groupe', 'bourgogne', 'dijon', 'france']);

export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function nameTokens(name: string): string[] {
  return fold(name).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !LEGAL_WORDS.has(t));
}

/** Partie du nom d'hôte propre au site (ex. « menuiserie-exemple » pour www.menuiserie-exemple.fr, « exemple » pour exemple.wixsite.com). */
export function siteSlug(url: string): string {
  const h = hostOf(url);
  const parts = h.split('.');
  // Créateurs de sites : le nom de l'artisan est dans le sous-domaine.
  const label = parts.length >= 3 && !/^(www|m)$/.test(parts[0]) ? parts[0] : parts[parts.length - 2] ?? '';
  return label.replace(/[^a-z0-9]/g, '');
}

/** Le domaine ressemble-t-il au nom de l'entreprise ? (mot distinctif, ou sigle de 3 lettres et plus) */
export function domainResembles(url: string, names: (string | null | undefined)[]): boolean {
  const slug = siteSlug(url);
  if (slug.length < 3) return false;
  for (const n of names) {
    if (!n) continue;
    const t = nameTokens(n);
    const distinctive = t.filter((x) => x.length >= 4 && !TRADE_WORDS.has(x));
    if (distinctive.some((x) => slug.includes(x))) return true;
    // Nom entièrement générique (« Bourgogne Couverture ») : le domaine doit reprendre tout le nom.
    if (!distinctive.length && t.length >= 2 && slug.includes(t.join(''))) return true;
    const initials = t.map((x) => x[0]).join('');
    if (initials.length >= 3 && slug.includes(initials)) return true;
    // Sigle collé (« Eccm », « Sacet »)
    if (t.some((x) => x.length >= 3 && x.length < 4 && slug.startsWith(x))) return true;
  }
  return false;
}

function isRootish(url: string): boolean {
  try {
    const p = new URL(url).pathname.replace(/\/(index\.(html?|php))?$/, '');
    return p.split('/').filter(Boolean).length <= 1;
  } catch {
    return false;
  }
}

export function assessOwnership(
  c: { siren: string | null; name: string; enseigne: string | null; city: string | null; postal_code: string | null },
  home: FetchedPage,
  legal: FetchedPage | undefined,
  platformHosts: Set<string>,
): OwnershipVerdict {
  const url = home.res.url;
  const host = hostOf(url);
  const resembles = domainResembles(url, [c.enseigne, c.name]);
  if (isDirectory(url) || (platformHosts.has(host) && !resembles)) return { ownership: 'plateforme', reason: `annuaire ou plateforme (${host})` };
  const legalSirens = legal ? sirensIn(legal.page.text) : [];
  if (c.siren && legalSirens.includes(c.siren)) return { ownership: 'officiel_confirme', reason: 'SIREN de l’entreprise dans les mentions légales du site' };
  const homeSirens = sirensIn(home.page.text);
  if (c.siren && homeSirens.includes(c.siren) && resembles && isRootish(url)) return { ownership: 'officiel_confirme', reason: 'SIREN de l’entreprise sur le site, domaine à son nom' };
  if (!resembles && (legalSirens.length || homeSirens.length) && !(c.siren && [...legalSirens, ...homeSirens].includes(c.siren)) && legalSirens.length) {
    return { ownership: 'tiers', reason: 'mentions légales d’une autre entreprise' };
  }
  if (!resembles && c.siren && homeSirens.includes(c.siren)) return { ownership: 'plateforme', reason: `fiche affichant le SIREN sur un site tiers (${host})` };
  const hay = fold(`${home.page.title} ${home.page.text.slice(0, 20000)} ${legal?.page.text.slice(0, 20000) ?? ''}`);
  const names = [c.enseigne, c.name].filter(Boolean) as string[];
  const nameOk = names.some((n) => {
    const t = nameTokens(n).filter((x) => x.length >= 3);
    return t.length > 0 && t.every((x) => hay.includes(x));
  });
  const placeOk = (!!c.city && hay.includes(fold(c.city))) || (!!c.postal_code && hay.includes(c.postal_code));
  const french = /\b(accueil|contact|devis|mentions l[eé]gales|nous|votre|vos|entreprise|travaux)\b/.test(hay);
  if (resembles && nameOk && placeOk && french) return { ownership: 'officiel_probable', reason: 'domaine au nom de l’entreprise, nom et commune présents sur le site' };
  if (resembles && !placeOk) return { ownership: 'incertain', reason: 'domaine au nom de l’entreprise mais commune absente du site (homonyme possible)' };
  return { ownership: 'incertain', reason: 'aucun élément ne rattache le site à l’entreprise' };
}

/**
 * Domaines proposés pour plusieurs entreprises différentes : annuaires ou plateformes,
 * sauf s'ils ressemblent au nom de l'entreprise concernée.
 */
export function platformHostsFrom(resultsByCompany: { urls: string[] }[], minCompanies = 3): Set<string> {
  const seen = new Map<string, number>();
  for (const r of resultsByCompany) for (const h of new Set(r.urls.map(hostOf))) seen.set(h, (seen.get(h) ?? 0) + 1);
  const out = new Set<string>();
  for (const [h, n] of seen) if (n >= minCompanies) out.add(h);
  return out;
}

/** Numéros vus pour plusieurs entreprises : standard d'une plateforme (mise en relation), pas celui de l'artisan. */
export function sharedValues(lists: string[][]): Set<string> {
  const seen = new Map<string, number>();
  for (const l of lists) for (const v of new Set(l)) seen.set(v, (seen.get(v) ?? 0) + 1);
  return new Set([...seen].filter(([, n]) => n >= 2).map(([v]) => v));
}
