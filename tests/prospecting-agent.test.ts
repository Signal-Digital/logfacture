import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup } from './helpers';
import { createCompany, getCompany, listContacts } from '@/domain/companies';
import { listOpportunities } from '@/domain/pipeline';
import { patchSetting, getSetting } from '@/domain/settings';
import type { NetClient, NetRequest, NetResponse } from '@/lib/net';
import { parseHtml, parseRobots, robotsAllows, isParkedPage } from '@/domain/prospecting/html';
import { domainGuesses, findWebsite, verifySite } from '@/domain/prospecting/website';
import { buildSearchUrl, discoverCompanies, mapSireneResult, titleCase } from '@/domain/prospecting/sirene';
import { computeScore } from '@/domain/prospecting/scoring';
import { proposeSlots, workday } from '@/domain/prospecting/messages';
import { parseIcs, icsDate } from '@/domain/prospecting/calendar';
import { runDailyRound, autoRunDue } from '@/domain/prospecting/runner';
import {
  candidateDetail, listCandidates, listDrafts, markDraftSent, promoteCandidate, recordReply, releaseDueFollowUps, getCandidate, generateDrafts,
} from '@/domain/prospecting/candidates';
import { listReports, reportText } from '@/domain/prospecting/report';
import { findOptout } from '@/domain/prospecting/compliance';
import { addDays, today } from '@/lib/format';

const yearsAgo = (n: number) => `${new Date().getFullYear() - n}-03-01`;

function sireneResult(o: Record<string, any>) {
  return {
    siren: o.siren,
    nom_complet: o.nom,
    etat_administratif: o.etat ?? 'A',
    statut_diffusion: 'O',
    opposition_diffusion_commerciale: o.opposition ?? false,
    activite_principale: o.naf,
    nature_juridique: o.nj ?? '5499',
    tranche_effectif_salarie: o.tranche ?? '02',
    date_creation: o.creation ?? yearsAgo(8),
    dirigeants: o.dirigeants ?? [],
    complements: { est_association: false, est_administration: false },
    siege: {
      siret: `${o.siren}00012`, adresse: o.adresse, code_postal: o.cp, libelle_commune: o.ville, departement: '69', latitude: '45.76', longitude: '4.83',
      liste_enseignes: o.enseignes ?? null, nom_commercial: null, etat_administratif: 'A', statut_diffusion_etablissement: 'O', activite_principale: o.naf,
    },
  };
}

const SIRENE_PAGE = {
  total_results: 7,
  total_pages: 1,
  page: 1,
  per_page: 25,
  results: [
    sireneResult({ siren: '811234567', nom: 'BOULANGERIE MARTIN', naf: '10.71C', adresse: '3 PLACE DU MARCHE 69001 LYON', cp: '69001', ville: 'LYON', dirigeants: [{ nom: 'MARTIN', prenoms: 'PAUL ANDRE', qualite: 'Gérant', type_dirigeant: 'personne physique', date_de_naissance: '1975-04' }] }),
    sireneResult({ siren: '822345678', nom: 'HOLDING DUPONT', naf: '64.20Z', adresse: '1 RUE X 69002 LYON', cp: '69002', ville: 'LYON' }),
    sireneResult({ siren: '833456789', nom: 'MENUISERIE DISCRETE', naf: '43.32A', adresse: '1 RUE Y 69003 LYON', cp: '69003', ville: 'LYON', opposition: true }),
    sireneResult({ siren: '844567890', nom: 'AGENCE WEB CONCURRENTE', naf: '62.01Z', adresse: '1 RUE Z 69004 LYON', cp: '69004', ville: 'LYON' }),
    sireneResult({ siren: '855678901', nom: 'GARAGE DURAND', naf: '45.20A', tranche: '01', adresse: '8 AVENUE DES PINS 69005 LYON', cp: '69005', ville: 'LYON', dirigeants: [{ nom: 'DURAND', prenoms: 'LUC', qualite: 'Président', type_dirigeant: 'personne physique' }] }),
    sireneResult({ siren: '866789012', nom: 'JEUNE POUSSE', naf: '47.11B', creation: `${new Date().getFullYear()}-01-01`, adresse: '1 RUE W 69006 LYON', cp: '69006', ville: 'LYON' }),
    sireneResult({ siren: '877890123', nom: 'FLEURISTE ROSE', naf: '47.76Z', adresse: '2 RUE DES FLEURS 69007 LYON', cp: '69007', ville: 'LYON' }),
  ],
};

