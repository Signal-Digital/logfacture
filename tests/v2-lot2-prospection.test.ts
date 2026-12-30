/**
 * Lot 2 — Prospection (V2) : score unique et catégorie, file des pistes,
 * validation (doublons, blocages, lot), exclusion, premier message,
 * suspension, performances, CA attribuable et recherche générale
 * (`legacy_discovery`). Données entièrement fictives.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx } from './helpers';
import { fakeServices } from './fakeServices';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import { createCompany } from '@/domain/companies';
import { createQuote, finalizeQuote, acceptQuote } from '@/domain/quotes';
import { getSetting, patchSetting } from '@/domain/settings';
import { createCampaign, setCampaignStatus } from '@/domain/prospecting/campaigns';
import { getCandidate, updateDraft } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp } from '@/domain/prospecting/smtp';
import { addOptout } from '@/domain/prospecting/compliance';
import { runDailyRound } from '@/domain/prospecting/runner';
import { SIRENE_API } from '@/domain/prospecting/net';
import type { NetRequest, NetResponse } from '@/lib/net';
import {
  approveFirstMessage, attributableRevenue, countToValidate, excludePiste, firstEmailOf, listCampaignRows, listPistes, performance, performanceCsv,
  pisteCategory, pisteDetail, postponeFirstMessage, sendReadiness, setDuplicateChoice, validatePiste, validatePistes,
} from '@/domain/v2/prospection';

afterEach(() => { vi.useRealTimers(); });

async function setup() {
  const ctx = await newCtx();
  const ref = await seedReferenceDataset(ctx.db);
  return { ctx, ref };
}

describe('score unique et catégorie (AC-PRO-17)', () => {
  it('Prioritaire ≥ 70, À explorer 50 à 69, Faible < 50, Bloqué l’emporte', () => {
    expect(pisteCategory(70, false).label).toBe('Prioritaire');
    expect(pisteCategory(69, false).label).toBe('À explorer');
    expect(pisteCategory(50, false).label).toBe('À explorer');
    expect(pisteCategory(49, false).label).toBe('Faible');
    expect(pisteCategory(95, true).label).toBe('Bloqué');
    expect(pisteCategory(null, false).key).toBe('non_calcule');
    for (let s = 0; s < 70; s++) expect(pisteCategory(s, false).label).not.toBe('Prioritaire');
  });

  it('la file affiche le score commercial (v3), jamais le score V1', async () => {
    const { ctx, ref } = await setup();
    await ctx.db.run('UPDATE prospect_candidates SET score = 99 WHERE id = ?', [ref.pilot.ids.D1]);
    const rows = await listPistes(ctx.db, { status: 'toutes' });
    const d1 = rows.find((r) => r.id === ref.pilot.ids.D1)!;
    expect(d1.score).toBe((await getCandidate(ctx.db, ref.pilot.ids.D1))!.score_v2);
    expect(d1.score).not.toBe(99);
    for (const r of rows) if (r.category.label === 'Prioritaire') expect(r.score!).toBeGreaterThanOrEqual(70);
  });
});

describe('file des pistes (AC-PRO-12, AC-PRO-20)', () => {
  it('filtres par statut, campagne et « Sans campagne (historique) » ; compteurs cohérents', async () => {
    const { ctx, ref } = await setup();
    await ctx.db.run("UPDATE prospect_candidates SET campaign_id = NULL WHERE id = ?", [ref.pilot.ids.D3]);
    const all = await listPistes(ctx.db, { status: 'a_valider' });
    expect(all.length).toBe(await countToValidate(ctx.db));
    const sans = await listPistes(ctx.db, { status: 'a_valider', campaign: 'sans' });
    expect(sans.map((r) => r.id)).toEqual([ref.pilot.ids.D3]);
    expect(sans.length).toBe(await countToValidate(ctx.db, 'sans'));
    const direct = await listPistes(ctx.db, { status: 'a_valider', campaign: ref.pilot.direct });
    expect(direct.every((r) => r.campaignId === ref.pilot.direct)).toBe(true);
    expect(direct.length).toBe(await countToValidate(ctx.db, ref.pilot.direct));
    // Opposition : jamais dans la file à valider.
    expect(all.some((r) => r.id === ref.pilot.ids.D10)).toBe(false);
    expect((await listPistes(ctx.db, { status: 'exclues' })).map((r) => r.id)).toContain(ref.pilot.ids.D10);
    // Tri par score décroissant.
    const scores = all.map((r) => r.score ?? -1);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect((await listPistes(ctx.db, { status: 'toutes', search: 'Toitures' })).map((r) => r.id)).toEqual([ref.pilot.ids.D1]);
  });
});

describe('fiche piste (AC-PRO-05, AC-PRO-19)', () => {
  it('faits, indices et inconnus avec leur source ; vitesse inconnue sans mesure', async () => {
    const { ctx, ref } = await setup();
    const d = (await pisteDetail(ctx.db, ref.pilot.ids.D1))!;
    expect(d.evidence.length).toBeGreaterThan(2);
    for (const e of d.evidence) {
      expect(['fait', 'indice', 'inconnu']).toContain(e.kind);
      expect(e.source.trim().length).toBeGreaterThan(0);
    }
    const speed = d.evidence.find((e) => /Vitesse du site/.test(e.label))!;
    expect(speed.kind).toBe('inconnu');
    expect(d.evidence.some((e) => e.kind === 'fait' && /lent|lenteur/i.test(e.label))).toBe(false);
    // Mesure présente (D2) : fait daté, source PageSpeed.
    const d2 = (await pisteDetail(ctx.db, ref.pilot.ids.D2))!;
    expect(d2.evidence.some((e) => /Vitesse du site/.test(e.label))).toBe(true);
  });
});

describe('validation (AC-PRO-07, AC-PRO-18) et exclusion (AC-PRO-11)', () => {
  it('piste bloquée : refusée seule et en lot ; le lot ne valide que les pistes éligibles', async () => {
    const { ctx, ref } = await setup();
    await expect(validatePiste(ctx, ref.pilot.ids.D8)).rejects.toThrow(/ne peut pas être validée/);
    const r = await validatePistes(ctx, [ref.pilot.ids.D1, ref.pilot.ids.D8, ref.pilot.ids.D10]);
    expect(r.validated.map((x) => x.id)).toEqual([ref.pilot.ids.D1]);
    expect(r.skipped.map((x) => x.id)).toEqual([ref.pilot.ids.D8, ref.pilot.ids.D10]);
    expect((await getCandidate(ctx.db, ref.pilot.ids.D8))!.company_id).toBeNull();
    expect((await getCandidate(ctx.db, ref.pilot.ids.D1))!.reviewed_at).not.toBeNull();
  });

  it('doublon (même SIREN) : validation refusée tant qu’il n’est pas résolu ; « Rattacher » ne crée aucune entreprise', async () => {
    const { ctx, ref } = await setup();
    const id = ref.pilot.ids.D1;
    const existing = await createCompany(ctx.db, { name: 'Delorme Couverture (exemple)', kind: 'prospect', siren: '900000001', city: 'Dijon' });
    const d = (await pisteDetail(ctx.db, id))!;
    expect(d.dup).toBe('a_resoudre');
    expect(d.duplicates[0]).toMatchObject({ companyId: existing });
    expect(d.duplicates[0].reasons).toContain('Même SIREN');
    expect(d.eligibility.ok).toBe(false);
    await expect(validatePiste(ctx, id)).rejects.toThrow();
    const before = (await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM companies'))!.n;
    await setDuplicateChoice(ctx.db, id, { attachTo: existing });
    const res = await validatePiste(ctx, id);
    expect(res).toMatchObject({ companyId: existing, attached: true });
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM companies'))!.n).toBe(before);
    expect((await getCandidate(ctx.db, id))!.company_id).toBe(existing);
    // Premier message préparé, en attente d'approbation : rien n'est envoyé.
    const first = (await firstEmailOf(ctx.db, id))!;
    expect(first.status).toBe('brouillon');
  });

  it('« Ce n’est pas la même entreprise » : une nouvelle entreprise est créée', async () => {
    const { ctx, ref } = await setup();
    const id = ref.pilot.ids.D4;
    await createCompany(ctx.db, { name: 'Homonyme Exemple', kind: 'prospect', siren: '900000004' });
    await setDuplicateChoice(ctx.db, id, { distinct: true });
    const before = (await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM companies'))!.n;
    const r = await validatePiste(ctx, id);
    expect(r.attached).toBe(false);
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM companies'))!.n).toBe(before + 1);
  });

  it('« Exclure » exige un motif et retire la piste de la file', async () => {
    const { ctx, ref } = await setup();
    await expect(excludePiste(ctx.db, ref.pilot.ids.D2, '  ')).rejects.toThrow(/motif/);
    await excludePiste(ctx.db, ref.pilot.ids.D2, 'Hors zone réelle (exemple)');
    const c = (await getCandidate(ctx.db, ref.pilot.ids.D2))!;
    expect(c).toMatchObject({ status: 'ecarte', reject_reason: 'Hors zone réelle (exemple)' });
    expect((await listPistes(ctx.db, { status: 'a_valider' })).some((r) => r.id === c.id)).toBe(false);
  });
});

describe('premier message (AC-PRO-06, AC-PRO-09, AC-NR-09)', () => {
  it('une affirmation non prouvée empêche l’approbation ; approuvé, il attend dans la file sans partir pendant la suspension', async () => {
    const { ctx, ref } = await setup();
    const id = ref.pilot.ids.D1;
    await validatePiste(ctx, id);
    const d = (await firstEmailOf(ctx.db, id))!;
    const original = d.body;
    await updateDraft(ctx.db, d.id, { body: original.replace(/\n\n/, '\n\nJe vous garantis la première page de Google.\n\n') });
    await expect(approveFirstMessage(ctx.db, id, d.id)).rejects.toThrow(/validateur/);
    await updateDraft(ctx.db, d.id, { body: original });
    await approveFirstMessage(ctx.db, id, d.id);
    expect((await firstEmailOf(ctx.db, id))!.status).toBe('approuve');
    expect((await pisteDetail(ctx.db, id))!.messageState).toBe('en_file');
    // Suspension active (réglage par défaut) : envoi refusé quel que soit l'écran.
    const svc = fakeServices();
    ctx.services = svc;
    svc.secrets.set('smtp_password', 'fictif');
    svc.dns.set('MX toitures-exemple-dijon.fr', { records: ['10 mx.'], status: 'ok' });
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.exemple.invalid', smtp_user: 'contact@signal-digital.invalid', smtp_from: 'contact@signal-digital.invalid' });
    const ready = await sendReadiness(ctx, d.id);
    expect(ready.ok).toBe(false);
    expect(ready.ok ? '' : ready.reason).toMatch(/suspendus/);
    await expect(sendDraftBySmtp(ctx, d.id, { skipSpacing: true })).rejects.toThrow(/suspendu/i);
    expect(svc.mails).toHaveLength(0);
  });

  it('piste bloquée : premier message non approuvable ; « Reporter » exige une date future', async () => {
    const { ctx, ref } = await setup();
    const id = ref.pilot.ids.D1;
    await validatePiste(ctx, id);
    const d = (await firstEmailOf(ctx.db, id))!;
    await addOptout(ctx.db, 'siren', '900000001', 'Demande fictive');
    await expect(approveFirstMessage(ctx.db, id, d.id)).rejects.toThrow();
    const id2 = ref.pilot.ids.D4;
    await validatePiste(ctx, id2);
    await expect(postponeFirstMessage(ctx.db, id2, '2000-01-01', null)).rejects.toThrow(/postérieure/);
    await postponeFirstMessage(ctx.db, id2, '2099-01-05', 'Attendre la fin des congés');
    expect((await pisteDetail(ctx.db, id2))!.messageState).toBe('reporte');
  });

  it('suspension levée, campagne active, plafonds : l’envoi suit toujours le moteur (services simulés)', async () => {
    const { ctx, ref } = await setup();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T10:00:00')); // samedi
    const id = ref.pilot.ids.D1;
    await validatePiste(ctx, id);
    const d = (await firstEmailOf(ctx.db, id))!;
    await approveFirstMessage(ctx.db, id, d.id);
    await patchSetting(ctx.db, 'prospecting', { sending_paused: false, send_spacing_seconds: 0 });
    let r = await sendReadiness(ctx, d.id);
    expect(r.ok ? '' : r.reason).toMatch(/week-end/);
    vi.setSystemTime(new Date('2026-12-23T10:00:00'));
    r = await sendReadiness(ctx, d.id);
    expect(r.ok ? '' : r.reason).toMatch(/non active/);
    await setCampaignStatus(ctx.db, ref.pilot.direct, 'active');
    // Plafond de nouveaux contacts (20) : le 21ᵉ est refusé.
    await ctx.db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, body, status, sent_at) SELECT ?, 'email', 0, 'x', 'envoye', ? FROM (SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15 UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19 UNION ALL SELECT 20)", [ref.pilot.ids.D3, new Date().toISOString()]);
    r = await sendReadiness(ctx, d.id);
    expect(r.ok ? '' : r.reason).toMatch(/Plafond/);
  });
});

describe('campagnes et performances (AC-PRO-13, AC-PRO-14, AC-PRO-15)', () => {
  it('CA attribuable = devis acceptés des opportunités de la campagne ; inconnu sans opportunité', async () => {
    const { ctx, ref } = await setup();
    expect((await attributableRevenue(ctx.db, ref.pilot.direct)).cents).toBeNull();
    const co = ref.companies.plombier;
    const stage = (await ctx.db.get<{ id: number }>('SELECT id FROM pipeline_stages ORDER BY position LIMIT 1'))!.id;
    const opp = (await ctx.db.run('INSERT INTO opportunities (company_id, title, stage_id, source_campaign_id) VALUES (?, ?, ?, ?)', [co, 'Site (exemple)', stage, ref.pilot.direct])).lastInsertId;
    const q = await createQuote(ctx.db, { company_id: co, opportunity_id: opp, title: 'Site (exemple)', lines: [{ kind: 'item', designation: 'Site', quantity_milli: 1000, unit_price_cents: 149000, discount_type: 'none', discount_value: 0, vat_rate_bp: 2000, unit: 'forfait' }] });
    expect((await attributableRevenue(ctx.db, ref.pilot.direct)).cents).toBe(0);
    await finalizeQuote(ctx.db, q);
    await acceptQuote(ctx.db, q, { via: 'manuel', note: 'fictif' });
    expect((await attributableRevenue(ctx.db, ref.pilot.direct))).toMatchObject({ cents: 149000, quotes: 1, opportunities: 1 });
    expect((await attributableRevenue(ctx.db, ref.pilot.partner)).cents).toBeNull();
    const rows = await listCampaignRows(ctx.db);
    expect(rows.find((r) => r.campaign.id === ref.pilot.direct)!.revenueCents).toBe(149000);
  });

  it('chaque taux a son dénominateur et sa période ; « Délivrés » n’existe pas', async () => {
    const { ctx, ref } = await setup();
    const p = await performance(ctx.db, ref.pilot.direct);
    expect(p.period.label).toMatch(/^du \d{2}\/\d{2}\/\d{4} au \d{2}\/\d{2}\/\d{4}$/);
    for (const f of p.funnel.slice(1)) expect(f.rate).toMatchObject({ den: expect.any(Number), num: expect.any(Number) });
    expect(p.funnel.map((f) => f.label)).toEqual(expect.arrayContaining(['Acceptés par le serveur', 'Rebonds']));
    expect(p.funnel.some((f) => /délivr/i.test(f.label))).toBe(false);
    expect(p.funnel[0]).toMatchObject({ label: 'Détectées', value: 10 });
    const csv = performanceCsv(p);
    expect(csv).toContain('Dénominateur');
    expect(csv).not.toMatch(/@/);
  });
});

describe('recherche générale (AC-PRO-02)', () => {
  async function agentCtx(legacy: boolean, withCampaign: boolean) {
    const ctx = await newCtx();
    const calls: string[] = [];
    ctx.net = {
      async fetch(req: NetRequest): Promise<NetResponse> {
        calls.push(req.url);
        return { status: 200, url: req.url, redirects: [], headers: { 'content-type': 'application/json' }, body: JSON.stringify({ results: [], total_results: 0, total_pages: 0 }), bytes: 10, truncated: false, elapsed_ms: 1 };
      },
    };
    await patchSetting(ctx.db, 'prospecting', { enabled: true, legacy_discovery: legacy, departments: ['21'] });
    if (withCampaign) await createCampaign(ctx.db, { name: 'Campagne fictive', family: 'direct', segments: ['couvreur'], zone: { mode: 'departements', departments: ['21'] }, daily_new_cap: 5 });
    return { ctx, calls };
  }
  const sirene = (calls: string[]) => calls.filter((u) => u.startsWith(SIRENE_API)).length;

  it('par défaut (`legacy_discovery` vrai) : comportement 0.13 inchangé', async () => {
    expect((await getSetting((await newCtx()).db, 'prospecting')).legacy_discovery).toBe(true);
    const { ctx, calls } = await agentCtx(true, true);
    await runDailyRound(ctx);
    expect(sirene(calls)).toBeGreaterThan(0);
  });

  it('une campagne existe et `legacy_discovery` est faux : discoverCompanies n’est pas appelé', async () => {
    const { ctx, calls } = await agentCtx(false, true);
    await runDailyRound(ctx);
    expect(sirene(calls)).toBe(0);
  });

  it('aucune campagne : la recherche générale reste active même si `legacy_discovery` est faux', async () => {
    const { ctx, calls } = await agentCtx(false, false);
    await runDailyRound(ctx);
    expect(sirene(calls)).toBeGreaterThan(0);
  });
});

describe('navigation du module Prospection (AC-PRO-01, anciennes adresses)', () => {
  it('3 vues au plus ; anciennes adresses de l’agent redirigées', async () => {
    const { MODULES, legacyTarget, activeTab } = await import('@/ui/shell/modules');
    const mod = MODULES.find((m) => m.id === 'prospection')!;
    expect(mod.tabs!.map((t) => t.label)).toEqual(['Campagnes', 'Pistes', 'Performances']);
    expect(activeTab(mod, '/prospection/pistes/4')!.label).toBe('Pistes');
    expect(activeTab(mod, '/prospection/campagnes/2')!.label).toBe('Campagnes');
    expect(activeTab(mod, '/prospection/linkedin')!.label).toBe('Pistes');
    expect(legacyTarget('/agent', '')).toBe('/prospection');
    expect(legacyTarget('/agent', '?onglet=prospects')).toBe('/prospection/pistes');
    expect(legacyTarget('/agent', '?onglet=campagnes&campagne=7')).toBe('/prospection/campagnes/7');
    expect(legacyTarget('/agent', '?onglet=campagnes')).toBe('/prospection');
    expect(legacyTarget('/agent', '?onglet=rapports')).toBe('/prospection/performances');
    expect(legacyTarget('/agent', '?onglet=reglages')).toBe('/parametres/prospection');
    expect(legacyTarget('/agent', '?onglet=journal')).toBe('/parametres/diagnostics');
    expect(legacyTarget('/agent', '?onglet=messages')).toBe('/messagerie');
    expect(legacyTarget('/agent/prospects/4', '')).toBe('/prospection/pistes/4');
  });

  it('le mot « tournée » n’apparaît dans aucun nouvel écran', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const dir = path.resolve(__dirname, '../src/ui/pages/v2/prospection');
    for (const f of fs.readdirSync(dir)) expect(fs.readFileSync(path.join(dir, f), 'utf8')).not.toMatch(/tourn[ée]e/i);
  });
});
