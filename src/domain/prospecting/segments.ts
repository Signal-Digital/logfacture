/**
 * Segmentation commerciale (phase 2) : deux familles de campagnes.
 *
 * A — clients directs : couvreurs, piscinistes, entreprises de rénovation,
 *     entreprises récemment créées (bâtiment).
 * B — partenaires et sous-traitance : agences web, agences de communication,
 *     studios de création numérique, consultants SEO. Leur propre site n'est
 *     jamais audité pour leur vendre une refonte : on y cherche seulement des
 *     indices de collaboration (recrutement, partenaires, spécialité complémentaire).
 *
 * Les segments s'appuient sur les codes d'activité (NAF) et, quand le code ne
 * suffit pas (piscinistes, consultants SEO), sur un mot du nom de l'entreprise.
 */
import type { QuerySpec } from './targeting';
import { fold } from './html';
import { nafSection } from './naf';

export type Family = 'direct' | 'partenaire';

export const FAMILY_LABELS: Record<Family, string> = {
  direct: 'Clients directs',
  partenaire: 'Partenariats et sous-traitance',
};

export interface SegmentSpec extends QuerySpec {
  /** Période de création ciblée, en mois (ex. [1, 9] : créée il y a 1 à 9 mois). */
  createdWithinMonths?: [number, number];
}

export interface CommercialSegment {
  key: string;
  family: Family;
  label: string;
  /** Pluriel utilisé dans les messages (« couvreurs »). */
  plural: string;
  hint: string;
  specs: SegmentSpec[];
  /** Mot du nom (ou de l'enseigne) qui confirme le segment quand le code NAF est large. */
  nameHint?: RegExp;
  /** Adéquation avec les prestations de Signal Digital (sur 10). */
  fit: number;
}

const BTP_RENOVATION = ['41.20A', '41.20B', '43.31Z', '43.32A', '43.33Z', '43.34Z', '43.39Z', '43.99C'];

export const SEGMENTS: CommercialSegment[] = [
  // A — clients directs
  {
    key: 'couvreur', family: 'direct', label: 'Couvreurs', plural: 'couvreurs',
    hint: 'Couverture et charpente (NAF 43.91A, 43.91B)',
    specs: [{ section: 'F', codes: ['43.91A', '43.91B'] }], fit: 10,
  },
  {
    key: 'pisciniste', family: 'direct', label: 'Piscinistes', plural: 'piscinistes',
    hint: 'Construction et entretien de piscines (nom contenant « piscine »)',
    specs: [{ section: 'F', q: 'piscine' }, { section: 'G', q: 'piscine' }], nameHint: /piscin|\bpools?\b|\bspas?\b/, fit: 10,
  },
  {
    key: 'renovation', family: 'direct', label: 'Entreprises de rénovation', plural: 'entreprises de rénovation',
    hint: 'Rénovation, second œuvre, maçonnerie générale',
    specs: [{ section: 'F', codes: BTP_RENOVATION }], fit: 10,
  },
  {
    key: 'recente', family: 'direct', label: 'Entreprises récemment créées', plural: 'entreprises récemment créées',
    hint: 'Bâtiment, créées il y a 1 à 9 mois',
    specs: [{ section: 'F', createdWithinMonths: [1, 9] }], fit: 9,
  },
  // B — partenaires
  {
    key: 'agence_web', family: 'partenaire', label: 'Agences web', plural: 'agences web',
    hint: 'Agences web et digitales (nom contenant « web » ou « digital »)',
    specs: [{ section: 'J', codes: ['62.01Z', '63.12Z'], q: 'web' }, { section: 'J', codes: ['62.01Z', '63.12Z'], q: 'digital' }],
    nameHint: /\bweb|digital|numerique|internet/, fit: 8,
  },
  {
    key: 'agence_com', family: 'partenaire', label: 'Agences de communication', plural: 'agences de communication',
    hint: 'Publicité et communication (NAF 73.11Z, 70.21Z, 73.12Z)',
    specs: [{ section: 'M', codes: ['73.11Z', '70.21Z', '73.12Z'] }], fit: 10,
  },
  {
    key: 'studio', family: 'partenaire', label: 'Studios de création numérique', plural: 'studios de création',
    hint: 'Design et création graphique (NAF 74.10Z)',
    specs: [{ section: 'M', codes: ['74.10Z'] }], fit: 10,
  },
  {
    key: 'consultant_seo', family: 'partenaire', label: 'Consultants SEO', plural: 'consultants SEO',
    hint: 'Conseil en référencement (nom contenant « SEO » ou « référencement »)',
    specs: [{ section: 'M', codes: ['70.22Z', '73.11Z'], q: 'seo' }, { section: 'M', codes: ['70.22Z', '73.11Z'], q: 'referencement' }, { section: 'J', codes: ['62.01Z'], q: 'seo' }],
    nameHint: /\bseo\b|referencement/, fit: 9,
  },
];

export function segmentDef(key: string | null | undefined): CommercialSegment | undefined {
  return SEGMENTS.find((s) => s.key === key);
}

export function segmentLabel(key: string | null | undefined): string {
  if (!key) return 'Segment inconnu';
  return segmentDef(key)?.label ?? ({ autre: 'Autre secteur', inconnu: 'Activité inconnue' } as Record<string, string>)[key] ?? key;
}