const MARTIN_HOME = `<!doctype html><html><head><title>Accueil</title>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script></head>
<body><h1>Boulangerie Martin</h1><p>Pains et viennoiseries artisanales à Lyon depuis 1990.</p>
<img src="a.jpg"><img src="b.jpg"><img src="c.jpg" alt="pain">
<a href="/contact">Contact</a> <a href="/mentions-legales">Mentions légales</a>
<footer>© 2019 Boulangerie Martin — 04 78 00 00 00</footer></body></html>`;
const MARTIN_LEGAL = `<html><head><title>Mentions légales</title></head><body><h1>Mentions légales</h1><p>Boulangerie Martin SARL, SIREN 811 234 567, RCS Lyon. Hébergeur : OVH.</p></body></html>`;
const MARTIN_CONTACT = `<html><head><title>Contact</title></head><body><h1>Contact</h1><p>Écrivez-nous : <a href="mailto:contact@boulangeriemartin.fr">contact@boulangeriemartin.fr</a></p><form></form></body></html>`;

function ok(req: NetRequest, body: string, extra: Partial<NetResponse> = {}): NetResponse {
  return { status: 200, url: req.url, redirects: [], headers: { 'content-type': 'text/html; charset=utf-8' }, body, bytes: body.length, truncated: false, elapsed_ms: 300, ...extra };
}

/** Faux Internet : annuaire, OpenStreetMap, sites, PageSpeed, agenda. */
function fakeWeb(ics = ''): NetClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async fetch(req) {
      calls.push(req.url);
      const u = new URL(req.url);
      if (u.hostname === 'recherche-entreprises.api.gouv.fr') return ok(req, JSON.stringify(u.searchParams.get('page') === '1' && u.searchParams.get('section_activite_principale') === 'F' && u.searchParams.get('tranche_effectif_salarie') === '01' ? SIRENE_PAGE : { ...SIRENE_PAGE, results: [] }), { headers: { 'content-type': 'application/json' } });
      if (u.hostname === 'overpass-api.de' || u.hostname === 'overpass.private.coffee') return ok(req, JSON.stringify({ elements: [{ tags: { name: 'Fleuriste Rose', shop: 'florist', website: 'https://www.fleuriste-rose-lyon.fr' } }] }));
      if (u.hostname === 'www.googleapis.com') return ok(req, '{}', { status: 429 });
      if (u.hostname === 'agenda.exemple.fr') return ok(req, ics, { headers: { 'content-type': 'text/calendar' } });
      if (u.hostname === 'www.boulangeriemartin.fr') {
        if (u.protocol === 'http:') return ok(req, MARTIN_HOME, { url: 'https://www.boulangeriemartin.fr/' });
        if (u.pathname === '/') return ok(req, MARTIN_HOME);
        if (u.pathname === '/mentions-legales') return ok(req, MARTIN_LEGAL);
        if (u.pathname === '/contact') return ok(req, MARTIN_CONTACT);
        return ok(req, 'introuvable', { status: 404 });
      }
      if (u.hostname === 'www.fleuriste-rose-lyon.fr') {
        if (u.pathname === '/') return ok(req, `<html lang="fr"><head><meta name="viewport" content="width=device-width"><title>Fleuriste Rose — fleurs à Lyon 7e</title><meta name="description" content="Fleuriste à Lyon"></head><body><h1>Fleuriste Rose</h1><p>Fleuriste à Lyon. ${'Bouquets de saison. '.repeat(80)}</p><a href="/mentions">Mentions légales</a><a href="mailto:bonjour@fleuriste-rose-lyon.fr">email</a></body></html>`);
        if (u.pathname === '/mentions') return ok(req, '<html><body>Fleuriste Rose — SIREN 877890123</body></html>');
        return ok(req, '', { status: 404 });
      }
      throw new Error('Connexion impossible : dns error: failed to lookup address information');
    },
  };
}

