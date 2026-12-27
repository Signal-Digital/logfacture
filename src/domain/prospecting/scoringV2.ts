/**
 * Score commercial sur 100 (version 3), explicable ligne par ligne, avec deux
 * barèmes distincts :
 *
 * Clients directs                         Partenaires
 * - besoin commercial et technique (30)   - complémentarité des prestations (30)
 * - timing (30)                           - signaux de besoin de renfort (30)
 * - capacité financière (15)              - indices de recours à la sous-traitance (20)
 * - fiabilité des informations (15)       - fiabilité des informations (15)
 * - adéquation avec nos prestations (10)  - capacité financière (5)
 *
 * Chaque ligne est classée :
 * - « fait » : donnée vérifiée (annuaire officiel, constat confirmé, votre confirmation, page datée) ;
 * - « indice » : signal indirect (mention sur une page, recrutement non daté…) ;
 * - « inconnu » : donnée absente (jamais estimée).
 * Les signaux de timing précisent s'ils traduisent une INTENTION explicite
 * (le prospect l'a exprimée, par exemple dans une réponse) ou un simple
 * INDICE d'opportunité (création récente, nouvel établissement…).
 *
 * Règles :
 * - chaque signal n'est compté qu'une fois (une page d'attente compte dans le
 *   besoin, pas aussi dans le timing) ;
 * - l'absence de site n'est jamais une intention d'achat ;
 * - aucun chiffre d'affaires ni budget n'est inventé : des comptes non publiés
 *   (fréquent chez les indépendants et petites structures) donnent une valeur
 *   NEUTRE, affichée comme telle, ni bonus ni pénalité ;
 * - une adresse non vérifiée, une opposition, une identité contradictoire ou
 *   un contact récent BLOQUENT l'envoi, quel que soit le score.
 */
import type { Finding } from './audit';
import { FINDINGS } from './audit';
import type { Family } from './segments';
import { monthsSince, segmentDef } from './segments';
import type { PartnerSignals, PartnerSignal } from './partners';
import { nafSection } from './naf';
import { SECTOR_PRESETS } from './targeting';

export const SCORE_V2_VERSION = 'v3-2027-01';

export type EvidenceKind = 'fait' | 'indice' | 'inconnu';

export interface V2Item {
  label: string;
  points: number;
  kind: EvidenceKind;
  source?: string;
  /** Pour les signaux de timing : intention explicite ou simple indice d'opportunité. */
  signal?: 'intention' | 'opportunite';
}

export type V2PartKey = 'besoin' | 'timing' | 'capacite' | 'fiabilite' | 'adequation' | 'complementarite' | 'renfort' | 'soustraitance';

export interface V2Part {
  key: V2PartKey;
  label: string;
  max: number;
  points: number;
  items: V2Item[];
}

/** « a_approfondir » : ancien niveau (score de la phase 2), conservé pour l'affichage d'anciens calculs. */
export type V2Tier = 'prioritaire' | 'eligible' | 'non_retenu' | 'a_approfondir';

export const TIER_LABELS: Record<V2Tier, string> = {
  prioritaire: 'Prioritaire',
  eligible: 'Éligible après validation',
  non_retenu: 'Non retenu ou à approfondir',
  a_approfondir: 'À approfondir (ancien score)',
};

export const EVIDENCE_LABELS: Record<EvidenceKind, string> = { fait: 'fait vérifié', indice: 'indice', inconnu: 'inconnu' };

export interface V2Result {
  version: string;
  family: Family;
  segment: string | null;
  total: number;
  tier: V2Tier;
  parts: V2Part[];
  /** Intention d'achat : explicite (exprimée par le prospect) ou seulement des indices d'opportunité. */
  intent: { level: 'explicite' | 'indice' | 'aucun'; label: string };
  /** Raisons qui bloquent l'envoi, indépendamment du score. */
  blockers: string[];
  /** Données manquantes (aucun point attribué, ou valeur neutre). */
  unknowns: string[];
  summary: string;
  computed_at: string;
}

