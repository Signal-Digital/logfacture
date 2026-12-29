/** Tests unitaires du prototype Exa (sans réseau, entreprises fictives). */
import { describe, expect, it } from 'vitest';
import { BudgetExceeded, ExaClient, estimateSearchCost } from '../prototype/exa/exa';
import { isDirectory, isGenericMailbox } from '../prototype/exa/directories';
import { collectContacts, emailKind, rankEmails } from '../prototype/exa/contacts';
import { qualify, type QualifyInput } from '../prototype/exa/qualify';
import { sirensIn, siteQuery } from '../prototype/exa/methods';
import { parseRobots, robotsAllows } from '../prototype/exa/nodeNet';
import { assessOwnership, domainResembles, platformHostsFrom, sharedValues } from '../prototype/exa/official';
import { parseHtml } from '@/domain/prospecting/html';
import { finding } from '@/domain/prospecting/audit';
import { newCtx } from './helpers';

const KEY = 'cle-de-test-0123456789';

function fakeExa(responses: { status: number; body: unknown }[]) {
  const sent: { url: string; headers: Record<string, string>; body: any }[] = [];
  let i = 0;
  const fn = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = responses[Math.min(i++, responses.length - 1)];
    return { status: r.status, text: async () => JSON.stringify(r.body) };
  };
  return { fn, sent };
}

describe('client Exa', () => {
  it('appelle le serveur standard en recherche « lite » et compte le coût réel', async () => {
    const f = fakeExa([{ status: 200, body: { results: [{ url: 'https://couverture-exemple.invalid/', title: 'Exemple' }], costDollars: { total: 0.004 } } }]);
    const exa = new ExaClient(KEY, 2, f.fn);
    const r = await exa.search('Couverture Exemple couvreur Dijon', { purpose: 'test' });
    expect(r).toHaveLength(1);
    expect(f.sent[0].url).toBe('https://api.exa.ai/search');
    expect(f.sent[0].body).toMatchObject({ type: 'lite', numResults: 10, userLocation: 'FR' });
    expect(exa.spent).toBe(0.004);
    expect(JSON.stringify(exa.calls)).not.toContain(KEY);
  });

  it('refuse un appel AVANT envoi si le plafond serait dépassé', async () => {
    const f = fakeExa([{ status: 200, body: { results: [], costDollars: { total: 0.004 } } }]);
    const exa = new ExaClient(KEY, 0.01, f.fn);
    await exa.search('a', { purpose: 't' });
    await exa.search('b', { purpose: 't' });
    await expect(exa.search('c', { purpose: 't' })).rejects.toBeInstanceOf(BudgetExceeded);
    expect(f.sent).toHaveLength(2);
    expect(exa.spent).toBeLessThanOrEqual(0.01);
  });

  it('compte les nouvelles tentatives (erreur serveur puis succès)', async () => {
    const f = fakeExa([{ status: 503, body: {} }, { status: 200, body: { results: [], costDollars: { total: 0.004 } } }]);
    const exa = new ExaClient(KEY, 2, f.fn);
    expect(await exa.search('x', { purpose: 't' })).toEqual([]);
    expect(exa.calls).toHaveLength(2);
    expect(exa.spent).toBeCloseTo(0.008);
  }, 10000);

  it('estime le coût des résultats au-delà de 10', () => {
    expect(estimateSearchCost('lite', 10)).toBe(0.004);
    expect(estimateSearchCost('auto', 20)).toBeCloseTo(0.017);
  });

  it('explique un refus sans jamais citer la clé', async () => {
    const f = fakeExa([{ status: 403, body: { error: 'Key not valid for this region', tag: 'FEATURE_DISABLED' } }]);
    const exa = new ExaClient(KEY, 2, f.fn, 'https://api.eu.exa.ai');
    const err = (await exa.search('x', { purpose: 't' }).catch((e) => e)) as Error;
    expect(err.message).toMatch(/403 : FEATURE_DISABLED — Key not valid/);
    expect(err.message).not.toContain(KEY);
    expect(f.sent).toHaveLength(1);
  });

  it('refuse de démarrer sans clé', () => {
    expect(() => new ExaClient('', 2)).toThrow();
  });
});

