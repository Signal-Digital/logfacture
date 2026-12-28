/**
 * Projets (V2, lot 6) : jalons, tâches et sous-tâches, livrables, modèles
 * (dont « Site vitrine », intégré), rentabilité indicative.
 *
 * Le moteur existant (`domain/projects.ts`) reste la source de vérité pour la
 * création, les statuts et l'archivage : ce module l'appelle et ajoute les
 * jalons et livrables (migration 20). La facturation n'est que LUE.
 */
import type { Db, SqlValue } from '@/lib/db';
import { logEvent } from '@/domain/audit';
import { BusinessError, assert } from '@/domain/context';
import { createProject, updateProject } from '@/domain/projects';
import { setActivityStatus, deleteActivity, type ActivityStatus, type Priority } from '@/domain/activities';
import { addDays, today } from '@/lib/format';
import { projectTimeTotals, type TimeTotals } from './time';

// ---------------------------------------------------------------- Modèles

export interface TemplateTaskDef {
  title: string;
  offset_days: number;
  milestone: string | null;
  estimate_minutes: number | null;
  priority?: Priority;
  subtasks?: string[];
}

export interface TemplateDef {
  /** « site-vitrine » pour le modèle intégré, « db:<id> » pour un modèle enregistré. */
  key: string;
  id: number | null;
  builtin: boolean;
  name: string;
  description: string | null;
  service_type: string | null;
  milestones: { name: string; offset_days: number }[];
  deliverables: string[];
  tasks: TemplateTaskDef[];
}

/**
 * Modèle intégré « Site vitrine » (FUNCTIONAL_ARCHITECTURE § 5.7). Les temps
 * estimés sont des propositions à valider (décision R-07).
 */
export const SITE_VITRINE: TemplateDef = {
  key: 'site-vitrine',
  id: null,
  builtin: true,
  name: 'Site vitrine',
  description: 'Création d’un site vitrine de 5 pages : du cadrage à la formation du client.',
  service_type: 'Site Internet',
  milestones: [
    { name: 'Cadrage', offset_days: 0 },
    { name: 'Maquette', offset_days: 10 },
    { name: 'Validation maquette', offset_days: 14 },
    { name: 'Intégration', offset_days: 24 },
    { name: 'Contenus', offset_days: 26 },
    { name: 'Recette', offset_days: 32 },
    { name: 'Mise en ligne', offset_days: 35 },
    { name: 'Formation', offset_days: 38 },
  ],
  deliverables: ['Maquette', 'Site en ligne', 'Accès et identifiants', 'Guide de prise en main'],
  tasks: [
    { title: 'Réunion de lancement et recueil des besoins', offset_days: 0, milestone: 'Cadrage', estimate_minutes: 90 },
    { title: 'Collecte des contenus (textes, logo, photos)', offset_days: 5, milestone: 'Contenus', estimate_minutes: 60, priority: 'haute' },
    { title: 'Maquette de la page d’accueil', offset_days: 10, milestone: 'Maquette', estimate_minutes: 360 },
    { title: 'Validation de la maquette par le client', offset_days: 14, milestone: 'Validation maquette', estimate_minutes: 30 },
    { title: 'Intégration des pages', offset_days: 24, milestone: 'Intégration', estimate_minutes: 840, priority: 'haute', subtasks: ['Accueil', 'Pages de services', 'Contact et accès', 'Mentions légales et confidentialité'] },
    { title: 'Optimisation SEO de base', offset_days: 28, milestone: null, estimate_minutes: 180 },
    { title: 'Recette et corrections', offset_days: 32, milestone: 'Recette', estimate_minutes: 180 },
    { title: 'Mise en ligne', offset_days: 35, milestone: 'Mise en ligne', estimate_minutes: 120, priority: 'haute' },
    { title: 'Formation à la prise en main', offset_days: 38, milestone: 'Formation', estimate_minutes: 60 },
  ],
};

export function templateEstimate(t: TemplateDef): number | null {
  const known = t.tasks.filter((k) => k.estimate_minutes != null);
  return known.length ? known.reduce((s, k) => s + (k.estimate_minutes ?? 0), 0) : null;
}

export function templateDuration(t: TemplateDef): number {
  return Math.max(0, ...t.tasks.map((k) => k.offset_days), ...t.milestones.map((m) => m.offset_days));
}

