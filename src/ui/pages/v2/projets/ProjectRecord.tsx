/**
 * Fiche projet (V2), page complète : jalons, tâches et sous-tâches, livrables,
 * temps (saisie manuelle, minuteur optionnel), budget et rentabilité
 * indicative. Maquette : projet(). La facturation n'est que lue.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlarmClockPlus, Circle, CircleCheck, CircleDot, Clock, Info, MoreHorizontal, Pencil, Play, Plus, Square, Trash2, X } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, IconButton, Menu, MenuItem, PageHeader, Pill, QueryView, Tabs } from '../../../ds/components';
import {
  DELIVERABLE_STATUSES, addDeliverable, addMilestone, addTask, deleteDeliverable, deleteMilestone, deleteTask, getProjectRecord, getProjectSettings,
  saveProjectNotes, setDeliverableStatus, setHourlyCost, setMilestoneDone, setProjectStatus, setTaskStatus, updateTask,
  type Deliverable, type ProjectRecord, type Task,
} from '@/domain/v2/projects';
import { archiveProject, listProjectStatuses, updateProject } from '@/domain/projects';
import {
  TIME_CATEGORIES, addTimeEntry, cancelTimer, deleteTimeEntry, formatMinutes, getRunningTimer, listTimeEntries, parseDuration, startTimer, stopTimer,
  type RunningTimer, type TimeCategory,
} from '@/domain/v2/time';
import type { Priority } from '@/domain/activities';
import { formatDate, formatEuro, today } from '@/lib/format';
import { LegacyLink, Prov, Unknown, elapsedNow, isLate, money, rate, shortDate, useElapsed } from './common';
import './projets.css';

type Tab = 'taches' | 'jalons' | 'temps' | 'notes';
const INV: ['projets', 'clients'] = ['projets', 'clients'];

export function ProjectRecordPage() {
  const id = Number(useParams().id);
  const q = useQ('projets', ['fiche', id], (c) => getProjectRecord(c.db, id));
  return (
    <QueryView q={q} empty={(d) => (d ? null : <EmptyState title="Projet introuvable">Il a peut-être été supprimé. <Link to="/projets">Retour aux projets</Link></EmptyState>)}>
      {(r) => <Record r={r!} />}
    </QueryView>
  );
}

function Record({ r }: { r: ProjectRecord }) {
  const { ctx, run } = useApp();
  const p = r.project;
  const [tab, setTab] = useState<Tab>('taches');
  const [timeDlg, setTimeDlg] = useState(false);
  const [taskDlg, setTaskDlg] = useState<{ task?: Task; parent?: Task } | null>(null);
  const [edit, setEdit] = useState(false);
  const statuses = useQ('projets', ['statuts'], (c) => listProjectStatuses(c.db));
  const timer = useQ('projets', ['minuteur'], (c) => getRunningTimer(c.db));
  const t = today();
  const doneTop = r.tasks.filter((k) => k.status === 'fait').length;
  const ms = r.milestones;
  const firstOpen = ms.find((m) => !m.done_at);
  const launch = ms.find((m) => /mise en ligne/i.test(m.name));
  const pf = r.profitability;
  const pct = r.time.estimated_minutes && r.time.real_minutes != null ? Math.round((r.time.real_minutes / r.time.estimated_minutes) * 100) : null;
  const myTimer = timer.data && timer.data.project_id === p.id ? timer.data : null;
  const otherTimer = timer.data && timer.data.project_id !== p.id ? timer.data : null;

  return (
    <div className="pj">
      <PageHeader
        title={p.name}
        sub={
          <span className="v-row v-wrap">
            <Pill tone={p.status_closed ? 'ok' : 'acc'}>{p.status_name ?? 'Sans statut'}</Pill>
            {p.archived_at && <Pill tone="warn">Archivé</Pill>}
            <span className="v-faint">·</span><Link className="v-acc" to={`/clients/${p.company_id}`}>{p.company_name}</Link>
            {p.quote_number && <><span className="v-faint">·</span><Link to={`/facturation/devis/${p.quote_id}`}>devis {p.quote_number}</Link>{p.quote_accepted_at && <> accepté le {formatDate(p.quote_accepted_at.slice(0, 10))}</>}</>}
            {p.service_type && <><span className="v-faint">·</span>{p.service_type}</>}
          </span>
        }
        actions={<>
          <select className="v-select pj-status" aria-label="Statut du projet" value={p.status_id ?? ''}
            onChange={(e) => run(() => setProjectStatus(ctx.db, p.id, Number(e.target.value)), 'Statut mis à jour', { invalidate: INV })}>
            {!p.status_id && <option value="">Sans statut</option>}
            {statuses.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {myTimer ? (
            <Button icon={<Square size={14} aria-hidden="true" />} onClick={() => setTimeDlg(true)}>Arrêter le minuteur</Button>
          ) : (
            <Button icon={<Play size={14} aria-hidden="true" />} disabled={!!otherTimer} title={otherTimer ? `Un minuteur tourne déjà sur « ${otherTimer.project_name ?? 'hors projet'} »` : 'Minuteur optionnel : la saisie manuelle reste possible'}
              onClick={() => run(() => startTimer(ctx.db, { project_id: p.id }), 'Minuteur démarré', { invalidate: ['projets'] })}>Minuteur</Button>
          )}
          <Button variant="primary" icon={<AlarmClockPlus size={16} aria-hidden="true" />} onClick={() => setTimeDlg(true)}>Saisir du temps</Button>
          <Menu label="Autres actions" width={240} trigger={(tp) => <IconButton label="Autres actions" {...tp}><MoreHorizontal size={16} aria-hidden="true" /></IconButton>}>
            {(close) => <>
              <MenuItem onSelect={() => { close(); setEdit(true); }}><Pencil size={14} aria-hidden="true" />Modifier le projet</MenuItem>
              <MenuItem onSelect={async () => { close(); await run(() => archiveProject(ctx.db, p.id, !p.archived_at), p.archived_at ? 'Projet restauré' : 'Projet archivé', { invalidate: INV }); }}>{p.archived_at ? 'Restaurer le projet' : 'Archiver le projet'}</MenuItem>
            </>}
          </Menu>
        </>}
      />

      {ms.length > 0 && (
        <ol className="v-ms pj-ms" aria-label="Jalons" style={{ gridTemplateColumns: `repeat(${ms.length}, minmax(0, 1fr))` }}>
          {ms.map((m) => {
            const st = m.done_at ? 'done' : m === firstOpen ? (isLate(m.due_date, t) ? 'late' : 'cur') : isLate(m.due_date, t) ? 'late' : '';
            return (
              <li key={m.id} className={`v-ms-i ${st}`}>
                <span className="v-ms-d" aria-hidden="true" />
                <b>{m.name}</b>
                <span className="v-cap">{m.done_at ? `atteint le ${shortDate(m.done_at)}` : st === 'late' ? `en retard · ${shortDate(m.due_date)}` : shortDate(m.due_date) || 'non daté'}</span>
              </li>
            );
          })}
        </ol>
      )}

      <div className="v-facts">
        <div className="v-fact"><div className="v-l">{launch ? launch.name : 'Échéance'}</div><div className="v-v">{formatDate(launch?.due_date ?? p.due_date) || <Unknown why="aucune échéance">non planifiée</Unknown>}</div><div className="v-h">{launch?.done_at ? `atteint le ${formatDate(launch.done_at)}` : `${doneTop} / ${r.tasks.length} tâches terminées`}</div></div>
        <div className="v-fact"><div className="v-l">Temps réel / estimé</div>
          <div className="v-v v-num">{r.time.real_minutes == null ? <Unknown why="aucun temps saisi" /> : formatMinutes(r.time.real_minutes)} <span className="v-faint">/ {r.time.estimated_minutes == null ? 'non estimé' : formatMinutes(r.time.estimated_minutes)}</span></div>
          <div className="v-h">{pct != null ? `${pct} % de l’estimation · ` : ''}<Prov k="s" /></div></div>
        <div className="v-fact"><div className="v-l">Budget</div><div className="v-v v-num">{money(r.finance.budget_ht_cents, 'montant du projet non renseigné')}{r.finance.budget_ht_cents != null && ' HT'}</div>
          <div className="v-h">facturé {formatEuro(r.finance.invoiced_ht_cents)} HT{r.finance.budget_ht_cents != null && ` · reste ${formatEuro(r.finance.budget_ht_cents - r.finance.invoiced_ht_cents)}`}</div></div>
        <div className="v-fact"><div className="v-l">Rentabilité indicative</div>
          <div className="v-v v-num" data-testid="pj-rentabilite">{pf.headline_cents == null ? <Unknown why={pf.unknowns.join(' ; ')}>non calculée</Unknown> : `≈ ${rate(pf.headline_cents)}`}</div>
          <div className="v-h">{pf.kind === 'estimation' ? <><Prov k="e" /> réelle à la clôture</> : <><Prov k="r" /> projet clos</>}</div></div>
      </div>

      <Tabs<Tab> label="Sections de la fiche projet" value={tab} onChange={setTab} tabs={[
        { key: 'taches', label: 'Tâches', count: r.tasks.length },
        { key: 'jalons', label: 'Jalons et livrables', count: ms.length + r.deliverables.length },
        { key: 'temps', label: 'Temps', count: r.time.entries },
        { key: 'notes', label: 'Notes et documents' },
      ]} />

      <div className="v-grid-2b pj-body">
        <section aria-label="Contenu de la section">
          {tab === 'taches' && <TasksTab r={r} onAdd={(parent) => setTaskDlg({ parent })} onEdit={(task) => setTaskDlg({ task })} />}
          {tab === 'jalons' && <MilestonesTab r={r} />}
          {tab === 'temps' && <TimeTab r={r} onAdd={() => setTimeDlg(true)} />}
          {tab === 'notes' && <NotesTab r={r} />}
        </section>
        <aside className="v-stack-l" aria-label="Temps et budget">
          <TimerBox projectId={p.id} timer={timer.data ?? null} onStop={() => setTimeDlg(true)} />
          <BudgetBox r={r} />
          <AfterLaunch r={r} />
        </aside>
      </div>

      {timeDlg && <TimeDialog r={r} timer={myTimer} onClose={() => setTimeDlg(false)} />}
      {taskDlg && <TaskDialog r={r} task={taskDlg.task} parent={taskDlg.parent} onClose={() => setTaskDlg(null)} />}
      {edit && <EditProjectDialog r={r} onClose={() => setEdit(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- Tâches

const PRIO_LABEL: Record<Priority, string> = { basse: 'Basse', normale: 'Normale', haute: 'Haute', urgente: 'Urgente' };

function TaskIcon({ task }: { task: Task }) {
  const late = task.status !== 'fait' && isLate(task.due_at, today());
  if (task.status === 'fait') return <CircleCheck size={16} className="v-pos" aria-hidden="true" />;
  if (late) return <Clock size={16} className="v-err-t" aria-hidden="true" />;
  if (task.status === 'en_cours') return <CircleDot size={16} className="v-acc" aria-hidden="true" />;
  return <Circle size={16} className="v-faint" aria-hidden="true" />;
}

function TasksTab({ r, onAdd, onEdit }: { r: ProjectRecord; onAdd: (parent?: Task) => void; onEdit: (t: Task) => void }) {
  const { ctx, run, confirm } = useApp();
  const msName = (id: number | null) => r.milestones.find((m) => m.id === id)?.name;
  const toggle = (k: Task) => run(() => setTaskStatus(ctx.db, k.id, k.status === 'fait' ? 'a_faire' : 'fait'), k.status === 'fait' ? 'Tâche rouverte' : 'Tâche terminée', { invalidate: INV });
  const remove = async (k: Task) => {
    if (await confirm({ title: `Supprimer « ${k.title} » ?`, message: k.subtasks.length ? `Ses ${k.subtasks.length} sous-tâches sont aussi supprimées. Le temps déjà saisi reste compté dans le projet.` : 'Le temps déjà saisi reste compté dans le projet.', confirmLabel: 'Supprimer', danger: true }))
      await run(() => deleteTask(ctx.db, k.id), 'Tâche supprimée', { invalidate: INV });
  };
  const row = (k: Task, sub: boolean) => {
    const late = k.status !== 'fait' && isLate(k.due_at, today());
    return (
      <tr key={k.id} className={`${k.status === 'fait' ? 'done-r' : ''} ${sub ? 'sub-r' : ''}`}>
        <td className="tk-i">
          <IconButton label={k.status === 'fait' ? `Rouvrir « ${k.title} »` : `Marquer « ${k.title} » comme terminée`} aria-pressed={k.status === 'fait'} onClick={() => toggle(k)}><TaskIcon task={k} /></IconButton>
        </td>
        <td className={sub ? 'pj-sub-c' : 'main-c'}>
          {k.title}
          {!sub && (msName(k.milestone_id) || late) && <span className={`v-sub ${late ? 'v-err-t' : ''}`}>{[msName(k.milestone_id) && `Jalon « ${msName(k.milestone_id)} »`, late && 'en retard'].filter(Boolean).join(' · ')}</span>}
        </td>
        <td>{sub ? null : k.priority === 'haute' || k.priority === 'urgente' ? <Pill tone="warn">{PRIO_LABEL[k.priority]}</Pill> : <span className="v-faint">{PRIO_LABEL[k.priority]}</span>}</td>
        <td className={late ? 'v-err-t' : ''}>{k.due_at ? shortDate(k.due_at) : <span className="v-faint">—</span>}</td>
        <td className="v-num">{k.estimate_minutes == null ? <span className="v-faint">—</span> : formatMinutes(k.estimate_minutes)}</td>
        <td className="v-num">{k.real_minutes == null ? <span className="v-faint">—</span> : formatMinutes(k.real_minutes)}</td>
        <td className="pj-act">
          <Menu label={`Actions pour « ${k.title} »`} width={250} trigger={(tp) => <IconButton label={`Actions pour « ${k.title} »`} {...tp}><MoreHorizontal size={16} aria-hidden="true" /></IconButton>}>
            {(close) => <>
              <MenuItem onSelect={() => { close(); onEdit(k); }}><Pencil size={14} aria-hidden="true" />Modifier</MenuItem>
              {!sub && <MenuItem onSelect={() => { close(); onAdd(k); }}><Plus size={14} aria-hidden="true" />Ajouter une sous-tâche</MenuItem>}
              <MenuItem onSelect={() => { close(); void remove(k); }}><Trash2 size={14} aria-hidden="true" />Supprimer</MenuItem>
            </>}
          </Menu>
        </td>
      </tr>
    );
  };
  return (
    <>
      {r.tasks.length === 0 ? (
        <EmptyState title="Aucune tâche">Ajoutez les étapes du projet, ou créez le projet depuis un modèle pour partir d’une liste prête.</EmptyState>
      ) : (
        <table className="v-tbl v-tasks" aria-label="Tâches du projet">
          <thead><tr><th scope="col"><span className="v-sr">État</span></th><th scope="col">Tâche</th><th scope="col">Priorité</th><th scope="col">Échéance</th><th scope="col" className="num">Estimé</th><th scope="col" className="num">Réel</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
          <tbody>
            {r.tasks.flatMap((k) => [row(k, false), ...k.subtasks.map((s) => row(s, true))])}
            <tr className="tot">
              <td /><td className="main-c">{r.tasks.length} tâche{r.tasks.length > 1 ? 's' : ''} · {r.tasks.filter((k) => k.status === 'fait').length} terminée{r.tasks.filter((k) => k.status === 'fait').length > 1 ? 's' : ''}</td><td /><td />
              <td className="v-num v-strong">{r.time.estimated_minutes == null ? 'non estimé' : formatMinutes(r.time.estimated_minutes)}</td>
              <td className="v-num v-strong">{r.time.real_minutes == null ? 'inconnu' : formatMinutes(r.time.real_minutes)}</td><td />
            </tr>
          </tbody>
        </table>
      )}
      {r.time.tasks_without_estimate > 0 && r.tasks.length > 0 && <p className="v-cap v-faint">{r.time.tasks_without_estimate} tâche{r.time.tasks_without_estimate > 1 ? 's' : ''} sans estimation : le temps estimé total est partiel.</p>}
      <Button variant="ghost" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => onAdd()} className="pj-mt">Ajouter une tâche</Button>
    </>
  );
}

function TaskDialog({ r, task, parent, onClose }: { r: ProjectRecord; task?: Task; parent?: Task; onClose: () => void }) {
  const { ctx, run } = useApp();
  const [title, setTitle] = useState(task?.title ?? '');
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'normale');
  const [due, setDue] = useState(task?.due_at?.slice(0, 10) ?? parent?.due_at?.slice(0, 10) ?? '');
  const [est, setEst] = useState(task?.estimate_minutes != null ? formatMinutes(task.estimate_minutes) : '');
  const [ms, setMs] = useState<number | ''>(task?.milestone_id ?? '');
  const estMin = est.trim() ? parseDuration(est) : null;
  const valid = title.trim() !== '' && (!est.trim() || estMin != null);
  const isSub = !!parent || !!task?.parent_id;
  const save = async () => {
    const input = { title, priority, due_date: due || null, estimate_minutes: estMin, milestone_id: ms || null };
    const ok = await run(async () => {
      if (task) await updateTask(ctx.db, task.id, input);
      else await addTask(ctx.db, r.project.id, { ...input, parent_id: parent?.id ?? null });
      return true;
    }, task ? 'Tâche modifiée' : parent ? 'Sous-tâche ajoutée' : 'Tâche ajoutée', { invalidate: INV });
    if (ok) onClose();
  };
  return (
    <Dialog title={task ? 'Modifier la tâche' : parent ? `Nouvelle sous-tâche de « ${parent.title} »` : 'Nouvelle tâche'} onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="tk-title">Intitulé</label><input id="tk-title" className="v-input" value={title} onChange={(e) => setTitle(e.target.value)} data-autofocus /></div>
        <div className="v-row v-gap3">
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="tk-prio">Priorité</label>
            <select id="tk-prio" className="v-select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {(Object.keys(PRIO_LABEL) as Priority[]).map((k) => <option key={k} value={k}>{PRIO_LABEL[k]}</option>)}
            </select>
          </div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="tk-due">Échéance</label><input id="tk-due" type="date" className="v-input" value={due} onChange={(e) => setDue(e.target.value)} /></div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="tk-est">Temps estimé</label>
            <input id="tk-est" className="v-input" value={est} onChange={(e) => setEst(e.target.value)} placeholder="ex. 1 h 30" aria-invalid={!!est.trim() && estMin == null} aria-describedby="tk-est-h" />
            <span id="tk-est-h" className="v-help">{est.trim() && estMin == null ? 'Durée illisible (ex. 1 h 30, 90 min, 1,5)' : 'Facultatif'}</span>
          </div>
        </div>
        {!isSub && r.milestones.length > 0 && (
          <div className="v-field"><label htmlFor="tk-ms">Jalon</label>
            <select id="tk-ms" className="v-select" value={ms} onChange={(e) => setMs(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Aucun</option>
              {r.milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Jalons et livrables

function MilestonesTab({ r }: { r: ProjectRecord }) {
  const { ctx, run, confirm } = useApp();
  const [name, setName] = useState('');
  const [due, setDue] = useState('');
  const [dl, setDl] = useState('');
  const launchDone = r.milestones.find((m) => /mise en ligne/i.test(m.name) && m.done_at);
  return (
    <>
      <div className="v-sec-h"><h2>Jalons</h2><span className="v-meta">{r.milestones.filter((m) => m.done_at).length} / {r.milestones.length} atteints</span></div>
      {launchDone && (
        <div className="v-banner info" role="status"><Info className="v-i" size={16} aria-hidden="true" />
          <span>Jalon « {launchDone.name} » atteint : la facture de solde se prépare dans Facturation (brouillon, rien n’est émis ni envoyé automatiquement).</span>
          <span className="v-act"><Link className="v-btn v-btn-secondary v-btn-sm" to={r.project.quote_id ? `/facturation/devis/${r.project.quote_id}` : '/facturation/factures'}>Ouvrir la facturation</Link></span>
        </div>
      )}
      {r.milestones.length === 0 ? <p className="v-muted v-sm">Aucun jalon. Les jalons marquent les étapes visibles par le client (maquette validée, mise en ligne…).</p> : (
        <ul className="pj-checks" aria-label="Jalons du projet">
          {r.milestones.map((m) => (
            <li key={m.id} className="v-row">
              <input type="checkbox" id={`ms-${m.id}`} checked={!!m.done_at}
                onChange={(e) => run(() => setMilestoneDone(ctx.db, m.id, e.target.checked), e.target.checked ? `Jalon « ${m.name} » atteint` : `Jalon « ${m.name} » rouvert`, { invalidate: INV })} />
              <label htmlFor={`ms-${m.id}`} className="v-sp">{m.name}</label>
              <span className={`v-sm ${!m.done_at && isLate(m.due_date, today()) ? 'v-err-t' : 'v-faint'}`}>{m.done_at ? `atteint le ${formatDate(m.done_at)}` : m.due_date ? `prévu le ${formatDate(m.due_date)}` : 'non daté'}</span>
              <span className="v-faint v-sm">{r.tasks.filter((k) => k.milestone_id === m.id).length} tâche(s)</span>
              <IconButton label={`Supprimer le jalon « ${m.name} »`} onClick={async () => {
                if (await confirm({ title: `Supprimer le jalon « ${m.name} » ?`, message: 'Les tâches rattachées sont conservées, sans jalon.', confirmLabel: 'Supprimer', danger: true }))
                  await run(() => deleteMilestone(ctx.db, m.id), 'Jalon supprimé', { invalidate: INV });
              }}><X size={14} aria-hidden="true" /></IconButton>
            </li>
          ))}
        </ul>
      )}
      <form className="v-row pj-add" onSubmit={async (e) => { e.preventDefault(); if (await run(() => addMilestone(ctx.db, r.project.id, { name, due_date: due || null }), 'Jalon ajouté', { invalidate: INV })) { setName(''); setDue(''); } }}>
        <input className="v-input" aria-label="Nom du nouveau jalon" placeholder="Nouveau jalon" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="v-input" type="date" aria-label="Date prévue du nouveau jalon" value={due} onChange={(e) => setDue(e.target.value)} />
        <Button type="submit" size="sm" disabled={!name.trim()}>Ajouter le jalon</Button>
      </form>

      <div className="v-sec-h pj-mt-l"><h2>Livrables</h2><span className="v-meta">{r.deliverables.filter((d) => d.status === 'livre').length} / {r.deliverables.length} livrés</span></div>
      {r.deliverables.length === 0 ? <p className="v-muted v-sm">Aucun livrable.</p> : (
        <ul className="pj-checks" aria-label="Livrables du projet">
          {r.deliverables.map((d) => (
            <li key={d.id} className="v-row">
              {d.status === 'livre' ? <CircleCheck size={16} className="v-pos" aria-hidden="true" /> : d.status === 'en_cours' ? <CircleDot size={16} className="v-acc" aria-hidden="true" /> : <Circle size={16} className="v-faint" aria-hidden="true" />}
              <span className="v-sp">{d.name}{d.delivered_at && <span className="v-faint v-sm"> · livré le {formatDate(d.delivered_at)}</span>}</span>
              <select className="v-select pj-dl-st" aria-label={`Statut du livrable « ${d.name} »`} value={d.status}
                onChange={(e) => run(() => setDeliverableStatus(ctx.db, d.id, e.target.value as Deliverable['status']), 'Livrable mis à jour', { invalidate: INV })}>
                {DELIVERABLE_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <IconButton label={`Supprimer le livrable « ${d.name} »`} onClick={() => run(() => deleteDeliverable(ctx.db, d.id), 'Livrable supprimé', { invalidate: INV })}><X size={14} aria-hidden="true" /></IconButton>
            </li>
          ))}
        </ul>
      )}
      <form className="v-row pj-add" onSubmit={async (e) => { e.preventDefault(); if (await run(() => addDeliverable(ctx.db, r.project.id, { name: dl }), 'Livrable ajouté', { invalidate: INV })) setDl(''); }}>
        <input className="v-input" aria-label="Nom du nouveau livrable" placeholder="Nouveau livrable" value={dl} onChange={(e) => setDl(e.target.value)} />
        <Button type="submit" size="sm" disabled={!dl.trim()}>Ajouter le livrable</Button>
      </form>
      <p className="v-cap v-faint">Les accès et identifiants ne sont jamais notés ici en clair.</p>
    </>
  );
}

// ---------------------------------------------------------------- Temps

function TimerBox({ projectId, timer, onStop }: { projectId: number; timer: RunningTimer | null; onStop: () => void }) {
  const { ctx, run, confirm } = useApp();
  const mine = timer && timer.project_id === projectId ? timer : null;
  const el = useElapsed(mine?.started_at);
  return (
    <section aria-labelledby="pj-timer-h">
      <div className="v-sec-h"><h2 id="pj-timer-h">Minuteur</h2><span className="v-meta">optionnel, ne démarre jamais seul</span></div>
      <div className="v-timer-box">
        <span className="v-num" aria-label={mine ? `Temps écoulé ${el}` : 'Minuteur arrêté'}>{el}</span>
        <span className="v-faint v-sm">{mine ? (mine.task_title ? `en cours · ${mine.task_title}` : 'en cours') : timer ? `en cours sur « ${timer.project_name ?? 'hors projet'} »` : 'arrêté'}</span>
        <span className="v-sp" />
        {mine ? <>
          <Button size="sm" icon={<Square size={14} aria-hidden="true" />} onClick={onStop}>Arrêter</Button>
          <IconButton label="Abandonner le minuteur sans rien enregistrer" onClick={async () => {
            if (await confirm({ title: 'Abandonner le minuteur ?', message: 'Le temps écoulé ne sera pas enregistré.', confirmLabel: 'Abandonner', danger: true }))
              await run(() => cancelTimer(ctx.db, mine.id), 'Minuteur abandonné', { invalidate: ['projets'] });
          }}><X size={14} aria-hidden="true" /></IconButton>
        </> : (
          <Button size="sm" icon={<Play size={14} aria-hidden="true" />} disabled={!!timer} onClick={() => run(() => startTimer(ctx.db, { project_id: projectId }), 'Minuteur démarré', { invalidate: ['projets'] })}>Démarrer</Button>
        )}
      </div>
      <p className="v-cap v-faint pj-mt">L’heure de début est enregistrée : le minuteur continue si vous changez d’écran ou fermez l’application, et la durée reste modifiable à l’arrêt.</p>
    </section>
  );
}

function taskOptions(r: ProjectRecord) {
  return r.tasks.flatMap((k) => [{ id: k.id, label: k.title }, ...k.subtasks.map((s) => ({ id: s.id, label: `${k.title} · ${s.title}` }))]);
}

function TimeDialog({ r, timer, onClose }: { r: ProjectRecord; timer: RunningTimer | null; onClose: () => void }) {
  const { ctx, run } = useApp();
  const initial = timer ? elapsedNow(timer.started_at) : null;
  const [date, setDate] = useState(today());
  const [dur, setDur] = useState(initial != null && initial > 0 ? formatMinutes(initial) : '');
  const [task, setTask] = useState<number | ''>(timer?.activity_id ?? '');
  const [cat, setCat] = useState<TimeCategory>(timer?.category ?? 'production');
  const [note, setNote] = useState('');
  const minutes = parseDuration(dur);
  const valid = minutes != null && minutes > 0;
  const long = timer && initial != null && initial > 10 * 60;
  const save = async () => {
    const ok = await run(async () => {
      if (timer) await stopTimer(ctx.db, timer.id, { minutes: minutes!, note, activity_id: task || null, category: cat });
      else await addTimeEntry(ctx.db, { project_id: r.project.id, activity_id: task || null, date, minutes: minutes!, category: cat, note });
      return true;
    }, `${formatMinutes(minutes)} enregistrées`, { invalidate: INV });
    if (ok) onClose();
  };
  return (
    <Dialog title={timer ? 'Arrêter le minuteur' : 'Saisir du temps'} onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        {long && <div className="v-banner warn" role="alert"><Info className="v-i" size={16} aria-hidden="true" /><span>Le minuteur tourne depuis plus de 10 heures (application restée ouverte ou redémarrée ?). Vérifiez la durée avant d’enregistrer.</span></div>}
        <div className="v-row v-gap3">
          {!timer && <div className="v-field" style={{ flex: 1 }}><label htmlFor="te-date">Date</label><input id="te-date" type="date" className="v-input" value={date} onChange={(e) => setDate(e.target.value)} /></div>}
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="te-dur">Durée</label>
            <input id="te-dur" className="v-input" value={dur} onChange={(e) => setDur(e.target.value)} placeholder="ex. 1 h 30" data-autofocus aria-invalid={!!dur.trim() && !valid} aria-describedby="te-dur-h" />
            <span id="te-dur-h" className="v-help">{dur.trim() && !valid ? 'Durée illisible (ex. 1 h 30, 90 min, 1,5)' : '1 h 30, 90 min ou 1,5'}</span>
          </div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="te-cat">Catégorie</label>
            <select id="te-cat" className="v-select" value={cat} onChange={(e) => setCat(e.target.value as TimeCategory)}>
              {TIME_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
        </div>
        <div className="v-field"><label htmlFor="te-task">Tâche</label>
          <select id="te-task" className="v-select" value={task} onChange={(e) => setTask(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Projet (sans tâche précise)</option>
            {taskOptions(r).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
        <div className="v-field"><label htmlFor="te-note">Note</label><input id="te-note" className="v-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Facultatif" /></div>
      </div>
    </Dialog>
  );
}

function TimeTab({ r, onAdd }: { r: ProjectRecord; onAdd: () => void }) {
  const { ctx, run } = useApp();
  const q = useQ('projets', ['temps', r.project.id], (c) => listTimeEntries(c.db, r.project.id));
  return (
    <>
      <div className="v-sec-h"><h2>Temps saisi</h2><span className="v-meta">{r.time.real_minutes == null ? 'aucune saisie' : `${formatMinutes(r.time.real_minutes)} au total`}</span>
        <span className="v-act"><Button size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={onAdd}>Saisir du temps</Button></span></div>
      <QueryView q={q} empty={(d) => (d.length ? null : <EmptyState title="Aucun temps saisi">Le temps réel reste inconnu tant que rien n’est saisi : la rentabilité réelle n’est pas calculée.</EmptyState>)}>
        {(rows) => (
          <table className="v-tbl compact" aria-label="Saisies de temps">
            <thead><tr><th scope="col">Date</th><th scope="col">Tâche</th><th scope="col">Catégorie</th><th scope="col">Note</th><th scope="col">Source</th><th scope="col" className="num">Durée</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td>{formatDate(e.date)}</td><td>{e.task_title ?? <span className="v-faint">Projet</span>}</td>
                  <td>{TIME_CATEGORIES.find((c) => c.key === e.category)?.label ?? <span className="v-faint">—</span>}</td>
                  <td>{e.note ?? ''}</td><td>{e.source === 'minuteur' ? 'Minuteur' : 'Saisie'}</td>
                  <td className="v-num">{formatMinutes(e.minutes)}</td>
                  <td><IconButton label={`Supprimer la saisie du ${formatDate(e.date)} (${formatMinutes(e.minutes)})`} onClick={() => run(() => deleteTimeEntry(ctx.db, e.id), 'Saisie supprimée', { invalidate: INV })}><Trash2 size={14} aria-hidden="true" /></IconButton></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </QueryView>
    </>
  );
}

// ---------------------------------------------------------------- Budget, rentabilité, après la mise en ligne

function BudgetBox({ r }: { r: ProjectRecord }) {
  const f = r.finance;
  const pf = r.profitability;
  const [cost, setCost] = useState(false);
  const settings = useQ('projets', ['reglages'], (c) => getProjectSettings(c.db));
  const hc = settings.data?.hourly_cost_cents ?? null;
  const est = r.time.estimated_minutes;
  return (
    <section aria-labelledby="pj-budget-h">
      <div className="v-sec-h"><h2 id="pj-budget-h">Budget et rentabilité</h2><span className="v-meta">indicatif</span></div>
      <dl className="v-kv">
        <dt>Montant HT</dt><dd className="v-num">{money(f.budget_ht_cents, 'montant du projet non renseigné')} {f.budget_source && <Prov k={f.budget_source === 'devis' ? 'r' : 's'} />}</dd>
        <dt>Facturé HT</dt><dd className="v-num">{formatEuro(f.invoiced_ht_cents)} <Prov k="r" /> {f.invoices.length > 0 && <span className="v-faint">{f.invoices.filter((i) => i.status !== 'brouillon').map((i) => i.number).filter(Boolean).join(', ')}</span>}</dd>
        {f.budget_ht_cents != null && <><dt>Reste à facturer</dt><dd className="v-num">{formatEuro(f.budget_ht_cents - f.invoiced_ht_cents)}</dd></>}
        <dt>Dépenses affectées</dt><dd className="v-num">{formatEuro(f.expenses_cents)} <span className="v-faint">{f.expenses_count ? `${f.expenses_count} dépense(s)` : 'aucune saisie'}</span></dd>
        <dt>Coût horaire</dt><dd>{hc == null ? <Unknown why="non renseigné : le coût du temps n’est pas calculé">non renseigné</Unknown> : `${formatEuro(hc)}/h`} <Button size="sm" variant="ghost" onClick={() => setCost(true)}>{hc == null ? 'Définir' : 'Modifier'}</Button></dd>
        <dt>Coût du temps</dt><dd className="v-num">{pf.time_cost_cents == null ? <Unknown why="temps réel incomplet ou coût horaire non renseigné" /> : formatEuro(pf.time_cost_cents)}</dd>
        <dt>Marge</dt><dd className="v-num">{pf.margin_cents == null ? <Unknown why="coût du temps inconnu" /> : formatEuro(pf.margin_cents)}</dd>
      </dl>
      <div className="v-calc v-cap">
        <div>Rentabilité estimée = (montant HT − dépenses) ÷ heures estimées
          {pf.estimated_rate_cents != null && f.budget_ht_cents != null && est
            ? <> = ({formatEuro(f.budget_ht_cents)} − {formatEuro(f.expenses_cents)}) ÷ {formatMinutes(est)} = <b className="v-num">{rate(pf.estimated_rate_cents)}</b> <Prov k="e" /></>
            : <> : <b>non calculée</b></>}
        </div>
        <div>Rentabilité réelle = (facturé HT − dépenses) ÷ heures réelles
          {pf.real_rate_cents != null && r.time.real_minutes
            ? <> = ({formatEuro(f.invoiced_ht_cents)} − {formatEuro(f.expenses_cents)}) ÷ {formatMinutes(r.time.real_minutes)} = <b className="v-num">{rate(pf.real_rate_cents)}</b> {pf.kind === 'reel' ? <Prov k="r" /> : <span className="v-faint">(à date)</span>}</>
            : <> : <b>non calculée</b></>}
        </div>
        {pf.unknowns.length > 0 && <div className="v-faint">Non calculé ou partiel : {pf.unknowns.join(' ; ')}.</div>}
        <div className="v-faint">Indicatif : une estimation n’est jamais un résultat garanti. La rentabilité réelle remplace l’estimation à la clôture du projet, si le temps est complet.</div>
      </div>
      {cost && <HourlyCostDialog current={hc} onClose={() => setCost(false)} />}
    </section>
  );
}

function HourlyCostDialog({ current, onClose }: { current: number | null; onClose: () => void }) {
  const { ctx, run } = useApp();
  const [v, setV] = useState(current == null ? '' : (current / 100).toFixed(2).replace('.', ','));
  const n = v.trim() ? Number(v.replace(/\s/g, '').replace(',', '.')) : null;
  const valid = n == null || (Number.isFinite(n) && n > 0);
  const save = async () => {
    if (await run(async () => { await setHourlyCost(ctx.db, n == null ? null : Math.round(n * 100)); return true; }, 'Coût horaire enregistré', { invalidate: ['projets'] })) onClose();
  };
  return (
    <Dialog title="Coût horaire de référence" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Enregistrer</Button></>}>
      <div className="v-field"><label htmlFor="hc-v">Coût d’une heure de travail (€ HT)</label>
        <input id="hc-v" className="v-input" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="ex. 35" data-autofocus aria-invalid={!valid} />
        <span className="v-help">Sert à estimer le coût du temps passé et la marge de chaque projet. Laissez vide si vous ne souhaitez pas le renseigner : le coût restera « inconnu ».</span>
      </div>
    </Dialog>
  );
}

function AfterLaunch({ r }: { r: ProjectRecord }) {
  const periodic: Record<string, string> = { mensuel: 'mois', trimestriel: 'trimestre', semestriel: 'semestre', annuel: 'an' };
  return (
    <section aria-labelledby="pj-after-h">
      <div className="v-sec-h"><h2 id="pj-after-h">Après la mise en ligne</h2></div>
      {r.contracts.length ? (
        <dl className="v-kv">
          {r.contracts.map((c) => (
            <div key={c.id} style={{ display: 'contents' }}>
              <dt>{c.title}</dt>
              <dd>{formatEuro(c.amount_cents)}/{periodic[c.periodicity] ?? c.periodicity} · {c.status === 'actif' ? 'actif' : c.status}{c.next_invoice_date ? ` · prochaine facture le ${formatDate(c.next_invoice_date)}` : ''}{c.renewal_date ? ` · renouvellement le ${formatDate(c.renewal_date)}` : ''}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="v-sm v-muted">Aucun abonnement de maintenance pour ce client. Une maintenance se propose après la mise en ligne ; elle se prépare dans Facturation et n’est créée qu’après votre confirmation.</p>
      )}
      <Link className="v-btn v-btn-ghost v-btn-sm" to="/facturation/contrats">Contrats et abonnements</Link>
    </section>
  );
}

// ---------------------------------------------------------------- Notes, modification

function NotesTab({ r }: { r: ProjectRecord }) {
  const { ctx, run } = useApp();
  const [notes, setNotes] = useState(r.project.notes ?? '');
  const dirty = notes !== (r.project.notes ?? '');
  return (
    <>
      <div className="v-field"><label htmlFor="pj-notes">Notes du projet</label>
        <textarea id="pj-notes" className="v-textarea pj-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Décisions, contacts, points d’attention…" />
      </div>
      <div className="v-row pj-mt"><Button size="sm" disabled={!dirty} onClick={() => run(() => saveProjectNotes(ctx.db, r.project.id, notes), 'Notes enregistrées', { invalidate: ['projets'] })}>Enregistrer les notes</Button></div>
      <div className="v-sec-h pj-mt-l"><h2>Documents</h2></div>
      <p className="v-sm v-muted">Les fichiers joints, devis et factures du projet restent consultables dans l’ancienne fiche pendant la transition.</p>
      <LegacyLink to={`/projets/ancienne/${r.project.id}`} />
    </>
  );
}

function EditProjectDialog({ r, onClose }: { r: ProjectRecord; onClose: () => void }) {
  const { ctx, run } = useApp();
  const p = r.project;
  const [name, setName] = useState(p.name);
  const [start, setStart] = useState(p.start_date ?? '');
  const [due, setDue] = useState(p.due_date ?? '');
  const [amount, setAmount] = useState(p.contract_amount_cents ? (p.contract_amount_cents / 100).toFixed(2).replace('.', ',') : '');
  const n = amount.trim() ? Number(amount.replace(/\s/g, '').replace(',', '.')) : 0;
  const valid = name.trim() !== '' && Number.isFinite(n) && n >= 0;
  const save = async () => {
    if (await run(async () => { await updateProject(ctx.db, p.id, { name, start_date: start || null, due_date: due || null, contract_amount_cents: Math.round(n * 100) }); return true; }, 'Projet modifié', { invalidate: INV })) onClose();
  };
  return (
    <Dialog title="Modifier le projet" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="ep-name">Nom du projet</label><input id="ep-name" className="v-input" value={name} onChange={(e) => setName(e.target.value)} data-autofocus /></div>
        <div className="v-row v-gap3">
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="ep-start">Début</label><input id="ep-start" type="date" className="v-input" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="ep-due">Fin prévue</label><input id="ep-due" type="date" className="v-input" value={due} onChange={(e) => setDue(e.target.value)} /></div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="ep-amount">Montant HT (€)</label><input id="ep-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="inconnu si vide" /></div>
        </div>
      </div>
    </Dialog>
  );
}
