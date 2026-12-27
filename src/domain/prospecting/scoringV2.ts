/**
 * Score commercial V2 sur 100, explicable ligne par ligne :
 * - timing et signaux d'achat (35) ;
 * - capacité financière estimée (25) ;
 * - besoin technique vérifié (20) ;
 * - fiabilité des informations (10) ;
 * - adéquation avec les prestations de Signal Digital (10).
 *
 * Chaque ligne est classée :
 * - « fait » : donnée vérifiée (annuaire officiel, constat confirmé, confirmation de votre part) ;
 * - « indice » : signal indirect (page de recrutement, domaine en attente…) ;
 * - « inconnu » : donnée absente, qui ne rapporte aucun point (jamais estimée).
 *
 * Règles :
 * - l'absence de site n'est jamais une intention d'achat (0 point en timing) ;
 * - aucun chiffre d'affaires, budget ou besoin n'est inventé : seuls les
 *   comptes publiés sont utilisés ;
 * - une adresse non vérifiée, une opposition, une identité contradictoire ou
 *   un contact récent BLOQUENT l'envoi, quel que soit le score.
 */
import type { Finding } from './audit';
import { FINDINGS } from './audit';
import type { Family } from './segments';
import { monthsSince, segmentDef } from './segments';
import type { PartnerSignals } from './partners';
import { nafSection } from './naf';
import { SECTOR_PRESETS } from './targeting';

export const SCORE_V2_VERSION = 'v2-2026-12';

export type EvidenceKind = 'fait' | 'indice' | 'inconnu';

export interface V2Item {
  label: string;
  points: number;
  kind: EvidenceKind;
  source?: string;
}

export type V2PartKey = 'timing' | 'capacite' | 'besoin' | 'fiabilite' | 'adequation';

export interface V2Part {
  key: V2PartKey;
  label: string;
  max: number;
  points: number;
  items: V2Item[];
}

export type V2Tier = 'prioritaire' | 'a_approfondir' | 'non_retenu';

export const TIER_LABELS: Record<V2Tier, string> = {
  prioritaire: 'Prioritaire',
  a_approfondir: 'À approfondir',
  non_retenu: 'Non retenu',
};

export const EVIDENCE_LABELS: Record<EvidenceKind, string> = { fait: 'fait vérifié', indice: 'indice', inconnu: 'inconnu' };

export interface V2Result {
  version: string;
  family: Family;
  segment: string | null;
  total: number;
  tier: V2Tier;
  parts: V2Part[];
  /** Raisons qui bloquent l'envoi, indépendamment du score. */
  blockers: string[];
  /** Données manquantes (aucun point attribué). */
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
  thresholds: { priority: number; explore: number };
}

/** Constats qui traduisent un dysfonctionnement (et pas une simple amélioration possible). */
export const MALFUNCTION_CODES = ['site_down', 'noindex', 'no_viewport', 'no_https', 'psi_perf_low'];

const SEVERITY_POINTS: Record<string, number> = { critique: 8, important: 5, mineur: 2, info: 0 };

function part(key: V2PartKey, label: string, max: number): V2Part {
  return { key, label, max, points: 0, items: [] };
}

function add(p: V2Part, label: string, points: number, kind: EvidenceKind, source?: string) {
  p.items.push({ label, points, kind, ...(source ? { source } : {}) });
}

function close(p: V2Part): V2Part {
  p.points = Math.max(0, Math.min(p.max, p.items.reduce((a, i) => a + i.points, 0)));
  return p;
}

function euros(n: number): string {
  return `${Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} €`;
}

const SIRENE = "annuaire officiel des entreprises";

function timingPart(i: V2Input): V2Part {
  const p = part('timing', "Timing et signaux d'achat", 35);
  const m = monthsSince(i.createdOn, i.today);
  const em = monthsSince(i.etabCreatedOn, i.today);
  if (i.family === 'direct') {
    if (m != null && m >= 1 && m <= 9) add(p, `Entreprise créée il y a ${m} mois (indice d'opportunité, pas une intention d'achat)`, 20, 'fait', SIRENE);
    else if (m != null && m < 1) add(p, "Entreprise créée il y a moins d'un mois (trop tôt pour juger)", 5, 'fait', SIRENE);
    else if (m != null && m <= 18) add(p, `Entreprise créée il y a ${m} mois`, 6, 'fait', SIRENE);
    if (em != null && em >= 1 && em <= 9 && (m == null || m - em >= 6)) add(p, `Nouvel établissement ouvert il y a ${em} mois`, 8, 'fait', SIRENE);
    if (i.siteState === 'parking') add(p, "Nom de domaine réservé, site pas encore en ligne (page d'attente)", 12, 'indice', 'page du domaine');
    const broken = i.findings.filter((f) => f.confidence === 'confirme' && MALFUNCTION_CODES.includes(f.code) && i.siteState === 'confirme');
    if (broken.length) add(p, `Dysfonctionnement confirmé du site : ${broken.map((f) => FINDINGS[f.code]?.label ?? f.code).join(', ')}`, 15, 'fait', broken[0].url ?? 'audit');
    if (i.siteState === 'non_trouve' || i.noSiteConfirmed) add(p, "Absence de site : ce n'est pas un signal d'achat", 0, 'inconnu');
  } else {
    const sig = (c: string) => i.partner?.signals.find((s) => s.code === c);
    const rt = sig('recrutement_tech');
    const r = sig('recrutement');
    if (rt) add(p, rt.label, 15, 'indice', rt.url);
    else if (r) add(p, r.label, 8, 'indice', r.url);
    const pa = sig('marque_blanche') ?? sig('partenaires');
    if (pa) add(p, pa.label, 10, 'indice', pa.url);
    if (m != null && m >= 1 && m <= 9) add(p, `Structure créée il y a ${m} mois (besoin de capacité possible)`, 10, 'fait', SIRENE);
    if (em != null && em >= 1 && em <= 9 && (m == null || m - em >= 6)) add(p, `Nouvel établissement ouvert il y a ${em} mois`, 5, 'fait', SIRENE);
    if (!i.partner) add(p, 'Site non lu : indices de collaboration inconnus', 0, 'inconnu');
  }
  if (!p.items.some((x) => x.points > 0)) add(p, 'Aucun signal de timing relevé', 0, 'inconnu');
  return close(p);
}