/** Modèles : « Site vitrine » (intégré) puis les modèles enregistrés (existants et personnalisés). */
export async function listTemplates(db: Db): Promise<TemplateDef[]> {
  const tpls = await db.all<{ id: number; name: string; description: string | null; service_type: string | null }>('SELECT * FROM project_templates ORDER BY name COLLATE NOCASE');
  const tasks = await db.all<{ template_id: number; title: string; offset_days: number; estimate_minutes: number | null; milestone: string | null; subtasks_json: string | null }>('SELECT * FROM project_template_tasks ORDER BY position, id');
  const ms = await db.all<{ template_id: number; name: string; offset_days: number }>('SELECT * FROM project_template_milestones ORDER BY position, id');
  const dl = await db.all<{ template_id: number; name: string }>('SELECT * FROM project_template_deliverables ORDER BY position, id');
  return [
    SITE_VITRINE,
    ...tpls.map((t) => ({
      key: `db:${t.id}`,
      id: t.id,
      builtin: false,
      name: t.name,
      description: t.description,
      service_type: t.service_type,
      milestones: ms.filter((m) => m.template_id === t.id).map((m) => ({ name: m.name, offset_days: m.offset_days })),
      deliverables: dl.filter((d) => d.template_id === t.id).map((d) => d.name),
      tasks: tasks.filter((k) => k.template_id === t.id).map((k) => ({ title: k.title, offset_days: k.offset_days, milestone: k.milestone, estimate_minutes: k.estimate_minutes, subtasks: parseList(k.subtasks_json) })),
    })),
  ];
}

function parseList(json: string | null): string[] | undefined {
  if (!json) return undefined;
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : undefined;
  } catch {
    return undefined;
  }
}

export async function getTemplate(db: Db, key: string): Promise<TemplateDef | null> {
  return (await listTemplates(db)).find((t) => t.key === key) ?? null;
}

