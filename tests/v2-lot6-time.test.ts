/** Lot 6 V2 — temps (saisie, minuteur, totaux, administratif) et rentabilité indicative (AC-PRJ-06, AC-PRJ-07). */
import { afterEach, describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import {
  addTimeEntry, adminMinutes, cancelTimer, deleteTimeEntry, elapsedMinutes, formatMinutes, getRunningTimer, listTimeEntries, parseDuration,
  projectTimeTotals, startTimer, stopTimer,
} from '@/domain/v2/time';
import { addTask, computeProfitability, createProjectFromTemplate, getProjectRecord, getProjectSettings, setHourlyCost, setTaskStatus } from '@/domain/v2/projects';
import { createProject } from '@/domain/projects';
import { createInvoiceFromQuote, issueInvoice } from '@/domain/invoices';

let close: (() => void) | undefined;
afterEach(() => { close?.(); close = undefined; });

async function setup() {
  const ctx = await newCtx();
  close = ctx.close;
  const ref = await seedReferenceDataset(ctx.db);
  return { db: ctx.db, ref };
}

describe('durées', () => {
  it('lecture et affichage', () => {
    expect(parseDuration('1 h 30')).toBe(90);
    expect(parseDuration('1h30')).toBe(90);
    expect(parseDuration('2h')).toBe(120);
    expect(parseDuration('1:15')).toBe(75);
    expect(parseDuration('1,5')).toBe(90);
    expect(parseDuration('0,75 h')).toBe(45);
    expect(parseDuration('45')).toBe(45);
    expect(parseDuration('45 min')).toBe(45);
    expect(parseDuration('3')).toBe(180);
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('beaucoup')).toBeNull();
    expect(formatMinutes(90)).toBe('1 h 30');
    expect(formatMinutes(45)).toBe('0 h 45');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(null)).toBe('inconnu');
  });
});

