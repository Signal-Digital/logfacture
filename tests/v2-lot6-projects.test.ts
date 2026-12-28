/** Lot 6 V2 — Projets : modèle « Site vitrine », sous-tâches, jalons, livrables, reprise d'un devis (AC-PRJ-01, 02, 04). */
import { afterEach, describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import {
  SITE_VITRINE, acceptedQuotesWithoutProject, addDeliverable, addMilestone, addTask, createProjectFromTemplate, deleteTask, getProjectRecord,
  listProjectCards, listTemplates, saveTemplate, setDeliverableStatus, setMilestoneDone, setTaskStatus, templateEstimate, updateTask,
} from '@/domain/v2/projects';
import { addTimeEntry } from '@/domain/v2/time';
import { createProject, listProjects } from '@/domain/projects';

let close: (() => void) | undefined;
afterEach(() => { close?.(); close = undefined; });

async function setup() {
  const ctx = await newCtx();
  close = ctx.close;
  const ref = await seedReferenceDataset(ctx.db);
  return { ctx, db: ctx.db, ref };
}

describe('modèles de projet', () => {
  it('« Site vitrine » est proposé en premier, avec les modèles existants', async () => {
    const { db } = await setup();
    const t = await listTemplates(db);
    expect(t[0].key).toBe('site-vitrine');
    expect(t[0].builtin).toBe(true);
    expect(t.map((x) => x.name)).toEqual(expect.arrayContaining(['Site vitrine', 'Création de site Internet', 'Audit SEO', 'Optimisation Google Business Profile']));
    expect(SITE_VITRINE.milestones.map((m) => m.name)).toEqual(['Cadrage', 'Maquette', 'Validation maquette', 'Intégration', 'Contenus', 'Recette', 'Mise en ligne', 'Formation']);
    expect(templateEstimate(SITE_VITRINE)).toBe(32 * 60);
  });

  it('AC-PRJ-02 : « Site vitrine » crée ses jalons, ses tâches (avec sous-tâches) et ses livrables, datés depuis le début', async () => {
    const { db, ref } = await setup();
    const id = await createProjectFromTemplate(db, { company_id: ref.companies.plombier, name: 'Site du plombier (exemple)', template_key: 'site-vitrine', start_date: '2027-01-04', contract_amount_cents: 149000 });
    const r = (await getProjectRecord(db, id))!;
    expect(r.milestones.map((m) => [m.name, m.due_date])).toEqual([
      ['Cadrage', '2027-01-04'], ['Maquette', '2027-01-14'], ['Validation maquette', '2027-01-18'], ['Intégration', '2027-01-28'],
      ['Contenus', '2027-01-30'], ['Recette', '2027-02-05'], ['Mise en ligne', '2027-02-08'], ['Formation', '2027-02-11'],
    ]);
    expect(r.tasks).toHaveLength(9);
    expect(r.tasks.map((t) => t.title)).toEqual(SITE_VITRINE.tasks.map((t) => t.title));
    const integ = r.tasks.find((t) => t.title === 'Intégration des pages')!;
    expect(integ.subtasks.map((s) => s.title)).toEqual(['Accueil', 'Pages de services', 'Contact et accès', 'Mentions légales et confidentialité']);
    expect(integ.priority).toBe('haute');
    expect(integ.milestone_id).toBe(r.milestones.find((m) => m.name === 'Intégration')!.id);
    expect(r.tasks[0].due_at).toBe('2027-01-04T09:00:00');
    expect(r.deliverables.map((d) => [d.name, d.status])).toEqual([['Maquette', 'a_faire'], ['Site en ligne', 'a_faire'], ['Accès et identifiants', 'a_faire'], ['Guide de prise en main', 'a_faire']]);
    expect(r.time.estimated_minutes).toBe(1920);
    expect(r.time.tasks_without_estimate).toBe(0);
    expect(r.time.real_minutes).toBeNull();
    expect(r.project.due_date).toBe('2027-02-11');
    expect(r.project.service_type).toBe('Site Internet');
    // Les vues Liste et Tableau lisent la même source ; la liste existante (0.13) voit aussi le projet.
    const card = (await listProjectCards(db)).find((c) => c.id === id)!;
    expect(card.tasks_total).toBe(9);
    expect(card.current_milestone).toBe('Cadrage');
    expect((await listProjects(db)).some((p) => p.id === id)).toBe(true);
  });

  it('modèle personnalisé : jalons, estimations et livrables enregistrés puis appliqués', async () => {
    const { db, ref } = await setup();
    const tid = await saveTemplate(db, {
      id: null, name: 'Page de séminaire', description: null, service_type: 'Site Internet',
      milestones: [{ name: 'Maquette', offset_days: 2 }, { name: 'Mise en ligne', offset_days: 6 }],
      deliverables: ['Page en ligne'],
      tasks: [{ title: 'Maquette', offset_days: 2, milestone: 'Maquette', estimate_minutes: 120, subtasks: ['Accueil', 'Programme'] }, { title: 'Intégration', offset_days: 6, milestone: 'Mise en ligne', estimate_minutes: null }],
    });
    const tpl = (await listTemplates(db)).find((t) => t.id === tid)!;
    expect(tpl.key).toBe(`db:${tid}`);
    expect(tpl.tasks.map((t) => t.estimate_minutes)).toEqual([120, null]);
    const id = await createProjectFromTemplate(db, { company_id: ref.companies.cabinet, name: 'Séminaire (exemple)', template_key: tpl.key, start_date: '2027-01-04' });
    const r = (await getProjectRecord(db, id))!;
    expect(r.milestones.map((m) => m.name)).toEqual(['Maquette', 'Mise en ligne']);
    expect(tpl.tasks[0].subtasks).toEqual(['Accueil', 'Programme']);
    expect(r.tasks[0].subtasks.map((x) => x.title)).toEqual(['Accueil', 'Programme']);
    expect(r.time.estimated_minutes).toBe(120);
    expect(r.time.tasks_without_estimate).toBe(1);
    await expect(saveTemplate(db, { id: null, name: 'Incohérent', description: null, service_type: null, milestones: [], deliverables: [], tasks: [{ title: 'X', offset_days: 0, milestone: 'Inconnu', estimate_minutes: null }] })).rejects.toThrow(/jalon/);
  });

  it('AC-PRJ-01 : un devis accepté fournit le montant HT et est rattaché au projet', async () => {
    const { db, ref } = await setup();
    const quotes = await acceptedQuotesWithoutProject(db, ref.companies.boulangerie);
    expect(quotes.map((q) => q.id)).toContain(ref.quoteAccepted);
    const id = await createProjectFromTemplate(db, { company_id: ref.companies.boulangerie, name: 'Site vitrine (exemple)', template_key: 'site-vitrine', quote_id: ref.quoteAccepted });
    const r = (await getProjectRecord(db, id))!;
    expect(r.project.contract_amount_cents).toBe(185000);
    expect(r.project.quote_id).toBe(ref.quoteAccepted);
    expect(r.finance.budget_ht_cents).toBe(185000);
    expect(r.finance.budget_source).toBe('devis');
    expect(await acceptedQuotesWithoutProject(db, ref.companies.boulangerie)).toEqual([]);
    await expect(createProjectFromTemplate(db, { company_id: ref.companies.cabinet, name: 'Autre', quote_id: ref.quoteAccepted })).rejects.toThrow();
  });
});

describe('tâches, sous-tâches, jalons et livrables', () => {
  it('AC-PRJ-04 : un seul niveau de sous-tâches, priorité et échéance', async () => {
    const { db, ref } = await setup();
    const id = await createProject(db, { company_id: ref.companies.plombier, name: 'Projet sans modèle (exemple)' });
    const parent = await addTask(db, id, { title: 'Intégration', priority: 'haute', due_date: '2027-01-10', estimate_minutes: 240 });
    const child = await addTask(db, id, { title: 'Page contact', parent_id: parent, estimate_minutes: 30 });
    await expect(addTask(db, id, { title: 'Trop profond', parent_id: child })).rejects.toThrow(/un seul niveau/);
    await expect(addTask(db, id, { title: '  ' })).rejects.toThrow();
    let r = (await getProjectRecord(db, id))!;
    expect(r.tasks).toHaveLength(1);
    expect(r.tasks[0]).toMatchObject({ title: 'Intégration', priority: 'haute', due_at: '2027-01-10T09:00:00', estimate_minutes: 240 });
    expect(r.tasks[0].subtasks.map((s) => s.title)).toEqual(['Page contact']);
    expect(r.time.estimated_minutes).toBe(270);
    await updateTask(db, parent, { priority: 'normale', due_date: '2027-01-12' });
    await setTaskStatus(db, child, 'fait');
    r = (await getProjectRecord(db, id))!;
    expect(r.tasks[0]).toMatchObject({ priority: 'normale', due_at: '2027-01-12T09:00:00' });
    expect(r.tasks[0].subtasks[0].status).toBe('fait');
    // Supprimer la tâche supprime ses sous-tâches ; le temps saisi reste acquis au projet.
    await addTimeEntry(db, { project_id: id, activity_id: child, minutes: 45, date: '2027-01-05' });
    await deleteTask(db, parent);
    r = (await getProjectRecord(db, id))!;
    expect(r.tasks).toEqual([]);
    expect(r.time.real_minutes).toBe(45);
  });

  it('jalons : atteint, rouvert, journalisés ; livrables : statut et date de livraison', async () => {
    const { db, ref } = await setup();
    const id = await createProject(db, { company_id: ref.companies.plombier, name: 'Jalons (exemple)' });
    const m = await addMilestone(db, id, { name: 'Mise en ligne', due_date: '2027-02-01' });
    await setMilestoneDone(db, m, true, '2027-01-30');
    let r = (await getProjectRecord(db, id))!;
    expect(r.milestones[0].done_at).toBe('2027-01-30');
    await setMilestoneDone(db, m, false);
    r = (await getProjectRecord(db, id))!;
    expect(r.milestones[0].done_at).toBeNull();
    const log = await db.all<{ action: string }>("SELECT action FROM audit_log WHERE entity_type = 'projet' AND entity_id = ? ORDER BY id", [id]);
    expect(log.map((l) => l.action)).toEqual(['creation', 'jalon_atteint', 'jalon_rouvert']);
    const d = await addDeliverable(db, id, { name: 'Site en ligne' });
    await setDeliverableStatus(db, d, 'livre', '2027-02-01');
    r = (await getProjectRecord(db, id))!;
    expect(r.deliverables[0]).toMatchObject({ status: 'livre', delivered_at: '2027-02-01' });
  });

  it('migration 20 : les projets existants restent intacts, sans jalon ni livrable', async () => {
    const { db, ref } = await setup();
    const id = await createProject(db, { company_id: ref.companies.plombier, name: 'Ancien projet (exemple)', template_id: (await db.get<{ id: number }>("SELECT id FROM project_templates WHERE name = 'Audit SEO'"))!.id });
    const r = (await getProjectRecord(db, id))!;
    expect(r.milestones).toEqual([]);
    expect(r.deliverables).toEqual([]);
    expect(r.tasks).toHaveLength(5);
    expect(r.time.estimated_minutes).toBeNull();
    expect(r.time.tasks_without_estimate).toBe(5);
  });
});
