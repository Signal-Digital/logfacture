/**
 * Moteur d'acquisition corrigé (décembre 2026) : métiers à codes d'activité exacts,
 * activité « Autre » choisie librement, volume d'analyse quotidien.
 * Données fictives uniquement.
 */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import {
  campaignDailyAnalyses, campaignSegment, campaignSpecs, createCampaign, getCampaign, updateCampaign, validateCampaign,
} from '@/domain/prospecting/campaigns';
import {
  OTHER_SEGMENT, classifySegment, customSegmentDef, customSegmentError, parseNafCodes, segmentDef, segmentLabel, specMatchesCompany,
} from '@/domain/prospecting/segments';
import { domainResembles, isDirectory, sirensIn } from '@/domain/prospecting/ownership';

const day = '2026-12-30';
const co = (naf: string, name = 'Exemple') => ({ naf_code: naf, name, enseigne: null, created_on: '2015-01-01' });

describe('métiers du bâtiment : codes d’activité exacts', () => {
  it('chaque métier interroge ses codes NAF, menuisiers compris', () => {
    const cases: [string, string[], string][] = [
      ['charpentier', ['43.91A'], 'F'], ['menuisier', ['43.32A', '43.32B'], 'F'], ['plombier', ['43.22A'], 'F'], ['chauffagiste', ['43.22B'], 'F'],
      ['electricien', ['43.21A'], 'F'], ['macon', ['43.99C'], 'F'], ['paysagiste', ['81.30Z'], 'N'],
    ];
    for (const [key, codes, section] of cases) {
      const seg = segmentDef(key)!;
      expect(seg.family).toBe('direct');
      expect(seg.specs).toEqual([{ section, codes }]);
      for (const c of codes) expect(specMatchesCompany(seg.specs[0], seg, co(c), day)).toBe(true);
    }
    // Un menuisier n'est plus pris pour un plombier, et inversement.
    expect(classifySegment(co('43.32B'), ['plombier', 'menuisier'], day)?.key).toBe('menuisier');
    expect(classifySegment(co('43.22A'), ['menuisier'], day)).toBeNull();
  });
});

describe('activité « Autre »', () => {
  it('lit les codes NAF saisis librement', () => {
    expect(parseNafCodes('7420z, 74.20Z ; 96.02a  xx')).toEqual({ codes: ['74.20Z', '96.02A'], invalid: ['xx'] });
  });

  it('exige un nom et un secteur ou un code', () => {
    expect(customSegmentError(null)).toMatch(/précisez/);
    expect(customSegmentError({ label: '', codes: ['74.20Z'] })).toMatch(/nom/);
    expect(customSegmentError({ label: 'Photographes', codes: [] })).toMatch(/secteur ou indiquez/);
    expect(customSegmentError({ label: 'Photographes', codes: ['7420'] })).toMatch(/illisible/);
    expect(customSegmentError({ label: 'Photographes', sector: 'inexistant' })).toMatch(/secteur inconnu/);
    expect(customSegmentError({ label: 'Photographes', codes: ['74.20Z'], keyword: 'ab' })).toMatch(/3 lettres/);
    expect(customSegmentError({ label: 'Photographes', codes: ['74.20Z'] })).toBeNull();
    expect(customSegmentError({ label: 'Garages', sector: 'auto' })).toBeNull();
  });

  it('construit les requêtes par section et filtre par mot du nom', () => {
    const seg = customSegmentDef({ label: 'Photographes', codes: ['74.20Z', '47.78C'], keyword: 'Photo' }, 'direct');
    expect(seg.key).toBe(OTHER_SEGMENT);
    expect(seg.specs).toEqual([{ section: 'M', codes: ['74.20Z'], q: 'photo' }, { section: 'G', codes: ['47.78C'], q: 'photo' }]);
    expect(specMatchesCompany(seg.specs[0], seg, co('74.20Z', 'Studio Photo Exemple'), day)).toBe(true);
    expect(specMatchesCompany(seg.specs[0], seg, co('74.20Z', 'Atelier Exemple'), day)).toBe(false);
    const sector = customSegmentDef({ label: 'Garages', sector: 'auto' }, 'direct');
    expect(sector.specs[0]).toMatchObject({ section: 'G' });
    expect(segmentLabel(OTHER_SEGMENT)).toBe('Autre activité');
  });

  it('campagne : enregistrée, relue, modifiée et interrogée', async () => {
    const ctx = await newCtx();
    const base = { name: 'Photographes test', family: 'direct' as const, segments: [OTHER_SEGMENT], zone: { mode: 'departements' as const, departments: ['21'] }, daily_new_cap: 5 };
    expect(() => validateCampaign(base)).toThrow(/précisez/);
    const id = await createCampaign(ctx.db, { ...base, custom_segment: { label: ' Photographes ', codes: ['74.20Z'], keyword: '  ' } });
    const c = (await getCampaign(ctx.db, id))!;
    expect(c.custom_segment).toEqual({ label: 'Photographes', sector: null, codes: ['74.20Z'], keyword: null });
    expect(campaignSpecs(c)).toEqual([{ section: 'M', codes: ['74.20Z'], segment: OTHER_SEGMENT }]);
    expect(campaignSegment(c, OTHER_SEGMENT)?.label).toBe('Photographes');
    await updateCampaign(ctx.db, id, { ...base, segments: [OTHER_SEGMENT, 'couvreur'], custom_segment: { label: 'Garages', sector: 'auto' } });
    const u = (await getCampaign(ctx.db, id))!;
    expect(u.segments).toEqual([OTHER_SEGMENT, 'couvreur']);
    expect(u.custom_segment).toMatchObject({ label: 'Garages', sector: 'auto', codes: [] });
    // Sans « Autre », rien n'est conservé.
    await updateCampaign(ctx.db, id, { ...base, segments: ['menuisier'], custom_segment: { label: 'Garages', sector: 'auto' } });
    expect((await getCampaign(ctx.db, id))!.custom_segment).toBeNull();
  });
});

describe('volume et propriété des sites', () => {
  it('analyse environ 20 entreprises par contact visé, plafonnée à 200 par campagne', () => {
    expect(campaignDailyAnalyses(1)).toBe(20);
    expect(campaignDailyAnalyses(5)).toBe(100);
    expect(campaignDailyAnalyses(50)).toBe(200);
  });

  it('annuaires reconnus, ressemblance du domaine, SIREN cités', () => {
    expect(isDirectory('https://www.pagesjaunes.fr/pros/1')).toBe(true);
    expect(isDirectory('https://annuaire-exemple.invalid/')).toBe(true);
    expect(isDirectory('https://www.menuiserie-exemple.fr/')).toBe(false);
    expect(domainResembles('https://www.menuiserie-exemple.fr/', ['Menuiserie Exemple'])).toBe(true);
    expect(domainResembles('https://exemple.wixsite.com/site', ['Exemple SARL'])).toBe(true);
    expect(domainResembles('https://www.autre-nom.fr/', ['Menuiserie Exemple'])).toBe(false);
    expect(sirensIn('RCS Dijon 999 999 999 — SIRET 88888888800012')).toEqual(['999999999', '888888888']);
  });
});
