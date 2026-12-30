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
import { SECTOR_PRESETS } from './targeting';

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
  // Métiers du bâtiment (codes d'activité exacts, mesurés lors des recettes de décembre 2026).
  {
    key: 'charpentier', family: 'direct', label: 'Charpentiers', plural: 'charpentiers',
    hint: 'Charpente (NAF 43.91A)',
    specs: [{ section: 'F', codes: ['43.91A'] }], fit: 10,
  },
  {
    key: 'menuisier', family: 'direct', label: 'Menuisiers', plural: 'menuisiers',
    hint: 'Menuiserie bois, PVC et métallique (NAF 43.32A, 43.32B)',
    specs: [{ section: 'F', codes: ['43.32A', '43.32B'] }], fit: 10,
  },
  {
    key: 'plombier', family: 'direct', label: 'Plombiers', plural: 'plombiers',
    hint: 'Plomberie (NAF 43.22A)',
    specs: [{ section: 'F', codes: ['43.22A'] }], fit: 10,
  },
  {
    key: 'chauffagiste', family: 'direct', label: 'Chauffagistes', plural: 'chauffagistes',
    hint: 'Chauffage, climatisation, pompes à chaleur (NAF 43.22B)',
    specs: [{ section: 'F', codes: ['43.22B'] }], fit: 10,
  },
  {
    key: 'electricien', family: 'direct', label: 'Électriciens', plural: 'électriciens',
    hint: 'Installation électrique (NAF 43.21A)',
    specs: [{ section: 'F', codes: ['43.21A'] }], fit: 10,
  },
  {
    key: 'macon', family: 'direct', label: 'Maçons', plural: 'maçons',
    hint: 'Maçonnerie générale et gros œuvre (NAF 43.99C)',
    specs: [{ section: 'F', codes: ['43.99C'] }], fit: 10,
  },
  {
    key: 'paysagiste', family: 'direct', label: 'Paysagistes', plural: 'paysagistes',
    hint: 'Aménagement paysager, parcs et jardins (NAF 81.30Z)',
    specs: [{ section: 'N', codes: ['81.30Z'] }], fit: 9,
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
  return segmentDef(key)?.label ?? ({ autre: 'Autre secteur', inconnu: 'Activité inconnue', [OTHER_SEGMENT]: 'Autre activité' } as Record<string, string>)[key] ?? key;
}

// ---------- Segment « Autre » (activité choisie par l'utilisateur) ----------

/** Clé du segment « Autre activité » d'une campagne. */
export const OTHER_SEGMENT = 'autre_activite';

/**
 * Activité libre d'une campagne : un secteur prédéfini OU des codes d'activité
 * (NAF) exacts, éventuellement restreints par un mot du nom de l'entreprise.
 */
export interface CustomSegment {
  /** Libellé affiché (ex. « Photographes »). */
  label: string;
  /** Secteur prédéfini (clé de SECTOR_PRESETS), ou null. */
  sector?: string | null;
  /** Codes NAF exacts (ex. 74.20Z). */
  codes?: string[];
  /** Mot qui doit figurer dans le nom ou l'enseigne (facultatif). */
  keyword?: string | null;
}

const NAF_RE = /^\d{2}\.\d{2}[A-Z]$/;

/** Normalise une saisie de codes NAF (« 7420z, 74.20Z ») ; renvoie aussi les codes illisibles. */
export function parseNafCodes(text: string): { codes: string[]; invalid: string[] } {
  const codes: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)) {
    const t = raw.toUpperCase().replace(/^(\d{2})(\d{2}[A-Z])$/, '$1.$2');
    if (NAF_RE.test(t)) { if (!codes.includes(t)) codes.push(t); } else invalid.push(raw);
  }
  return { codes, invalid };
}

/** Message d'erreur si l'activité « Autre » est incomplète, sinon null. */
export function customSegmentError(cs: CustomSegment | null | undefined): string | null {
  if (!cs) return 'Autre activité : précisez l’activité recherchée.';
  if (!cs.label?.trim()) return 'Autre activité : donnez-lui un nom (ex. « Photographes »).';
  const codes = cs.codes ?? [];
  if (codes.some((c) => !NAF_RE.test(c))) return 'Autre activité : code d’activité illisible (format attendu : 74.20Z).';
  if (cs.sector && !SECTOR_PRESETS.some((p) => p.key === cs.sector)) return 'Autre activité : secteur inconnu.';
  if (!codes.length && !cs.sector) return 'Autre activité : choisissez un secteur ou indiquez au moins un code d’activité (NAF).';
  if (cs.keyword != null && cs.keyword.trim() && fold(cs.keyword).trim().length < 3) return 'Autre activité : le mot du nom doit faire au moins 3 lettres.';
  return null;
}

/** Segment commercial construit à partir de l'activité « Autre » d'une campagne. */
export function customSegmentDef(cs: CustomSegment, family: Family): CommercialSegment {
  const keyword = cs.keyword?.trim() ? fold(cs.keyword).trim() : null;
  let specs: SegmentSpec[];
  if (cs.codes?.length) {
    const bySection = new Map<string, string[]>();
    for (const c of cs.codes) bySection.set(nafSection(c), [...(bySection.get(nafSection(c)) ?? []), c]);
    specs = [...bySection].map(([section, codes]) => ({ section, codes }));
  } else {
    specs = SECTOR_PRESETS.find((p) => p.key === cs.sector)?.specs.map((x) => ({ ...x })) ?? [];
  }
  if (keyword) specs = specs.map((x) => ({ ...x, q: keyword }));
  const label = cs.label.trim();
  const hint = [cs.codes?.length ? `NAF ${cs.codes.join(', ')}` : SECTOR_PRESETS.find((p) => p.key === cs.sector)?.label, keyword ? `nom contenant « ${keyword} »` : null].filter(Boolean).join(' · ');
  return {
    key: OTHER_SEGMENT, family, label, plural: label.toLowerCase(), hint, specs,
    nameHint: keyword ? new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : undefined,
    fit: 8,
  };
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
export function classifySegment(c: { naf_code: string | null; name: string; enseigne?: string | null; created_on?: string | null }, keys: string[], todayIso: string, custom?: CommercialSegment | null): CommercialSegment | null {
  for (const k of keys) {
    const seg = k === OTHER_SEGMENT ? custom ?? undefined : segmentDef(k);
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