async function setupAgent(ics = '') {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  await patchSetting(ctx.db, 'company', { phone: '06 00 00 00 00', website: 'https://qarvo-digital.fr' });
  await patchSetting(ctx.db, 'prospecting', { enabled: true, departments: ['69'], booking_url: 'https://calendar.app.google/rdv-signal', calendar_ics_url: ics ? 'webcal://agenda.exemple.fr/basic.ics' : '', min_score: 50, required_contacts: 'aucune' });
  const web = fakeWeb(ics);
  ctx.net = web;
  return { ctx, web };
}

describe('agent de prospection — briques', () => {
  it('analyse HTML, robots.txt, pages parking et noms de domaine', () => {
    const p = parseHtml(MARTIN_HOME);
    expect(p.title).toBe('Accueil');
    expect(p.h1).toEqual(['Boulangerie Martin']);
    expect(p.viewport).toBe('');
    expect(p.imagesWithoutAlt).toBe(2);
    expect(p.copyrightYear).toBe(2019);
    expect(p.phones).toEqual(['0478000000']);
    const r = parseRobots('User-agent: *\nDisallow: /admin\nAllow: /admin/public\nSitemap: https://x.fr/sitemap.xml');
    expect(robotsAllows(r, '/admin/secret')).toBe(false);
    expect(robotsAllows(r, '/admin/public/page')).toBe(true);
    expect(robotsAllows(r, '/contact')).toBe(true);
    expect(r.sitemaps).toEqual(['https://x.fr/sitemap.xml']);
    expect(isParkedPage(parseHtml('<title>Ce nom de domaine est à vendre</title>'), '')).toBe(true);
    expect(domainGuesses('Boulangerie Martin SARL', null)).toEqual(['boulangeriemartin.fr', 'boulangeriemartin.com', 'boulangerie-martin.fr', 'boulangerie-martin.com']);
    expect(domainGuesses('SAS Garage du Centre', 'Garage du Centre').slice(0, 2)).toEqual(['garagecentre.fr', 'garagecentre.com']);
    expect(domainGuesses('Mc Renov', null, 8, 'Beynost')).toEqual(expect.arrayContaining(['mcrenov.fr', 'mc-renov.fr', 'mcrenov-beynost.fr', 'mcrenovbeynost.fr']));
    expect(titleCase('BOULANGERIE DU PORT SARL')).toBe('Boulangerie du Port SARL');
  });

  it('requête annuaire : TPE/PME actives, hors associations et administrations', async () => {
    const { ctx } = await setupAgent();
    const s = await getSetting(ctx.db, 'prospecting');
    const url = new URL(buildSearchUrl(s, '69', 'F', 2));
    expect(new URL(buildSearchUrl(s, '69', 'F', 1, '03')).searchParams.get('tranche_effectif_salarie')).toBe('03');
    expect(mapSireneResult({ ...SIRENE_PAGE.results[0], nombre_etablissements_ouverts: 12 }, s, today())).toBe('reseau');
    expect(mapSireneResult({ ...SIRENE_PAGE.results[0], nature_juridique: '9300' }, s, today())).toBe('association');
    expect(mapSireneResult({ ...SIRENE_PAGE.results[0], statut_diffusion: undefined }, s, today())).toBe('diffusion');
    expect(mapSireneResult({ ...SIRENE_PAGE.results[0], siege: { ...SIRENE_PAGE.results[0].siege, departement: '94' } }, s, today())).toBe('hors_zone');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ departement: '69', section_activite_principale: 'F', etat_administratif: 'A', est_association: 'false', est_administration: 'false', per_page: '25', page: '2', tranche_effectif_salarie: '01,02,03,11,12,21,22,31' });
    expect(mapSireneResult(SIRENE_PAGE.results[1], s, today())).toBe('naf_exclu');
    expect(mapSireneResult(SIRENE_PAGE.results[2], s, today())).toBe('diffusion');
    expect(mapSireneResult(SIRENE_PAGE.results[3], s, today())).toBe('concurrent');
    expect(mapSireneResult(SIRENE_PAGE.results[5], s, today())).toBe('trop_recent');
    const m = mapSireneResult(SIRENE_PAGE.results[0], s, today());
    expect(m).toMatchObject({ name: 'Boulangerie Martin', city: 'Lyon', naf_label: 'industrie alimentaire', executives: [{ first_name: 'Paul', last_name: 'Martin', role: 'Gérant' }] });
    expect(JSON.stringify(m)).not.toContain('1975'); // date de naissance jamais conservée
  });

  it('score lisible et créneaux de rendez-vous', () => {
    const none = computeScore({ websiteStatus: 'absent', findings: [], headcount: '02', createdOn: yearsAgo(5), nafCode: '43.22A', hasEmail: false, hasPhone: true, hasExecutive: true, today: today() });
    expect(none.total).toBe(35 + 15 + 13 + 5 + 10);
    expect(none.parts.map((p) => p.points)).toEqual([35, 15, 13, 5, 10]);
    const good = computeScore({ websiteStatus: 'verifie', findings: [], headcount: '02', createdOn: yearsAgo(5), nafCode: '43.22A', hasEmail: true, hasPhone: true, hasExecutive: true, today: today() });
    expect(good.total).toBe(13 + 10 + 10);
    const slots = proposeSlots('2026-12-04', ['2026-12-08T10:00:00']); // vendredi ; mardi 10 h occupé
    expect(slots).toEqual(['mardi 8 décembre à 14 h 30', 'jeudi 10 décembre à 10 h']);
  });

  it('site protégé contre les robots : « à vérifier », jamais « aucun site »', async () => {
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: true });
    ctx.net = { async fetch(req) {
      const u = new URL(req.url);
      if (u.hostname === 'overpass-api.de' || u.hostname === 'overpass.private.coffee') return ok(req, '{"elements":[]}');
      if (u.hostname.endsWith('plomberie-alpha.fr')) return ok(req, 'Access denied', { status: 403 });
      throw new Error('Connexion impossible : dns error');
    } };
    const r = await findWebsite(ctx, { name: 'Plomberie Alpha', enseigne: null, siren: '123456789', city: 'Lyon', postal_code: '69001', latitude: 45.7, longitude: 4.8 });
    expect(r).toMatchObject({ status: 'a_verifier', url: 'https://www.plomberie-alpha.fr/' });
    expect(computeScore({ websiteStatus: 'a_verifier', findings: [], headcount: '02', createdOn: null, nafCode: '43.22A', hasEmail: false, hasPhone: false, hasExecutive: false, today: today() }).parts[0].points).toBe(10);
  });

  it('vérification : la commune est exigée, annuaires et fiches tierces écartés', async () => {
    const ctx = await newCtx();
    const page = (url: string, html: string) => ({ url, res: { status: 200, url, redirects: [], headers: { 'content-type': 'text/html' }, body: html, bytes: html.length, truncated: false, elapsed_ms: 100 }, page: parseHtml(html) });
    const id = { siren: '999999999', city: 'Saint-Laurent-de-Mure', postal_code: '69720', latitude: null, longitude: null, enseigne: null };
    // Nom distinctif sans commune : homonyme possible, plus accepté (recettes de décembre 2026).
    const art = await verifySite(ctx, { ...id, name: 'Artigaz' }, page('https://www.artigaz.fr/', '<title>Artigaz — chauffage et gaz</title><body>Bienvenue chez Artigaz</body>'));
    expect(art.status).toBeNull();
    expect(art.failure).toBe('homonyme');
    const artOk = await verifySite(ctx, { ...id, name: 'Artigaz' }, page('https://www.artigaz.fr/', '<title>Artigaz — chauffage et gaz</title><body>Artigaz, 69720 Saint-Laurent-de-Mure</body>'));
    expect(artOk.status).toBe('trouve');
    const homonyme = await verifySite(ctx, { ...id, name: 'Artigaz' }, page('https://www.artigaz.fr/', '<title>Artigaz</title><body>Artigaz, 12 rue des Lilas, 31000 Toulouse</body>'));
    expect(homonyme.status).toBeNull();
    expect(homonyme.how).toMatch(/homonyme/);
    const gen = await verifySite(ctx, { ...id, name: 'Garage Durand' }, page('https://www.garagedurand.fr/', '<title>Garage Durand</title><body>Garage Durand à Brest</body>'));
    expect(gen.status).toBeNull();
    // Fiche d'annuaire affichant le SIREN : jamais le site de l'entreprise.
    const fiche = await verifySite(ctx, { ...id, name: 'Artigaz' }, page('https://www.pagesjaunes.fr/pros/123', '<body>Artigaz SIREN 999 999 999 Saint-Laurent-de-Mure</body>'));
    expect(fiche).toMatchObject({ status: null, failure: 'non_correspondant' });
    // Plateforme inconnue, domaine sans rapport, SIREN affiché : fiche sur un site tiers.
    const tiers = await verifySite(ctx, { ...id, name: 'Artigaz' }, page('https://www.plateforme-exemple.invalid/artisan/artigaz', '<body>Artigaz SIRET 99999999900011 69720 Saint-Laurent-de-Mure</body>'));
    expect(tiers).toMatchObject({ status: null, failure: 'non_correspondant' });
    // Domaine au nom de l'entreprise, SIREN sur l'accueil : confirmé.
    const conf = await verifySite(ctx, { ...id, name: 'Artigaz' }, page('https://www.artigaz.fr/', '<body>Artigaz — SIREN 999 999 999</body>'));
    expect(conf.status).toBe('verifie');
    // Adresse saisie par vous : le domaine n'a pas besoin de ressembler au nom.
    const manuel = await verifySite(ctx, { ...id, name: 'Artigaz' }, page('https://www.marque-exemple.fr/', '<body>Artigaz, 69720 Saint-Laurent-de-Mure</body>'), { trusted: true });
    expect(manuel.status).toBe('trouve');
  });

  it("l'annuaire demande de ralentir (429) : attente puis nouvel essai", async () => {
    const { ctx } = await setupAgent();
    let n = 0;
    ctx.net = { async fetch(req) {
      n += 1;
      return n === 1 ? ok(req, '', { status: 429, headers: { 'retry-after': '1' } }) : ok(req, JSON.stringify(SIRENE_PAGE), { headers: { 'content-type': 'application/json' } });
    } };
    const s = await getSetting(ctx.db, 'prospecting');
    const r = await discoverCompanies(ctx, s, 2, { maxRequests: 3 });
    expect(r.added).toBe(2);
    expect(r.requests).toBe(2);
  }, 15000);

  it('OpenStreetMap : téléphone et email repris même sans site', async () => {
    const { ctx } = await setupAgent();
    const { osmLookup, resetOsmBreaker } = await import('@/domain/prospecting/website');
    resetOsmBreaker();
    ctx.net = { async fetch(req) {
      return ok(req, JSON.stringify({ elements: [
        { tags: { name: 'MC Rénov', craft: 'builder', phone: '+33 4 72 00 00 00', email: 'Contact@McRenov.fr' } },
        { tags: { name: 'Boulangerie voisine', phone: '+33 4 72 11 11 11' } },
      ] }));
    } };
    const r = await osmLookup(ctx, { name: 'Mc Renov', enseigne: null, siren: null, city: 'Beynost', postal_code: '01700', latitude: 45.8, longitude: 5.0 });
    expect(r).toEqual({ websites: [], phones: ['+33 4 72 00 00 00'], emails: ['contact@mcrenov.fr'] });
  });

  it('lecture iCal', () => {
    const ev = parseIcs('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1@x\r\nDTSTART;TZID=Europe/Paris:20261210T100000\r\nSUMMARY:Échange découverte\\, Boulangerie\r\n Martin\r\nATTENDEE;CN=Paul:mailto:Contact@BoulangerieMartin.fr\r\nEND:VEVENT\r\nEND:VCALENDAR');
    expect(ev).toEqual([{ uid: '1@x', start: '2026-12-10T10:00:00', summary: 'Échange découverte, BoulangerieMartin', description: '', location: '', attendees: ['contact@boulangeriemartin.fr'], status: '' }]);
    expect(icsDate('20261210')).toBe('2026-12-10T00:00:00');
  });
});

