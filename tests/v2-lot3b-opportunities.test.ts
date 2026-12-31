/**
 * Lot 3b V2 — Opportunités : arrêt de la création automatique (AC-OPP-01),
 * montants inconnus (AC-OPP-02, 13), probabilité unique de l'étape (AC-OPP-04),
 * prévisions (AC-OPP-05), masquage « aucune affaire réelle » (AC-OPP-03, 11, 12),
 * sans activité (AC-OPP-14), perte avec motif (AC-OPP-07), gain → projet
 * pré-rempli et passage en client (AC-OPP-08, 09, AC-PRJ-01). Données fictives.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeSetup, newCtx } from './helpers';
import { fakeServices } from './fakeServices';
import { createCompany, getCompany } from '@/domain/companies';
import { setCommercialStatus } from '@/domain/prospectStatus';
import { listOpportunities, listStages } from '@/domain/pipeline';
import { createActivity } from '@/domain/activities';
import { acceptQuote, createQuote, finalizeQuote } from '@/domain/quotes';
import { patchSetting } from '@/domain/settings';
import { generateDrafts, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { assertCanSend } from '@/domain/prospecting/sendGuard';
import { addOptout } from '@/domain/prospecting/compliance';
import {
  autoOpportunityCreationEnabled, buildBoard, createDeal, forecastByMonth, getDeal, idleDays, isStale, listDeals, markLost, markWon, moveDeal,
  noRealDealReport, patchOpportunitySettings, removeDealFromPipeline, restoreDeal, setAutoOpportunityCreation, totalsOf, updateDeal, weightedOf, wonPrefill, STALE_DAYS,
} from '@/domain/v2/opportunities';
import type { DocLine } from '@/domain/docCommon';

afterEach(() => vi.useRealTimers());

const line = (designation: string, price: number): DocLine => ({ kind: 'item', designation, quantity_milli: 1000, unit_price_cents: price, discount_type: 'none', discount_value: 0, vat_rate_bp: 2000 });
const stageId = async (db: any, statusKey: string) => (await listStages(db)).find((s) => s.status_key === statusKey && s.kind === 'open')!.id;
const company = (db: any, name = 'Exemple Menuiserie', extra: Record<string, unknown> = {}) =>
  createCompany(db, { name, address_line1: '1 rue Fictive', postal_code: '21000', city: 'Dijon', email: `contact@${name.toLowerCase().replace(/\s/g, '-')}.invalid`, ...extra });

describe('arrêt de la création automatique (AC-OPP-01)', () => {
  it('ni la création d’un prospect, ni un changement de statut, ni une activité ne créent d’opportunité', async () => {
    const { db } = await newCtx();
    expect(await autoOpportunityCreationEnabled(db)).toBe(false);
    const c = await company(db, 'Exemple Plomberie', { potential_cents: 150000 });
    await setCommercialStatus(db, c, 'contacte');
    await setCommercialStatus(db, c, 'rdv');
    await createActivity(db, { type: 'rdv', title: 'RDV', company_id: c, status: 'fait' });
    expect(await listOpportunities(db, { companyId: c, includeClosed: true })).toHaveLength(0);
  });

  it('les opportunités existantes (y compris automatiques) restent en base et suivent toujours le statut', async () => {
    const { db } = await newCtx();
    await setAutoOpportunityCreation(db, true); // comportement 0.13 : une carte automatique existe déjà
    const c = await company(db);
    const [auto] = await listOpportunities(db, { companyId: c });
    expect(auto.is_auto).toBe(1);
    await setAutoOpportunityCreation(db, false);
    await setCommercialStatus(db, c, 'rdv');
    const after = await listOpportunities(db, { companyId: c });
    expect(after.map((o) => o.id)).toEqual([auto.id]);
    expect((await listStages(db)).find((s) => s.id === after[0].stage_id)!.status_key).toBe('rdv');
  });

  it('validation d’une piste par l’agent : aucune opportunité, protections de l’agent inchangées (suspension, opposition)', async () => {
    for (const legacy of [false, true]) {
      const ctx = await newCtx();
      await completeSetup(ctx.db);
      await setAutoOpportunityCreation(ctx.db, legacy);
      const svc = fakeServices();
      ctx.services = svc;
      await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.exemple.invalid', smtp_user: 'contact@signal-digital.invalid', smtp_from: 'contact@signal-digital.invalid' });
      svc.dns.set('MX piste-exemple.fr', { records: ['10 mx.'], status: 'ok' });
      const base: Record<string, unknown> = {
        name: 'Exemple Charpente', siren: '900001234', city: 'Dijon', source: 'sirene', status: 'qualifie', score: 72, email: 'contact@piste-exemple.fr', naf_code: '43.91A',
        website_status: 'absent', site_state: 'non_trouve', no_site_confirmed_at: '2026-12-01T10:00:00Z', email_status: 'manuelle',
        executives: JSON.stringify([{ first_name: 'Camille', last_name: 'Exemple', role: 'Gérante' }]),
      };
      const keys = Object.keys(base);
      const cand = (await ctx.db.run(`INSERT INTO prospect_candidates (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => base[k] as any))).lastInsertId as number;
      await generateDrafts(ctx.db, cand);
      const companyId = await promoteCandidate(ctx, cand, { force: true });
      const opps = await listOpportunities(ctx.db, { companyId, includeClosed: true });
      // Réglage historique réactivé : la carte automatique revient ; par défaut : aucune.
      expect(opps).toHaveLength(legacy ? 1 : 0);
      const first = (await listDrafts(ctx.db, { candidateId: cand })).find((d) => d.channel === 'email' && d.step === 0)!;
      // Suspension par défaut des envois : refus, quel que soit le réglage des opportunités.
      await expect(assertCanSend(ctx, first.id, { skipSpacing: true })).rejects.toThrow(/suspendus/);
      // Registre d'opposition : refus immédiat.
      await addOptout(ctx.db, 'email', 'contact@piste-exemple.fr', 'STOP');
      await expect(assertCanSend(ctx, first.id, { skipSpacing: true })).rejects.toThrow(/opposition/);
    }
  });
});

describe('montants, probabilité de l’étape et prévisions', () => {
  it('montant inconnu affiché à part, 0 € saisi compté pour 0 ; probabilité = celle de l’étape (AC-OPP-02, 04, 13)', async () => {
    const { db } = await newCtx();
    const c = await company(db);
    const contact = await stageId(db, 'contacte');
    const a = await createDeal(db, { company_id: c, title: 'Site vitrine', amount_cents: 150000, stage_id: contact });
    const b = await createDeal(db, { company_id: c, title: 'Fiche Google', amount_cents: null, stage_id: contact });
    const z = await createDeal(db, { company_id: c, title: 'Partenariat gracieux', amount_cents: 0, stage_id: contact });
    // Exception manuelle de probabilité : ignorée par les prévisions.
    await db.run('UPDATE opportunities SET probability = 95 WHERE id = ?', [a]);
    const deals = await listDeals(db);
    const da = deals.find((d) => d.id === a)!, db_ = deals.find((d) => d.id === b)!, dz = deals.find((d) => d.id === z)!;
    expect(da.stage_probability).toBe(20);
    expect(weightedOf(da)).toBe(30000);
    expect(db_.known).toBe(false);
    expect(weightedOf(db_)).toBeNull();
    expect(dz.known).toBe(true);
    expect(weightedOf(dz)).toBe(0);
    const t = totalsOf(deals);
    expect(t).toEqual({ count: 3, knownCount: 2, knownCents: 150000, weightedCents: 30000, unknownCount: 1 });
    const col = buildBoard(await listStages(db), deals).find((x) => x.stage.id === contact)!;
    expect(col.totals.unknownCount).toBe(1);
    expect(col.totals.knownCents).toBe(150000);
  });

  it('prévisions par mois : Σ montant connu × probabilité de l’étape, sans montant et sans date comptés à part (AC-OPP-05)', async () => {
    const { db } = await newCtx();
    const c = await company(db);
    const rdv = await stageId(db, 'rdv'); // 30 % (« Audit gratuit proposé », première étape RDV)
    const nego = (await listStages(db)).find((s) => s.name === 'Négociation')!.id; // 75 %
    await createDeal(db, { company_id: c, title: 'A', amount_cents: 100000, stage_id: rdv, expected_close_date: '2027-01-15' });
    await createDeal(db, { company_id: c, title: 'B', amount_cents: 200000, stage_id: nego, expected_close_date: '2027-01-31' });
    await createDeal(db, { company_id: c, title: 'C', amount_cents: null, stage_id: nego, expected_close_date: '2027-01-20' });
    await createDeal(db, { company_id: c, title: 'D', amount_cents: 50000, stage_id: nego, expected_close_date: '2027-02-03' });
    await createDeal(db, { company_id: c, title: 'E', amount_cents: 80000, stage_id: rdv });
    const lost = await createDeal(db, { company_id: c, title: 'F', amount_cents: 999900, stage_id: nego, expected_close_date: '2027-01-10' });
    await markLost(db, lost, 'Budget insuffisant');
    const f = forecastByMonth(await listDeals(db, { includeClosed: true }));
    expect(f.months.map((m) => m.month)).toEqual(['2027-01', '2027-02']);
    expect(f.months[0]).toMatchObject({ count: 3, knownCents: 300000, weightedCents: 30000 + 150000, unknownCount: 1 });
    expect(f.months[1]).toMatchObject({ count: 1, knownCents: 50000, weightedCents: 37500, unknownCount: 0 });
    expect(f.noDate).toMatchObject({ count: 1, knownCents: 80000, weightedCents: 24000 });
    expect(f.total).toMatchObject({ count: 5, knownCents: 430000, weightedCents: 241500, unknownCount: 1 });
  });

  it('sans activité depuis 14 jours (AC-OPP-14)', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(STALE_DAYS).toBe(14);
    expect(idleDays({ last_activity_at: '2026-12-09T10:00:00Z' }, now)).toBe(14);
    expect(isStale({ last_activity_at: '2026-12-09T10:00:00Z', status: 'open' }, now)).toBe(true);
    expect(isStale({ last_activity_at: '2026-12-10T10:00:00Z', status: 'open' }, now)).toBe(false);
    expect(isStale({ last_activity_at: '2026-11-01T10:00:00Z', status: 'won' }, now)).toBe(false);
  });
});

describe('masquage « aucune affaire réelle » (AC-OPP-03, 11, 12)', () => {
  it('rapport en lecture seule avant activation ; seules les 6 conditions masquent ; rétablissement sans suppression', async () => {
    const { db } = await newCtx();
    await completeSetup(db);
    await setAutoOpportunityCreation(db, true);
    const ids: Record<string, number> = {};
    for (const n of ['Vide', 'AvecDevis', 'AvecActivite', 'Deplacee', 'Montant', 'Restauree']) {
      const c = await company(db, `Exemple ${n}`);
      ids[n] = (await listOpportunities(db, { companyId: c }))[0].id;
    }
    await setAutoOpportunityCreation(db, false);
    const cOf = async (id: number) => (await getDeal(db, id))!.company_id;
    await createQuote(db, { company_id: await cOf(ids.AvecDevis), opportunity_id: ids.AvecDevis, lines: [line('Site', 100000)] });
    await createActivity(db, { type: 'rdv', title: 'RDV', opportunity_id: ids.AvecActivite });
    await moveDeal(db, ids.Deplacee, await stageId(db, 'contacte'));
    await updateDeal(db, ids.Montant, { amount_cents: 0 }); // 0 € saisi : reste visible
    const before = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM opportunities');
    const report = await noRealDealReport(db);
    expect(report.active).toBe(false);
    expect(report.examples.map((e) => e.id).sort()).toEqual([ids.Vide, ids.Restauree].sort());
    expect(report.count).toBe(2);
    // Avant validation : rien n'est masqué.
    expect((await listDeals(db)).some((d) => d.id === ids.Vide)).toBe(true);
    await patchOpportunitySettings(db, { mask_no_deal: true });
    const visible = (await listDeals(db)).map((d) => d.id);
    expect(visible).not.toContain(ids.Vide);
    for (const k of ['AvecDevis', 'AvecActivite', 'Deplacee', 'Montant']) expect(visible).toContain(ids[k]);
    expect((await listDeals(db, { includeHidden: true })).find((d) => d.id === ids.Vide)!.hidden).toBe(true);
    await restoreDeal(db, ids.Restauree);
    expect((await listDeals(db)).map((d) => d.id)).toContain(ids.Restauree);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM opportunities'))!.n).toBe(before!.n);
  });
});

describe('perte et gain', () => {
  it('« Perdue » exige un motif (AC-OPP-07) ; les étapes Gagnée/Perdue ne se franchissent pas par simple déplacement', async () => {
    const { db } = await newCtx();
    const c = await company(db);
    const id = await createDeal(db, { company_id: c, title: 'Refonte', amount_cents: null });
    await expect(markLost(db, id, '  ')).rejects.toThrow(/motif/);
    const stages = await listStages(db);
    await expect(moveDeal(db, id, stages.find((s) => s.kind === 'lost')!.id)).rejects.toThrow(/motif/);
    await expect(moveDeal(db, id, stages.find((s) => s.kind === 'won')!.id)).rejects.toThrow(/Gagnée/);
    await markLost(db, id, 'A choisi un concurrent');
    expect(await getDeal(db, id)).toMatchObject({ status: 'lost', lost_reason: 'A choisi un concurrent' });
    const hist = await db.all<{ action: string }>("SELECT action FROM audit_log WHERE entity_type = 'opportunite' AND entity_id = ?", [id]);
    expect(hist.map((h) => h.action)).toEqual(expect.arrayContaining(['changement_etape', 'perte']));
  });

  it('« Gagnée » → projet pré-rempli (nom, client, devis, montant, prestations), entreprise cliente ; idempotent (AC-OPP-08, 09, AC-PRJ-01)', async () => {
    const { db } = await newCtx();
    await completeSetup(db);
    const c = await company(db, 'Exemple Garage', { relationship_status: 'prospect' } as any);
    await db.run("UPDATE companies SET relationship_status = 'prospect' WHERE id = ?", [c]);
    const id = await createDeal(db, { company_id: c, title: 'Site + fiche Google', amount_cents: null, stage_id: await stageId(db, 'contacte') });
    const q = await createQuote(db, { company_id: c, opportunity_id: id, title: 'Site', lines: [line('Création du site vitrine', 149000), line('Optimisation fiche Google', 60000)] });
    await finalizeQuote(db, q);
    const pre = await wonPrefill(db, id);
    expect(pre).toMatchObject({ projectName: 'Site + fiche Google', quoteId: q, existingProjectId: null });
    expect(pre.services.map((s) => s.designation)).toEqual(['Création du site vitrine', 'Optimisation fiche Google']);
    const { projectId } = await markWon(db, id, { createProject: true, quoteId: pre.quoteId, templateId: pre.templateId });
    expect(projectId).toBeTruthy();
    const p = await db.get<any>('SELECT * FROM projects WHERE id = ?', [projectId]);
    expect(p).toMatchObject({ company_id: c, name: 'Site + fiche Google', opportunity_id: id, quote_id: q, contract_amount_cents: 209000 });
    expect(p.notes).toContain('Création du site vitrine');
    expect(await getDeal(db, id)).toMatchObject({ status: 'won', stage_kind: 'won', project_id: projectId });
    const comp = (await getCompany(db, c))! as any;
    expect(comp.kind).toBe('client');
    expect(comp.relationship_status).toBe('client');
    // Deuxième confirmation : aucun second projet.
    expect((await markWon(db, id, { createProject: true })).projectId).toBe(projectId);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM projects WHERE opportunity_id = ?', [id]))!.n).toBe(1);
  });

  it('gain sans devis : montant final saisi, sinon inconnu (jamais inventé)', async () => {
    const { db } = await newCtx();
    const c = await company(db);
    const a = await createDeal(db, { company_id: c, title: 'Audit SEO', amount_cents: null });
    const r = await markWon(db, a, { createProject: true, finalAmountCents: 39000 });
    expect((await db.get<any>('SELECT contract_amount_cents FROM projects WHERE id = ?', [r.projectId])).contract_amount_cents).toBe(39000);
    expect(await getDeal(db, a)).toMatchObject({ amount_cents: 39000, known: true });
    const b = await createDeal(db, { company_id: c, title: 'Conseil', amount_cents: null });
    const r2 = await markWon(db, b, { createProject: false });
    expect(r2.projectId).toBeNull();
    expect((await getDeal(db, b))!.known).toBe(false);
  });

  it('un devis accepté reste la source du gain existant (moteur inchangé)', async () => {
    const { db } = await newCtx();
    await completeSetup(db);
    const c = await company(db);
    const id = await createDeal(db, { company_id: c, title: 'Maintenance', amount_cents: 60000 });
    const q = await createQuote(db, { company_id: c, opportunity_id: id, lines: [line('Maintenance', 60000)] });
    await finalizeQuote(db, q);
    await acceptQuote(db, q, { via: 'manuel' });
    expect((await getDeal(db, id))!.status).toBe('won');
  });
});

describe('supprimer un prospect du pipeline', () => {
  it('opportunité et fiche prospect archivées (rien n’est effacé) ; client et prospect à plusieurs affaires conservés ; pas de recréation automatique', async () => {
    const { db } = await newCtx();
    const contact = await stageId(db, 'contacte');
    const p = await company(db, 'Prospect À Retirer');
    const deal = await createDeal(db, { company_id: p, title: 'Site (exemple)', amount_cents: 100000, stage_id: contact });
    expect(await removeDealFromPipeline(db, deal)).toEqual({ companyArchived: true });
    expect((await listDeals(db)).some((d) => d.id === deal)).toBe(false);
    expect((await getCompany(db, p))!.archived_at).not.toBeNull();
    expect(await getDeal(db, deal)).toBeTruthy(); // conservée en base
    await setCommercialStatus(db, p, 'rdv');
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM opportunities WHERE company_id = ? AND archived_at IS NULL', [p]))!.n).toBe(0);
    // Prospect avec une autre affaire en cours : seule la carte part.
    const q = await company(db, 'Prospect Deux Affaires');
    const d1 = await createDeal(db, { company_id: q, title: 'A (exemple)', amount_cents: 1000, stage_id: contact });
    await createDeal(db, { company_id: q, title: 'B (exemple)', amount_cents: 1000, stage_id: contact });
    expect(await removeDealFromPipeline(db, d1)).toEqual({ companyArchived: false });
    expect((await getCompany(db, q))!.archived_at).toBeNull();
    // Client : la fiche n'est jamais archivée.
    const cl = await company(db, 'Client Exemple', { kind: 'client' });
    const d2 = await createDeal(db, { company_id: cl, title: 'C (exemple)', amount_cents: 1000, stage_id: contact });
    expect(await removeDealFromPipeline(db, d2)).toEqual({ companyArchived: false });
    expect((await getCompany(db, cl))!.archived_at).toBeNull();
  });
});