describe('sources', () => {
  it('écarte annuaires et réseaux sociaux', () => {
    expect(isDirectory('https://www.pagesjaunes.fr/pros/123')).toBe(true);
    expect(isDirectory('https://fr-fr.facebook.com/x')).toBe(true);
    expect(isDirectory('https://www.societe.com/societe/x.html')).toBe(true);
    expect(isDirectory('https://www.menuiserie-exemple.fr/')).toBe(false);
  });

  it('la requête ne contient que nom, métier et ville', () => {
    expect(siteQuery({ name: 'MENUISERIE EXEMPLE', enseigne: null, city: 'BEAUNE', postal_code: '21200', siren: '123456789' }, 'menuisier')).toBe('MENUISERIE EXEMPLE menuisier BEAUNE');
  });

  it('lit un SIREN ou un SIRET dans des mentions légales', () => {
    expect(sirensIn('SARL au capital de 5 000 € — RCS Dijon 812 345 678 — TVA FR00')).toEqual(['812345678']);
    expect(sirensIn('SIRET : 812 345 678 00021')).toEqual(['812345678']);
    expect(sirensIn('Téléphone 03 80 12 34 56')).toEqual([]);
  });

  it('respecte robots.txt', () => {
    const r = parseRobots('User-agent: *\nDisallow: /admin\nAllow: /admin/public\n\nUser-agent: AutreRobot\nDisallow: /');
    expect(robotsAllows(r, '/contact')).toBe(true);
    expect(robotsAllows(r, '/admin/x')).toBe(false);
    expect(robotsAllows(r, '/admin/public/page')).toBe(true);
    expect(robotsAllows(parseRobots('User-agent: *\nDisallow: /'), '/')).toBe(false);
  });
});

describe('coordonnées sourcées', () => {
  const page = (url: string, html: string) => ({ url, res: { status: 200, url, redirects: [], headers: { 'content-type': 'text/html' }, body: html, bytes: html.length, truncated: false, elapsed_ms: 10 }, page: parseHtml(html) });

  it('classe les adresses et n’en invente aucune', () => {
    expect(emailKind('contact@menuiserie-exemple.fr', 'www.menuiserie-exemple.fr')).toBe('domaine_du_site');
    expect(emailKind('menuiserie.exemple@orange.fr', 'menuiserie-exemple.fr')).toBe('messagerie_grand_public');
    expect(emailKind('studio@agence-web.invalid', 'menuiserie-exemple.fr')).toBe('tiers');
    expect(isGenericMailbox('contact@x.fr')).toBe(true);
    expect(isGenericMailbox('jean.dupont@x.fr')).toBe(false);
  });

  it('garde la page source et la date, rejette les adresses de tiers', async () => {
    const ctx = await newCtx();
    const home = page('https://www.menuiserie-exemple.fr/', '<html><title>Menuiserie</title><body><p>Tél. 03 80 00 00 00</p><a href="mailto:contact@menuiserie-exemple.fr">écrire</a><p>Site réalisé par studio@agence-web.invalid</p></body></html>');
    const r = await collectContacts(ctx, home as any, undefined, { now: '2026-12-29T10:00:00Z', mx: async () => true });
    expect(r.emails).toEqual([{ value: 'contact@menuiserie-exemple.fr', kind: 'domaine_du_site', generic: true, source_url: 'https://www.menuiserie-exemple.fr/', seen_at: '2026-12-29T10:00:00Z', mx: true }]);
    expect(r.phones[0]).toMatchObject({ source_url: 'https://www.menuiserie-exemple.fr/' });
    expect(r.rejected).toEqual(['studio@agence-web.invalid']);
    expect(r.failure).toBeNull();
  });

  it('sans coordonnée publiée : raison explicite, aucune adresse déduite du domaine', async () => {
    const ctx = await newCtx();
    const home = page('https://www.couverture-exemple.fr/', '<html><body><form><input name="email"></form></body></html>');
    const r = await collectContacts(ctx, home as any, undefined, {});
    expect(r.emails).toEqual([]);
    expect(r.failure).toMatch(/aucune adresse ni téléphone/);
  });

  it('écarte une adresse dont le domaine n’a pas de serveur de messagerie', async () => {
    const ctx = await newCtx();
    const home = page('https://www.couverture-exemple.fr/', '<html><body>contact@couverture-exemple.fr</body></html>');
    const r = await collectContacts(ctx, home as any, undefined, { mx: async () => false });
    expect(r.emails).toEqual([]);
    expect(r.failure).toMatch(/sans serveur de messagerie/);
  });

  it('préfère la boîte générique du domaine', () => {
    const base = { source_url: 'u', seen_at: 'd', mx: null };
    const sorted = rankEmails([
      { value: 'a@gmail.com', kind: 'messagerie_grand_public', generic: false, ...base },
      { value: 'jean@exemple.fr', kind: 'domaine_du_site', generic: false, ...base },
      { value: 'contact@exemple.fr', kind: 'domaine_du_site', generic: true, ...base },
    ]);
    expect(sorted.map((e) => e.value)).toEqual(['contact@exemple.fr', 'jean@exemple.fr', 'a@gmail.com']);
  });
});

