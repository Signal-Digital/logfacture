/**
 * À qui appartient ce site ? (règles validées par les recettes de décembre 2026)
 *
 * Les recettes ont montré deux sources de faux sites officiels :
 *  - des fiches d'annuaires ou de plateformes de mise en relation, qui affichent le
 *    SIREN de l'artisan sans être son site ;
 *  - des domaines devinés à partir d'un nom de famille ou d'un mot courant
 *    (« nom.com » sans rapport avec l'entreprise).
 * Ces fonctions servent à les écarter. Le contenu des annuaires n'est jamais exploité.
 */
import { fold } from './html';

export const DIRECTORY_HOSTS = [
  'pagesjaunes.fr', 'societe.com', 'pappers.fr', 'infogreffe.fr', 'verif.com', 'manageo.fr', 'annuaire-entreprises.data.gouv.fr',
  'entreprises.lefigaro.fr', 'corporama.com', 'score3.fr', 'bilansgratuits.fr', 'kompass.com', 'europages.fr', 'b-reputation.com',
  'facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'pinterest.com', 'pinterest.fr',
  'google.com', 'goo.gl', 'maps.app.goo.gl', 'waze.com', 'mappy.com', 'yelp.fr', 'yelp.com', 'tripadvisor.fr',
  'houzz.fr', 'houzz.com', 'habitatpresto.com', 'travaux.com', 'quotatis.fr', 'starofservice.com', 'starofservice.fr', 'trouver-un-artisan.fr',
  'artisans-du-batiment.com', 'lesartisansdubatiment.fr', 'hellopro.fr', 'cylex-france.fr', 'cylex.fr', 'hoodspot.fr', 'justacote.com', 'yellowpages.com',
  'fr.kompass.com', 'mister-auto.com', 'leboncoin.fr', 'indeed.com', 'fr.indeed.com', 'hellowork.com', 'welcometothejungle.com', 'francetravail.fr',
  'societeinfo.com', 'dirigeant.societe.com', 'data.gouv.fr', 'entreprise.data.gouv.fr', 'sirene.fr', 'insee.fr', 'qualibat.com', 'france-renov.gouv.fr',
  'annuaire.118712.fr', '118712.fr', '118000.fr', 'annuaire-mairie.fr', 'wikipedia.org', 'fr.wikipedia.org', 'mappy.fr', 'ouvert.fr', 'horaires.lefigaro.fr',
  // Plateformes rencontrées lors de la première recette (fiches d'artisans, numéros de mise en relation).
  'touscouvreurs.fr', 'tousmenuisiers.fr', 'batiment.e-pro.fr', 'e-pro.fr', 'dreelo.fr', 'proxiartisan.fr', 'deedz.fr', 'couvreurdevis.fr',
  'couvreur-qualifie.fr', 'couvreurdefrance.fr', 'couvreur-pres-de-chez-moi.fr', 'referencement-annuaire.fr', 'francereprises.com',
  'prozissimo.com', 'efficiencehabitation.fr', 'meilleur-artisan.com', 'clubtravaux.com', 'mon-artisan-rge.fr', 'prodestravaux.com',
  'nosavis.com', 'artisan-menuiserie-local.fr', 'moncarnettravaux.fr', 'annuaire-pro-btp.fr', 'annuaire-du-couvreur.fr',
  'annuaire-entreprises-rge.fr', 'annuaire-artisans-france.fr', 'abosociete.fr', 'fichesociete.fr', 'societe.ninja', 'entreprises.lagazettefrance.fr',
  'artisan-cmatrice.fr', 'les-artisans.fr', 'annuaire-artisans-france.com', 'bobex.fr', 'devis-artisans.fr', 'trustup.fr', 'izi-by-edf.fr', 'batiweb.com',
];

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Le domaine est-il un annuaire, un réseau social ou une plateforme ? */
export function isDirectory(url: string): boolean {
  const h = hostOf(url);
  if (!h) return true;
  return DIRECTORY_HOSTS.some((d) => h === d || h.endsWith(`.${d}`)) || /(^|\.)annuaire|pagesjaunes|societe\.|artisan.*annuaire|annonces/.test(h);
}

const LEGAL_WORDS = new Set(['sarl', 'sas', 'sasu', 'eurl', 'sa', 'snc', 'sci', 'ets', 'etablissements', 'entreprise', 'ent', 'ste', 'societe', 'soc', 'nouv', 'nouvelle', 'ei', 'eirl', 'freres', 'fils', 'pere', 'et', 'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'en', 'abrege']);
const TRADE_WORDS = new Set(['couverture', 'couvreur', 'toiture', 'toitures', 'zinguerie', 'charpente', 'charpentier', 'charpentes', 'menuiserie', 'menuiseries', 'menuisier', 'ebenisterie', 'plomberie', 'plombier', 'chauffage', 'chauffagiste', 'sanitaire', 'electricite', 'electricien', 'elec', 'maconnerie', 'macon', 'renovation', 'batiment', 'construction', 'travaux', 'services', 'service', 'habitat', 'bois', 'paysage', 'paysagiste', 'paysages', 'jardin', 'jardins', 'espaces', 'verts', 'energie', 'energies', 'isolation', 'amenagement', 'atelier', 'ateliers', 'solutions', 'groupe', 'bourgogne', 'dijon', 'france']);

function nameTokens(name: string): string[] {
  return fold(name).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !LEGAL_WORDS.has(t));
}

/** Partie du nom d'hôte propre au site (sous-domaine pour les créateurs de sites). */
export function siteSlug(url: string): string {
  const parts = hostOf(url).split('.');
  const label = parts.length >= 3 && !/^(www|m)$/.test(parts[0]) ? parts[0] : parts[parts.length - 2] ?? '';
  return label.replace(/[^a-z0-9]/g, '');
}

/** Le domaine ressemble-t-il au nom de l'entreprise ? (mot distinctif, nom générique complet, ou sigle) */
export function domainResembles(url: string, names: (string | null | undefined)[]): boolean {
  const slug = siteSlug(url);
  if (slug.length < 3) return false;
  for (const n of names) {
    if (!n) continue;
    const t = nameTokens(n);
    const distinctive = t.filter((x) => x.length >= 4 && !TRADE_WORDS.has(x));
    if (distinctive.some((x) => slug.includes(x))) return true;
    if (!distinctive.length && t.length >= 2 && slug.includes(t.join(''))) return true;
    const initials = t.map((x) => x[0]).join('');
    if (initials.length >= 3 && slug.includes(initials)) return true;
    if (t.some((x) => x.length >= 3 && x.length < 4 && slug.startsWith(x))) return true;
  }
  return false;
}

/** Page d'accueil ou page de premier niveau (pas une fiche au fond d'un annuaire). */
export function isRootish(url: string): boolean {
  try {
    const p = new URL(url).pathname.replace(/\/(index\.(html?|php))?$/, '');
    return p.split('/').filter(Boolean).length <= 1;
  } catch {
    return false;
  }
}

const SIREN_NEAR = /(?:siren|siret|rcs|r\.c\.s\.?|immatricul[ée]e?)[^0-9]{0,40}((?:\d[\s.\u00a0]?){9}(?:(?:\d[\s.\u00a0]?){5})?)/gi;

/** SIREN (ou SIRET) cités près des mots « SIREN », « SIRET » ou « RCS ». */
export function sirensIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(SIREN_NEAR)) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length >= 9) out.add(digits.slice(0, 9));
  }
  return [...out];
}
