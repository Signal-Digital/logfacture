/**
 * Annuaires, réseaux sociaux et plateformes : ce ne sont pas des sites officiels.
 * Leur présence est notée (l'entreprise y est référencée) mais leur contenu n'est
 * jamais aspiré (conditions d'utilisation de ces services).
 */
const DIRECTORY_HOSTS = [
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

/** Domaines de messagerie grand public (adresse utilisée à titre professionnel par beaucoup d'artisans). */
export const PROVIDER_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'neuf.fr', 'laposte.net', 'hotmail.fr', 'hotmail.com', 'outlook.fr', 'outlook.com',
  'live.fr', 'live.com', 'yahoo.fr', 'yahoo.com', 'icloud.com', 'me.com', 'aol.com', 'bbox.fr', 'numericable.fr', 'club-internet.fr', 'aliceadsl.fr', 'gmx.fr', 'msn.com',
]);

/** Boîtes génériques à privilégier (contact@, info@…). */
export function isGenericMailbox(email: string): boolean {
  return /^(contact|info|infos|accueil|devis|bonjour|hello|commercial|secretariat|administration|admin|bureau|entreprise|atelier|sarl|sas|direction|compta|comptabilite|service\.?client|courrier|mail)([.\-_]?\d*)?@/.test(email.toLowerCase());
}