describe('qualification : éligible, à vérifier, non retenu', () => {
  const email = { value: 'contact@exemple.fr', kind: 'domaine_du_site' as const, generic: true, source_url: 'https://exemple.fr/contact', seen_at: '2026-12-29', mx: true };
  const site = { kind: 'officiel' as const, ownership: 'officiel_confirme' as const, url: 'https://exemple.fr/' };
  const base: QualifyInput = { registryOk: true, segmentMatch: true, site, findings: [], auditGaps: [], emails: [email], phones: [], optedOut: false, recentContact: false };
  const f = (code: string) => ({ ...finding(code, 'preuve'), url: 'https://exemple.fr/', confidence: 'confirme' as const });

  it('site officiel + défaut majeur + coordonnée sourcée = éligible (refonte)', () => {
    const q = qualify({ ...base, findings: [f('no_viewport')] });
    expect(q).toMatchObject({ outcome: 'eligible', offer: 'refonte', reliability: 'haute' });
    expect(q.evidence[0].url).toBe('https://exemple.fr/');
  });

  it('une performance mobile mesurée faible est un défaut majeur', () => {
    expect(qualify({ ...base, findings: [f('psi_perf_low')] }).outcome).toBe('eligible');
  });

  it('aucun défaut mais mesure incomplète = à vérifier (inconnu, pas négatif)', () => {
    const q = qualify({ ...base, auditGaps: ['performance mobile non mesurée'] });
    expect(q.outcome).toBe('a_verifier');
    expect(q.negatives).toEqual([]);
    expect(q.unknowns[0]).toMatch(/performance mobile non mesurée/);
  });

  it('aucun défaut avec mesure complète = non retenu (négatif vérifié)', () => {
    const q = qualify(base);
    expect(q.outcome).toBe('non_retenu');
    expect(q.negatives).toContain('Aucun défaut significatif constaté');
  });

  it('un seul défaut significatif ne suffit pas ; deux, oui', () => {
    expect(qualify({ ...base, findings: [f('no_contact'), f('bad_title')] }).outcome).toBe('non_retenu');
    expect(qualify({ ...base, findings: [f('no_contact'), f('thin_content')] }).outcome).toBe('eligible');
  });

  it('un constat non confirmé ne compte pas', () => {
    expect(qualify({ ...base, findings: [{ ...f('no_viewport'), confidence: 'non_confirme' as const }] }).eligible).toBe(false);
  });

  it('création : « aucun site trouvé » n’affirme jamais l’absence, et sans coordonnée de l’artisan reste non retenu', () => {
    const q = qualify({ ...base, emails: [], site: { kind: 'aucun', searchedWith: ['domaines probables', 'moteur de recherche Exa'], platforms: ['annuaire.invalid'] } });
    expect(q.offer).toBe('creation');
    expect(q.motive).toMatch(/absence non confirmée/);
    expect(q.outcome).toBe('non_retenu');
    expect(q.negatives.join()).toMatch(/annuaires, non exploités/);
  });

  it('création : recherche incomplète = inconnu', () => {
    const q = qualify({ ...base, emails: [], phones: [{ value: '03 80 00 00 00', source_url: 'x', seen_at: 'd' }], site: { kind: 'aucun', searchedWith: ['domaines probables'], platforms: [] } });
    expect(q.outcome).toBe('a_verifier');
  });

  it('site inconnu = à vérifier', () => {
    expect(qualify({ ...base, site: { kind: 'inconnu', reason: 'site protégé' } }).outcome).toBe('a_verifier');
  });

  it('opposition et contact récent bloquent', () => {
    const good = { ...base, findings: [f('no_viewport')] };
    expect(qualify({ ...good, optedOut: true }).outcome).toBe('non_retenu');
    expect(qualify({ ...good, recentContact: true }).outcome).toBe('non_retenu');
  });

  it('site officiel sans coordonnée publiée : non retenu, motif explicite', () => {
    const q = qualify({ ...base, findings: [f('no_viewport')], emails: [] });
    expect(q.negatives).toContain('Aucune coordonnée publiée sur le site officiel');
  });
});