describe('agent de prospection — tournée complète', () => {
  it('trouve, analyse, qualifie, rédige ; puis validation, envoi, relances, rendez-vous et rapport', async () => {
    const ics = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:rdv-1@google.com\r\nDTSTART:${addDays(today(), 3).replace(/-/g, '')}T090000Z\r\nSUMMARY:Échange découverte — 30 min\r\nATTENDEE:mailto:contact@qarvo-digital.fr\r\nATTENDEE:mailto:contact@boulangeriemartin.fr\r\nEND:VEVENT\r\nEND:VCALENDAR`;
    const { ctx, web } = await setupAgent(ics);
    // Une entreprise déjà présente dans le CRM n'est jamais proposée (pas de doublon).
    const existing = await createCompany(ctx.db, { name: 'Fleuriste Rose', siret: '87789012300012', city: 'Lyon' });
    const crmBefore = await getCompany(ctx.db, existing);

    expect(await autoRunDue(ctx)).toBe(true);
    const report = await runDailyRound(ctx, { reason: 'automatique' });
    expect(await autoRunDue(ctx)).toBe(false);
    expect(report.run).toMatchObject({ discovered: 2, analysed: 2, qualified: 2, drafts: 2 });
    expect(report.run!.skipped).toMatchObject({ 'Activité exclue': 1, 'Opposée à la prospection ou diffusion restreinte': 1, 'Concurrent (agence web, logiciel, publicité)': 1, 'Entreprise trop récente': 1, 'Déjà dans votre CRM': 1 });
    expect(await getCompany(ctx.db, existing)).toEqual(crmBefore);
    // Jamais de requête vers LinkedIn ni vers un réseau local.
    expect(web.calls.some((u) => /linkedin/.test(u))).toBe(false);

    const cands = await listCandidates(ctx.db);
    const martin = cands.find((c) => c.siren === '811234567')!;
    const garage = cands.find((c) => c.siren === '855678901')!;
    expect(martin).toMatchObject({ status: 'qualifie', website: 'https://www.boulangeriemartin.fr/', website_status: 'verifie', email: 'contact@boulangeriemartin.fr', phone: '04 78 00 00 00' });
    expect(garage).toMatchObject({ status: 'qualifie', website_status: 'absent', website: null });
    const detail = (await candidateDetail(ctx.db, martin.id))!;
    const codes = detail.audit!.findings.map((f) => f.code);
    expect(codes).toEqual(expect.arrayContaining(['no_viewport', 'old_copyright', 'no_meta_description', 'bad_title', 'img_alt', 'no_cookie_consent', 'no_sitemap']));
    expect(codes).not.toContain('no_legal');
    expect(detail.audit!.data!.pagespeed_error).toMatch(/quota/);
    expect(detail.score!.parts.find((p) => p.key === 'besoin')!.points).toBeGreaterThan(20);

    const drafts = await listDrafts(ctx.db, { candidateId: martin.id });
    expect(drafts.map((d) => d.channel).sort()).toEqual(['appel', 'email', 'linkedin']);
    const email = drafts.find((d) => d.channel === 'email')!;
    expect(email.recipient).toBe('contact@boulangeriemartin.fr');
    expect(email.body).toMatch(/^Bonjour Paul Martin,/);
    // Premier contact : une observation formulée comme une piste, une question simple, pas de lien ni d'alarme.
    // Phase 3 : un fait constaté (balise absente), jamais « s'affiche mal » (affichage réel non vérifié).
    expect(email.body).toContain("Boulangerie Martin : sa page d'accueil ne déclare pas d'adaptation aux écrans de téléphone");
    expect(email.body).not.toMatch(/s'affiche mal/);
    expect(email.body).toContain('Voulez-vous que je vous les envoie ?');
    expect(email.body).not.toContain('https://calendar.app.google/rdv-signal');
    expect(email.body).not.toMatch(/perdre des clients|concurrents|non sécurisé|CNIL|obligatoires/i);
    expect(email.subject).not.toMatch(/améliorer|remarques/i);
    expect(email.body.split('\n—\n')[0].split(/\s+/).length).toBeLessThan(110);
    expect(email.body).toContain('STOP');
    if (process.env.APERCU) for (const d of drafts) console.log(`\n===== ${d.channel} =====\n${d.subject ?? ''}\n${d.body}`);
    const li = drafts.find((d) => d.channel === 'linkedin')!;
    const note = li.body.split('\n')[1];
    expect(note.length).toBeLessThanOrEqual(300);
    expect((await listDrafts(ctx.db, { candidateId: garage.id })).map((d) => d.channel)).toEqual(['linkedin']);

    // Aucun envoi tant que le prospect n'est pas validé.
    await expect(markDraftSent(ctx, email.id)).rejects.toThrow(/Ajoutez d'abord/);
    // Validation : fiche CRM + contact. V2 (AC-OPP-01) : aucune opportunité créée automatiquement.
    const companyId = await promoteCandidate(ctx, martin.id);
    const company = (await getCompany(ctx.db, companyId))!;
    expect(company).toMatchObject({ name: 'Boulangerie Martin', siren: '811234567', city: 'Lyon', postal_code: '69001', address_line1: '3 PLACE DU MARCHE', source: 'Agent de prospection', commercial_status: 'a_contacter', website: 'https://www.boulangeriemartin.fr/' });
    expect((await listContacts(ctx.db, { companyId }))[0]).toMatchObject({ first_name: 'Paul', last_name: 'Martin', job_title: 'Gérant' });
    expect(await listOpportunities(ctx.db, { companyId })).toHaveLength(0);
    expect((await getCandidate(ctx.db, martin.id))!.status).toBe('ajoute_crm');

    // Vous envoyez l'email depuis votre messagerie, puis vous le confirmez.
    await markDraftSent(ctx, email.id);
    expect((await getCompany(ctx.db, companyId))!.commercial_status).toBe('contacte');
    // Régénérer après une modification des coordonnées ne recrée jamais un email déjà envoyé.
    await generateDrafts(ctx.db, martin.id, { replace: true });
    expect((await listDrafts(ctx.db, { candidateId: martin.id })).filter((d) => d.channel === 'email' && d.step === 0)).toHaveLength(1);
    const planned = await listDrafts(ctx.db, { status: 'planifie', candidateId: martin.id });
    const plannedEmails = planned.filter((d) => d.channel === 'email');
    // Relances email : jours ouvrés seulement.
    expect(plannedEmails.map((d) => [d.step, d.scheduled_for])).toEqual([[1, workday(addDays(today(), 4))], [2, workday(addDays(today(), 10))]]);
    expect(plannedEmails[0].subject).toBe(`Re: ${email.subject}`);
    // Séquence mixte : le script d'appel devient la relance téléphonique (J+2 puis J+7, jours ouvrés), sans doublon.
    const plannedCalls = planned.filter((d) => d.channel === 'appel').sort((a, b) => a.step - b.step);
    expect(plannedCalls.map((d) => [d.step, d.scheduled_for])).toEqual([[10, workday(addDays(today(), 2))], [11, workday(addDays(today(), 7))]]);
    expect(plannedCalls[0].body).toContain('Email envoyé le');
    expect((await listDrafts(ctx.db, { candidateId: martin.id })).filter((d) => d.channel === 'appel' && d.step === 0)).toHaveLength(0);
    const relances = await ctx.db.all<any>("SELECT title, due_at, status FROM activities WHERE company_id = ? AND type = 'relance' ORDER BY due_at", [companyId]);
    expect(relances.map((r) => r.status)).toEqual(['a_faire', 'a_faire', 'a_faire', 'a_faire']);
    // Envois suspendus (réglage par défaut) : aucune relance ne passe dans la file.
    expect(await releaseDueFollowUps(ctx.db, addDays(today(), 12))).toBe(0);
    await patchSetting(ctx.db, 'prospecting', { sending_paused: false });
    expect(await releaseDueFollowUps(ctx.db, workday(addDays(today(), 4)))).toBe(2);

    // Le prospect réserve un créneau : le rendez-vous est détecté dans l'agenda.
    const second = await runDailyRound(ctx, { reason: 'manuel' });
    expect(second.run!.rdv_detected).toBe(1);
    const rdv = await ctx.db.all<any>("SELECT title, due_at FROM activities WHERE company_id = ? AND type = 'rdv'", [companyId]);
    expect(rdv).toHaveLength(1);
    expect((await getCompany(ctx.db, companyId))!.commercial_status).toBe('rdv');
    // V2 (AC-OPP-01) : le changement de statut ne crée aucune opportunité ; elle se crée explicitement (RDV, réponse, devis).
    expect(await listOpportunities(ctx.db, { companyId })).toHaveLength(0);
    expect((await listDrafts(ctx.db, { candidateId: martin.id })).filter((d) => d.step > 0 && d.step < 20).every((d) => d.status === 'annule')).toBe(true);
    expect((await listDrafts(ctx.db, { candidateId: martin.id })).some((d) => d.step === 20)).toBe(false); // réservation en ligne : pas de confirmation en double
    expect((await ctx.db.all<any>("SELECT status FROM activities WHERE company_id = ? AND type = 'relance'", [companyId])).every((r) => r.status === 'annule')).toBe(true);
    // Une seule fois par événement.
    await runDailyRound(ctx);
    expect(await ctx.db.all("SELECT * FROM activities WHERE company_id = ? AND type = 'rdv'", [companyId])).toHaveLength(1);
    const lastRun = await ctx.db.get<any>('SELECT stats FROM agent_runs ORDER BY id DESC LIMIT 1');
    expect(JSON.parse(lastRun.stats).rdv_detected).toBe(0);

    const reports = await listReports(ctx.db);
    expect(reports).toHaveLength(1);
    expect(reports[0].pipeline).toMatchObject({ in_crm: 1, rdv_7d: 1, sent_today: 1 });
    expect(reportText(reports[0])).toContain('Rapport de prospection');
  });

  it('opposition, doublon au moment de la validation et rattachement sans modification', async () => {
    const { ctx } = await setupAgent();
    await runDailyRound(ctx);
    const garage = (await listCandidates(ctx.db)).find((c) => c.siren === '855678901')!;
    const existing = await createCompany(ctx.db, { name: 'Garage Durand', city: 'Lyon', phone: '04 00 00 00 01' });
    const before = await getCompany(ctx.db, existing);
    await expect(promoteCandidate(ctx, garage.id)).rejects.toThrow(/déjà présente/);
    expect(await promoteCandidate(ctx, garage.id, { attachTo: existing })).toBe(existing);
    expect(await getCompany(ctx.db, existing)).toEqual(before);
    const notes = await ctx.db.all<any>("SELECT title FROM activities WHERE company_id = ? AND type = 'note'", [existing]);
    expect(notes.map((n) => n.title)).toContain("Analyse de l'agent de prospection");

    const martin = (await listCandidates(ctx.db)).find((c) => c.siren === '811234567')!;
    await promoteCandidate(ctx, martin.id);
    await recordReply(ctx, martin.id, 'stop');
    expect(await findOptout(ctx.db, { email: 'contact@boulangeriemartin.fr' })).not.toBeNull();
    const m = (await getCandidate(ctx.db, martin.id))!;
    expect(m.outcome).toBe('stop');
    expect((await getCompany(ctx.db, m.company_id!))!).toMatchObject({ commercial_status: 'perdu', lost_reason: 'Opposition à la prospection (STOP)' });
    expect((await listDrafts(ctx.db, { candidateId: martin.id })).every((d) => d.status === 'annule')).toBe(true);
    await expect(generateDrafts(ctx.db, martin.id, { replace: true })).resolves.toBeGreaterThanOrEqual(0);
    expect((await listDrafts(ctx.db, { candidateId: martin.id })).some((d) => d.channel === 'email' && d.status === 'brouillon')).toBe(false);
  });

  it('désactivé ou sans réseau : la tournée ne démarre pas', async () => {
    const ctx = await newCtx();
    await expect(runDailyRound(ctx)).rejects.toThrow(/désactivé/);
    await patchSetting(ctx.db, 'prospecting', { enabled: true });
    await expect(runDailyRound(ctx)).rejects.toThrow(/application de bureau/);
    expect(await autoRunDue(ctx)).toBe(false);
  });
});