/** Enregistre un modèle personnalisé (le modèle intégré n'est pas modifiable : il se duplique). */
export async function saveTemplate(db: Db, tpl: Omit<TemplateDef, 'key' | 'builtin'>): Promise<number> {
  assert(tpl.name.trim(), 'Le nom du modèle est obligatoire.');
  const msNames = new Set(tpl.milestones.map((m) => m.name.trim()).filter(Boolean));
  for (const k of tpl.tasks) if (k.milestone) assert(msNames.has(k.milestone), `Le jalon « ${k.milestone} » n'existe pas dans le modèle.`);
  return db.tx(async (t) => {
    let id = tpl.id;
    if (id) {
      await t.run('UPDATE project_templates SET name = ?, description = ?, service_type = ? WHERE id = ?', [tpl.name.trim(), tpl.description ?? null, tpl.service_type ?? null, id]);
      for (const table of ['project_template_tasks', 'project_template_milestones', 'project_template_deliverables']) await t.run(`DELETE FROM ${table} WHERE template_id = ?`, [id]);
    } else {
      id = (await t.run('INSERT INTO project_templates (name, description, service_type) VALUES (?, ?, ?)', [tpl.name.trim(), tpl.description ?? null, tpl.service_type ?? null])).lastInsertId;
    }
    let pos = 1;
    for (const m of tpl.milestones) if (m.name.trim()) await t.run('INSERT INTO project_template_milestones (template_id, name, offset_days, position) VALUES (?, ?, ?, ?)', [id, m.name.trim(), Math.max(0, Math.round(m.offset_days || 0)), pos++]);
    pos = 1;
    for (const d of tpl.deliverables) if (d.trim()) await t.run('INSERT INTO project_template_deliverables (template_id, name, position) VALUES (?, ?, ?)', [id, d.trim(), pos++]);
    pos = 1;
    for (const k of tpl.tasks) {
      if (!k.title.trim()) continue;
      const subs = (k.subtasks ?? []).map((x) => x.trim()).filter(Boolean);
      await t.run('INSERT INTO project_template_tasks (template_id, title, offset_days, position, estimate_minutes, milestone, subtasks_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, k.title.trim(), Math.max(0, Math.round(k.offset_days || 0)), pos++, k.estimate_minutes ?? null, k.milestone || null, subs.length ? JSON.stringify(subs) : null]);
    }
    return id!;
  });
}

export async function deleteTemplate(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM project_templates WHERE id = ?', [id]);
}

// ---------------------------------------------------------------- Création

export interface NewProjectInput {
  company_id: number;
  name: string;
  template_key?: string | null;
  start_date?: string | null;
  due_date?: string | null;
  contract_amount_cents?: number | null;
  quote_id?: number | null;
  opportunity_id?: number | null;
  notes?: string | null;
}

/**
 * Crée un projet, depuis un modèle s'il est indiqué : jalons datés à partir du
 * début, tâches (avec estimation, jalon et sous-tâches) et livrables. Un devis
 * lié fournit le montant HT si aucun montant n'est saisi. Une seule transaction.
 */
export async function createProjectFromTemplate(db: Db, input: NewProjectInput): Promise<number> {
  const tpl = input.template_key ? await getTemplate(db, input.template_key) : null;
  if (input.template_key && !tpl) throw new BusinessError('Modèle introuvable.');
  return db.tx(async (t) => {
    let amount = input.contract_amount_cents ?? null;
    if (input.quote_id) {
      const q = await t.get<{ company_id: number; total_ht_cents: number; project_id: number | null }>('SELECT company_id, total_ht_cents, project_id FROM quotes WHERE id = ?', [input.quote_id]);
      assert(q, 'Devis introuvable.');
      assert(q.company_id === input.company_id, 'Le devis appartient à un autre client.');
      assert(!q.project_id, 'Ce devis est déjà rattaché à un projet.');
      if (amount == null) amount = q.total_ht_cents;
    }
    const start = input.start_date || today();
    const id = await createProject(t, {
      company_id: input.company_id,
      name: input.name,
      service_type: tpl?.service_type ?? null,
      start_date: start,
      due_date: input.due_date ?? null,
      contract_amount_cents: amount ?? 0,
      quote_id: input.quote_id ?? null,
      opportunity_id: input.opportunity_id ?? null,
      notes: input.notes ?? null,
    });
    if (!tpl) return id;
    const msIds = new Map<string, number>();
    let pos = 1;
    for (const m of tpl.milestones) {
      const r = await t.run('INSERT INTO project_milestones (project_id, name, position, due_date) VALUES (?, ?, ?, ?)', [id, m.name, pos++, addDays(start, m.offset_days)]);
      msIds.set(m.name, r.lastInsertId);
    }
    pos = 1;
    for (const k of tpl.tasks) {
      const due = `${addDays(start, k.offset_days)}T09:00:00`;
      const r = await t.run(
        `INSERT INTO activities (type, title, company_id, project_id, due_at, priority, status, position, estimate_minutes, milestone_id, category)
         VALUES ('tache', ?, ?, ?, ?, ?, 'a_faire', ?, ?, ?, 'production')`,
        [k.title, input.company_id, id, due, k.priority ?? 'normale', pos++, k.estimate_minutes ?? null, k.milestone ? msIds.get(k.milestone) ?? null : null],
      );
      for (const s of k.subtasks ?? []) {
        await t.run(
          `INSERT INTO activities (type, title, company_id, project_id, due_at, priority, status, position, parent_id, category)
           VALUES ('tache', ?, ?, ?, ?, 'normale', 'a_faire', ?, ?, 'production')`,
          [s, input.company_id, id, due, pos++, r.lastInsertId],
        );
      }
    }
    pos = 1;
    for (const d of tpl.deliverables) await t.run('INSERT INTO project_deliverables (project_id, name, position) VALUES (?, ?, ?)', [id, d, pos++]);
    if (!input.due_date) await t.run('UPDATE projects SET due_date = ? WHERE id = ?', [addDays(start, templateDuration(tpl)), id]);
    await logEvent(t, { entity: 'projet', id, action: 'modele', summary: `Modèle « ${tpl.name} » appliqué : ${tpl.milestones.length} jalons, ${tpl.tasks.length} tâches, ${tpl.deliverables.length} livrables`, companyId: input.company_id });
    return id;
  });
}

/** Devis acceptés d'un client, pas encore rattachés à un projet (reprise du montant). */
export async function acceptedQuotesWithoutProject(db: Db, companyId: number): Promise<{ id: number; number: string | null; title: string; total_ht_cents: number }[]> {
  return db.all(
    `SELECT id, number, title, total_ht_cents FROM quotes WHERE company_id = ? AND status = 'accepte' AND project_id IS NULL
       AND id NOT IN (SELECT quote_id FROM projects WHERE quote_id IS NOT NULL) ORDER BY accepted_at DESC, id DESC`,
    [companyId],
  );
}

// ---------------------------------------------------------------- Liste et tableau

export interface ProjectCard {
  id: number;
  name: string;
  company_id: number;
  company_name: string;
  status_id: number | null;
  status_name: string | null;
  status_closed: number;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  archived_at: string | null;
  service_type: string | null;
  tasks_total: number;
  tasks_done: number;
  tasks_late: number;
  estimated_minutes: number | null;
  real_minutes: number | null;
  budget_ht_cents: number | null;
  invoiced_ht_cents: number;
  current_milestone: string | null;
  current_milestone_due: string | null;
}

const INVOICED_HT = (alias: string) => `COALESCE((SELECT SUM(CASE WHEN i.kind = 'avoir' THEN -i.total_ht_cents ELSE i.total_ht_cents END) FROM invoices i
     WHERE i.status <> 'brouillon' AND (i.project_id = ${alias}.id OR (i.kind = 'avoir' AND i.project_id IS NULL AND i.credited_invoice_id IN (SELECT id FROM invoices WHERE project_id = ${alias}.id)))), 0)`;

const BUDGET_HT = (alias: string) => `CASE WHEN ${alias}.contract_amount_cents > 0 THEN ${alias}.contract_amount_cents ELSE
     (SELECT SUM(q.total_ht_cents) FROM quotes q WHERE q.status = 'accepte' AND (q.id = ${alias}.quote_id OR q.project_id = ${alias}.id)) END`;

export async function listProjectCards(db: Db, opts: { search?: string; statusId?: number | null; archived?: boolean } = {}): Promise<ProjectCard[]> {
  const where = [opts.archived ? 'p.archived_at IS NOT NULL' : 'p.archived_at IS NULL'];
  const params: SqlValue[] = [];
  if (opts.statusId) { where.push('p.status_id = ?'); params.push(opts.statusId); }
  if (opts.search?.trim()) {
    where.push('(lower(p.name) LIKE ? OR lower(c.name) LIKE ?)');
    const q = `%${opts.search.trim().toLowerCase()}%`;
    params.push(q, q);
  }
  return db.all<ProjectCard>(
    `SELECT p.id, p.name, p.company_id, c.name AS company_name, p.status_id, s.name AS status_name, COALESCE(s.is_closed, 0) AS status_closed,
       p.start_date, p.due_date, p.completed_at, p.archived_at, p.service_type,
       (SELECT COUNT(*) FROM activities a WHERE a.project_id = p.id AND a.parent_id IS NULL AND a.status <> 'annule') AS tasks_total,
       (SELECT COUNT(*) FROM activities a WHERE a.project_id = p.id AND a.parent_id IS NULL AND a.status = 'fait') AS tasks_done,
       (SELECT COUNT(*) FROM activities a WHERE a.project_id = p.id AND a.status IN ('a_faire','en_cours') AND date(a.due_at) < date('now','localtime')) AS tasks_late,
       (SELECT SUM(a.estimate_minutes) FROM activities a WHERE a.project_id = p.id AND a.status <> 'annule') AS estimated_minutes,
       (SELECT CASE WHEN COUNT(*) = 0 THEN NULL ELSE SUM(t.minutes) END FROM time_entries t WHERE t.project_id = p.id AND NOT (t.source = 'minuteur' AND t.ended_at IS NULL)) AS real_minutes,
       ${BUDGET_HT('p')} AS budget_ht_cents,
       ${INVOICED_HT('p')} AS invoiced_ht_cents,
       (SELECT m.name FROM project_milestones m WHERE m.project_id = p.id AND m.done_at IS NULL ORDER BY m.position, m.id LIMIT 1) AS current_milestone,
       (SELECT m.due_date FROM project_milestones m WHERE m.project_id = p.id AND m.done_at IS NULL ORDER BY m.position, m.id LIMIT 1) AS current_milestone_due
     FROM projects p JOIN companies c ON c.id = p.company_id LEFT JOIN project_statuses s ON s.id = p.status_id
     WHERE ${where.join(' AND ')}
     ORDER BY COALESCE(s.is_closed, 0), CASE WHEN p.due_date IS NULL THEN 1 ELSE 0 END, p.due_date, p.id DESC`,
    params,
  );
}

export interface ProjectsOverview {
  active: number;
  tasks_week: number;
  tasks_week_estimated_minutes: number | null;
  tasks_late: number;
  renewals: { company_name: string; title: string; amount_cents: number; periodicity: string; next_invoice_date: string | null; renewal_date: string | null }[];
}

/** En-tête du module : projets actifs, charge des 7 prochains jours, retards, échéances d'abonnement (lecture). */
export async function projectsOverview(db: Db): Promise<ProjectsOverview> {
  const base = `FROM activities a JOIN projects p ON p.id = a.project_id LEFT JOIN project_statuses s ON s.id = p.status_id
    WHERE p.archived_at IS NULL AND COALESCE(s.is_closed, 0) = 0 AND a.status IN ('a_faire','en_cours')`;
  const active = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM projects p LEFT JOIN project_statuses s ON s.id = p.status_id WHERE p.archived_at IS NULL AND COALESCE(s.is_closed, 0) = 0`);
  const week = await db.get<{ n: number; est: number | null }>(`SELECT COUNT(*) AS n, SUM(a.estimate_minutes) AS est ${base} AND date(a.due_at) BETWEEN date('now','localtime') AND date('now','localtime','+6 days')`);
  const late = await db.get<{ n: number }>(`SELECT COUNT(*) AS n ${base} AND date(a.due_at) < date('now','localtime')`);
  const renewals = await db.all<ProjectsOverview['renewals'][number]>(
    `SELECT c.name AS company_name, k.title, k.amount_cents, k.periodicity, k.next_invoice_date, k.renewal_date
       FROM contracts k JOIN companies c ON c.id = k.company_id
      WHERE k.status = 'actif' AND k.archived_at IS NULL
        AND (date(k.next_invoice_date) BETWEEN date('now','localtime') AND date('now','localtime','+60 days')
          OR date(k.renewal_date) BETWEEN date('now','localtime') AND date('now','localtime','+60 days'))
      ORDER BY COALESCE(k.next_invoice_date, k.renewal_date) LIMIT 6`,
  );
  return { active: active?.n ?? 0, tasks_week: week?.n ?? 0, tasks_week_estimated_minutes: week?.est ?? null, tasks_late: late?.n ?? 0, renewals };
}

// ---------------------------------------------------------------- Fiche projet

export interface Milestone { id: number; project_id: number; name: string; position: number; due_date: string | null; done_at: string | null }
export interface Deliverable { id: number; project_id: number; name: string; status: 'a_faire' | 'en_cours' | 'livre'; note: string | null; position: number; delivered_at: string | null }
export interface Task {
  id: number;
  title: string;
  notes: string | null;
  type: string;
  status: ActivityStatus;
  priority: Priority;
  due_at: string | null;
  estimate_minutes: number | null;
  milestone_id: number | null;
  parent_id: number | null;
  position: number;
  real_minutes: number | null;
  subtasks: Task[];
}

export const DELIVERABLE_STATUSES: { key: Deliverable['status']; label: string }[] = [
  { key: 'a_faire', label: 'À faire' },
  { key: 'en_cours', label: 'En cours' },
  { key: 'livre', label: 'Livré' },
];

export async function listMilestones(db: Db, projectId: number): Promise<Milestone[]> {
  return db.all<Milestone>('SELECT * FROM project_milestones WHERE project_id = ? ORDER BY position, id', [projectId]);
}

export async function listDeliverables(db: Db, projectId: number): Promise<Deliverable[]> {
  return db.all<Deliverable>('SELECT * FROM project_deliverables WHERE project_id = ? ORDER BY position, id', [projectId]);
}

/** Tâches du projet (un niveau de sous-tâches), avec le temps réel saisi par tâche. */
export async function listTasks(db: Db, projectId: number, byTask?: Record<number, number>): Promise<Task[]> {
  const rows = await db.all<Omit<Task, 'subtasks' | 'real_minutes'>>(
    `SELECT id, title, notes, type, status, priority, due_at, estimate_minutes, milestone_id, parent_id, position
       FROM activities WHERE project_id = ? AND status <> 'annule' ORDER BY position, id`,
    [projectId],
  );
  const per = byTask ?? (await projectTimeTotals(db, projectId)).by_task;
  const all: Task[] = rows.map((r) => ({ ...r, real_minutes: per[r.id] ?? null, subtasks: [] }));
  const byId = new Map(all.map((t) => [t.id, t]));
  const top: Task[] = [];
  for (const t of all) {
    const parent = t.parent_id ? byId.get(t.parent_id) : undefined;
    if (parent) parent.subtasks.push(t);
    else top.push(t);
  }
  return top;
}

export interface ProjectRecord {
  project: {
    id: number; name: string; company_id: number; company_name: string; status_id: number | null; status_name: string | null; status_closed: number;
    service_type: string | null; start_date: string | null; due_date: string | null; completed_at: string | null; archived_at: string | null;
    notes: string | null; contract_amount_cents: number; quote_id: number | null; quote_number: string | null; quote_accepted_at: string | null;
  };
  milestones: Milestone[];
  tasks: Task[];
  deliverables: Deliverable[];
  time: TimeTotals;
  finance: ProjectFinance;
  profitability: Profitability;
  contracts: { id: number; title: string; amount_cents: number; periodicity: string; status: string; next_invoice_date: string | null; renewal_date: string | null }[];
}

export async function getProjectRecord(db: Db, id: number): Promise<ProjectRecord | null> {
  const project = await db.get<ProjectRecord['project']>(
    `SELECT p.id, p.name, p.company_id, c.name AS company_name, p.status_id, s.name AS status_name, COALESCE(s.is_closed, 0) AS status_closed,
            p.service_type, p.start_date, p.due_date, p.completed_at, p.archived_at, p.notes, p.contract_amount_cents, p.quote_id,
            q.number AS quote_number, q.accepted_at AS quote_accepted_at
       FROM projects p JOIN companies c ON c.id = p.company_id LEFT JOIN project_statuses s ON s.id = p.status_id LEFT JOIN quotes q ON q.id = p.quote_id
      WHERE p.id = ?`,
    [id],
  );
  if (!project) return null;
  const time = await projectTimeTotals(db, id);
  const finance = await projectFinance(db, id);
  const settings = await getProjectSettings(db);
  return {
    project,
    milestones: await listMilestones(db, id),
    tasks: await listTasks(db, id, time.by_task),
    deliverables: await listDeliverables(db, id),
    time,
    finance,
    profitability: computeProfitability({
      budget_ht_cents: finance.budget_ht_cents,
      invoiced_ht_cents: finance.invoiced_ht_cents,
      expenses_cents: finance.expenses_cents,
      estimated_minutes: time.estimated_minutes,
      real_minutes: time.real_minutes,
      hourly_cost_cents: settings.hourly_cost_cents,
      closed: !!project.status_closed,
      time_incomplete_reason: timeIncompleteReason(time),
    }),
    contracts: await db.all(
      `SELECT id, title, amount_cents, periodicity, status, next_invoice_date, renewal_date FROM contracts
        WHERE archived_at IS NULL AND (project_id = ? OR (company_id = ? AND status = 'actif')) ORDER BY status, id`,
      [id, project.company_id],
    ),
  };
}

// ---------------------------------------------------------------- Écritures

async function projectOf(db: Db, projectId: number) {
  const p = await db.get<{ id: number; company_id: number; name: string }>('SELECT id, company_id, name FROM projects WHERE id = ?', [projectId]);
  assert(p, 'Projet introuvable.');
  return p;
}

export interface TaskInput {
  title: string;
  priority?: Priority;
  due_date?: string | null;
  estimate_minutes?: number | null;
  milestone_id?: number | null;
  parent_id?: number | null;
  notes?: string | null;
}

/** Ajoute une tâche ou une sous-tâche (un seul niveau : une sous-tâche n'a pas d'enfant). */
export async function addTask(db: Db, projectId: number, input: TaskInput): Promise<number> {
  assert(input.title?.trim(), "L'intitulé de la tâche est obligatoire.");
  assert(input.estimate_minutes == null || input.estimate_minutes >= 0, 'Estimation invalide.');
  const p = await projectOf(db, projectId);
  if (input.parent_id) {
    const parent = await db.get<{ project_id: number; parent_id: number | null }>('SELECT project_id, parent_id FROM activities WHERE id = ?', [input.parent_id]);
    assert(parent && parent.project_id === projectId, 'Tâche parente introuvable dans ce projet.');
    assert(!parent.parent_id, 'Une sous-tâche ne peut pas avoir elle-même de sous-tâches (un seul niveau).');
  }
  if (input.milestone_id) {
    const m = await db.get<{ project_id: number }>('SELECT project_id FROM project_milestones WHERE id = ?', [input.milestone_id]);
    assert(m && m.project_id === projectId, 'Jalon introuvable dans ce projet.');
  }
  const pos = (await db.get<{ p: number }>('SELECT COALESCE(MAX(position), 0) AS p FROM activities WHERE project_id = ?', [projectId]))?.p ?? 0;
  const r = await db.run(
    `INSERT INTO activities (type, title, notes, company_id, project_id, due_at, priority, status, position, estimate_minutes, milestone_id, parent_id, category)
     VALUES ('tache', ?, ?, ?, ?, ?, ?, 'a_faire', ?, ?, ?, ?, 'production')`,
    [input.title.trim(), input.notes?.trim() || null, p.company_id, projectId, input.due_date ? `${input.due_date}T09:00:00` : null, input.priority ?? 'normale', pos + 1,
      input.estimate_minutes ?? null, input.milestone_id ?? null, input.parent_id ?? null],
  );
  return r.lastInsertId;
}

export async function updateTask(db: Db, taskId: number, input: Partial<Omit<TaskInput, 'parent_id'>>): Promise<void> {
  const sets: string[] = [];
  const params: SqlValue[] = [];
  if ('title' in input) { assert(input.title?.trim(), "L'intitulé de la tâche est obligatoire."); sets.push('title = ?'); params.push(input.title!.trim()); }
  if ('priority' in input) { sets.push('priority = ?'); params.push(input.priority ?? 'normale'); }
  if ('due_date' in input) { sets.push('due_at = ?'); params.push(input.due_date ? `${input.due_date}T09:00:00` : null); }
  if ('estimate_minutes' in input) { sets.push('estimate_minutes = ?'); params.push(input.estimate_minutes ?? null); }
  if ('milestone_id' in input) { sets.push('milestone_id = ?'); params.push(input.milestone_id ?? null); }
  if ('notes' in input) { sets.push('notes = ?'); params.push(input.notes?.trim() || null); }
  if (!sets.length) return;
  await db.run(`UPDATE activities SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [...params, taskId]);
}

