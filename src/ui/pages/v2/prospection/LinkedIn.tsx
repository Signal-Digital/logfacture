/**
 * Prospection → LinkedIn : espace de travail quotidien, entièrement manuel (aucune
 * connexion à LinkedIn, aucun envoi automatique, aucune IA). Trois vues : vue d'ensemble
 * (à traiter aujourd'hui, objectif, statistiques), prospects, publications.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ExternalLink, MoreHorizontal } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import type { Domain } from '../../../core/query';
import { Button, Dialog, EmptyState, IconButton, LinkTabs, Menu, MenuItem, PageHeader, QueryView } from '../../../ds/components';
import {
  LINKEDIN_KIND_LABELS, SENTIMENT_LABELS, STAGE_LABELS, TODO_LABELS, addLinkedInProspect, closeFollowUp, countLinkedIn, crmMatches, getQualification,
  linkToCompany, linkedInBoard, linkedInEvents, linkedInStats, localStamp, nextStepOf, periodRange, recordLinkedIn, removeFromLinkedIn, resumeFollowUps,
  saveQualification, sectorSuggestions, setLinkedInUrl, setNeed, sortRows, stageOf, undoLinkedIn,
  type LinkedInKind, type LinkedInRow, type LinkedInStage, type NextStep, type Sentiment, type StatPeriod, type TodoKind,
} from '@/domain/prospecting/linkedin';
import { linkedInDailyTarget } from '@/domain/v2/objectives';
import { formatDate, formatEuro } from '@/lib/format';
import { LinkedInPosts } from './LinkedInPosts';
import './prospection.css';
import './linkedin.css';

export const LI_INV: { invalidate: Domain[] } = { invalidate: ['prospection', 'objectifs', 'opportunites', 'clients', 'accueil'] };
export const PERIODS: { key: StatPeriod; label: string }[] = [{ key: 'jour', label: 'Jour' }, { key: 'semaine', label: 'Semaine' }, { key: 'mois', label: 'Mois' }];
const today = () => localStamp().slice(0, 10);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const pct = (r: number | null) => (r == null ? '—' : `${String(r).replace('.', ',')} %`);

type View = 'ensemble' | 'prospects' | 'publications';

export function StageChip({ stage }: { stage: LinkedInStage }) {
  return <span className={`li-stage ${stage}`}>{STAGE_LABELS[stage]}</span>;
}

export function LinkedInPage() {
  const [params, setParams] = useSearchParams();
  const view = (['prospects', 'publications'].includes(params.get('vue') ?? '') ? params.get('vue') : 'ensemble') as View;
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v); else n.delete(k);
    setParams(n, { replace: true });
  };
  const board = useQ('prospection', ['linkedin-board'], (c) => linkedInBoard(c.db));
  const current = view === 'ensemble' ? '/prospection/linkedin' : `/prospection/linkedin?vue=${view}`;
  const row = board.data?.find((r) => r.id === open);
  return (
    <>
      <PageHeader title="LinkedIn"
        sub={<><span className="li-manual">Prospection manuelle</span>saisie par vous · aucun message envoyé automatiquement · distincte de la prospection par email</>}
        actions={view !== 'publications' && <Button variant="primary" onClick={() => setAdding(true)}>Ajouter un prospect</Button>} />
      <LinkTabs label="Vues LinkedIn" current={current} tabs={[
        { label: 'Vue d’ensemble', to: '/prospection/linkedin' },
        { label: 'Prospects', to: '/prospection/linkedin?vue=prospects', count: board.data?.length },
        { label: 'Publications', to: '/prospection/linkedin?vue=publications' },
      ]} />
      <div style={{ marginTop: 16 }}>
        {view === 'ensemble' && <Overview params={params} set={set} board={board.data ?? []} onOpen={setOpen} />}
        {view === 'prospects' && <Prospects params={params} set={set} board={board} onOpen={setOpen} />}
        {view === 'publications' && <LinkedInPosts params={params} set={set} />}
      </div>
      {open != null && (
        <Dialog title={`LinkedIn · ${row?.name ?? ''}`} size="lg" onClose={() => setOpen(null)} footer={<Button onClick={() => setOpen(null)}>Fermer</Button>}>
          <LinkedInActions candidateId={open} url={row?.url ?? null} />
        </Dialog>
      )}
      {adding && <AddProspect onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); setOpen(id); }} />}
    </>
  );
}

function PeriodFilters({ params, set, sectors }: { params: URLSearchParams; set: (k: string, v: string) => void; sectors: string[] }) {
  const period = (params.get('periode') as StatPeriod) || 'semaine';
  return (
    <div className="li-bar-f">
      <div role="group" aria-label="Période" className="v-row" style={{ gap: 4 }}>
        {PERIODS.map((p) => <Button key={p.key} size="sm" variant={p.key === period ? 'primary' : 'secondary'} aria-pressed={p.key === period} onClick={() => set('periode', p.key)}>{p.label}</Button>)}
      </div>
      <label className="v-sm" htmlFor="li-sector">Secteur</label>
      <select id="li-sector" className="v-select" value={params.get('secteur') ?? ''} onChange={(e) => set('secteur', e.target.value)}>
        <option value="">Tous les secteurs</option>
        {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
    </div>
  );
}

// ---------------------------------------------------------------- Vue d'ensemble

const TODO_ORDER: TodoKind[] = ['acceptee', 'reponse', 'relance_jour', 'relance_retard'];

function Overview({ params, set, board, onOpen }: { params: URLSearchParams; set: (k: string, v: string) => void; board: LinkedInRow[]; onOpen: (id: number) => void }) {
  const period = (params.get('periode') as StatPeriod) || 'semaine';
  const sector = params.get('secteur') || '';
  const stats = useQ('prospection', ['linkedin-stats', period, sector], (c) => linkedInStats(c.db, period, { sector: sector || null }));
  const goal = useQ('prospection', ['linkedin-goal', today()], async (c) => {
    const r = periodRange('jour');
    return { target: await linkedInDailyTarget(c.db), done: await countLinkedIn(c.db, 'invitation', r.from, r.to) };
  });
  const rows = sector ? board.filter((r) => r.sector === sector) : board;
  return (
    <>
      <section aria-labelledby="li-today-h">
        <div className="v-sec-h"><h2 id="li-today-h">À traiter aujourd’hui</h2><span className="v-meta">actions manuelles : rien n’est envoyé automatiquement</span></div>
        <div className="li-today" data-testid="linkedin-today">
          {TODO_ORDER.map((k) => {
            const list = rows.filter((r) => r.todo === k);
            return (
              <div key={k} className={`li-todo ${k === 'relance_retard' && list.length ? 'hot' : ''}`} aria-label={TODO_LABELS[k]} role="group">
                <h3><b>{list.length}</b>{TODO_LABELS[k]}</h3>
                {list.length ? (
                  <ul>
                    {list.slice(0, 6).map((r) => (
                      <li key={r.id}><button type="button" onClick={() => onOpen(r.id)}><span>{r.name}</span>{r.nextFollowUp && k.startsWith('relance') && <span className="v-faint">{formatDate(r.nextFollowUp.due)}</span>}</button></li>
                    ))}
                    {list.length > 6 && <li className="v-faint v-sm"><Link to={`/prospection/linkedin?vue=prospects&a_faire=${k}`}>+ {list.length - 6} autres</Link></li>}
                  </ul>
                ) : <p className="v-faint v-sm" style={{ margin: 0 }}>Rien à traiter</p>}
              </div>
            );
          })}
        </div>
      </section>
      <QueryView q={goal}>
        {(g) => {
          const p = Math.min(100, Math.round((g.done / g.target) * 100));
          return (
            <div className="li-goal" data-testid="linkedin-goal">
              <span><b>{g.done}</b> / {g.target} invitations aujourd’hui</span>
              <div className="v-bar" role="progressbar" aria-label={`Objectif d’invitations du jour : ${p} %`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}><i style={{ width: `${p}%` }} /></div>
              <Link className="v-sm" to="/objectifs">Régler l’objectif</Link>
            </div>
          );
        }}
      </QueryView>
      <PeriodFilters params={params} set={set} sectors={stats.data?.sectors ?? []} />
      <QueryView q={stats}>
        {(s) => (
          <>
            <h3 className="v-sm" style={{ margin: '0 0 6px' }}>Actions réalisées {s.label}</h3>
            <ul className="li-stats" aria-label={`Actions LinkedIn ${s.label}`} data-testid="linkedin-kpis">
              <Kpi label="Invitations envoyées" value={s.invitations} />
              <Kpi label="Invitations acceptées" value={s.accepted} />
              <Kpi label="Premiers messages" value={s.firstMessages} />
              <Kpi label="Réponses" value={s.replies} foot={`${s.positive} positive${s.positive > 1 ? 's' : ''} · ${s.neutral} neutre${s.neutral > 1 ? 's' : ''} · ${s.negative} négative${s.negative > 1 ? 's' : ''}`} />
              <Kpi label="Prospects ayant répondu" value={s.responders} foot={`${s.respondersAllTime} au total`} />
              <Kpi label="Besoins identifiés" value={s.needs} />
              <Kpi label="Rendez-vous obtenus" value={s.rdv} />
              <Kpi label="Clients signés" value={s.clients} />
              <Kpi label="Chiffre d’affaires" value={formatEuro(s.revenueCents)} foot="montants HT saisis" />
            </ul>
            <h3 className="v-sm" style={{ margin: '0 0 6px' }}>Cohortes {s.label} <span className="v-faint" style={{ fontWeight: 400 }}>· résultats à ce jour des actions de la période</span></h3>
            <ul className="li-stats" aria-label={`Cohortes LinkedIn ${s.label}`} data-testid="linkedin-cohorts">
              <Kpi label="Taux d’acceptation" value={pct(s.cohort.rate)} foot={`${s.cohort.accepted} / ${s.cohort.invited} invitations`} />
              <Kpi label="Taux de réponse" value={pct(s.responseCohort.rate)} foot={`${s.responseCohort.replied} / ${s.responseCohort.sent} premiers messages`} />
              <Kpi label="Transformation en RDV" value={pct(s.rdvCohort.rate)} foot={`${s.rdvCohort.rdv} / ${s.rdvCohort.sent} premiers messages`} />
            </ul>
          </>
        )}
      </QueryView>
    </>
  );
}

function Kpi({ label, value, foot }: { label: string; value: number | string; foot?: string }) {
  return <li><div className="l">{label}</div><div className="v">{value}</div>{foot && <div className="f">{foot}</div>}</li>;
}

// ---------------------------------------------------------------- Prospects

const TODO_SHORT: Record<TodoKind, string> = { acceptee: 'Premier message à envoyer', reponse: 'Réponse à traiter', relance_jour: 'Relance aujourd’hui', relance_retard: 'Relance en retard' };
const STAGES: LinkedInStage[] = ['profil', 'invitation', 'acceptation', 'message_envoye', 'reponse', 'besoin', 'rdv', 'client', 'non_interesse'];

function Prospects({ params, set, board, onOpen }: { params: URLSearchParams; set: (k: string, v: string) => void; board: { data: LinkedInRow[] | undefined; loading: boolean; error: string | null; reload: () => void }; onOpen: (id: number) => void }) {
  const { ctx, run, confirm, platform } = useApp();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [crmFor, setCrmFor] = useState<LinkedInRow | null>(null);
  const stage = params.get('etape') ?? '';
  const sector = params.get('secteur') ?? '';
  const todo = params.get('a_faire') ?? '';
  const sort = (params.get('tri') as 'priorite' | 'relance') || 'priorite';
  const sectors = useMemo(() => [...new Set((board.data ?? []).map((r) => r.sector))].sort((a, b) => a.localeCompare(b, 'fr')), [board.data]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (board.data ?? []).filter((r) => (!q || `${r.name} ${r.city ?? ''}`.toLowerCase().includes(q))
      && (!stage || r.stage === stage) && (!sector || r.sector === sector) && (!todo || r.todo === todo));
    return sortRows(list, sort);
  }, [board.data, search, stage, sector, todo, sort]);
  const remove = async (r: LinkedInRow) => {
    const ok = await confirm({
      title: `Supprimer ${r.name} ?`,
      message: 'Ses actions LinkedIn sont supprimées et ne comptent plus dans les statistiques. Un prospect ajouté depuis LinkedIn est supprimé ; une piste issue d’une campagne ou liée à une fiche client est conservée, seul son suivi LinkedIn est retiré.',
      confirmLabel: 'Supprimer', danger: true,
    });
    if (ok) await run(async () => { await removeFromLinkedIn(ctx.db, r.id); }, 'Prospect supprimé de la liste LinkedIn', LI_INV);
  };
  return (
    <>
      <div className="li-bar-f">
        <input className="v-input li-search" type="search" placeholder="Rechercher un nom ou une entreprise" aria-label="Rechercher un prospect" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="v-select" aria-label="Étape" value={stage} onChange={(e) => set('etape', e.target.value)}>
          <option value="">Toutes les étapes</option>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
        </select>
        <select className="v-select" aria-label="Secteur" value={sector} onChange={(e) => set('secteur', e.target.value)}>
          <option value="">Tous les secteurs</option>
          {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="v-select" aria-label="Trier par" value={sort} onChange={(e) => set('tri', e.target.value === 'priorite' ? '' : e.target.value)}>
          <option value="priorite">Tri : priorité</option>
          <option value="relance">Tri : date de relance</option>
        </select>
        {todo && <Button size="sm" variant="ghost" onClick={() => set('a_faire', '')}>{TODO_LABELS[todo as TodoKind]} ✕</Button>}
      </div>
      <QueryView q={board} empty={(d) => (d.length ? null : <EmptyState title="Aucun prospect suivi sur LinkedIn">Ajoutez un prospect, ou renseignez son profil LinkedIn depuis sa fiche piste.</EmptyState>)}>
        {() => rows.length === 0 ? <p className="v-faint v-sm">Aucun prospect ne correspond à ces filtres.</p> : (
          <table className="v-tbl li-tbl" aria-label="Prospects suivis sur LinkedIn">
            <colgroup><col /><col style={{ width: '26%' }} /><col style={{ width: '22%' }} /><col style={{ width: 168 }} /></colgroup>
            <thead><tr><th scope="col">Prospect</th><th scope="col">Étape</th><th scope="col">À faire</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><span className="li-name">{r.name}</span><span className="li-sub">{[r.city, r.sector].filter(Boolean).join(' · ')}</span></td>
                  <td>
                    <StageChip stage={r.stage} />
                    {r.lastSentiment && <span className={`li-sent ${r.lastSentiment}`} style={{ display: 'block', marginTop: 2 }}>dernière réponse {SENTIMENT_LABELS[r.lastSentiment]}</span>}
                  </td>
                  <td className="v-sm">
                    {r.todo ? <span style={{ color: r.todo === 'relance_retard' ? 'var(--warning)' : undefined }}>{TODO_SHORT[r.todo]}</span> : null}
                    {r.nextFollowUp && <span className="li-sub">Relance {formatDate(r.nextFollowUp.due)}</span>}
                    {!r.todo && !r.nextFollowUp && <span className="v-faint">{r.stopped ? 'Relances interrompues' : '—'}</span>}
                  </td>
                  <td>
                    <div className="li-act">
                      <Button size="sm" onClick={() => onOpen(r.id)}>Saisir</Button>
                      {r.url && <IconButton label={`Ouvrir le profil LinkedIn de ${r.name}`} onClick={() => void platform.openUrl(r.url!)}><ExternalLink size={14} aria-hidden="true" /></IconButton>}
                      <Menu label={`Autres actions pour ${r.name}`} width={240}
                        trigger={(p) => <IconButton label={`Autres actions pour ${r.name}`} {...p}><MoreHorizontal size={14} aria-hidden="true" /></IconButton>}>
                        {(close) => (<>
                          <MenuItem onSelect={() => { close(); setCrmFor(r); }}>Fiche CRM…</MenuItem>
                          <MenuItem onSelect={() => { close(); navigate(`/prospection/pistes/${r.id}`); }}>Ouvrir la piste</MenuItem>
                          <MenuItem onSelect={() => { close(); void remove(r); }}>Supprimer…</MenuItem>
                        </>)}
                      </Menu>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </QueryView>
      {crmFor && <CrmDialog row={crmFor} onClose={() => setCrmFor(null)} />}
    </>
  );
}

/** Retrouve la fiche CRM associée, ou une fiche du même nom à associer (aucune création). */
function CrmDialog({ row, onClose }: { row: LinkedInRow; onClose: () => void }) {
  const { ctx, run } = useApp();
  const navigate = useNavigate();
  const q = useQ('prospection', ['linkedin-crm', row.id], (c) => crmMatches(c.db, row.id));
  return (
    <Dialog title={`Fiche CRM · ${row.name}`} onClose={onClose} footer={<Button onClick={onClose}>Fermer</Button>}>
      <QueryView q={q}>
        {(m) => m.linked ? (
          <div className="v-stack">
            <p style={{ margin: 0 }}>Ce prospect est associé à la fiche « {m.linked.name} ».</p>
            <div><Button variant="primary" onClick={() => { onClose(); navigate(`/clients/${m.linked!.id}`); }}>Ouvrir la fiche</Button></div>
          </div>
        ) : m.matches.length ? (
          <div className="v-stack">
            <p style={{ margin: 0 }}>Fiche{m.matches.length > 1 ? 's' : ''} du même nom dans le CRM :</p>
            <ul className="pro-hist">
              {m.matches.map((c) => (
                <li key={c.id}><span>{c.kind === 'client' ? 'Client' : 'Prospect'}</span>
                  <span className="v-row" style={{ gap: 8 }}>{c.name}{c.city ? ` · ${c.city}` : ''}<span className="v-sp" />
                    <Button size="sm" onClick={async () => { const ok = await run(async () => { await linkToCompany(ctx.db, row.id, c.id); return true; }, 'Prospect associé à la fiche CRM', LI_INV); if (ok) onClose(); }}>Associer</Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : <p style={{ margin: 0 }}>Aucune fiche du même nom dans le CRM. Vous pourrez l’ajouter au CRM depuis la piste, sans doublon.</p>}
      </QueryView>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Ajout d'un prospect

function AddProspect({ onClose, onAdded }: { onClose: () => void; onAdded: (id: number) => void }) {
  const { ctx, run } = useApp();
  const sectors = useQ('prospection', ['linkedin-sectors'], (c) => sectorSuggestions(c.db));
  const [f, setF] = useState({ name: '', url: '', city: '', sector: '' });
  const [steps, setSteps] = useState<{ invitation: string | null; acceptation: string | null; message: string | null }>({ invitation: null, acceptation: null, message: null });
  const [followUp, setFollowUp] = useState<string | null>(null);
  const field = (k: keyof typeof f, label: string, placeholder?: string, list?: string) => (
    <div className="v-field">
      <label htmlFor={`li-add-${k}`}>{label}</label>
      <input id={`li-add-${k}`} className="v-input" value={f[k]} placeholder={placeholder} list={list} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );
  const step = (k: keyof typeof steps, label: string, enabled: boolean) => (
    <div className="li-step">
      <label className="li-check"><input type="checkbox" disabled={!enabled} checked={steps[k] != null} onChange={(e) => {
        const v = e.target.checked ? today() : null;
        setSteps((s) => (k === 'invitation' && !v ? { invitation: null, acceptation: null, message: null } : { ...s, [k]: v }));
        if (k === 'message' && v && followUp == null) setFollowUp(addDays(v, 5));
      }} />{label}</label>
      {steps[k] != null && <input type="date" className="v-input" aria-label={`Date : ${label}`} value={steps[k]!} max={today()} onChange={(e) => setSteps({ ...steps, [k]: e.target.value || today() })} />}
    </div>
  );
  const save = async () => {
    const id = await run(() => addLinkedInProspect(ctx.db, { ...f, steps, followUp }), 'Prospect ajouté', LI_INV);
    if (id) onAdded(id);
  };
  return (
    <Dialog title="Ajouter un prospect LinkedIn" onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!f.name.trim() || !f.url.trim()} onClick={save}>Ajouter</Button></>}>
      <div className="v-stack">
        {field('name', 'Entreprise ou personne')}
        {field('url', 'Profil LinkedIn', 'https://www.linkedin.com/in/…')}
        <div className="li-fields">
          {field('city', 'Ville (facultatif)')}
          {field('sector', 'Secteur d’activité (facultatif)', 'Ex. Plomberie', 'li-sector-list')}
        </div>
        <datalist id="li-sector-list">{(sectors.data ?? []).map((s) => <option key={s} value={s} />)}</datalist>
        <fieldset className="li-steps" style={{ border: 0, padding: 0, margin: '4px 0 0' }}>
          <legend className="v-sm" style={{ fontWeight: 600, marginBottom: 4 }}>Étapes déjà réalisées (facultatif)</legend>
          {step('invitation', 'Invitation envoyée', true)}
          {step('acceptation', 'Invitation acceptée', steps.invitation != null)}
          {step('message', 'Premier message envoyé', steps.invitation != null)}
          <div className="li-step">
            <label className="li-check"><input type="checkbox" checked={followUp != null} onChange={(e) => setFollowUp(e.target.checked ? addDays(steps.message ?? today(), 5) : null)} />Programmer une relance</label>
            {followUp != null && <input type="date" className="v-input" aria-label="Date de relance" value={followUp} onChange={(e) => setFollowUp(e.target.value || null)} />}
          </div>
        </fieldset>
        <p className="v-sm v-faint" style={{ margin: 0 }}>Un profil déjà suivi, ou un nom déjà présent dans la même ville, est refusé : la piste existante est indiquée.</p>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Saisie des actions

const NEXT_LABELS: Record<Exclude<NextStep, null>, string> = {
  invitation: 'Invitation envoyée', acceptation: 'Invitation acceptée', message_envoye: 'Message envoyé', message_recu: 'Réponse reçue',
  relance: 'Programmer une relance', rdv: 'Rendez-vous obtenu', client: 'Client signé', besoin: 'Besoin identifié',
};

/** Actions LinkedIn d'une piste, organisées selon l'étape ; datées, annulables, jamais envoyées automatiquement. */
export function LinkedInActions({ candidateId, url }: { candidateId: number; url: string | null }) {
  const { ctx, run, confirm, platform } = useApp();
  const q = useQ('prospection', ['linkedin-events', candidateId], async (c) => {
    const events = await linkedInEvents(c.db, candidateId);
    const qual = await getQualification(c.db, candidateId);
    const opposed = (await c.db.get<{ status: string }>('SELECT status FROM prospect_candidates WHERE id = ?', [candidateId]))?.status === 'oppose';
    const asc = [...events].reverse();
    const stage = stageOf(asc, qual, opposed);
    return { events, qual, opposed, stage, next: nextStepOf(stage, asc), firstMsg: asc.find((e) => e.kind === 'message_envoye') ?? null };
  });
  const [profile, setProfile] = useState(url ?? '');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [fuDate, setFuDate] = useState<string | null>(null);
  const [qf, setQf] = useState<Record<string, string> | null>(null);
  const rec = async (kind: LinkedInKind, extra: { sentiment?: Sentiment; due_at?: string; amount_cents?: number | null } = {}) => {
    const ok = await run(async () => { await recordLinkedIn(ctx.db, candidateId, { kind, at: date, note, ...extra }); return true; }, LINKEDIN_KIND_LABELS[kind], LI_INV);
    if (ok) { setNote(''); setFuDate(null); }
  };
  const client = async () => {
    const v = await confirm({ title: 'Client signé', message: 'Montant HT signé (facultatif), pour le chiffre d’affaires généré par LinkedIn.', confirmLabel: 'Enregistrer', input: { label: 'Montant HT (€)', initial: '' } });
    if (typeof v !== 'string') return;
    const n = v.trim() ? Number(v.replace(/\s/g, '').replace(',', '.')) : null;
    await rec('client', { amount_cents: n == null || Number.isNaN(n) ? null : Math.round(n * 100) });
  };
  const followUp = async () => {
    const v = await confirm({ title: 'Programmer une relance', message: 'Date de la relance LinkedIn (AAAA-MM-JJ). Vous la ferez vous-même : rien n’est envoyé automatiquement.', confirmLabel: 'Programmer', input: { label: 'Date de relance', initial: addDays(today(), 5), required: true } });
    if (typeof v === 'string') await rec('relance', { due_at: v.trim() });
  };
  const need = () => run(() => setNeed(ctx.db, candidateId, date), 'Besoin identifié', LI_INV);
  const act: Record<Exclude<NextStep, null>, () => unknown> = {
    invitation: () => rec('invitation'), acceptation: () => rec('acceptation'), message_envoye: () => rec('message_envoye'), message_recu: () => rec('message_recu', { sentiment: 'positive' }),
    relance: followUp, rdv: () => rec('rdv'), client, besoin: need,
  };
  const d = q.data;
  const evs = d?.events ?? [];
  const has = (k: LinkedInKind) => evs.some((e) => e.kind === k);
  const pending = evs.find((e) => e.kind === 'relance' && !e.done_at);
  const stopped = !!d?.qual.followups_stopped_at || !!d?.opposed;
  const avail: Record<Exclude<NextStep, null>, boolean> = {
    invitation: !has('invitation') && !d?.opposed, acceptation: has('invitation') && !has('acceptation'), message_envoye: !d?.opposed, message_recu: true,
    relance: !stopped, rdv: true, client: !has('client'), besoin: !d?.qual.need_at,
  };
  const order: Exclude<NextStep, null>[] = ['invitation', 'acceptation', 'message_envoye', 'relance', 'message_recu', 'besoin', 'rdv', 'client'];
  const suggestFu = d && d.stage === 'message_envoye' && !pending && !stopped && d.firstMsg;
  const fuValue = fuDate ?? (d?.firstMsg ? addDays(d.firstMsg.at.slice(0, 10), 5) : today());
  return (
    <div className="v-stack" data-testid="linkedin-actions">
      <div className="v-row" style={{ gap: 8, alignItems: 'flex-end' }}>
        <div className="v-field" style={{ flex: 1 }}>
          <label htmlFor={`li-url-${candidateId}`}>Profil LinkedIn</label>
          <input id={`li-url-${candidateId}`} className="v-input" value={profile} placeholder="https://www.linkedin.com/in/…" onChange={(e) => setProfile(e.target.value)} />
        </div>
        <Button disabled={!profile.trim() || profile.trim() === url} onClick={() => run(async () => { setProfile(await setLinkedInUrl(ctx.db, candidateId, profile)); }, 'Profil enregistré', LI_INV)}>Enregistrer</Button>
        {url && <Button variant="ghost" icon={<ExternalLink size={14} aria-hidden="true" />} onClick={() => void platform.openUrl(url)}>Ouvrir</Button>}
      </div>
      {d && (
        <>
          <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="v-sm">Étape actuelle :</span><StageChip stage={d.stage} />
            {d.qual.need_at && <span className="v-sm v-faint">besoin identifié le {formatDate(d.qual.need_at.slice(0, 10))} <Button size="sm" variant="ghost" onClick={() => run(() => setNeed(ctx.db, candidateId, null), 'Besoin annulé', LI_INV)}>Annuler</Button></span>}
          </div>
          {stopped && (
            <div className="v-banner" role="status">
              {d.opposed ? 'Ce prospect a demandé à ne plus être contacté : aucune relance possible.' : 'Relances interrompues après une réponse négative.'}
              {!d.opposed && <> <Button size="sm" onClick={() => run(() => resumeFollowUps(ctx.db, candidateId), 'Relances reprises', LI_INV)}>Reprendre les relances</Button></>}
            </div>
          )}
          <div className="v-row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div className="v-field">
              <label htmlFor={`li-date-${candidateId}`}>Date de l’action</label>
              <input id={`li-date-${candidateId}`} type="date" className="v-input" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} />
            </div>
            <div className="v-field" style={{ flex: 1 }}>
              <label htmlFor={`li-note-${candidateId}`}>Note (facultatif)</label>
              <input id={`li-note-${candidateId}`} className="v-input" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          {d.next && avail[d.next] && (
            <div className="li-next" data-testid="linkedin-next">
              <span className="v-sm"><b>Prochaine action</b></span>
              {d.next === 'message_recu' ? (<>
                <span className="v-sm">Réponse reçue :</span>
                <Button variant="primary" onClick={() => rec('message_recu', { sentiment: 'positive' })}>Positive</Button>
                <Button onClick={() => rec('message_recu', { sentiment: 'neutre' })}>Neutre</Button>
                <Button onClick={() => rec('message_recu', { sentiment: 'negative' })}>Négative</Button>
              </>) : <Button variant="primary" onClick={() => void act[d.next!]()}>{NEXT_LABELS[d.next]}</Button>}
            </div>
          )}
          {suggestFu && (
            <div className="v-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-testid="linkedin-fu-suggest">
              <span className="v-sm">Relance suggérée à J+5 :</span>
              <input type="date" className="v-input" style={{ width: 'auto' }} aria-label="Date de la relance suggérée" value={fuValue} onChange={(e) => setFuDate(e.target.value || null)} />
              <Button size="sm" onClick={() => rec('relance', { due_at: fuValue })}>Programmer la relance</Button>
            </div>
          )}
          <div className="li-more" role="group" aria-label="Actions LinkedIn">
            {order.filter((k) => k !== 'message_recu' && (k !== d.next || !avail[k])).map((k) => (
              <Button key={k} size="sm" disabled={!avail[k]} onClick={() => void act[k]()}>{NEXT_LABELS[k]}</Button>
            ))}
            {d.next !== 'message_recu' && (<>
              <Button size="sm" onClick={() => rec('message_recu', { sentiment: 'positive' })}>Réponse positive</Button>
              <Button size="sm" onClick={() => rec('message_recu', { sentiment: 'neutre' })}>Réponse neutre</Button>
              <Button size="sm" onClick={() => rec('message_recu', { sentiment: 'negative' })}>Réponse négative</Button>
            </>)}
          </div>
          {pending && (
            <p className="v-sm" style={{ margin: 0 }}>
              Relance prévue le {formatDate(pending.due_at!)}. <Button size="sm" variant="ghost" onClick={() => run(() => closeFollowUp(ctx.db, pending.id), 'Relance faite', LI_INV)}>Marquer comme faite</Button>
            </p>
          )}
          <details className="li-qual" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !qf) setQf({ problem: d.qual.problem ?? '', channel: d.qual.channel ?? '', objection: d.qual.objection ?? '', next_action: d.qual.next_action ?? '', notes: d.qual.notes ?? '' }); }}>
            <summary>Qualification commerciale (facultatif)</summary>
            {qf && (
              <div className="li-fields" style={{ marginTop: 8 }}>
                {([['problem', 'Problème principal identifié'], ['channel', 'Canal d’acquisition actuel'], ['objection', 'Objection exprimée'], ['next_action', 'Prochaine action']] as const).map(([k, l]) => (
                  <div className="v-field" key={k}><label htmlFor={`li-q-${k}-${candidateId}`}>{l}</label><input id={`li-q-${k}-${candidateId}`} className="v-input" value={qf[k]} onChange={(e) => setQf({ ...qf, [k]: e.target.value })} /></div>
                ))}
                <div className="v-field full"><label htmlFor={`li-q-notes-${candidateId}`}>Notes</label><textarea id={`li-q-notes-${candidateId}`} className="v-input" rows={3} value={qf.notes} onChange={(e) => setQf({ ...qf, notes: e.target.value })} /></div>
                <div className="full"><Button size="sm" onClick={() => run(() => saveQualification(ctx.db, candidateId, qf), 'Qualification enregistrée', LI_INV)}>Enregistrer la qualification</Button></div>
              </div>
            )}
          </details>
        </>
      )}
      <QueryView q={q} empty={(x) => (x.events.length ? null : <p className="v-sm v-faint" style={{ margin: 0 }}>Aucune action LinkedIn enregistrée.</p>)}>
        {(x) => (
          <ul className="pro-hist" aria-label="Actions LinkedIn enregistrées">
            {x.events.map((e) => (
              <li key={e.id}>
                <time dateTime={e.at}>{formatDate(e.at.slice(0, 10))}</time>
                <span>
                  {LINKEDIN_KIND_LABELS[e.kind]}
                  {e.sentiment ? ` — ${SENTIMENT_LABELS[e.sentiment]}` : ''}
                  {e.due_at ? ` pour le ${formatDate(e.due_at)}${e.done_at ? ' (faite)' : ''}` : ''}
                  {e.amount_cents ? ` — ${formatEuro(e.amount_cents)} HT` : ''}
                  {e.note ? <span className="v-faint"> · {e.note}</span> : null}
                  {' '}<Button size="sm" variant="ghost" aria-label={`Annuler : ${LINKEDIN_KIND_LABELS[e.kind]} du ${formatDate(e.at.slice(0, 10))}`} onClick={() => run(() => undoLinkedIn(ctx.db, e.id), 'Saisie annulée', LI_INV)}>Annuler</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </div>
  );
}