export interface V2Input {
  family: Family;
  segment: string | null;
  today: string;
  nafCode: string | null;
  createdOn: string | null;
  etabCreatedOn: string | null;
  siteState: string | null;
  siteConfirmedByHuman: boolean;
  noSiteConfirmed: boolean;
  findings: Finding[];
  auditPartial: boolean;
  headcount: string | null;
  isIndividual: boolean;
  finances: { year: string; ca: number | null; resultat_net: number | null } | null;
  rge: boolean;
  /** Fiche Google retrouvée par le nom (sinon null). */
  google: { rating: number | null; reviews: number | null } | null;
  emailStatus: string | null;
  hasEmail: boolean;
  hasPhone: boolean;
  hasExecutive: boolean;
  partner: PartnerSignals | null;
  optedOut: boolean;
  /** Contact récent (même adresse ou même domaine) : description, sinon null. */
  recentContact: string | null;
  /** Intention exprimée par le prospect (réponse classée intérêt, tarif…) : description, sinon null. */
  explicitIntent?: string | null;
  thresholds: { priority: number; explore: number };
}

/** Constats qui traduisent un dysfonctionnement mesuré (et pas une simple amélioration possible). */
export const MALFUNCTION_CODES = ['site_down', 'noindex', 'no_https', 'psi_perf_low'];

const SEVERITY_POINTS: Record<string, number> = { critique: 12, important: 8, mineur: 2, info: 0 };
const SIRENE = 'annuaire officiel des entreprises';
/** Un recrutement daté de plus de 6 mois n'est plus un signal actuel. */
const RECRUIT_FRESH_MONTHS = 6;

function part(key: V2PartKey, label: string, max: number): V2Part {
  return { key, label, max, points: 0, items: [] };
}

function add(p: V2Part, label: string, points: number, kind: EvidenceKind, source?: string, signal?: V2Item['signal']) {
  p.items.push({ label, points, kind, ...(source ? { source } : {}), ...(signal ? { signal } : {}) });
}

function close(p: V2Part): V2Part {
  p.points = Math.max(0, Math.min(p.max, p.items.reduce((a, i) => a + i.points, 0)));
  return p;
}

function euros(n: number): string {
  return `${Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} €`;
}

function frDate(iso: string): string {
  return iso.slice(0, 10).split('-').reverse().join('/');
}

const HEADCOUNT_LABEL: Record<string, string> = { '00': '0 salarié', '01': '1 ou 2 salariés', '02': '3 à 5 salariés', '03': '6 à 9 salariés', '11': '10 à 19 salariés', '12': '20 à 49 salariés', '21': '50 à 99 salariés', '22': '100 à 199 salariés', '31': '200 à 249 salariés' };

// ---------- Clients directs ----------

function directNeed(i: V2Input): V2Part {
  const p = part('besoin', 'Besoin commercial et technique', 30);
  if (i.noSiteConfirmed && i.siteState !== 'confirme') add(p, 'Absence de site confirmée par vous', 24, 'fait', 'votre vérification');
  else if (i.siteState === 'parking') add(p, "Domaine réservé mais en page d'attente (constaté)", 24, 'fait', 'page du domaine');
  else if (i.siteState === 'confirme') {
    const confirmed = i.findings.filter((f) => f.confidence === 'confirme');
    for (const f of confirmed) {
      const label = FINDINGS[f.code]?.label ?? f.message;
      if (f.code === 'no_viewport') {
        // Fait technique, mais l'affichage réel sur téléphone n'a pas été vérifié.
        add(p, "Balise d'adaptation aux téléphones absente (affichage réel sur mobile non vérifié)", 6, 'fait', f.url ?? 'audit');
        continue;
      }
      const pts = SEVERITY_POINTS[f.severity] ?? 0;
      if (pts) add(p, `${label}${f.evidence ? ` (${f.evidence})` : ''}`, pts, 'fait', f.url ?? 'audit');
    }
    if (i.auditPartial) add(p, 'Audit partiel (site construit en JavaScript) : besoin en partie non vérifiable', 0, 'inconnu');
    if (!confirmed.length) add(p, 'Aucun défaut confirmé sur le site', 0, 'fait', 'audit');
  } else if (i.siteState === 'inaccessible') add(p, "Site inaccessible lors de l'analyse (à vérifier)", 8, 'indice', 'analyse');
  else if (i.siteState === 'non_trouve') add(p, "Aucun site trouvé, absence non confirmée (ce n'est pas une preuve)", 0, 'inconnu');
  else add(p, 'Besoin non vérifié : site non confirmé', 0, 'inconnu');
  return close(p);
}