describe('propriété des sites (correction de la première recette)', () => {
  const page = (url: string, html: string) => ({ url, res: { status: 200, url, redirects: [], headers: { 'content-type': 'text/html' }, body: html, bytes: html.length, truncated: false, elapsed_ms: 10 }, page: parseHtml(html) }) as any;
  const co = { siren: '812345678', name: 'MENUISERIE EXEMPLE', enseigne: null, city: 'Beaune', postal_code: '21200' };

  it('fiche d’annuaire affichant le SIREN : plateforme, jamais site officiel', () => {
    const fiche = page('https://annuaire-artisans.invalid/menuisier/beaune/menuiserie-exemple/', '<h1>Menuiserie Exemple</h1><p>SIREN 812 345 678 — Beaune 21200</p>');
    expect(assessOwnership(co, fiche, undefined, new Set()).ownership).toBe('plateforme');
    expect(assessOwnership(co, fiche, undefined, new Set(['annuaire-artisans.invalid'])).ownership).toBe('plateforme');
  });

  it('SIREN dans les mentions légales du site : officiel confirmé', () => {
    const home = page('https://www.menuiserie-exemple.fr/', '<p>Accueil</p>');
    const legal = page('https://www.menuiserie-exemple.fr/mentions-legales', '<p>SARL Menuiserie Exemple — RCS Dijon 812 345 678</p>');
    expect(assessOwnership(co, home, legal, new Set()).ownership).toBe('officiel_confirme');
  });

  it('domaine deviné à partir d’un nom de famille, site étranger : incertain, pas officiel', () => {
    const c = { siren: '812345678', name: 'MARTIN SARL', enseigne: null, city: 'Dole', postal_code: '39100' };
    const home = page('https://martin.invalid/', '<p>Welcome to Martin Inc, our products</p>');
    expect(assessOwnership(c, home, undefined, new Set()).ownership).toBe('incertain');
  });

  it('mentions légales d’une autre entreprise sur un domaine sans rapport : tiers', () => {
    const home = page('https://www.autre-site.invalid/', '<p>Menuiserie Exemple Beaune</p>');
    const legal = page('https://www.autre-site.invalid/mentions', '<p>Éditeur : SAS Plateforme, SIREN 999 888 777</p>');
    expect(assessOwnership(co, home, legal, new Set()).ownership).toBe('tiers');
  });

  it('domaine au nom de l’entreprise, nom et commune présents, en français : officiel probable', () => {
    const home = page('https://menuiserie-exemple.fr/', '<title>Menuiserie Exemple</title><p>Votre menuisier à Beaune, devis gratuit, contact</p>');
    expect(assessOwnership(co, home, undefined, new Set()).ownership).toBe('officiel_probable');
  });

  it('ressemblance du domaine : mot distinctif, sigle, sous-domaine de créateur de site', () => {
    expect(domainResembles('https://www.exemple-toiture.fr/', ['Sarl Exemple'])).toBe(true);
    expect(domainResembles('https://www.atelier-acs.invalid/', ["L'Atelier Christophe Suard"])).toBe(true);
    expect(domainResembles('https://exemple.wixsite.com/site', ['Exemple Couverture'])).toBe(true);
    expect(domainResembles('https://www.toitures-dijon.fr/', ['Sarl Exemple'])).toBe(false);
  });

  it('plateformes et numéros partagés détectés sur plusieurs entreprises', () => {
    const hosts = platformHostsFrom([{ urls: ['https://p.invalid/a', 'https://x.fr/'] }, { urls: ['https://p.invalid/b'] }, { urls: ['https://p.invalid/c'] }]);
    expect([...hosts]).toEqual(['p.invalid']);
    expect([...sharedValues([['09 72 00 00 00', '03 80 00 00 01'], ['09 72 00 00 00']])]).toEqual(['09 72 00 00 00']);
  });
});