function capacityPart(i: V2Input): V2Part {
  const p = part('capacite', 'Capacité financière estimée', 25);
  const f = i.finances;
  if (f && f.ca != null) {
    const pts = f.ca >= 500_000 ? 15 : f.ca >= 200_000 ? 12 : f.ca >= 80_000 ? 8 : 4;
    add(p, `Chiffre d'affaires publié ${f.year} : ${euros(f.ca)}`, pts, 'fait', 'comptes publiés (annuaire)');
    if (f.resultat_net != null && f.resultat_net < 0) add(p, `Résultat net ${f.year} négatif`, -2, 'fait', 'comptes publiés (annuaire)');
  } else add(p, "Chiffre d'affaires non publié : inconnu (jamais estimé)", 0, 'inconnu');
  const hc = i.headcount ?? '';
  const HC: Record<string, [number, string]> = { '00': [2, '0 salarié'], '01': [5, '1 ou 2 salariés'], '02': [7, '3 à 5 salariés'], '03': [8, '6 à 9 salariés'], '11': [10, '10 à 19 salariés'], '12': [10, '20 à 49 salariés'], '21': [10, '50 à 99 salariés'], '22': [10, '100 à 199 salariés'], '31': [10, '200 à 249 salariés'] };
  if (HC[hc]) add(p, `Effectif : ${HC[hc][1]}`, HC[hc][0], 'fait', SIRENE);
  else add(p, 'Effectif non renseigné : inconnu', 0, 'inconnu');
  if (!i.isIndividual) add(p, 'Société (et non entreprise individuelle)', 2, 'fait', SIRENE);
  if (i.rge && i.family === 'direct') add(p, 'Qualification RGE', 3, 'fait', SIRENE);
  if (i.google && (i.google.reviews ?? 0) >= 20) add(p, `Activité visible : ${i.google.reviews} avis Google`, 2, 'indice', 'fiche Google');
  return close(p);
}

function needPart(i: V2Input): V2Part {
  const p = part('besoin', 'Besoin technique vérifié', 20);
  if (i.family === 'partenaire') {
    // Jamais d'audit du site d'un partenaire : le besoin est un besoin de renfort, déduit d'indices.
    const sig = (c: string) => i.partner?.signals.find((s) => s.code === c);
    const comp = sig('complementaire');
    const dev = sig('fait_du_dev');
    if (comp) add(p, comp.label, 12, 'indice', comp.url);
    if (dev) add(p, dev.label, 4, 'indice', dev.url);
    const rec = sig('recrutement_tech');
    if (rec) add(p, 'Besoin de capacité technique : recrutement en cours (renfort ponctuel possible)', 10, 'indice', rec.url);
    if (i.segment === 'consultant_seo' && ['00', '01', '', 'NN'].includes(i.headcount ?? '')) add(p, 'Structure individuelle ou très petite : sous-traitance du développement probable', 8, 'indice', SIRENE);
    if (!p.items.length) add(p, 'Besoin de renfort non vérifié', 0, 'inconnu');
    return close(p);
  }
  if (i.noSiteConfirmed && i.siteState !== 'confirme') add(p, 'Absence de site confirmée par vous', 14, 'fait', 'votre vérification');
  else if (i.siteState === 'parking') add(p, "Domaine en page d'attente (constaté)", 12, 'fait', 'page du domaine');
  else if (i.siteState === 'confirme') {
    const confirmed = i.findings.filter((f) => f.confidence === 'confirme');
    for (const f of confirmed) {
      const pts = SEVERITY_POINTS[f.severity] ?? 0;
      if (pts) add(p, FINDINGS[f.code]?.label ?? f.message, pts, 'fait', f.url ?? 'audit');
    }
    if (i.auditPartial) add(p, 'Audit partiel (site construit en JavaScript) : besoin en partie non vérifiable', 0, 'inconnu');
    if (!confirmed.some((f) => (SEVERITY_POINTS[f.severity] ?? 0) > 0)) add(p, 'Aucun défaut confirmé sur le site', 0, 'fait', 'audit');
  } else if (i.siteState === 'inaccessible') add(p, "Site inaccessible lors de l'analyse (à vérifier)", 3, 'indice', 'analyse');
  else add(p, 'Besoin non vérifié : site non confirmé', 0, 'inconnu');
  return close(p);
}