describe('temps saisi', () => {
  it('AC-PRJ-06 : temps estimé et réel sommés par projet (sous-tâches comprises) ; rien de saisi = inconnu', async () => {
    const { db, ref } = await setup();
    const id = await createProject(db, { company_id: ref.companies.plombier, name: 'Temps (exemple)' });
    const a = await addTask(db, id, { title: 'Maquette', estimate_minutes: 360 });
    const b = await addTask(db, id, { title: 'Intégration', estimate_minutes: 600 });
    const b1 = await addTask(db, id, { title: 'Accueil', parent_id: b, estimate_minutes: 60 });
    await addTask(db, id, { title: 'Sans estimation' });
    let t = await projectTimeTotals(db, id);
    expect(t.estimated_minutes).toBe(1020);
    expect(t.tasks_without_estimate).toBe(1);
    expect(t.real_minutes).toBeNull();
    await addTimeEntry(db, { project_id: id, activity_id: a, minutes: 420, date: '2026-12-14' });
    await addTimeEntry(db, { project_id: id, activity_id: b1, minutes: 75, date: '2026-12-22' });
    const e3 = await addTimeEntry(db, { project_id: id, minutes: 30, date: '2026-12-22', note: 'Point téléphonique' });
    t = await projectTimeTotals(db, id);
    expect(t.real_minutes).toBe(525);
    expect(t.entries).toBe(3);
    expect(t.by_task).toEqual({ [a]: 420, [b1]: 75 });
    expect((await listTimeEntries(db, id)).map((e) => e.minutes)).toEqual([30, 75, 420]);
    await deleteTimeEntry(db, e3);
    expect((await projectTimeTotals(db, id)).real_minutes).toBe(495);
    await expect(addTimeEntry(db, { project_id: id, minutes: 0 })).rejects.toThrow();
    const other = await createProject(db, { company_id: ref.companies.cabinet, name: 'Autre (exemple)' });
    await expect(addTimeEntry(db, { project_id: other, activity_id: a, minutes: 10 })).rejects.toThrow(/n'appartient pas/);
  });

  it('AC-PRJ-06 : la catégorie « administratif » alimente l’indicateur dédié ; sans saisie, il est inconnu', async () => {
    const { db } = await setup();
    expect(await adminMinutes(db, '2026-12-01', '2026-12-31')).toBeNull();
    await addTimeEntry(db, { project_id: null, minutes: 60, date: '2026-12-10', category: 'production' });
    expect(await adminMinutes(db, '2026-12-01', '2026-12-31')).toBe(0);
    await addTimeEntry(db, { project_id: null, minutes: 45, date: '2026-12-11', category: 'administratif', note: 'Déclaration URSSAF (exemple)' });
    await addTimeEntry(db, { project_id: null, minutes: 30, date: '2027-01-02', category: 'administratif' });
    expect(await adminMinutes(db, '2026-12-01', '2026-12-31')).toBe(45);
  });

  it('minuteur : jamais automatique, un seul à la fois, persistant, arrêt avec durée corrigeable, abandon', async () => {
    const { db, ref } = await setup();
    const id = await createProject(db, { company_id: ref.companies.plombier, name: 'Minuteur (exemple)' });
    const task = await addTask(db, id, { title: 'Intégration' });
    expect(await getRunningTimer(db)).toBeNull();
    const t0 = new Date('2026-12-23T10:00:00');
    const timer = await startTimer(db, { project_id: id, activity_id: task }, t0);
    await expect(startTimer(db, { project_id: id }, t0)).rejects.toThrow(/déjà en cours/);
    const running = (await getRunningTimer(db))!;
    expect(running).toMatchObject({ id: timer, project_id: id, task_title: 'Intégration', project_name: 'Minuteur (exemple)' });
    expect(elapsedMinutes(running.started_at, new Date('2026-12-23T11:30:20'))).toBe(90);
    // Un minuteur en cours ne compte pas comme du temps réel saisi.
    expect((await projectTimeTotals(db, id)).real_minutes).toBeNull();
    expect((await projectTimeTotals(db, id)).timer_running).toBe(true);
    expect(await stopTimer(db, timer, {}, new Date('2026-12-23T11:30:00'))).toBe(90);
    expect(await getRunningTimer(db)).toBeNull();
    expect((await projectTimeTotals(db, id)).real_minutes).toBe(90);
    // Durée corrigée (ex. après un redémarrage, l'ordinateur resté allumé).
    const t2 = await startTimer(db, { project_id: id }, new Date('2026-12-23T12:00:00'));
    expect(await stopTimer(db, t2, { minutes: 20 }, new Date('2026-12-24T09:00:00'))).toBe(20);
    const t3 = await startTimer(db, { project_id: id }, new Date('2026-12-24T10:00:00'));
    await cancelTimer(db, t3);
    expect(await getRunningTimer(db)).toBeNull();
    expect((await projectTimeTotals(db, id)).real_minutes).toBe(110);
    expect((await listTimeEntries(db, id)).map((e) => e.source)).toEqual(['minuteur', 'minuteur']);
  });
});

describe('rentabilité indicative', () => {
  const base = { budget_ht_cents: 199000, invoiced_ht_cents: 59700, expenses_cents: 7100, estimated_minutes: 1920, real_minutes: 1290, hourly_cost_cents: null, closed: false };

  it('AC-PRJ-07 : estimée = (montant HT − dépenses) ÷ heures estimées (maquette : 59,97 €/h)', () => {
    const p = computeProfitability(base);
    expect(p.kind).toBe('estimation');
    expect(p.estimated_rate_cents).toBe(5997);
    expect(p.headline_cents).toBe(5997);
    // Réelle à date = (facturé HT − dépenses) ÷ heures réelles.
    expect(p.real_rate_cents).toBe(Math.round(((59700 - 7100) * 60) / 1290));
    expect(p.time_cost_cents).toBeNull();
    expect(p.margin_cents).toBeNull();
    expect(p.unknowns).toContain('coût horaire non renseigné');
  });

  it('AC-PRJ-07 : vide (null, pas zéro) si le temps est inconnu ou incomplet ; réelle une fois clos', () => {
    const none = computeProfitability({ ...base, real_minutes: null, closed: true });
    expect(none.kind).toBe('reel');
    expect(none.real_rate_cents).toBeNull();
    expect(none.headline_cents).toBeNull();
    expect(none.unknowns.some((u) => u.startsWith('temps réel incomplet'))).toBe(true);
    const incomplete = computeProfitability({ ...base, closed: true, time_incomplete_reason: '2 tâches terminées sans temps saisi' });
    expect(incomplete.real_rate_cents).toBeNull();
    expect(incomplete.unknowns).toContain('temps réel incomplet : 2 tâches terminées sans temps saisi');
    const closed = computeProfitability({ ...base, invoiced_ht_cents: 199000, real_minutes: 1920, closed: true });
    expect(closed.headline_cents).toBe(5997);
    const noBudget = computeProfitability({ ...base, budget_ht_cents: null });
    expect(noBudget.estimated_rate_cents).toBeNull();
    expect(noBudget.unknowns).toContain('montant du projet inconnu');
    const noEstimate = computeProfitability({ ...base, estimated_minutes: null });
    expect(noEstimate.estimated_rate_cents).toBeNull();
  });

  it('coût du temps et marge avec un coût horaire de référence', () => {
    const p = computeProfitability({ ...base, hourly_cost_cents: 3500 });
    expect(p.time_cost_cents).toBe(Math.round((1290 * 3500) / 60));
    expect(p.margin_cents).toBe(59700 - 7100 - 75250);
    expect(p.estimated_margin_cents).toBe(199000 - 7100 - 112000);
  });

  it('fiche projet : facturé HT lu sur les factures émises du projet (brouillons exclus), dépenses affectées, coût horaire', async () => {
    const { db, ref } = await setup();
    const id = await createProjectFromTemplate(db, { company_id: ref.companies.boulangerie, name: 'Site vitrine (exemple)', template_key: 'site-vitrine', quote_id: ref.quoteAccepted, start_date: '2026-12-01' });
    let r = (await getProjectRecord(db, id))!;
    expect(r.finance.invoiced_ht_cents).toBe(0);
    expect(r.profitability.estimated_rate_cents).toBe(Math.round((185000 * 60) / 1920));
    expect(r.profitability.real_rate_cents).toBeNull();
    const inv = await createInvoiceFromQuote(db, ref.quoteAccepted, 'acompte', { depositType: 'percent', depositValue: 3000 });
    r = (await getProjectRecord(db, id))!;
    expect(r.finance.invoiced_ht_cents).toBe(0); // brouillon : pas encore facturé
    await issueInvoice(db, inv);
    r = (await getProjectRecord(db, id))!;
    expect(r.finance.invoiced_ht_cents).toBe(55500);
    await db.run("INSERT INTO expenses (date, label, amount_cents, project_id) VALUES ('2026-12-05', 'Nom de domaine (exemple)', 1200, ?)", [id]);
    await addTimeEntry(db, { project_id: id, minutes: 600, date: '2026-12-10' });
    expect((await getSettingsCost(db))).toBeNull();
    await setHourlyCost(db, 4000);
    r = (await getProjectRecord(db, id))!;
    expect(r.finance.expenses_cents).toBe(1200);
    expect(r.profitability.real_rate_cents).toBe(Math.round(((55500 - 1200) * 60) / 600));
    expect(r.profitability.time_cost_cents).toBe(40000);
    expect(r.profitability.margin_cents).toBe(55500 - 1200 - 40000);
    // Une tâche terminée sans temps rend le temps incomplet : le réel n'est plus calculé.
    await setTaskStatus(db, r.tasks[0].id, 'fait');
    r = (await getProjectRecord(db, id))!;
    expect(r.profitability.real_rate_cents).toBeNull();
    await expect(setHourlyCost(db, -5)).rejects.toThrow();
  });
});

async function getSettingsCost(db: Parameters<typeof getProjectSettings>[0]) {
  return (await getProjectSettings(db)).hourly_cost_cents;
}
