/**
 * Qualification commerciale expérimentale (phase C, version 2).
 *
 * Pas de seuil de points. Trois issues possibles, jamais confondues :
 *  - « éligible » : identité vérifiée, activité du segment, besoin CONSTATÉ (preuve datée),
 *    coordonnée publiée par l'artisan lui-même, aucun blocage ;
 *  - « à vérifier » : rien de négatif, mais au moins une information est INCONNUE
 *    (site incertain ou protégé, mesure impossible, recherche incomplète) ;
 *  - « non retenu » : une vérification a donné un résultat NÉGATIF (aucun défaut, aucune
 *    coordonnée publiée…) ou un blocage s'applique (opposition, contact récent…).
 * Potentiel commercial et fiabilité de l'analyse sont deux notes distinctes.
 */
import type { Finding } from '@/domain/prospecting/audit';
import type { SourcedEmail, SourcedPhone } from './contacts';

export type Offer = 'creation' | 'refonte';
export type Outcome = 'eligible' | 'a_verifier' | 'non_retenu';

/** Défauts suffisants à eux seuls pour justifier un contact. */
export const MAJOR_DEFECTS = ['site_down', 'no_viewport', 'noindex', 'no_https', 'outdated_cms', 'psi_perf_low'];
/** Défauts significatifs : il en faut deux. */
export const SIGNIFICANT_DEFECTS = ['slow_server', 'no_contact', 'thin_content', 'no_legal', 'no_title', 'heavy_page', 'old_copyright'];

export type SiteFinding =
  | { kind: 'officiel'; ownership: 'officiel_confirme' | 'officiel_probable'; url: string }
  | { kind: 'aucun'; searchedWith: string[]; platforms: string[] }
  | { kind: 'inconnu'; reason: string };

export interface QualifyInput {
  registryOk: boolean;
  segmentMatch: boolean;
  site: SiteFinding;
  findings: Finding[];
  /** Contrôles de défauts incomplets (ex. « performance mobile non mesurée »). */
  auditGaps: string[];
  emails: SourcedEmail[];
  phones: SourcedPhone[];
  optedOut: boolean;
  recentContact: boolean;
}

export interface Qualification {
  outcome: Outcome;
  eligible: boolean;
  offer: Offer | null;
  motive: string | null;
  evidence: { label: string; url: string | null }[];
  blockers: string[];
  /** Résultats négatifs vérifiés. */
  negatives: string[];
  /** Informations inconnues (ni positives ni négatives). */
  unknowns: string[];
  potential: 'fort' | 'moyen' | 'faible';
  reliability: 'haute' | 'moyenne' | 'faible';
}

const DEEP_SEARCH = ['domaines probables', 'moteur de recherche Exa'];

export function qualify(i: QualifyInput): Qualification {
  const blockers: string[] = [];
  const negatives: string[] = [];
  const unknowns: string[] = [];
  if (i.optedOut) blockers.push('Opposition enregistrée');
  if (i.recentContact) blockers.push('Contact récent (même adresse ou même domaine)');
  if (!i.registryOk) blockers.push("Entreprise non confirmée dans l'annuaire officiel");
  if (!i.segmentMatch) negatives.push("Activité hors du segment ciblé (code d'activité)");

  const confirmed = i.findings.filter((f) => f.confidence === 'confirme');
  const major = confirmed.filter((f) => MAJOR_DEFECTS.includes(f.code));
  const significant = confirmed.filter((f) => SIGNIFICANT_DEFECTS.includes(f.code));
  let offer: Offer | null = null;
  let motive: string | null = null;
  const evidence: Qualification['evidence'] = [];
  const site = i.site;

  if (site.kind === 'officiel') {
    offer = 'refonte';
    if (major.length || significant.length >= 2) {
      const used = [...major, ...significant].slice(0, 3);
      motive = used.map((f) => f.message + (f.evidence ? ` (${f.evidence})` : '')).join(' ; ');
      for (const f of used) evidence.push({ label: f.message, url: f.url ?? null });
    } else if (i.auditGaps.length) unknowns.push(`Besoin non établi : ${i.auditGaps.join(', ')}`);
    else negatives.push(significant.length === 1 ? 'Un seul défaut significatif (insuffisant)' : 'Aucun défaut significatif constaté');
    if (!i.emails.length && !i.phones.length) negatives.push('Aucune coordonnée publiée sur le site officiel');
  } else if (site.kind === 'aucun') {
    offer = 'creation';
    const missingSearch = DEEP_SEARCH.filter((m) => !site.searchedWith.includes(m));
    if (missingSearch.length) unknowns.push(`Recherche du site incomplète (${missingSearch.join(', ')} non effectuée)`);
    else {
      motive = `Aucun site officiel trouvé (${site.searchedWith.join(', ')})${site.platforms.length ? ` ; présent seulement sur ${site.platforms.slice(0, 3).join(', ')}` : ''} — absence non confirmée`;
      evidence.push({ label: motive, url: null });
    }
    // Sans site officiel, aucune coordonnée publiée par l'artisan lui-même n'est disponible.
    if (!i.emails.length && !i.phones.length) negatives.push('Aucune coordonnée publiée par l’artisan (seulement des annuaires, non exploités)');
  } else {
    unknowns.push(`Site : ${site.reason}`);
  }

  const outcome: Outcome = blockers.length || negatives.length ? 'non_retenu' : unknowns.length || !motive ? 'a_verifier' : 'eligible';
  const reliability: Qualification['reliability'] = site.kind === 'officiel' ? (site.ownership === 'officiel_confirme' ? 'haute' : 'moyenne') : site.kind === 'aucun' ? 'moyenne' : 'faible';
  const genericDomain = i.emails.some((e) => e.kind === 'domaine_du_site' && e.generic);
  const potential: Qualification['potential'] = major.length >= 2 || (major.length > 0 && (significant.length > 0 || genericDomain)) ? 'fort' : motive ? 'moyen' : 'faible';
  return { outcome, eligible: outcome === 'eligible', offer, motive, evidence, blockers, negatives, unknowns, potential, reliability };
}
