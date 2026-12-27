/**
 * Ciblage : secteurs (préréglages), zone (toute la France, départements,
 * ou rayon autour d'une ville) et mots exclus.
 */
import type { Ctx } from '../context';
import { BusinessError } from '../context';
import { agentFetch } from './net';
import { fold } from './html';
import { nafSection as nafSectionOf } from './naf';

export interface QuerySpec {
  /** Section NAF (lettre) envoyée à l'annuaire. */
  section: string;
  /** Codes NAF exacts (filtre de l'annuaire). */
  codes?: string[];
  /** Préfixes NAF vérifiés après réception (ex. « 47 » = commerce de détail). */
  prefixes?: string[];
  /** Mot recherché dans le nom des entreprises (recherche textuelle de l'annuaire). */
  q?: string;
}

export interface SectorPreset {
  key: string;
  label: string;
  hint: string;
  specs: QuerySpec[];
}

export const SECTOR_PRESETS: SectorPreset[] = [
  { key: 'batiment', label: 'Artisans du bâtiment', hint: 'Maçons, plombiers, électriciens, menuisiers, peintres…', specs: [{ section: 'F' }] },
  { key: 'restauration', label: 'Restaurants et cafés', hint: 'Restaurants, restauration rapide, traiteurs, bars', specs: [{ section: 'I', codes: ['56.10A', '56.10B', '56.10C', '56.21Z', '56.30Z'] }] },
  { key: 'hebergement', label: 'Hôtels, gîtes et campings', hint: 'Hébergement touristique', specs: [{ section: 'I', codes: ['55.10Z', '55.20Z', '55.30Z'] }] },
  { key: 'commerce', label: 'Commerces de proximité', hint: 'Boutiques, magasins, commerce de détail', specs: [{ section: 'G', prefixes: ['47'] }] },
  { key: 'auto', label: 'Garages et automobile', hint: 'Garages, carrosseries, vente de véhicules', specs: [{ section: 'G', codes: ['45.11Z', '45.20A', '45.20B', '45.32Z', '45.40Z'] }] },
  { key: 'beaute', label: 'Coiffure, beauté, bien-être', hint: 'Coiffeurs, instituts, esthétique, bien-être', specs: [{ section: 'S', codes: ['96.02A', '96.02B', '96.04Z'] }] },
  { key: 'sante', label: 'Santé et paramédical', hint: 'Cabinets médicaux, dentistes, kinés, paramédical', specs: [{ section: 'Q', prefixes: ['86'] }] },
  { key: 'liberal', label: 'Professions libérales et conseil', hint: 'Avocats, experts-comptables, architectes, conseil', specs: [{ section: 'M', codes: ['69.10Z', '69.20Z', '71.11Z', '71.12B', '70.22Z', '74.10Z', '74.20Z'] }] },
  { key: 'immobilier', label: 'Agences immobilières', hint: 'Agences et administrateurs de biens', specs: [{ section: 'L', codes: ['68.31Z', '68.32A'] }] },
  { key: 'sport', label: 'Sport et loisirs', hint: 'Salles de sport, clubs, loisirs', specs: [{ section: 'R', prefixes: ['93'] }] },
  { key: 'formation', label: 'Formation et enseignement', hint: 'Auto-écoles, organismes de formation, cours', specs: [{ section: 'P', codes: ['85.51Z', '85.52Z', '85.53Z', '85.59A', '85.59B'] }] },
  { key: 'industrie', label: 'Industrie et fabrication', hint: 'Fabricants, ateliers, artisans de production', specs: [{ section: 'C' }] },
  { key: 'services', label: 'Nettoyage, sécurité, services', hint: 'Entreprises de nettoyage, sécurité, services aux bâtiments', specs: [{ section: 'N', codes: ['81.21Z', '81.22Z', '81.29A', '81.30Z', '80.10Z'] }] },
  { key: 'transport', label: 'Taxis, VTC et transport', hint: 'Taxis, transport de personnes et de marchandises', specs: [{ section: 'H', codes: ['49.32Z', '49.39B', '49.41A', '49.41B', '53.20Z'] }] },
];

/** Combinaisons interrogées : secteurs choisis, ou rotation générale si aucun. */
export function querySpecs(sectors: string[], defaultSections: string[]): QuerySpec[] {
  const chosen = SECTOR_PRESETS.filter((p) => sectors.includes(p.key)).flatMap((p) => p.specs);
  return chosen.length ? chosen : defaultSections.map((section) => ({ section }));
}

/**
 * Segment commercial d'une entreprise : le préréglage de secteur dont elle relève
 * (code NAF exact, préfixe, ou section entière), sinon « autre ».
 */
export function segmentFor(naf: string | null | undefined): string {
  if (!naf) return 'inconnu';
  const section = nafSectionOf(naf);
  for (const p of SECTOR_PRESETS) {
    for (const sp of p.specs) {
      if (sp.codes?.length ? sp.codes.includes(naf) : sp.prefixes?.length ? sp.prefixes.some((x) => naf.startsWith(x)) : sp.section === section) return p.key;
    }
  }
  return 'autre';
}