/** Statut d'une tâche (moteur existant : date de fin, journal). */
export async function setTaskStatus(db: Db, taskId: number, status: ActivityStatus): Promise<void> {
  await setActivityStatus(db, taskId, status);
}

/** Supprime une tâche et ses sous-tâches ; le temps saisi reste acquis au projet. */
export async function deleteTask(db: Db, taskId: number): Promise<void> {
  await db.tx(async (t) => {
    await t.run('UPDATE time_entries SET activity_id = NULL WHERE activity_id IN (SELECT id FROM activities WHERE id = ? OR parent_id = ?)', [taskId, taskId]);
    await t.run('DELETE FROM activities WHERE parent_id = ?', [taskId]);
    await deleteActivity(t, taskId);
  });
}

export async function addMilestone(db: Db, projectId: number, input: { name: string; due_date?: string | null }): Promise<number> {
  assert(input.name?.trim(), 'Le nom du jalon est obligatoire.');
  await projectOf(db, projectId);
  const pos = (await db.get<{ p: number }>('SELECT COALESCE(MAX(position), 0) AS p FROM project_milestones WHERE project_id = ?', [projectId]))?.p ?? 0;
  return (await db.run('INSERT INTO project_milestones (project_id, name, position, due_date) VALUES (?, ?, ?, ?)', [projectId, input.name.trim(), pos + 1, input.due_date || null])).lastInsertId;
}

