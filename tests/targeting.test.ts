import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup } from './helpers';
import { getSetting, patchSetting } from '@/domain/settings';
import type { NetRequest, NetResponse } from '@/lib/net';
import { buildSearchUrl, discoverCompanies, mapSireneResult } from '@/domain/prospecting/sirene';
import { distanceKm, hasExcludedKeyword, postalCodesWithin, querySpecs, searchCities, zonesFor, SECTOR_PRESETS } from '@/domain/prospecting/targeting';
import { today } from '@/lib/format';

function ok(req: NetRequest, body: unknown): NetResponse {
  const b = typeof body === 'string' ? body : JSON.stringify(body);
  return { status: 200, url: req.url, redirects: [], headers: { 'content-type': 'application/json' }, body: b, bytes: b.length, truncated: false, elapsed_ms: 10 };
}

const company = (siren: string, nom: string, naf: string, cp: string) => ({
  siren, nom_complet: nom, etat_administratif: 'A', statut_diffusion: 'O', activite_principale: naf, nature_juridique: '5499', tranche_effectif_salarie: '02',
  date_creation: '2010-01-01', dirigeants: [], complements: {},
  siege: { siret: `${siren}00012`, code_postal: cp, libelle_commune: 'X', departement: cp.slice(0, 2), etat_administratif: 'A', statut_diffusion_etablissement: 'O', activite_principale: naf },
});

describe('Ciblage précis', () => {
  it('URL : secteur avec codes NAF, zone en codes postaux', async () => {
    const ctx = await newCtx();
    const s = await getSetting(ctx.db, 'prospecting');
    const spec = SECTOR_PRESETS.find((p) => p.key === 'restauration')!.specs[0];
    const u = new URL(buildSearchUrl(s, { label: 'r', codesPostaux: ['69001', '69002'] }, spec, 1, '01'));
    expect(u.searchParams.get('code_postal')).toBe('69001,69002');
    expect(u.searchParams.get('departement')).toBeNull();
    expect(u.searchParams.get('activite_principale')).toBe('56.10A,56.10B,56.10C,56.21Z,56.30Z');
    expect(u.searchParams.get('section_activite_principale')).toBe('I');
    // compatibilité : département + section
    expect(new URL(buildSearchUrl(s, '69', 'F', 1)).searchParams.get('departement')).toBe('69');
  });

  it('secteurs, zones et mots exclus', () => {
    expect(querySpecs([], ['F', 'G']).map((x) => x.section)).toEqual(['F', 'G']);
    expect(querySpecs(['batiment', 'sante'], ['F'])).toEqual([{ section: 'F' }, { section: 'Q', prefixes: ['86'] }]);
    expect(hasExcludedKeyword('SCI DES LILAS', ['sci'])).toBe('sci');
    expect(hasExcludedKeyword('Scierie Martin', ['sci'])).toBeNull();
    expect(hasExcludedKeyword('Holding Dupont', ['holding'])).toBe('holding');
    const zones = zonesFor({ zone_mode: 'rayon', zone_postal_codes: Array.from({ length: 130 }, (_, i) => String(69000 + i)), zone_city: null, zone_radius_km: 20, departments: [] }, ['01']);
    expect(zones.length).toBe(3);
    expect(zonesFor({ zone_mode: 'standard', zone_postal_codes: [], zone_city: null, zone_radius_km: 20, departments: ['38'] }, ['01'])).toEqual([{ label: 'département 38', departement: '38' }]);
    expect(Math.round(distanceKm({ lat: 45.764, lon: 4.8357 }, { lat: 45.1885, lon: 5.7245 }))).toBe(94); // Lyon–Grenoble
  });

  it('écarte hors rayon et mots exclus', async () => {
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { zone_mode: 'rayon', zone_postal_codes: ['69001'], excluded_keywords: ['holding'] });
    const s = await getSetting(ctx.db, 'prospecting');
    expect(mapSireneResult(company('811111111', 'Garage A', '45.20A', '69002'), s, today())).toBe('hors_zone');
    expect(mapSireneResult(company('811111112', 'HOLDING B', '45.20A', '69001'), s, today())).toBe('mot_exclu');
    expect(typeof mapSireneResult(company('811111113', 'Garage C', '45.20A', '69001'), s, today())).toBe('object');
  });

  it('rayon autour d\'une ville : codes postaux des communes proches', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    await patchSetting(ctx.db, 'prospecting', { enabled: true });
    ctx.net = { async fetch(req) {
      const u = new URL(req.url);
      if (u.pathname === '/communes' && u.searchParams.get('nom')) return ok(req, [{ nom: 'Lyon', code: '69123', codeDepartement: '69', codesPostaux: ['69001', '69002'], centre: { type: 'Point', coordinates: [4.8357, 45.764] } }]);
      if (u.pathname === '/communes') return ok(req, [{ codeDepartement: '69' }]);
      if (u.pathname === '/departements/69/communes') return ok(req, [
        { nom: 'Lyon', codesPostaux: ['69001', '69002'], centre: { coordinates: [4.8357, 45.764] } },
        { nom: 'Villeurbanne', codesPostaux: ['69100'], centre: { coordinates: [4.88, 45.77] } },
        { nom: 'Belleville', codesPostaux: ['69220'], centre: { coordinates: [4.74, 46.11] } },
      ]);
      return { ...ok(req, '[]'), status: 404 };
    } };
    const [lyon] = await searchCities(ctx, 'Lyon');
    expect(lyon.lat).toBeCloseTo(45.764);
    const z = await postalCodesWithin(ctx, lyon, 15);
    expect(z.codes).toEqual(['69001', '69002', '69100']);
    expect(z.departments).toEqual(['69']);
  });

  it('tournée : secteur ciblé, filtre de préfixe et reprise au changement de ciblage', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    await patchSetting(ctx.db, 'prospecting', { enabled: true, departments: ['69'], sectors: ['commerce'], headcount_ranges: ['01'] });
    const urls: string[] = [];
    ctx.net = { async fetch(req) {
      urls.push(req.url);
      return ok(req, { total_pages: 1, results: [company('812345671', 'Fleuriste Rose', '47.76Z', '69007'), company('812345672', 'Grossiste Pro', '46.90Z', '69007')] });
    } };
    let s = await getSetting(ctx.db, 'prospecting');
    const r = await discoverCompanies(ctx, s, 5, { maxRequests: 1 });
    expect(r.added).toBe(1);
    expect(r.skipped.hors_secteur).toBe(1);
    expect(new URL(urls[0]).searchParams.get('section_activite_principale')).toBe('G');
    await patchSetting(ctx.db, 'prospecting', { sectors: ['batiment'] });
    s = await getSetting(ctx.db, 'prospecting');
    await discoverCompanies(ctx, s, 5, { maxRequests: 1 });
    expect(new URL(urls[1]).searchParams.get('section_activite_principale')).toBe('F');
  });
});