function directTiming(i: V2Input): V2Part {
  const p = part('timing', 'Timing', 30);
  const m = monthsSince(i.createdOn, i.today);
  const em = monthsSince(i.etabCreatedOn, i.today);
  if (i.explicitIntent) add(p, `Intention exprimée : ${i.explicitIntent}`, 25, 'fait', 'réponse du prospect', 'intention');
  if (m != null && m >= 1 && m <= 9) add(p, `Entreprise créée il y a ${m} mois (indice d'opportunité, pas une intention d'achat)`, 20, 'fait', SIRENE, 'opportunite');
  else if (m != null && m < 1) add(p, "Entreprise créée il y a moins d'un mois (trop tôt pour juger)", 6, 'fait', SIRENE, 'opportunite');
  else if (m != null && m <= 18) add(p, `Entreprise créée il y a ${m} mois`, 8, 'fait', SIRENE, 'opportunite');
  if (em != null && em >= 1 && em <= 9 && (m == null || m - em >= 6)) add(p, `Nouvel établissement ouvert il y a ${em} mois`, 10, 'fait', SIRENE, 'opportunite');
  if (i.siteState === 'non_trouve' || i.noSiteConfirmed) add(p, "Absence de site : ce n'est pas un signal d'achat", 0, 'inconnu');
  if (!p.items.some((x) => x.points > 0)) add(p, 'Aucun signal de timing relevé', 0, 'inconnu');
  return close(p);
}

function directCapacity(i: V2Input): V2Part {
  const p = part('capacite', 'Capacité financière', 15);
  const f = i.finances;
  if (f && f.ca != null) {
    const pts = f.ca >= 500_000 ? 9 : f.ca >= 200_000 ? 7 : f.ca >= 80_000 ? 5 : 3;
    add(p, `Chiffre d'affaires publié ${f.year} : ${euros(f.ca)}`, pts, 'fait', 'comptes publiés (annuaire)');
    if (f.resultat_net != null && f.resultat_net < 0) add(p, `Résultat net ${f.year} négatif`, -2, 'fait', 'comptes publiés (annuaire)');
  } else add(p, "Comptes non publiés (fréquent pour une petite structure) : valeur neutre, sans estimation", 4, 'inconnu');
  const hc = i.headcount ?? '';
  const pts = hc === '01' ? 2 : hc === '02' || hc === '03' ? 3 : HEADCOUNT_LABEL[hc] && hc !== '00' ? 4 : 0;
  if (HEADCOUNT_LABEL[hc]) add(p, `Effectif : ${HEADCOUNT_LABEL[hc]}`, pts, 'fait', SIRENE);
  else add(p, 'Effectif non renseigné : inconnu', 0, 'inconnu');
  if (!i.isIndividual) add(p, 'Société (et non entreprise individuelle)', 1, 'fait', SIRENE);
  if (i.rge) add(p, 'Qualification RGE', 1, 'fait', SIRENE);
  return close(p);
}

function directFit(i: V2Input): V2Part {
  const p = part('adequation', 'Adéquation avec nos prestations', 10);
  const seg = segmentDef(i.segment);
  if (seg) {
    let pts = seg.fit;
    if (seg.key === 'recente' && nafSection(i.nafCode) !== 'F') pts = 6;
    add(p, `Segment « ${seg.label} »${nafSection(i.nafCode) === 'F' ? ' (bâtiment : votre expérience du métier)' : ''}`, pts, 'fait', "code d'activité");
  } else {
    const sec = nafSection(i.nafCode);
    if (sec === 'F') add(p, 'Bâtiment (hors segments ciblés)', 8, 'fait', "code d'activité");
    else if (sec && SECTOR_PRESETS.some((x) => x.specs.some((s) => s.section === sec))) add(p, 'Secteur où un site apporte des clients', 6, 'fait', "code d'activité");
    else if (sec) add(p, 'Secteur moins prioritaire', 4, 'fait', "code d'activité");
    else add(p, 'Activité inconnue', 0, 'inconnu');
  }
  return close(p);
}

// ---------- Partenaires ----------

function sig(i: V2Input, code: PartnerSignal['code']): PartnerSignal | undefined {
  return i.partner?.signals.find((s) => s.code === code);
}