/** Marque un jalon atteint (ou le rouvre). Rien n'est facturé ni envoyé. */
export async function setMilestoneDone(db: Db, id: number, done: boolean, at = today()): Promise<void> {
  const m = await db.get<Milestone>('SELECT * FROM project_milestones WHERE id = ?', [id]);
  assert(m, 'Jalon introuvable.');
  const p = await projectOf(db, m.project_id);
  await db.run('UPDATE project_milestones SET done_at = ? WHERE id = ?', [done ? at : null, id]);
  await logEvent(db, { entity: 'projet', id: m.project_id, action: done ? 'jalon_atteint' : 'jalon_rouvert', summary: `Jalon « ${m.name} » ${done ? 'atteint' : 'rouvert'} (${p.name})`, companyId: p.company_id });
}

export async function updateMilestone(db: Db, id: number, input: { name?: string; due_date?: string | null }): Promise<void> {
  if ('name' in input) assert(input.name?.trim(), 'Le nom du jalon est obligatoire.');
  const m = await db.get<Milestone>('SELECT * FROM project_milestones WHERE id = ?', [id]);
  assert(m, 'Jalon introuvable.');
  await db.run('UPDATE project_milestones SET name = ?, due_date = ? WHERE id = ?', [input.name?.trim() ?? m.name, 'due_date' in input ? input.due_date || null : m.due_date, id]);
}