export function monthsSince(fromIso: string | null | undefined, todayIso: string): number | null {
  if (!fromIso) return null;
  const a = new Date(fromIso.slice(0, 10));
  const b = new Date(todayIso.slice(0, 10));
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) m -= 1;
  return m;
}

/** Le code NAF (et le nom) correspondent-ils à cette spécification ? */
export function specMatchesCompany(spec: SegmentSpec, seg: CommercialSegment, c: { naf_code: string | null; name: string; enseigne?: string | null; created_on?: string | null }, todayIso: string): boolean {
  const naf = c.naf_code ?? '';
  if (spec.codes?.length && !spec.codes.includes(naf)) return false;
  if (spec.prefixes?.length && !spec.prefixes.some((p) => naf.startsWith(p))) return false;
  if (!spec.codes?.length && !spec.prefixes?.length && nafSection(naf) !== spec.section) return false;
  if (seg.nameHint && !seg.nameHint.test(fold(`${c.name} ${c.enseigne ?? ''}`))) return false;
  if (spec.createdWithinMonths) {
    const m = monthsSince(c.created_on, todayIso);
    if (m == null || m < spec.createdWithinMonths[0] || m > spec.createdWithinMonths[1]) return false;
  }
  return true;
}

/** Premier segment (parmi ceux demandés) auquel l'entreprise correspond. */
export function classifySegment(c: { naf_code: string | null; name: string; enseigne?: string | null; created_on?: string | null }, keys: string[], todayIso: string): CommercialSegment | null {
  for (const k of keys) {
    const seg = segmentDef(k);
    if (seg && seg.specs.some((sp) => specMatchesCompany(sp, seg, c, todayIso))) return seg;
  }
  return null;
}

// ---------- Zones ----------

export interface RegionDef {
  key: string;
  label: string;
  departments: string[];
  /** Zone proposée pour la campagne pilote (jamais appliquée d'office). */
  pilot?: boolean;
}

export const REGIONS: RegionDef[] = [
  { key: 'bourgogne', label: 'Bourgogne (21, 58, 71, 89) — zone pilote proposée', departments: ['21', '58', '71', '89'], pilot: true },
  { key: 'bfc', label: 'Bourgogne-Franche-Comté', departments: ['21', '25', '39', '58', '70', '71', '89', '90'] },
  { key: 'ara', label: 'Auvergne-Rhône-Alpes', departments: ['01', '03', '07', '15', '26', '38', '42', '43', '63', '69', '73', '74'] },
  { key: 'bre', label: 'Bretagne', departments: ['22', '29', '35', '56'] },
  { key: 'cvl', label: 'Centre-Val de Loire', departments: ['18', '28', '36', '37', '41', '45'] },
  { key: 'cor', label: 'Corse', departments: ['2A', '2B'] },
  { key: 'ges', label: 'Grand Est', departments: ['08', '10', '51', '52', '54', '55', '57', '67', '68', '88'] },
  { key: 'hdf', label: 'Hauts-de-France', departments: ['02', '59', '60', '62', '80'] },
  { key: 'idf', label: 'Île-de-France', departments: ['75', '77', '78', '91', '92', '93', '94', '95'] },
  { key: 'nor', label: 'Normandie', departments: ['14', '27', '50', '61', '76'] },
  { key: 'naq', label: 'Nouvelle-Aquitaine', departments: ['16', '17', '19', '23', '24', '33', '40', '47', '64', '79', '86', '87'] },
  { key: 'occ', label: 'Occitanie', departments: ['09', '11', '12', '30', '31', '32', '34', '46', '48', '65', '66', '81', '82'] },
  { key: 'pdl', label: 'Pays de la Loire', departments: ['44', '49', '53', '72', '85'] },
  { key: 'pac', label: "Provence-Alpes-Côte d'Azur", departments: ['04', '05', '06', '13', '83', '84'] },
  { key: 'dom', label: 'Outre-mer', departments: ['971', '972', '973', '974', '976'] },
];

export interface CampaignZone {
  mode: 'france' | 'departements' | 'region' | 'rayon';
  departments?: string[];
  region?: string | null;
  city?: { nom: string; code: string; codeDepartement: string; codesPostaux: string[]; lat: number; lon: number } | null;
  radius_km?: number;
  /** Codes postaux du rayon (calculés une fois à l'enregistrement). */
  postal_codes?: string[];
}

/** Départements couverts par la zone (vide : toute la France). */
export function zoneDepartments(z: CampaignZone): string[] {
  if (z.mode === 'departements') return z.departments ?? [];
  if (z.mode === 'region') return REGIONS.find((r) => r.key === z.region)?.departments ?? [];
  return [];
}

export function zoneLabel(z: CampaignZone): string {
  if (z.mode === 'france') return 'France entière';
  if (z.mode === 'region') return REGIONS.find((r) => r.key === z.region)?.label.replace(/ — .*$/, '') ?? 'Région non choisie';
  if (z.mode === 'departements') return z.departments?.length ? `Départements ${z.departments.join(', ')}` : 'Aucun département choisi';
  return z.city ? `${z.radius_km ?? 30} km autour de ${z.city.nom}` : 'Ville non choisie';
}
