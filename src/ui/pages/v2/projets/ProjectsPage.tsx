/**
 * Projets (V2) : vues Tableau (colonnes par statut) et Liste, sur la même
 * source de données et les mêmes filtres (AC-PRJ-05). Maquette : projets(),
 * projetsListe(), projHead().
 */
import { Link, useSearchParams } from 'react-router-dom';
import { CircleAlert, Flag, FolderKanban, Plus, Repeat, Search, Timer } from 'lucide-react';
import { useQ } from '../../../core/app';
import { Button, EmptyState, PageHeader, Pill, QueryView } from '../../../ds/components';
import { listProjectCards, projectsOverview, type ProjectCard } from '@/domain/v2/projects';
import { listProjectStatuses } from '@/domain/projects';
import { formatMinutes, getRunningTimer } from '@/domain/v2/time';
import { formatDate, formatEuro, today } from '@/lib/format';
import { LegacyLink, Unknown, isLate, shortDate, useElapsed } from './common';
import { NewProjectDialog } from './NewProjectDialog';
import './projets.css';

export function ProjectsPage({ view }: { view: 'tableau' | 'liste' }) {
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const statusId = Number(params.get('statut')) || null;
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };
  const creating = !!params.get('nouveau');
  const setCreating = (on: boolean) => setParam('nouveau', on ? '1' : '');
  const cards = useQ('projets', ['cartes', search, statusId], (c) => listProjectCards(c.db, { search, statusId }));
  const statuses = useQ('projets', ['statuts'], (c) => listProjectStatuses(c.db));
  const overview = useQ('projets', ['apercu'], (c) => projectsOverview(c.db));
  const timer = useQ('projets', ['minuteur'], (c) => getRunningTimer(c.db));
  const o = overview.data;
  return (
    <div className="pj">
      <PageHeader
        title="Projets"
        sub={o ? (
          <>
            {o.active} actif{o.active > 1 ? 's' : ''} · {o.tasks_week} tâche{o.tasks_week > 1 ? 's' : ''} dans les 7 jours
            {o.tasks_week > 0 && <> ({o.tasks_week_estimated_minutes == null ? 'temps non estimé' : `${formatMinutes(o.tasks_week_estimated_minutes)} estimées`})</>}
            {' · '}{o.tasks_late} tâche{o.tasks_late > 1 ? 's' : ''} en retard
          </>
        ) : ' '}
        actions={<>
          <LegacyLink to="/projets/ancienne" />
          <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setCreating(true)}>Nouveau projet</Button>
        </>}
      />
      {timer.data && <RunningTimerBanner t={timer.data} />}
      {!!o?.renewals.length && (
        <div className="v-renew" aria-label="Maintenance et renouvellements">
          <span className="v-cap v-faint"><Repeat size={14} aria-hidden="true" /> Maintenance et renouvellements · 60 jours</span>
          {o.renewals.map((r, i) => (
            <span key={i} className="v-rn"><b>{r.company_name}</b> {r.title} {formatEuro(r.amount_cents)} · {r.next_invoice_date ? `facture du ${shortDate(r.next_invoice_date)}` : `renouvellement le ${shortDate(r.renewal_date)}`}</span>
          ))}
        </div>
      )}
      <div className="v-filters" role="search" aria-label="Filtrer les projets">
        <div className="pj-search">
          <Search size={14} aria-hidden="true" />
          <input className="v-input v-fsearch" aria-label="Filtrer les projets (nom ou client)" placeholder="Filtrer les projets" value={search} onChange={(e) => setParam('q', e.target.value)} />
        </div>
        <select className="v-select pj-status-f" aria-label="Statut" value={statusId ?? ''} onChange={(e) => setParam('statut', e.target.value)}>
          <option value="">Statut : tous</option>
          {statuses.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <span className="v-sp" />
        {cards.data && <span className="v-faint v-sm">{cards.data.length} projet{cards.data.length > 1 ? 's' : ''} · tri : échéance</span>}
      </div>
      <QueryView q={cards} empty={(d) => (d.length || search || statusId ? null : (
        <EmptyState title="Aucun projet pour l’instant" icon={<FolderKanban className="v-i" aria-hidden="true" />}
          action={<Button onClick={() => setCreating(true)}>Créer depuis un modèle</Button>}>
          Un projet vous est proposé quand un devis est accepté ; vous pouvez aussi le créer depuis le modèle « Site vitrine ».
        </EmptyState>
      ))}>
        {(rows) => view === 'tableau'
          ? <Board rows={rows} statuses={statuses.data ?? []} />
          : <ProjectList rows={rows} />}
      </QueryView>
      {creating && <NewProjectDialog onClose={() => setCreating(false)} presetCompany={Number(params.get('entreprise')) || null} presetQuote={Number(params.get('devis')) || null} />}
    </div>
  );
}

function RunningTimerBanner({ t }: { t: { project_id: number | null; project_name: string | null; task_title: string | null; started_at: string } }) {
  const el = useElapsed(t.started_at);
  return (
    <div className="v-banner info" role="status">
      <Timer className="v-i" size={16} aria-hidden="true" />
      <span>Minuteur en cours : <b>{t.project_name ?? 'temps hors projet'}</b>{t.task_title ? ` · ${t.task_title}` : ''} · <span className="v-num">{el}</span></span>
      {t.project_id && <span className="v-act"><Link className="v-btn v-btn-secondary v-btn-sm" to={`/projets/${t.project_id}`}>Ouvrir le projet</Link></span>}
    </div>
  );
}