function reliabilityPart(i: V2Input): V2Part {
  const p = part('fiabilite', 'Fiabilité des informations', 10);
  if (i.siteState === 'confirme') add(p, i.siteConfirmedByHuman ? 'Site confirmé par vous' : 'Site confirmé (identité vérifiée sur le site)', 3, 'fait');
  else if (i.siteState === 'probable') add(p, 'Site probable (non confirmé)', 1, 'indice');
  else if (i.siteState === 'contradictoire') add(p, 'Identité contradictoire (homonyme ou site sans rapport)', 0, 'inconnu');
  if (i.hasEmail && (i.emailStatus === 'confirmee' || i.emailStatus === 'manuelle')) add(p, i.emailStatus === 'manuelle' ? 'Adresse email confirmée par vous' : 'Adresse email du domaine du site', 4, 'fait');
  else if (i.hasEmail) add(p, 'Adresse email à vérifier', 0, 'inconnu');
  else add(p, 'Aucune adresse email', 0, 'inconnu');
  if (i.hasPhone) add(p, 'Téléphone connu', 2, 'fait');
  if (i.hasExecutive) add(p, 'Dirigeant identifié', 1, 'fait', SIRENE);
  return close(p);
}

function fitPart(i: V2Input): V2Part {
  const p = part('adequation', 'Adéquation avec nos prestations', 10);
  const seg = segmentDef(i.segment);
  if (seg) {
    let pts = seg.fit;
    if (seg.key === 'recente' && nafSection(i.nafCode) !== 'F') pts = 6;
    add(p, `Segment « ${seg.label} »${seg.family === 'direct' && nafSection(i.nafCode) === 'F' ? ' (bâtiment : votre expérience du métier)' : ''}`, pts, 'fait', 'code d\'activité');
  } else if (i.family === 'direct') {
    const sec = nafSection(i.nafCode);
    if (sec === 'F') add(p, 'Bâtiment (hors segments ciblés)', 8, 'fait', "code d'activité");
    else if (sec && SECTOR_PRESETS.some((x) => x.specs.some((s) => s.section === sec))) add(p, 'Secteur où un site apporte des clients', 6, 'fait', "code d'activité");
    else if (sec) add(p, 'Secteur moins prioritaire', 4, 'fait', "code d'activité");
    else add(p, 'Activité inconnue', 0, 'inconnu');
  } else add(p, 'Segment partenaire non reconnu', 4, 'indice');
  return close(p);
}

export function computeScoreV2(i: V2Input): V2Result {
  const parts = [timingPart(i), capacityPart(i), needPart(i), reliabilityPart(i), fitPart(i)];
  const total = Math.max(0, Math.min(100, parts.reduce((a, p) => a + p.points, 0)));
  const tier: V2Tier = total >= i.thresholds.priority ? 'prioritaire' : total >= i.thresholds.explore ? 'a_approfondir' : 'non_retenu';
  const blockers: string[] = [];
  if (i.optedOut) blockers.push("Opposition enregistrée : aucun contact possible.");
  if (i.siteState === 'contradictoire' && !i.siteConfirmedByHuman) blockers.push('Identité contradictoire (homonyme ou site sans rapport) : vérifiez avant tout contact.');
  if (i.hasEmail && !(i.emailStatus === 'confirmee' || i.emailStatus === 'manuelle')) blockers.push("Adresse email non vérifiée : envoi bloqué jusqu'à « Confirmer l'adresse ».");
  if (!i.hasEmail) blockers.push('Aucune adresse email : pas de premier email possible (appel ou LinkedIn seulement).');
  if (i.recentContact) blockers.push(i.recentContact);
  const unknowns = parts.flatMap((p) => p.items.filter((x) => x.kind === 'inconnu').map((x) => x.label));
  const count = (k: EvidenceKind) => parts.reduce((a, p) => a + p.items.filter((x) => x.kind === k && x.points > 0).length, 0);
  const summary = `${TIER_LABELS[tier]} (${total}/100) : ${count('fait')} fait(s) vérifié(s), ${count('indice')} indice(s), ${unknowns.length} donnée(s) inconnue(s)${blockers.length ? ` — envoi bloqué (${blockers.length} raison${blockers.length > 1 ? 's' : ''})` : ''}`;
  return { version: SCORE_V2_VERSION, family: i.family, segment: i.segment, total, tier, parts, blockers, unknowns, summary, computed_at: new Date().toISOString() };
}

export function scoreV2Of(c: { score_v2_detail?: string | null }): V2Result | null {
  if (!c.score_v2_detail) return null;
  try {
    return JSON.parse(c.score_v2_detail) as V2Result;
  } catch {
    return null;
  }
}