function partnerComplementarity(i: V2Input): V2Part {
  const p = part('complementarite', 'Complémentarité des prestations', 30);
  const seg = segmentDef(i.segment);
  const base: Record<string, number> = { agence_com: 12, studio: 12, consultant_seo: 12, agence_web: 10 };
  if (seg && base[seg.key] != null) {
    add(p, seg.key === 'agence_web' ? 'Agence web : prestations proches, complémentarité par la capacité (renfort)' : `${seg.label} : métier complémentaire du développement`, base[seg.key], 'fait', "code d'activité");
  } else add(p, 'Segment partenaire non reconnu', 4, 'indice');
  const comp = sig(i, 'complementaire');
  if (comp) add(p, comp.label, 16, 'indice', comp.url);
  const dev = sig(i, 'fait_du_dev');
  if (dev) add(p, 'Affiche déjà du développement : complémentarité limitée au renfort', 0, 'indice', dev.url);
  if (!i.partner) add(p, 'Site non lu : prestations affichées inconnues', 0, 'inconnu');
  return close(p);
}

function partnerReinforcement(i: V2Input): V2Part {
  const p = part('renfort', 'Signaux de besoin de renfort', 30);
  if (i.explicitIntent) add(p, `Intention exprimée : ${i.explicitIntent}`, 25, 'fait', 'réponse du prospect', 'intention');
  const rt = sig(i, 'recrutement_tech');
  const r = sig(i, 'recrutement');
  const fresh = (s: PartnerSignal) => !s.date || (monthsSince(s.date, i.today) ?? 99) <= RECRUIT_FRESH_MONTHS;
  if (rt) {
    if (rt.date && fresh(rt)) add(p, `Offre d'emploi technique publiée le ${frDate(rt.date)} (besoin de capacité déclaré)`, 24, 'fait', rt.url, 'opportunite');
    else if (rt.date) add(p, `Offre d'emploi technique ancienne (${frDate(rt.date)}) : signal probablement dépassé`, 6, 'indice', rt.url, 'opportunite');
    else add(p, "Recrute un profil technique (offre non datée : actualité à vérifier)", 18, 'indice', rt.url, 'opportunite');
  } else if (r) add(p, `${r.label}${r.date ? ` (${frDate(r.date)})` : ' (non daté)'}`, r.date && !fresh(r) ? 2 : 6, 'indice', r.url, 'opportunite');
  const m = monthsSince(i.createdOn, i.today);
  const em = monthsSince(i.etabCreatedOn, i.today);
  if (m != null && m >= 1 && m <= 9) add(p, `Structure créée il y a ${m} mois (besoin de capacité possible)`, 8, 'fait', SIRENE, 'opportunite');
  if (em != null && em >= 1 && em <= 9 && (m == null || m - em >= 6)) add(p, `Nouvel établissement ouvert il y a ${em} mois`, 5, 'fait', SIRENE, 'opportunite');
  if (!p.items.some((x) => x.points > 0)) add(p, 'Aucun signal de renfort relevé', 0, 'inconnu');
  return close(p);
}

function partnerSubcontracting(i: V2Input): V2Part {
  const p = part('soustraitance', 'Indices de recours à la sous-traitance', 20);
  const wl = sig(i, 'marque_blanche');
  const fr = sig(i, 'freelances');
  const pa = sig(i, 'partenaires');
  if (wl) add(p, wl.label, 14, 'indice', wl.url);
  if (fr) add(p, fr.label, 12, 'indice', fr.url);
  else if (pa) add(p, pa.label, 4, 'indice', pa.url);
  const solo = i.isIndividual || ['00', '01', '', 'NN'].includes(i.headcount ?? '');
  if (i.segment === 'consultant_seo' && solo) add(p, 'Consultant seul ou très petite structure : sous-traitance du développement probable', 6, 'indice', SIRENE);
  if (!p.items.length) add(p, 'Aucun indice de sous-traitance relevé', 0, 'inconnu');
  return close(p);
}

function partnerCapacity(i: V2Input): V2Part {
  const p = part('capacite', 'Capacité financière', 5);
  const f = i.finances;
  if (f && f.ca != null) {
    add(p, `Chiffre d'affaires publié ${f.year} : ${euros(f.ca)}`, f.ca >= 200_000 ? 3 : f.ca >= 80_000 ? 2 : 1, 'fait', 'comptes publiés (annuaire)');
    if (f.resultat_net != null && f.resultat_net < 0) add(p, `Résultat net ${f.year} négatif`, -1, 'fait', 'comptes publiés (annuaire)');
  } else add(p, 'Comptes non publiés : valeur neutre, sans estimation', 2, 'inconnu');
  const hc = i.headcount ?? '';
  if (HEADCOUNT_LABEL[hc]) add(p, `Effectif : ${HEADCOUNT_LABEL[hc]}`, ['02', '03', '11', '12', '21', '22', '31'].includes(hc) ? 1 : 0, 'fait', SIRENE);
  if (!i.isIndividual) add(p, 'Société (et non entreprise individuelle)', 1, 'fait', SIRENE);
  return close(p);
}

