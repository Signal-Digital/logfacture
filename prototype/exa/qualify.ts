/**
 * Qualification commerciale expérimentale (phase C).
 *
 * Pas de seuil de points : un prospect est « éligible » quand QUATRE conditions
 * vérifiables sont réunies, et qu'aucun critère éliminatoire ne s'applique :
 *  1. identité et activité vérifiées (annuaire officiel + site rattaché à l'entreprise, ou aucun site) ;
 *  2. activité correspondant au segment ciblé (code d'activité exact) ;
 *  3. besoin observable, avec sa preuve (constat daté sur une page, ou absence de site après recherche approfondie) ;
 *  4. coordonnée professionnelle exploitable et sourcée (publiée sur le site officiel).
 *
 * Potentiel commercial et fiabilité de l'analyse sont deux notes distinctes.
 * Une donnée inconnue (mesure impossible, quota atteint) est affichée comme inconnue :
 * elle ne rend pas le prospect inéligible, mais ne compte pas non plus comme un besoin.
 */
import type { Finding } from '@/domain/prospecting/audit';
import type { SourcedEmail, SourcedPhone } from './contacts';

export type Offer = 'creation' | 'refonte';

/** Défauts suffisants à eux seuls pour justifier un contact (refonte ou remise en état). */
export const MAJOR_DEFECTS = ['site_down', 'no_viewport', 'noindex', 'no_https', 'outdated_cms'];
/** Défauts significatifs : il en faut deux pour constituer un besoin. */
export const SIGNIFICANT_DEFECTS = ['psi_perf_low', 'slow_server', 'no_contact', 'thin_content', 'no_legal', 'no_title', 'heavy_page', 'old_copyright'];

export interface QualifyInput {
  registryOk: boolean;
  segmentMatch: boolean;
  siteState: 'confirme' | 'probable' | 'non_trouve' | 'parking' | 'inaccessible' | 'protege' | 'contradictoire';
  /** Méthodes de recherche du site réellement exécutées (« annuaire », « OpenStreetMap », « domaines probables », « moteur de recherche Exa »). */
  searchedWith: string[];
  /** Annuaires ou réseaux où l'entreprise apparaît (sans site officiel). */
  directories: string[];
  findings: Finding[];
  /** Mesures impossibles (quota PageSpeed, site construit en JavaScript…). */
  unknowns: string[];
  emails: SourcedEmail[];
  phones: SourcedPhone[];
  optedOut: boolean;
  recentContact: boolean;
}

export interface Qualification {
  eligible: boolean;
  offer: Offer | null;
  motive: string | null;
  evidence: { label: string; url: string | null }[];
  blockers: string[];
  missing: string[];
  potential: 'fort' | 'moyen' | 'faible';
  reliability: 'haute' | 'moyenne' | 'faible';
  unknowns: string[];
}

/** Recherche « approfondie » : au minimum les domaines probables ET un moteur de recherche (OpenStreetMap en complément quand il répond). */
const DEEP_SEARCH = ['domaines probables', 'moteur de recherche Exa'];

export function qualify(i: QualifyInput): Qualification {
  const blockers: string[] = [];
  const missing: string[] = [];
  if (i.optedOut) blockers.push('Opposition enregistrée');
  if (i.recentContact) blockers.push('Contact récent (même adresse ou même domaine)');
  if (i.siteState === 'contradictoire') blockers.push('Identité contradictoire (homonyme ou site sans rapport)');
  if (!i.registryOk) blockers.push("Entreprise non confirmée dans l'annuaire officiel (fermée, non diffusible ou hors zone)");
  if (!i.segmentMatch) missing.push("Activité hors du segment ciblé (code d'activité)");

  const confirmed = i.findings.filter((f) => f.confidence === 'confirme');
  const major = confirmed.filter((f) => MAJOR_DEFECTS.includes(f.code));
  const significant = confirmed.filter((f) => SIGNIFICANT_DEFECTS.includes(f.code));
  let offer: Offer | null = null;
  let motive: string | null = null;
  const evidence: Qualification['evidence'] = [];
  const hasSite = i.siteState === 'confirme' || i.siteState === 'probable';
  if (hasSite) {
    offer = 'refonte';
    if (major.length || significant.length >= 2) {
      const used = [...major, ...significant].slice(0, 3);
      motive = used.map((f) => f.message + (f.evidence ? ` (${f.evidence})` : '')).join(' ; ');
      for (const f of used) evidence.push({ label: f.message, url: f.url ?? null });
    } else missing.push(significant.length === 1 ? 'Un seul défaut significatif constaté (insuffisant pour une refonte)' : 'Aucun défaut significatif constaté');
  } else if (i.siteState === 'inaccessible') {
    offer = 'refonte';
    const down = i.findings.find((f) => f.code === 'site_down');
    motive = `Site annoncé mais inaccessible lors de l'analyse${down?.evidence ? ` (${down.evidence})` : ''}`;
    evidence.push({ label: 'Site inaccessible', url: down?.url ?? null });
  } else if (i.siteState === 'non_trouve' || i.siteState === 'parking') {
    offer = 'creation';
    const deep = DEEP_SEARCH.every((m) => i.searchedWith.includes(m));
    if (deep) {
      motive = i.siteState === 'parking'
        ? "Nom de domaine réservé mais sans site en ligne (page d'attente constatée)"
        : `Aucun site trouvé après recherche approfondie (${i.searchedWith.join(', ')})${i.directories.length ? ` ; présence seulement sur ${i.directories.slice(0, 3).join(', ')}` : ''} — absence non confirmée`;
      evidence.push({ label: motive, url: null });
    } else missing.push(`Recherche du site incomplète (${DEEP_SEARCH.filter((m) => !i.searchedWith.includes(m)).join(', ')} non effectuée)`);
  } else if (i.siteState === 'protege') missing.push('Site protégé contre les robots : besoin non vérifiable automatiquement');

  if (!motive && !missing.length) missing.push('Aucun besoin observable');
  const exploitable = i.emails.length > 0 || i.phones.length > 0;
  if (!exploitable) missing.push('Aucune coordonnée professionnelle publiée sur une source officielle');

  const reliability: Qualification['reliability'] = i.siteState === 'confirme' || (!hasSite && i.siteState !== 'protege' && i.registryOk) ? 'haute' : i.siteState === 'probable' ? 'moyenne' : 'faible';
  const genericDomain = i.emails.some((e) => e.kind === 'domaine_du_site' && e.generic);
  const potential: Qualification['potential'] = major.length + (i.siteState === 'parking' ? 1 : 0) + (genericDomain ? 1 : 0) >= 2 || (major.length && significant.length) ? 'fort' : motive ? 'moyen' : 'faible';
  return {
    eligible: !blockers.length && !missing.length && !!motive,
    offer,
    motive,
    evidence,
    blockers,
    missing,
    potential,
    reliability,
    unknowns: i.unknowns,
  };
}