export async function deleteMilestone(db: Db, id: number): Promise<void> {
  await db.tx(async (t) => {
    await t.run('UPDATE activities SET milestone_id = NULL WHERE milestone_id = ?', [id]);
    await t.run('DELETE FROM project_milestones WHERE id = ?', [id]);
  });
}

export async function addDeliverable(db: Db, projectId: number, input: { name: string; note?: string | null }): Promise<number> {
  assert(input.name?.trim(), 'Le nom du livrable est obligatoire.');
  await projectOf(db, projectId);
  const pos = (await db.get<{ p: number }>('SELECT COALESCE(MAX(position), 0) AS p FROM project_deliverables WHERE project_id = ?', [projectId]))?.p ?? 0;
  return (await db.run('INSERT INTO project_deliverables (project_id, name, note, position) VALUES (?, ?, ?, ?)', [projectId, input.name.trim(), input.note?.trim() || null, pos + 1])).lastInsertId;
}

export async function setDeliverableStatus(db: Db, id: number, status: Deliverable['status'], at = today()): Promise<void> {
  assert(DELIVERABLE_STATUSES.some((s) => s.key === status), 'Statut de livrable invalide.');
  await db.run('UPDATE project_deliverables SET status = ?, delivered_at = ? WHERE id = ?', [status, status === 'livre' ? at : null, id]);
}