export function specMatches(spec: QuerySpec, naf: string | null): boolean {
  if (!spec.prefixes?.length) return true;
  return !!naf && spec.prefixes.some((p) => naf.startsWith(p));
}

export function hasExcludedKeyword(name: string, keywords: string[]): string | null {
  const n = ` ${fold(name)} `;
  for (const k of keywords) {
    const f = fold(k);
    if (f && n.includes(` ${f} `)) return k;
  }
  return null;
}

// ---------- Zone : rayon autour d'une ville ----------

export interface CityRef {
  nom: string;
  code: string;
  codeDepartement: string;
  codesPostaux: string[];
  lat: number;
  lon: number;
}

const GEO = 'https://geo.api.gouv.fr';

export async function searchCities(ctx: Ctx, query: string): Promise<CityRef[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const isCp = /^\d{5}$/.test(q);
  const url = `${GEO}/communes?${isCp ? `codePostal=${q}` : `nom=${encodeURIComponent(q)}`}&fields=nom,code,codesPostaux,centre,codeDepartement&boost=population&limit=8`;
  const res = await agentFetch(ctx, { url, headers: { accept: 'application/json' }, timeout_ms: 15000, min_interval_ms: 250 }, 'Recherche de ville (ciblage)');
  if (res.status !== 200) throw new BusinessError(`Service géographique indisponible (code ${res.status}).`);
  return (JSON.parse(res.body) as any[]).filter((c) => c.centre?.coordinates).map((c) => ({ nom: c.nom, code: c.code, codeDepartement: c.codeDepartement, codesPostaux: c.codesPostaux ?? [], lon: c.centre.coordinates[0], lat: c.centre.coordinates[1] }));
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(x));
}

/** Points à la limite du rayon (pour trouver les départements voisins concernés). */
export function ringPoints(c: { lat: number; lon: number }, km: number, n = 12): { lat: number; lon: number }[] {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push({ lat: c.lat + (km / 111.2) * Math.cos(a), lon: c.lon + (km / (111.2 * Math.cos((c.lat * Math.PI) / 180))) * Math.sin(a) });
  }
  return out;
}

/** Codes postaux des communes dont le centre est dans le rayon (calculé une fois, puis mémorisé dans les réglages). */
export async function postalCodesWithin(ctx: Ctx, city: CityRef, radiusKm: number): Promise<{ codes: string[]; communes: number; departments: string[] }> {
  const km = Math.min(80, Math.max(1, radiusKm));
  const depts = new Set<string>([city.codeDepartement]);
  for (const p of ringPoints(city, km)) {
    const r = await agentFetch(ctx, { url: `${GEO}/communes?lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}&fields=codeDepartement`, headers: { accept: 'application/json' }, timeout_ms: 15000, min_interval_ms: 200 }, 'Zone de prospection (départements)');
    if (r.status === 200) for (const c of JSON.parse(r.body) as any[]) if (c.codeDepartement) depts.add(c.codeDepartement);
  }
  const codes = new Set<string>();
  let communes = 0;
  for (const d of depts) {
    const r = await agentFetch(ctx, { url: `${GEO}/departements/${d}/communes?fields=nom,codesPostaux,centre`, headers: { accept: 'application/json' }, timeout_ms: 30000, max_bytes: 5_000_000, min_interval_ms: 200 }, 'Zone de prospection (communes)');
    if (r.status !== 200) continue;
    for (const c of JSON.parse(r.body) as any[]) {
      if (!c.centre?.coordinates) continue;
      if (distanceKm(city, { lon: c.centre.coordinates[0], lat: c.centre.coordinates[1] }) <= km) {
        communes += 1;
        for (const cp of c.codesPostaux ?? []) codes.add(cp);
      }
    }
  }
  if (!codes.size) throw new BusinessError('Aucune commune trouvée dans ce rayon.');
  return { codes: [...codes].sort(), communes, departments: [...depts].sort() };
}

/** Zones interrogées successivement (lots de codes postaux, ou départements). */
export interface Zone {
  label: string;
  departement?: string;
  codesPostaux?: string[];
}

export function zonesFor(s: { zone_mode: string; zone_postal_codes: string[]; zone_city: CityRef | null; zone_radius_km: number; departments: string[] }, allDepartments: string[]): Zone[] {
  if (s.zone_mode === 'rayon' && s.zone_postal_codes.length) {
    const out: Zone[] = [];
    for (let i = 0; i < s.zone_postal_codes.length; i += 60) {
      out.push({ label: `${s.zone_radius_km} km autour de ${s.zone_city?.nom ?? 'la ville'}`, codesPostaux: s.zone_postal_codes.slice(i, i + 60) });
    }
    return out;
  }
  return (s.departments.length ? s.departments : allDepartments).map((d) => ({ label: `département ${d}`, departement: d }));
}