// ---------- Commun ----------

function reliability(i: V2Input): V2Part {
  const p = part('fiabilite', 'Fiabilité des informations', 15);
  if (i.siteState === 'confirme') add(p, i.siteConfirmedByHuman ? 'Site confirmé par vous' : 'Site confirmé (identité vérifiée sur le site)', 3, 'fait');
  else if (i.siteState === 'probable') add(p, 'Site probable (non confirmé)', 1, 'indice');
  else if (i.siteState === 'parking') add(p, "Domaine au nom de l'entreprise (page d'attente)", 1, 'indice');
  else if (i.siteState === 'contradictoire') add(p, 'Identité contradictoire (homonyme ou site sans rapport)', 0, 'inconnu');
  if (i.hasEmail && (i.emailStatus === 'confirmee' || i.emailStatus === 'manuelle')) add(p, i.emailStatus === 'manuelle' ? 'Adresse email confirmée par vous' : 'Adresse email du domaine du site', 6, 'fait');
  else if (i.hasEmail) add(p, 'Adresse email à vérifier', 1, 'indice');
  else add(p, 'Aucune adresse email', 0, 'inconnu');
  if (i.hasPhone) add(p, 'Téléphone connu', 3, 'fait');
  if (i.hasExecutive) add(p, 'Dirigeant identifié', 2, 'fait', SIRENE);
  add(p, 'Entreprise active dans l’annuaire officiel', 1, 'fait', SIRENE);
  return close(p);
}

export function computeScoreV2(i: V2Input): V2Result {
  const parts = i.family === 'partenaire'
    ? [partnerComplementarity(i), partnerReinforcement(i), partnerSubcontracting(i), reliability(i), partnerCapacity(i)]
    : [directNeed(i), directTiming(i), directCapacity(i), reliability(i), directFit(i)];
  const total = Math.max(0, Math.min(100, parts.reduce((a, p) => a + p.points, 0)));
  const tier: V2Tier = total >= i.thresholds.priority ? 'prioritaire' : total >= i.thresholds.explore ? 'eligible' : 'non_retenu';
  const blockers: string[] = [];
  if (i.optedOut) blockers.push('Opposition enregistrée : aucun contact possible.');
  if (i.siteState === 'contradictoire' && !i.siteConfirmedByHuman) blockers.push('Identité contradictoire (homonyme ou site sans rapport) : vérifiez avant tout contact.');
  if (i.hasEmail && !(i.emailStatus === 'confirmee' || i.emailStatus === 'manuelle')) blockers.push("Adresse email non vérifiée : envoi bloqué jusqu'à « Confirmer l'adresse ».");
  if (!i.hasEmail) blockers.push('Aucune adresse email : pas de premier email possible (appel ou LinkedIn seulement).');
  if (i.recentContact) blockers.push(i.recentContact);
  const items = parts.flatMap((p) => p.items);
  const intent: V2Result['intent'] = items.some((x) => x.signal === 'intention' && x.points > 0)
    ? { level: 'explicite', label: 'Intention exprimée par le prospect' }
    : items.some((x) => x.signal === 'opportunite' && x.points > 0)
      ? { level: 'indice', label: "Indices d'opportunité seulement (aucune intention d'achat exprimée)" }
      : { level: 'aucun', label: 'Aucun signal de timing' };
  const unknowns = items.filter((x) => x.kind === 'inconnu').map((x) => x.label);
  const count = (k: EvidenceKind) => items.filter((x) => x.kind === k && x.points > 0).length;
  const summary = `${TIER_LABELS[tier]} (${total}/100) : ${count('fait')} fait(s) vérifié(s), ${count('indice')} indice(s), ${unknowns.length} donnée(s) inconnue(s) ; ${intent.label.toLowerCase()}${blockers.length ? ` — envoi bloqué (${blockers.length} raison${blockers.length > 1 ? 's' : ''})` : ''}`;
  return { version: SCORE_V2_VERSION, family: i.family, segment: i.segment, total, tier, parts, intent, blockers, unknowns, summary, computed_at: new Date().toISOString() };
}

export function scoreV2Of(c: { score_v2_detail?: string | null }): V2Result | null {
  if (!c.score_v2_detail) return null;
  try {
    return JSON.parse(c.score_v2_detail) as V2Result;
  } catch {
    return null;
  }
}
