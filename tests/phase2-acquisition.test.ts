/**
 * Phase 2 — acquisition commerciale : score V2 explicable, segments, campagnes,
 * messages par segment, plafonds, corrections résiduelles et pilote fictif.
 * Données fictives, services simulés : aucun email réel, aucun accès réseau.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { createDb } from '@/lib/db';
import { nodeDriver } from '@/lib/db/nodeDriver';
import { migrations } from '@/lib/db/migrations';
import { initDatabase } from '@/domain/seed';
import { getSetting, patchSetting } from '@/domain/settings';
import type { NetClient, NetRequest, NetResponse } from '@/lib/net';
import { allowTestSending, completeSetup, newCtx } from './helpers';
import { fakeServices } from './fakeServices';
import { computeScoreV2, type V2Input, type V2Result } from '@/domain/prospecting/scoringV2';
import { classifySegment, monthsSince, segmentDef, zoneDepartments, zoneLabel } from '@/domain/prospecting/segments';
import { partnerSignals } from '@/domain/prospecting/partners';
import { checkMessage, messageCore, type GuardFacts } from '@/domain/prospecting/messageGuard';
import { finding } from '@/domain/prospecting/audit';
import { addOptout, findOptout, optoutMention, removeOptout } from '@/domain/prospecting/compliance';
import { classify, freshText } from '@/domain/prospecting/inbox';
import {
  generateDrafts, getCandidate, listDrafts, messageContext, recordReply, refreshScoreV2, restoreCandidate,
} from '@/domain/prospecting/candidates';
import {
  campaignProspects, createCampaign, discoverForCampaign, getCampaign, previewCampaignMessages, reanalysisCandidates, setCampaignStatus, validateCampaign,
} from '@/domain/prospecting/campaigns';
import { assertCanSend, sendingBudget } from '@/domain/prospecting/sendGuard';
import { buildSegmentEmail } from '@/domain/prospecting/segmentMessages';
import { DIRECT_CASES, PARTNER_CASES, seedPilot } from './fixtures/pilot';

afterEach(() => { vi.useRealTimers(); });

const TODAY = '2026-12-23';

function input(over: Partial<V2Input> = {}): V2Input {
  return {
    family: 'direct', segment: 'couvreur', today: TODAY, nafCode: '43.91B', createdOn: '2015-01-01', etabCreatedOn: null,
    siteState: 'confirme', siteConfirmedByHuman: false, noSiteConfirmed: false, findings: [], auditPartial: false,
    headcount: '02', isIndividual: false, finances: null, rge: false, google: null,
    emailStatus: 'confirmee', hasEmail: true, hasPhone: true, hasExecutive: true, partner: null,
    optedOut: false, recentContact: null, thresholds: { priority: 70, explore: 50 }, ...over,
  };
}
const part = (r: V2Result, k: string) => r.parts.find((p) => p.key === k)!;
const conf = (code: string, url = 'https://exemple.fr/') => ({ ...finding(code), url, observed_at: '2026-12-22T09:00:00Z', confidence: 'confirme' as const });

// ---------- 1. Score V2 explicable ----------

describe('score V2 explicable', () => {
  it('total sur 100 = somme des 5 critères (barème direct 30/30/15/15/10, partenaire 30/30/20/15/5), chaque point justifié', () => {
    const r = computeScoreV2(input({ findings: [conf('no_viewport'), conf('psi_perf_low')], finances: { year: '2024', ca: 420000, resultat_net: 30000 }, rge: true }));
    expect(r.parts.map((p) => [p.key, p.max])).toEqual([['besoin', 30], ['timing', 30], ['capacite', 15], ['fiabilite', 15], ['adequation', 10]]);
    const rp = computeScoreV2(input({ family: 'partenaire', segment: 'agence_com', nafCode: '73.11Z' }));
    expect(rp.parts.map((p) => [p.key, p.max])).toEqual([['complementarite', 30], ['renfort', 30], ['soustraitance', 20], ['fiabilite', 15], ['capacite', 5]]);
    expect(r.total).toBe(r.parts.reduce((s, p) => s + p.points, 0));
    for (const p of r.parts) {
      expect(p.points).toBeLessThanOrEqual(p.max);
      expect(p.items.length).toBeGreaterThan(0);
      for (const i of p.items) expect(['fait', 'indice', 'inconnu']).toContain(i.kind);
    }
    expect(part(r, 'capacite').items.find((i) => /Chiffre d'affaires/.test(i.label))?.kind).toBe('fait');
    expect(r.summary).toMatch(/\d+\/100/);
  });

  it('seuils configurables : prioritaire / éligible / non retenu', () => {
    const base = input({ findings: [conf('no_viewport')], finances: { year: '2024', ca: 420000, resultat_net: 30000 } });
    const r = computeScoreV2(base);
    expect(computeScoreV2({ ...base, thresholds: { priority: r.total, explore: r.total - 1 } }).tier).toBe('prioritaire');
    expect(computeScoreV2({ ...base, thresholds: { priority: r.total + 1, explore: r.total } }).tier).toBe('eligible');
    expect(computeScoreV2({ ...base, thresholds: { priority: 100, explore: r.total + 1 } }).tier).toBe('non_retenu');
  });

  it('données manquantes : aucun chiffre inventé, signalées « inconnu », score bas', () => {
    const r = computeScoreV2(input({ siteState: 'non_trouve', createdOn: null, headcount: null, finances: null, hasPhone: false, hasExecutive: false }));
    const cap = part(r, 'capacite');
    expect(cap.items.some((i) => i.kind === 'inconnu' && /Comptes non publiés/.test(i.label))).toBe(true);
    expect(r.unknowns.length).toBeGreaterThan(2);
    expect(JSON.stringify(r)).not.toMatch(/budget estimé|CA estimé/i);
    expect(r.tier).toBe('non_retenu');
  });

  it("l'absence de site n'est jamais une intention d'achat", () => {
    const notFound = computeScoreV2(input({ siteState: 'non_trouve', findings: [] }));
    const t = part(notFound, 'timing');
    expect(t.points).toBe(0);
    expect(t.items.some((i) => /pas un signal d'achat/.test(i.label))).toBe(true);
    // Absence confirmée par vous : besoin vérifié, mais toujours aucun point de timing.
    const confirmed = computeScoreV2(input({ siteState: 'non_trouve', noSiteConfirmed: true }));
    expect(part(confirmed, 'timing').points).toBe(0);
    expect(part(confirmed, 'besoin').items[0].kind).toBe('fait');
  });

  it('entreprise récente (1 à 9 mois) : signal de timing vérifié', () => {
    const r = computeScoreV2(input({ createdOn: '2026-08-10' }));
    expect(monthsSince('2026-08-10', TODAY)).toBe(4);
    const it0 = part(r, 'timing').items.find((i) => /créée/i.test(i.label))!;
    expect(it0).toMatchObject({ kind: 'fait', points: 20 });
    expect(part(computeScoreV2(input({ createdOn: '2026-12-10' })), 'timing').points).toBeLessThan(20);
  });

  it('site non confirmé : aucun constat ne compte comme besoin vérifié', () => {
    const probable = computeScoreV2(input({ siteState: 'probable', findings: [conf('no_viewport')] }));
    expect(part(probable, 'besoin').items.every((i) => i.kind !== 'fait')).toBe(true);
    expect(part(probable, 'timing').items.some((i) => /dysfonctionnement/i.test(i.label) && i.points > 0)).toBe(false);
    const confirmed = computeScoreV2(input({ siteState: 'confirme', findings: [conf('no_viewport')] }));
    expect(part(confirmed, 'besoin').points).toBeGreaterThan(part(probable, 'besoin').points);
  });

  it('blocages indépendants du score : opposition, identité contradictoire, adresse non vérifiée, déjà contacté', () => {
    const strong = { findings: [conf('no_viewport'), conf('psi_perf_low')], createdOn: '2026-08-10', finances: { year: '2024', ca: 900000, resultat_net: 50000 } };
    expect(computeScoreV2(input({ ...strong, optedOut: true })).blockers.join()).toMatch(/opposition/i);
    expect(computeScoreV2(input({ ...strong, siteState: 'contradictoire' })).blockers.join()).toMatch(/contradictoire/i);
    expect(computeScoreV2(input({ ...strong, emailStatus: 'incertaine' })).blockers.join()).toMatch(/vérifi/i);
    expect(computeScoreV2(input({ ...strong, recentContact: 'Déjà contacté : premier email envoyé le 13/11/2026.' })).blockers.join()).toMatch(/Déjà contacté/);
    expect(computeScoreV2(input(strong)).blockers).toEqual([]);
  });

  it('agence web : besoin non lié à son propre site (aucun audit), signaux de collaboration', () => {
    const sig = partnerSignals([
      { url: 'https://agence.example/', text: 'Agence de communication : identité visuelle, print, réseaux sociaux.' },
      { url: 'https://agence.example/recrutement', text: 'Nous recrutons un développeur web WordPress.' },
    ], '2026-12-22T09:00:00Z');
    expect(sig.signals.map((s) => s.code)).toEqual(expect.arrayContaining(['recrutement_tech']));
    for (const s of sig.signals) expect(s.url).toMatch(/^https:\/\/agence\.example/);
    const r = computeScoreV2(input({ family: 'partenaire', segment: 'agence_com', nafCode: '73.11Z', partner: sig, findings: [conf('no_viewport')] }));
    expect(part(r, 'renfort').items.some((i) => /recrute/i.test(i.label))).toBe(true);
    // Les constats sur son site ne comptent jamais pour un partenaire.
    expect(JSON.stringify(r.parts)).not.toMatch(/mobile|viewport|constat/i);
    expect(part(r, 'complementarite').points).toBeGreaterThan(0);
  });
});

// ---------- 2. Segmentation ----------

describe('segmentation', () => {
  it('classe couvreurs, piscinistes, rénovation, récentes et partenaires', () => {
    expect(classifySegment({ naf_code: '43.91B', name: 'TOITURES DUPONT' }, ['couvreur', 'renovation'], TODAY)?.key).toBe('couvreur');
    expect(classifySegment({ naf_code: '43.99D', name: 'AZUR PISCINES' }, ['pisciniste', 'renovation'], TODAY)?.key).toBe('pisciniste');
    expect(classifySegment({ naf_code: '43.99D', name: 'DUPONT ET FILS' }, ['pisciniste'], TODAY)).toBeFalsy();
    expect(classifySegment({ naf_code: '43.34Z', name: 'PEINTURE MARTIN' }, ['couvreur', 'renovation'], TODAY)?.key).toBe('renovation');
    expect(classifySegment({ naf_code: '43.21A', name: 'ELEC NEUF', created_on: '2026-06-01' }, ['recente'], TODAY)?.key).toBe('recente');
    expect(classifySegment({ naf_code: '43.21A', name: 'ELEC ANCIEN', created_on: '2010-06-01' }, ['recente'], TODAY)).toBeFalsy();
    expect(classifySegment({ naf_code: '73.11Z', name: 'AGENCE BLEUE' }, ['agence_com', 'studio'], TODAY)?.key).toBe('agence_com');
    expect(segmentDef('agence_web')?.family).toBe('partenaire');
  });

  it('zones : Bourgogne pilote (21, 58, 71, 89), départements, France', () => {
    expect(zoneDepartments({ mode: 'region', region: 'bourgogne' })).toEqual(['21', '58', '71', '89']);
    expect(zoneLabel({ mode: 'region', region: 'bourgogne' })).toMatch(/Bourgogne/);
    expect(zoneDepartments({ mode: 'departements', departments: ['21', '71'] })).toEqual(['21', '71']);
    expect(zoneDepartments({ mode: 'france' })).toEqual([]);
  });

  it('validation : segments de la famille, partenaires en France entière, volume 1 à 50', () => {
    const ok = { name: 'Test', family: 'direct' as const, segments: ['couvreur'], objective: '', zone: { mode: 'region' as const, region: 'bourgogne' }, daily_new_cap: 10, offer_key: null, template_key: null };
    expect(() => validateCampaign(ok)).not.toThrow();
    expect(() => validateCampaign({ ...ok, segments: ['agence_web'] })).toThrow();
    expect(() => validateCampaign({ ...ok, daily_new_cap: 0 })).toThrow();
    expect(() => validateCampaign({ ...ok, name: ' ' })).toThrow();
    expect(() => validateCampaign({ ...ok, family: 'partenaire', segments: ['agence_web'] })).toThrow();
    expect(() => validateCampaign({ ...ok, family: 'partenaire', segments: ['agence_web'], zone: { mode: 'france' } })).not.toThrow();
  });

  it("recherche de campagne : annuaire simulé, segments et période respectés, réglages généraux inchangés", async () => {
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: true, crawl_delay_ms: 0 });
    const before = await getSetting(ctx.db, 'prospecting');
    const res = (req: NetRequest, body: unknown): NetResponse => {
      const b = JSON.stringify(body);
      return { status: 200, url: req.url, redirects: [], headers: { 'content-type': 'application/json' }, body: b, bytes: b.length, truncated: false, elapsed_ms: 100 };
    };
    const r = (siren: string, nom: string, naf: string, creation: string, dep = '21') => ({
      siren, nom_complet: nom, etat_administratif: 'A', statut_diffusion: 'O', opposition_diffusion_commerciale: false, activite_principale: naf, nature_juridique: '5499',
      tranche_effectif_salarie: '01', date_creation: creation, dirigeants: [], complements: { est_rge: naf === '43.91B' },
      finances: { '2024': { ca: 250000, resultat_net: 10000 } },
      siege: { siret: `${siren}00012`, adresse: '1 RUE X', code_postal: `${dep}000`, libelle_commune: 'DIJON', departement: dep, latitude: '47.3', longitude: '5.0', etat_administratif: 'A', statut_diffusion_etablissement: 'O', activite_principale: naf, date_creation: creation },
    });
    const urls: string[] = [];
    const net: NetClient = {
      async fetch(req) {
        urls.push(req.url);
        const u = new URL(req.url);
        if (u.hostname !== 'recherche-entreprises.api.gouv.fr') throw new Error('hors annuaire');
        if (u.searchParams.get('page') !== '1') return res(req, { total_results: 0, total_pages: 1, page: 2, per_page: 25, results: [] });
        const results = u.searchParams.get('activite_principale')?.includes('43.91')
          ? [r('900000101', 'TOITURES EXEMPLE', '43.91B', '2012-01-01'), r('900000102', 'MENUISERIE EXEMPLE', '43.32A', '2012-01-01')]
          : u.searchParams.get('section_activite_principale') === 'F' && !u.searchParams.get('activite_principale')
            ? [r('900000103', 'NOUVEAU BATIMENT EXEMPLE', '43.21A', '2026-07-01'), r('900000104', 'ANCIEN BATIMENT EXEMPLE', '43.21A', '2001-07-01')]
            : [];
        return res(req, { total_results: results.length, total_pages: 1, page: 1, per_page: 25, results });
      },
    };
    ctx.net = net;
    const id = await createCampaign(ctx.db, { name: 'Pilote', family: 'direct', segments: ['couvreur', 'recente'], objective: '', zone: { mode: 'departements', departments: ['21'] }, daily_new_cap: 5, offer_key: null, template_key: null });
    const stats = await discoverForCampaign(ctx, id, 20);
    expect(urls.every((u) => u.startsWith('https://recherche-entreprises.api.gouv.fr/'))).toBe(true);
    expect(urls.some((u) => /departement=21/.test(u))).toBe(true);
    const rows = await ctx.db.all<any>('SELECT siren, segment, family, campaign_id, extra FROM prospect_candidates ORDER BY siren');
    expect(rows.map((x) => [x.siren, x.segment])).toEqual([['900000101', 'couvreur'], ['900000103', 'recente']]);
    expect(rows.every((x) => x.family === 'direct' && x.campaign_id === id)).toBe(true);
    expect(JSON.parse(rows[0].extra)).toMatchObject({ rge: true, finances: { year: '2024', ca: 250000 } });
    expect(stats.skipped.hors_periode ?? 0).toBeGreaterThanOrEqual(1);
    expect(await getSetting(ctx.db, 'prospecting')).toEqual(before);
    expect(JSON.parse((await getCampaign(ctx.db, id))!.cursor || '{}').stats.added).toBe(2);
  });
});

// ---------- 3. Pilote fictif : scoring, messages, validateur ----------

describe('campagne pilote (fictive, sans envoi)', () => {
  it('20 prospects fictifs : score détaillé, messages validés, blocages justifiés', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00'));
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    await patchSetting(ctx.db, 'company', { trade_name: 'Signal Digital', manager: 'Giovani Zunino', email: 'contact@signal-digital.fr' });
    const { direct, partner, ids } = await seedPilot(ctx.db);
    const all = [...DIRECT_CASES, ...PARTNER_CASES];
    const out: string[] = [];
    for (const k of all) {
      const c = (await getCandidate(ctx.db, ids[k.key]))!;
      const v2 = JSON.parse(c.score_v2_detail!) as V2Result;
      expect(v2.parts).toHaveLength(5);
      expect(v2.total).toBe(c.score_v2);
      const p = await previewCampaignMessages(ctx.db, c.id);
      // Tous les modèles passent le validateur (premier email et deux relances).
      expect(p.errors.flatMap((e) => e.errors), `${k.key} ${JSON.stringify(p.errors)}`).toEqual([]);
      expect(p.followUps).toHaveLength(2);
      const core = messageCore(p.email.body);
      if (c.family === 'partenaire') {
        expect(core).not.toMatch(/votre site|site internet de votre|refonte de votre/i);
        expect(core).toMatch(/marque blanche|collaboration/i);
        expect(p.linkedin?.body).toBeTruthy();
      }
      // Aucune référence ni résultat inventés : aucune n'est validée dans le pilote.
      expect(core).not.toMatch(/j'ai (réalisé|accompagné) (le site|la refonte) d|nos clients|\d+ ?% de|déjà \d+ clients/i);
      out.push(JSON.stringify({ k: k.key, total: v2.total, tier: v2.tier, blockers: v2.blockers }));
    }
    const get = async (key: string) => JSON.parse((await getCandidate(ctx.db, ids[key]))!.score_v2_detail!) as V2Result;
    // Opposition, déjà contacté, identité contradictoire, adresse à vérifier : bloqués.
    expect((await get('D10')).blockers.join()).toMatch(/opposition/i);
    expect((await get('D9')).blockers.join()).toMatch(/Déjà contacté/);
    expect((await get('D7')).blockers.join()).toMatch(/contradictoire/i);
    expect((await get('D8')).blockers.join()).toMatch(/vérifi/i);
    expect((await get('P9')).blockers.join()).toMatch(/contradictoire/i);
    // Profils forts : couvreur établi avec dysfonctionnements confirmés, agence qui recrute un développeur.
    // Phase 3 : domaine en page d'attente et absence de site confirmée (besoin vérifié) + création récente : prioritaires.
    expect((await get('D1')).tier).toBe('prioritaire');
    expect((await get('D4')).tier).toBe('prioritaire');
    expect((await get('D2')).tier).toBe('eligible');
    // Agence qui recrute un développeur (offre datée du 02/12/2026) : éligible.
    expect((await get('P3')).tier).toBe('eligible');
    // Données manquantes : non retenu, jamais « estimé ».
    expect((await get('D6')).tier).toBe('non_retenu');
    // Le site d'un partenaire n'est jamais audité.
    for (const k of PARTNER_CASES) expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM site_audits WHERE candidate_id = ?', [ids[k.key]]))!.n).toBe(0);
    // Retenus / écartés avec justification.
    for (const camp of [direct, partner]) {
      const pr = await campaignProspects(ctx.db, camp);
      expect(pr.retained.length + pr.excluded.length).toBe(10);
      for (const x of [...pr.retained, ...pr.excluded]) expect(x.reason.length).toBeGreaterThan(5);
      expect(pr.excluded.some((x) => x.name === 'Exemple Piscines Services')).toBe(camp === direct);
    }
    // Rien n'a été envoyé ; les campagnes restent en brouillon.
    expect((await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status = 'envoye' AND sent_at >= '2026-12-01'"))!.n).toBe(0);
    expect((await getCampaign(ctx.db, direct))!.status).toBe('brouillon');
    if (process.env.PILOT_OUT) writeFileSync(process.env.PILOT_OUT, await pilotReport(ctx, ids));
    expect(out).toHaveLength(20);
  });

  it('messages par métier : contexte vérifié du prospect, variantes A et B', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00'));
    const ctx = await newCtx();
    const { ids } = await seedPilot(ctx.db);
    const text = async (key: string) => {
      const c = (await getCandidate(ctx.db, ids[key]))!;
      return buildSegmentEmail(await messageContext(ctx.db, c), TODAY, { offerKey: null });
    };
    const d1 = await text('D1'); // couvreur, domaine en page d'attente
    const d4 = await text('D4'); // pisciniste, absence de site confirmée, créé il y a 7 mois
    const d2 = await text('D2'); // couvreur, site confirmé avec constats confirmés
    expect(d1.body).toMatch(/page d.attente/i);
    expect(d2.body).toMatch(/J'ai consulté le site/);
    expect(d4.body).toMatch(/piscine/i);
    expect(d1.body).toMatch(/couverture/i);
    for (const t of [d1, d2, d4]) {
      // Variante A (par défaut) : une seule question commerciale, pas de proposition d'appel.
      expect(t.variant).toMatch(/^A-/);
      expect(t.body).not.toMatch(/quart d'heure au téléphone/);
      expect(messageCore(t.body).match(/\?/g)!.length).toBe(1);
    }
    const c1 = (await getCandidate(ctx.db, ids.D1))!;
    const b1 = buildSegmentEmail(await messageContext(ctx.db, c1), TODAY, { offerKey: 'site_artisan', variant: 'B' });
    expect(b1.variant).toMatch(/^B-/);
    expect(b1.body).toMatch(/Je propose un site vitrine/);
    expect(b1.body).toMatch(/quart d'heure au téléphone/);
    // Site seulement probable : aucune observation sur son site.
    const d8 = await text('D8');
    expect(messageCore(d8.body)).not.toMatch(/consulté le site|votre site/i);
  });
});

// ---------- 4. Validateur : références, partenaires ----------

describe('validateur adapté', () => {
  const facts = (over: Partial<GuardFacts> = {}): GuardFacts => ({ channel: 'email', step: 0, expectedSalutation: 'Bonjour,', site: 'incertain', confirmedCodes: [], allowedNumbers: [], optoutEmail: 'contact@signal-digital.fr', ...over });
  const body = (core: string) => `Bonjour,\n\nJe suis Giovani Zunino, développeur web indépendant installé en Bourgogne. ${core} Je réalise des sites simples et je m'occupe du référencement local pour les entreprises du bâtiment.\n\nSeriez-vous d'accord pour en parler ?\n\nBien cordialement,\nGiovani Zunino\n\n—\n${optoutMention('Signal Digital', 'contact@signal-digital.fr', 'site')}`;

  it('référence citée sans validation : refusée ; référence validée : acceptée', () => {
    const t = { subject: 'Votre visibilité', body: body("J'ai réalisé le site de la Boulangerie Dupont à Dijon.") };
    expect(checkMessage(t, facts()).errors.join()).toMatch(/Référence ou réalisation citée sans référence validée/);
    expect(checkMessage(t, facts({ referenceLabels: ['la Boulangerie Dupont'] })).ok).toBe(true);
  });

  it('message à un partenaire : aucun jugement sur son site', () => {
    const t = { subject: 'Collaboration', body: body('Votre site mériterait une refonte, et je peux vous aider en marque blanche.') };
    expect(checkMessage(t, facts({ family: 'partenaire' })).errors.join()).toMatch(/partenaire/);
    const ok = { subject: 'Collaboration', body: body('Je développe des sites en marque blanche pour des agences de communication.') };
    expect(checkMessage(ok, facts({ family: 'partenaire' })).ok).toBe(true);
  });
});

// ---------- 5. Plafonds sur plusieurs campagnes ----------

describe('plafonds sur plusieurs campagnes', () => {
  async function setup() {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    await patchSetting(ctx.db, 'company', { trade_name: 'Signal Digital', manager: 'Giovani Zunino', email: 'contact@signal-digital.fr' });
    ctx.services = fakeServices();
    await allowTestSending(ctx.db);
    const com = await getSetting(ctx.db, 'commercial');
    await patchSetting(ctx.db, 'commercial', { offers: com.offers.map((o) => ({ ...o, validated: true })) });
    const mk = async (name: string, cap: number) => {
      const id = await createCampaign(ctx.db, { name, family: 'direct', segments: ['couvreur'], objective: '', zone: { mode: 'region', region: 'bourgogne' }, daily_new_cap: cap, offer_key: null, template_key: null });
      await setCampaignStatus(ctx.db, id, 'active');
      // Ce test porte sur les plafonds : validation manuelle du pilote désactivée (testée en phase 3).
      await ctx.db.run('UPDATE campaigns SET manual_review = 0 WHERE id = ?', [id]);
      return id;
    };
    let n = 0;
    const add = async (campaignId: number) => {
      n++;
      const id = (await ctx.db.run(
        `INSERT INTO prospect_candidates (siren, name, naf_code, city, department, created_on, source, status, campaign_id, family, segment, site_state, no_site_confirmed_at, email, email_status, email_source, phone, executives, analysed_at)
         VALUES (?, ?, '43.91B', 'Dijon', '21', '2026-08-01', 'test', 'qualifie', ?, 'direct', 'couvreur', 'non_trouve', '2026-12-20T10:00:00Z', ?, 'manuelle', 'manuel', '03 80 00 00 00', '[]', '2026-12-20T10:00:00Z')`,
        [`9100000${String(n).padStart(2, '0')}`, `Toitures Exemple ${n}`, campaignId, `contact${n}@toitures-exemple-${n}.fr`],
      )).lastInsertId;
      await refreshScoreV2(ctx.db, id);
      await generateDrafts(ctx.db, id);
      const d = (await listDrafts(ctx.db, { candidateId: id })).find((x) => x.channel === 'email' && x.step === 0)!;
      expect(d.guard_errors ?? '[]').toBe('[]');
      return { id, draft: d.id };
    };
    const markSent = (draftId: number) => ctx.db.run("UPDATE outreach_drafts SET status = 'envoye', sent_at = ? WHERE id = ?", [new Date().toISOString(), draftId]);
    return { ctx, mk, add, markSent };
  }

  it('volume propre à chaque campagne', async () => {
    const { ctx, mk, add, markSent } = await setup();
    const a = await mk('A', 1);
    const b = await mk('B', 2);
    const a1 = await add(a); const a2 = await add(a); const b1 = await add(b);
    await assertCanSend(ctx, a1.draft, { skipSpacing: true });
    await markSent(a1.draft);
    await expect(assertCanSend(ctx, a2.draft, { skipSpacing: true })).rejects.toThrow(/Volume quotidien de la campagne « A »/);
    await expect(assertCanSend(ctx, b1.draft, { skipSpacing: true })).resolves.toBeUndefined();
  });

  it('plafond global commun à toutes les campagnes', async () => {
    const { ctx, mk, add, markSent } = await setup();
    await patchSetting(ctx.db, 'prospecting', { daily_new_contacts_cap: 2 });
    const a = await mk('A', 10);
    const b = await mk('B', 10);
    const x = [await add(a), await add(b), await add(b)];
    await markSent(x[0].draft);
    await markSent(x[1].draft);
    await expect(assertCanSend(ctx, x[2].draft, { skipSpacing: true })).rejects.toThrow(/Plafond de nouveaux contacts atteint/);
  });

  it('relances dues prioritaires : la capacité restante leur est réservée', async () => {
    const { ctx, mk, add, markSent } = await setup();
    await patchSetting(ctx.db, 'prospecting', { daily_send_cap: 3, daily_new_contacts_cap: 10 });
    const a = await mk('A', 10);
    const p1 = await add(a); const p2 = await add(a); const p3 = await add(a);
    await markSent(p1.draft);
    for (const p of [p2, p3]) await ctx.db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, recipient, subject, body, status, campaign_id) VALUES (?, 'email', 1, 'x@exemple.fr', 'Re', 'Relance', 'approuve', ?)", [p.id, a]);
    expect((await sendingBudget(ctx)).dueFollowUps).toBe(2);
    await expect(assertCanSend(ctx, p2.draft, { skipSpacing: true })).rejects.toThrow(/réservée aux relances dues/);
  });

  it('campagne non active : aucun premier email', async () => {
    const { ctx, mk, add } = await setup();
    const a = await mk('A', 10);
    const p = await add(a);
    await setCampaignStatus(ctx.db, a, 'suspendue');
    await expect(assertCanSend(ctx, p.draft, { skipSpacing: true })).rejects.toThrow(/non active/);
  });

  it('suspension globale maintenue par défaut', async () => {
    const ctx = await newCtx();
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(true);
    expect((await getSetting(ctx.db, 'commercial')).round_scoring).toBe('v1');
  });
});

// ---------- 6. Corrections résiduelles ----------

describe('corrections résiduelles de la phase 1', () => {
  it('mention RGPD conforme à la source réelle des coordonnées', () => {
    expect(optoutMention('Signal Digital', 'c@s.fr', 'site')).toMatch(/votre site/);
    expect(optoutMention('Signal Digital', 'c@s.fr', 'openstreetmap')).toMatch(/OpenStreetMap/);
    expect(optoutMention('Signal Digital', 'c@s.fr', 'google')).toMatch(/fiche Google/);
    expect(optoutMention('Signal Digital', 'c@s.fr', 'manuel')).not.toMatch(/votre site/);
    expect(optoutMention('Signal Digital', 'c@s.fr', null)).not.toMatch(/votre site/);
  });

  it('une réponse qui recopie notre mention STOP n’est pas une opposition', () => {
    const mention = optoutMention('Signal Digital', 'contact@signal-digital.fr', 'site');
    const text = `Bonjour, oui ça m'intéresse, appelez-moi demain.\n\nBien cordialement,\nGiovani Zunino\n\n—\n${mention}`;
    expect(freshText(text)).not.toMatch(/STOP/);
    expect(classify({ from: 'client@exemple.fr', subject: 'Re: Votre visibilité', text, content_type: 'text/plain', auto_submitted: null } as any)).toBe('reponse');
    expect(classify({ from: 'client@exemple.fr', subject: 'Re: Votre visibilité', text: `STOP\n\n${mention}`, content_type: 'text/plain', auto_submitted: null } as any)).toBe('stop');
  });

  it("une opposition n'est jamais levée automatiquement (réponse, réanalyse, restauration)", async () => {
    const ctx = await newCtx();
    ctx.services = fakeServices();
    const id = (await ctx.db.run("INSERT INTO prospect_candidates (siren, name, city, source, status, email, email_status) VALUES ('900000999', 'Exemple Opposé', 'Dijon', 'test', 'oppose', 'stop@exemple.fr', 'manuelle')")).lastInsertId;
    await addOptout(ctx.db, 'email', 'stop@exemple.fr', 'Réponse STOP');
    await expect(recordReply(ctx, id, 'interesse')).rejects.toThrow(/opposition/);
    expect(await findOptout(ctx.db, { email: 'stop@exemple.fr' })).toBeTruthy();
    expect((await reanalysisCandidates(ctx.db, { legacyOnly: false, limit: 50 })).some((x) => x.id === id)).toBe(false);
    await restoreCandidate(ctx.db, id);
    expect((await getCandidate(ctx.db, id))!.status).toBe('oppose');
    // Seule une action explicite de votre part la lève (journalisée).
    expect(typeof removeOptout).toBe('function');
  });

  it('réanalyse sélective : seulement les prospects choisis, sans opposés ni CRM', async () => {
    const ctx = await newCtx();
    const ins = (name: string, status: string, site: string | null) => ctx.db.run("INSERT INTO prospect_candidates (name, city, source, status, site_state, analysed_at) VALUES (?, 'Dijon', 'test', ?, ?, '2026-10-01T10:00:00Z')", [name, status, site]);
    await ins('Ancien A', 'analyse', null);
    await ins('Ancien B', 'qualifie', null);
    await ins('Récent C', 'analyse', 'confirme');
    await ins('Opposé D', 'oppose', null);
    await ins('CRM E', 'ajoute_crm', null);
    const legacy = await reanalysisCandidates(ctx.db, { legacyOnly: true, limit: 50 });
    expect(legacy.map((x) => x.name).sort()).toEqual(['Ancien A', 'Ancien B']);
    expect((await reanalysisCandidates(ctx.db, { legacyOnly: true, limit: 1 }))).toHaveLength(1);
  });
});

// ---------- 7. Migration 13 ----------

describe('migration 13', () => {
  it('base en version 12 : ajout des campagnes et du score V2 sans rien perdre', async () => {
    const driver = nodeDriver(':memory:');
    const db = createDb(driver);
    await db.batch(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    for (const m of migrations.filter((x) => x.version <= 12)) {
      await db.tx(async (t) => {
        await t.batch(m.sql);
        await t.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [m.version, m.name]);
      });
    }
    await db.run("INSERT INTO settings (key, value) VALUES ('_seeded', '\"1\"')");
    await db.run("INSERT INTO settings (key, value) VALUES ('prospecting', ?)", [JSON.stringify({ enabled: true, min_score: 55, departments: ['69'] })]);
    const cid = (await db.run("INSERT INTO prospect_candidates (name, siren, city, source, status, score, email) VALUES ('Boulangerie Ancienne', '811234567', 'Lyon', 'sirene', 'qualifie', 72, 'contact@ancienne.fr')")).lastInsertId;
    await db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, recipient, subject, body, status, sent_at) VALUES (?, 'email', 0, 'contact@ancienne.fr', 'Objet', 'Texte', 'envoye', '2026-11-02T09:00:00Z')", [cid]);
    await db.run("INSERT INTO prospecting_optout (kind, value, reason) VALUES ('email', 'stop@exemple.fr', 'Réponse STOP')");
    const calls: [number, number][] = [];
    await initDatabase(db, { beforeMigrate: async (from, to) => { calls.push([from, to]); } });
    expect(calls).toEqual([[12, migrations[migrations.length - 1].version]]); // V2 : cible = dernière migration (14 en 0.13)
    const c = (await db.get<any>('SELECT * FROM prospect_candidates WHERE id = ?', [cid]))!;
    expect(c).toMatchObject({ name: 'Boulangerie Ancienne', status: 'qualifie', score: 72, campaign_id: null, family: null, score_v2: null });
    expect((await db.get<any>('SELECT campaign_id, body FROM outreach_drafts'))).toEqual({ campaign_id: null, body: 'Texte' });
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM campaigns'))!.n).toBe(0);
    expect(await findOptout(db, { email: 'stop@exemple.fr' })).toBeTruthy();
    // Agent désactivé par le garde-fou de bascule 2.0 (valeur d'avant gardée), autres réglages conservés.
    expect(await getSetting(db, 'prospecting')).toMatchObject({ enabled: false, min_score: 55, departments: ['69'], sending_paused: true });
    expect(JSON.parse((await db.get<any>("SELECT value FROM settings WHERE key = '_migration_v2'")).value).previous.enabled).toBe(true);
    driver.close();
  });
});

// ---------- Document de comparaison du pilote (PILOT_OUT=chemin) ----------

async function pilotReport(ctx: Awaited<ReturnType<typeof newCtx>>, ids: Record<string, number>): Promise<string> {
  const lines: string[] = ['# Campagne pilote — prospects fictifs (aucun envoi)', '', 'Toutes les entreprises ci-dessous sont **inventées** (SIREN 9000000xx, domaines « exemple »). Date de référence : mercredi 23/12/2026.', ''];
  for (const [title, cases] of [['A. Clients directs — Bourgogne', DIRECT_CASES], ['B. Partenaires — France', PARTNER_CASES]] as const) {
    lines.push(`## ${title}`, '');
    lines.push('| Cas | Entreprise | Segment | Score V2 | Niveau | Blocage |', '|---|---|---|---|---|---|');
    for (const k of cases) {
      const v2 = JSON.parse((await getCandidate(ctx.db, ids[k.key]))!.score_v2_detail!) as V2Result;
      lines.push(`| ${k.key} | ${k.name} | ${segmentDef(k.segment)?.label} | ${v2.total}/100 | ${v2.tier.replace('_', ' ')} | ${v2.blockers[0] ?? '—'} |`);
    }
    lines.push('');
    for (const k of cases) {
      const c = (await getCandidate(ctx.db, ids[k.key]))!;
      const v2 = JSON.parse(c.score_v2_detail!) as V2Result;
      const p = await previewCampaignMessages(ctx.db, c.id);
      lines.push(`### ${k.key} — ${k.name} (${c.city})`, '', `*Cas illustré :* ${k.note}`, '', `**${v2.summary}**`, '');
      for (const pt of v2.parts) {
        lines.push(`- **${pt.label} : ${pt.points}/${pt.max}**`);
        for (const i of pt.items) lines.push(`  - [${i.kind}] ${i.label}${i.points ? ` (${i.points > 0 ? '+' : ''}${i.points})` : ''}`);
      }
      if (v2.blockers.length) lines.push('', `**Envoi bloqué :** ${v2.blockers.join(' ; ')}`);
      lines.push('', `**Justification commerciale :** ${commercialNote(v2)}`, '');
      for (const t of [p.email, ...p.followUps]) {
        lines.push(`**${t.step === 0 ? 'Premier email' : `Relance ${t.step}`}** — objet : *${t.subject}*`, '', '```', t.body, '```', '');
      }
      if (p.linkedin) lines.push('**LinkedIn (envoi manuel)**', '', '```', p.linkedin.body, '```', '');
    }
  }
  return lines.join('\n');
}

function commercialNote(v2: V2Result): string {
  if (v2.blockers.length) return `à ne pas contacter en l'état (${v2.blockers[0].replace(/\.$/, '')}).`;
  const facts = v2.parts.flatMap((p) => p.items.filter((i) => i.kind === 'fait' && i.points > 0).map((i) => i.label));
  const tier = v2.tier === 'prioritaire' ? 'à contacter en priorité' : v2.tier === 'a_approfondir' ? 'à approfondir avant contact (appel ou vérification)' : 'non retenu pour le moment';
  return `${tier} ; faits vérifiés : ${facts.slice(0, 3).join(' ; ') || 'aucun'}.`;
}