export async function deleteDeliverable(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM project_deliverables WHERE id = ?', [id]);
}

/** Statut du projet (moteur existant : date de clôture et journal). */
export async function setProjectStatus(db: Db, id: number, statusId: number): Promise<void> {
  await updateProject(db, id, { status_id: statusId });
}

export async function saveProjectNotes(db: Db, id: number, notes: string): Promise<void> {
  await updateProject(db, id, { notes: notes.trim() || null });
}

// ---------------------------------------------------------------- Réglages et rentabilité

const SETTINGS_KEY = 'v2_projets';

export interface ProjectSettings {
  /** Coût horaire de référence (centimes) ; null = non renseigné, le coût du temps est alors inconnu. */
  hourly_cost_cents: number | null;
}

export async function getProjectSettings(db: Db): Promise<ProjectSettings> {
  const row = await db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [SETTINGS_KEY]);
  try {
    const v = row ? JSON.parse(row.value) : {};
    return { hourly_cost_cents: typeof v.hourly_cost_cents === 'number' && v.hourly_cost_cents > 0 ? v.hourly_cost_cents : null };
  } catch {
    return { hourly_cost_cents: null };
  }
}

export async function setHourlyCost(db: Db, cents: number | null): Promise<void> {
  assert(cents == null || (Number.isFinite(cents) && cents > 0), 'Le coût horaire doit être supérieur à zéro (ou vide).');
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [SETTINGS_KEY, JSON.stringify({ hourly_cost_cents: cents == null ? null : Math.round(cents) })],
  );
}

export interface ProjectFinance {
  /** Montant HT du projet (saisi) ou des devis acceptés liés ; null si inconnu. */
  budget_ht_cents: number | null;
  budget_source: 'projet' | 'devis' | null;
  /** Facturé HT : factures émises du projet, avoirs déduits (0 si rien n'est encore facturé). */
  invoiced_ht_cents: number;
  invoices: { id: number; number: string | null; kind: string; status: string; total_ht_cents: number }[];
  expenses_cents: number;
  expenses_count: number;
}

/** Lecture seule de la facturation et des dépenses du projet. */
export async function projectFinance(db: Db, id: number): Promise<ProjectFinance> {
  const row = await db.get<{ contract: number; budget: number | null; invoiced: number; quoted: number | null }>(
    `SELECT p.contract_amount_cents AS contract, ${BUDGET_HT('p')} AS budget, ${INVOICED_HT('p')} AS invoiced,
            (SELECT q.total_ht_cents FROM quotes q WHERE q.id = p.quote_id AND q.status = 'accepte') AS quoted
       FROM projects p WHERE p.id = ?`,
    [id],
  );
  const invoices = await db.all<ProjectFinance['invoices'][number]>(
    `SELECT id, number, kind, status, total_ht_cents FROM invoices
      WHERE project_id = ? OR (kind = 'avoir' AND credited_invoice_id IN (SELECT id FROM invoices WHERE project_id = ?)) ORDER BY id`,
    [id, id],
  );
  const exp = await db.get<{ n: number; s: number | null }>('SELECT COUNT(*) AS n, SUM(amount_cents) AS s FROM expenses WHERE project_id = ?', [id]);
  const budget = row?.budget ?? null;
  return {
    budget_ht_cents: budget != null && budget > 0 ? budget : null,
    // Montant repris tel quel d'un devis accepté = provenance « devis » (réel), sinon saisi sur le projet.
    budget_source: row && row.contract > 0 ? (row.quoted === row.contract ? 'devis' : 'projet') : budget != null && budget > 0 ? 'devis' : null,
    invoiced_ht_cents: row?.invoiced ?? 0,
    invoices,
    expenses_cents: exp?.s ?? 0,
    expenses_count: exp?.n ?? 0,
  };
}