function progress(p: ProjectCard): number {
  return p.tasks_total ? Math.round((p.tasks_done / p.tasks_total) * 100) : 0;
}

function NextLine({ p }: { p: ProjectCard }) {
  const t = today();
  if (p.status_closed) return <><Flag size={14} className="v-i" aria-hidden="true" /><span className="v-nx">{p.completed_at ? `Terminé le ${formatDate(p.completed_at.slice(0, 10))}` : 'Terminé'}</span></>;
  const late = p.tasks_late > 0 || isLate(p.current_milestone_due, t);
  const label = p.current_milestone ? `${p.current_milestone}${p.current_milestone_due ? ` · ${shortDate(p.current_milestone_due)}` : ''}` : p.due_date ? `Échéance ${formatDate(p.due_date)}` : 'Aucun jalon planifié';
  return <>{late ? <CircleAlert size={14} className="v-i" aria-hidden="true" /> : <Flag size={14} className="v-i" aria-hidden="true" />}<span className="v-nx">{label}</span></>;
}

function Board({ rows, statuses }: { rows: ProjectCard[]; statuses: { id: number; name: string; is_closed: number }[] }) {
  const cols = statuses.map((s) => ({ ...s, cards: rows.filter((r) => r.status_id === s.id) }));
  const orphans = rows.filter((r) => !statuses.some((s) => s.id === r.status_id));
  if (orphans.length) cols.push({ id: 0, name: 'Sans statut', is_closed: 0, cards: orphans });
  return (
    <div className="v-board v-pj-board pj-board" aria-label="Projets par statut">
      {cols.map((c) => (
        <section key={c.id} className="v-col" aria-labelledby={`pj-col-${c.id}`}>
          <div className="v-col-h"><b id={`pj-col-${c.id}`}>{c.name}</b><span className="v-n" aria-label={`${c.cards.length} projet${c.cards.length > 1 ? 's' : ''}`}>{c.cards.length}</span></div>
          {c.cards.length ? c.cards.map((p) => {
            const pct = progress(p);
            const late = !p.status_closed && (p.tasks_late > 0 || isLate(p.current_milestone_due, today()));
            return (
              <Link key={p.id} className="v-card" to={`/projets/${p.id}`}>
                <div className="v-card-t">{p.name}</div>
                <div className="v-card-c">{p.company_name}</div>
                <div className="v-card-m">
                  <span className="v-amt">{p.budget_ht_cents == null ? <Unknown why="montant du projet non renseigné">montant inconnu</Unknown> : formatEuro(p.budget_ht_cents)}</span>
                  <span className="v-sp" />
                  <span>{p.tasks_done} / {p.tasks_total} tâches{p.tasks_late ? ` · ${p.tasks_late} en retard` : ''}</span>
                </div>
                {pct > 0 && pct < 100 && <div className="v-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Avancement de ${p.name}`}><i style={{ width: `${pct}%` }} /></div>}
                <div className={`v-card-next ${late ? 'late' : ''}`}><NextLine p={p} /></div>
              </Link>
            );
          }) : <div className="v-col-empty v-cap v-faint">Aucun projet</div>}
        </section>
      ))}
    </div>
  );
}

function ProjectList({ rows }: { rows: ProjectCard[] }) {
  if (!rows.length) return <EmptyState title="Aucun projet ne correspond à ces filtres" />;
  return (
    <table className="v-tbl pj-list" aria-label="Liste des projets">
      <thead><tr>
        <th scope="col">Projet</th><th scope="col">Statut</th><th scope="col">Jalon courant</th><th scope="col">Échéance</th>
        <th scope="col" className="num">Tâches</th><th scope="col" className="num">Temps réel / estimé</th><th scope="col" className="num">Budget HT</th><th scope="col" className="num">Facturé HT</th>
      </tr></thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}>
            <td className="main-c"><Link className="pj-row-link" to={`/projets/${p.id}`}>{p.name}</Link><span className="v-sub">{p.company_name}</span></td>
            <td><Pill tone={p.status_closed ? 'ok' : p.tasks_late ? 'warn' : 'acc'}>{p.status_name ?? 'Sans statut'}</Pill></td>
            <td>{p.current_milestone ?? <span className="v-faint">—</span>}</td>
            <td className={!p.status_closed && isLate(p.due_date, today()) ? 'v-err-t' : ''}>{formatDate(p.due_date) || <span className="v-faint">—</span>}</td>
            <td className="v-num">{p.tasks_done} / {p.tasks_total}</td>
            <td className="v-num">
              {p.real_minutes == null ? <Unknown why="aucun temps saisi">inconnu</Unknown> : formatMinutes(p.real_minutes)}
              {' / '}
              {p.estimated_minutes == null ? <Unknown why="aucune tâche estimée">non estimé</Unknown> : formatMinutes(p.estimated_minutes)}
            </td>
            <td className="v-num">{p.budget_ht_cents == null ? <Unknown why="montant du projet non renseigné" /> : formatEuro(p.budget_ht_cents)}</td>
            <td className="v-num">{formatEuro(p.invoiced_ht_cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