export function timeIncompleteReason(t: TimeTotals): string | null {
  if (t.real_minutes == null || t.real_minutes === 0) return 'aucun temps saisi';
  if (t.timer_running) return 'un minuteur est en cours';
  if (t.done_tasks_without_time > 0) return `${t.done_tasks_without_time} tâche${t.done_tasks_without_time > 1 ? 's' : ''} terminée${t.done_tasks_without_time > 1 ? 's' : ''} sans temps saisi`;
  return null;
}

export interface ProfitabilityInput {
  budget_ht_cents: number | null;
  invoiced_ht_cents: number;
  expenses_cents: number;
  estimated_minutes: number | null;
  real_minutes: number | null;
  hourly_cost_cents: number | null;
  closed: boolean;
  /** Motif pour lequel le temps réel est incomplet (null = complet). */
  time_incomplete_reason?: string | null;
}

export interface Profitability {
  /** « Estimation » tant que le projet n'est pas clos, « Réel » ensuite. Toujours indicatif. */
  kind: 'estimation' | 'reel';
  /** (budget HT − dépenses) ÷ heures estimées, en centimes par heure ; null si inconnu. */
  estimated_rate_cents: number | null;
  /** (facturé HT − dépenses) ÷ heures réelles ; null si le temps est inconnu ou incomplet. */
  real_rate_cents: number | null;
  /** Heures réelles × coût horaire ; null si l'un des deux est inconnu. */
  time_cost_cents: number | null;
  /** Facturé HT − dépenses − coût du temps ; null si le coût du temps est inconnu. */
  margin_cents: number | null;
  /** Budget HT − dépenses − heures estimées × coût horaire ; null si un terme est inconnu. */
  estimated_margin_cents: number | null;
  /** Taux affiché en premier : réel si clos, estimé sinon. */
  headline_cents: number | null;
  /** Raisons pour lesquelles une valeur n'est pas calculée. */
  unknowns: string[];
}

/** Rentabilité indicative (AC-PRJ-07, AC-PRJ-03 phase 3.2). Une valeur inconnue reste null, jamais zéro. */
export function computeProfitability(i: ProfitabilityInput): Profitability {
  const unknowns: string[] = [];
  const incomplete = i.time_incomplete_reason ?? (i.real_minutes == null || i.real_minutes === 0 ? 'aucun temps saisi' : null);
  let estimated_rate_cents: number | null = null;
  if (i.budget_ht_cents == null) unknowns.push('montant du projet inconnu');
  if (i.estimated_minutes == null || i.estimated_minutes === 0) unknowns.push('aucune tâche estimée');
  if (i.budget_ht_cents != null && i.estimated_minutes) estimated_rate_cents = Math.round(((i.budget_ht_cents - i.expenses_cents) * 60) / i.estimated_minutes);
  let real_rate_cents: number | null = null;
  if (incomplete) unknowns.push(`temps réel incomplet : ${incomplete}`);
  else real_rate_cents = Math.round(((i.invoiced_ht_cents - i.expenses_cents) * 60) / i.real_minutes!);
  if (i.hourly_cost_cents == null) unknowns.push('coût horaire non renseigné');
  const time_cost_cents = i.hourly_cost_cents != null && i.real_minutes != null && !incomplete ? Math.round((i.real_minutes * i.hourly_cost_cents) / 60) : null;
  const margin_cents = time_cost_cents != null ? i.invoiced_ht_cents - i.expenses_cents - time_cost_cents : null;
  const estimated_margin_cents = i.hourly_cost_cents != null && i.budget_ht_cents != null && i.estimated_minutes
    ? i.budget_ht_cents - i.expenses_cents - Math.round((i.estimated_minutes * i.hourly_cost_cents) / 60)
    : null;
  const kind = i.closed ? 'reel' : 'estimation';
  return { kind, estimated_rate_cents, real_rate_cents, time_cost_cents, margin_cents, estimated_margin_cents, headline_cents: kind === 'reel' ? real_rate_cents : estimated_rate_cents, unknowns };
}

/** Choix du client d'un projet : clients d'abord, puis les autres entreprises (fiches fusionnées exclues). */
export async function listCompanyChoices(db: Db): Promise<{ id: number; name: string; kind: string }[]> {
  return db.all(`SELECT id, name, kind FROM companies WHERE merged_into_id IS NULL ORDER BY CASE kind WHEN 'client' THEN 0 ELSE 1 END, name COLLATE NOCASE`);
}
