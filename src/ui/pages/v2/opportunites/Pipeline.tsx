/**
 * Opportunités › Pipeline (S-40) : Kanban des étapes en cours, totaux connus
 * et pondérés par colonne, montants inconnus comptés à part, signalement
 * « Sans activité ». Changement d'étape au glisser-déposer, au clavier
 * (← → avec confirmation) ou par « Déplacer vers… » (M) — AC-OPP-06, 13, 14, 15.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CircleX, Clock, History, Keyboard, MoreHorizontal, Plus, Trash2, Trophy } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, IconButton, Kbd, Menu, MenuItem, PageHeader, Pill, QueryView } from '../../../ds/components';
import { formatDate, formatEuro } from '@/lib/format';
import { listStages } from '@/domain/pipeline';
import {
  buildBoard, groupLabel, stageGroup, idleDays, isStale, listDeals, moveDeal, noRealDealReport, patchOpportunitySettings, removeDealFromPipeline, restoreDeal, totalsOf, type Deal,
} from '@/domain/v2/opportunities';
import { DealAmount, DealFormDialog, LostDialog, OPP_DOMAINS, UnknownCount, WonDialog } from './shared';

export function OpportunitiesHeader({ sub }: { sub?: React.ReactNode }) {
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  return (
    <>
      <PageHeader
        title="Opportunités"
        sub={sub}
        actions={<>
          <Link className="v-btn v-btn-ghost" to="/opportunites/ancienne"><History size={14} aria-hidden="true" />Ancienne interface</Link>
          <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setCreating(true)}>Nouvelle opportunité</Button>
        </>}
      />
      {creating && <DealFormDialog onClose={() => setCreating(false)} onCreated={(id) => nav(`/opportunites/${id}`)} />}
    </>
  );
}

export function nextActionLabel(d: Deal): { text: string; when: string; late: boolean } | null {
  if (!d.next_action_title) return null;
  const late = !!d.next_action_at && new Date(d.next_action_at).getTime() < Date.now();
  return { text: d.next_action_title, when: d.next_action_at ? formatDate(d.next_action_at) : '', late };
}

export function OpportunitiesPipeline() {
  const [params] = useSearchParams();
  const legacyId = Number(params.get('opportunite'));
  const { ctx, run, confirm } = useApp();
  const [search, setSearch] = useState('');
  const [staleOnly, setStaleOnly] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [won, setWon] = useState<Deal | null>(null);
  const [lost, setLost] = useState<Deal | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<number | 'won' | 'lost' | null>(null);
  const focusId = useRef<number | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const q = useQ('opportunites', ['pipeline', search, showHidden], async (c) => ({
    stages: await listStages(c.db),
    deals: await listDeals(c.db, { search, includeHidden: showHidden }),
    report: await noRealDealReport(c.db),
  }));

  useEffect(() => {
    if (focusId.current == null || !q.data) return;
    const el = boardRef.current?.querySelector<HTMLElement>(`[data-deal-link="${focusId.current}"]`);
    if (el) { el.focus(); focusId.current = null; }
  }, [q.data]);

  const cols = useMemo(() => {
    if (!q.data) return [];
    const deals = staleOnly ? q.data.deals.filter((d) => isStale(d)) : q.data.deals;
    return buildBoard(q.data.stages, deals);
  }, [q.data, staleOnly]);

  if (legacyId) return <Navigate to={`/opportunites/${legacyId}`} replace />;

  const open = q.data?.deals.filter((d) => d.status === 'open') ?? [];
  const t = totalsOf(open);

  const move = async (d: Deal, stageId: number, ask: boolean) => {
    if (stageId === d.stage_id) return;
    const target = q.data?.stages.find((s) => s.id === stageId);
    if (!target) return;
    const from = groupLabel(stageGroup({ name: d.stage_name, kind: d.stage_kind, status_key: d.stage_status_key }));
    const to = groupLabel(stageGroup(target));
    if (ask && !(await confirm({ title: 'Changer d’étape ?', message: `Déplacer « ${d.title} » de « ${from} » vers « ${to} » (${target.default_probability} %) ?`, confirmLabel: 'Déplacer' }))) return;
    focusId.current = d.id;
    await run(() => moveDeal(ctx.db, d.id, stageId), `« ${d.title} » déplacée vers « ${to} »`, { invalidate: OPP_DOMAINS });
  };

  const onCardKey = (e: React.KeyboardEvent, d: Deal, ci: number, di: number) => {
    const col = cols[ci];
    const focusCard = (id: number | undefined) => id != null && boardRef.current?.querySelector<HTMLElement>(`[data-deal-link="${id}"]`)?.focus();
    if (e.key === 'ArrowDown') { e.preventDefault(); focusCard(col.deals[di + 1]?.id); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusCard(col.deals[di - 1]?.id); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = cols[ci + (e.key === 'ArrowRight' ? 1 : -1)];
      if (next) void move(d, next.stage.id, true);
    } else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); setMenuFor(d.id); }
  };

  const onDrop = async (target: number | 'won' | 'lost') => {
    const d = q.data?.deals.find((x) => x.id === dragId);
    setDragId(null);
    setOver(null);
    if (!d) return;
    if (target === 'won') setWon(d);
    else if (target === 'lost') setLost(d);
    else await move(d, target, false);
  };

  const sub = q.data ? (
    <span className="opp-total-line">
      <span>{t.count} affaire{t.count > 1 ? 's' : ''} ouverte{t.count > 1 ? 's' : ''}</span>
      {t.knownCount > 0 && <span>· <span className="v-num">{formatEuro(t.knownCents)} HT</span> connus sur {t.knownCount} · pondéré <span className="v-num v-strong">{formatEuro(t.weightedCents)}</span></span>}
      {t.unknownCount > 0 && <span>· <UnknownCount n={t.unknownCount} /> <span className="v-faint">exclues du pondéré</span></span>}
    </span>
  ) : undefined;

  return (
    <>
      <OpportunitiesHeader sub={sub} />
      {q.data && q.data.report.count > 0 && !q.data.report.active && (
        <div className="v-banner info" role="status">
          <span>
            Rapport (lecture seule) : {q.data.report.count} opportunité{q.data.report.count > 1 ? 's' : ''} créée{q.data.report.count > 1 ? 's' : ''} automatiquement sans affaire réelle
            (ex. {q.data.report.examples.slice(0, 3).map((e) => e.company_name).join(', ')}). Elles restent affichées tant que vous n’avez pas validé leur masquage ; rien n’est supprimé.
          </span>
          <span className="v-act">
            <Button size="sm" onClick={async () => {
              if (await confirm({ title: 'Masquer les opportunités sans affaire réelle ?', message: `${q.data!.report.count} opportunité(s) automatique(s) sans devis, projet, activité, montant ni modification seront masquées du pipeline. Elles restent en base, consultables et rétablissables.`, confirmLabel: 'Masquer' }))
                await run(() => patchOpportunitySettings(ctx.db, { mask_no_deal: true }), 'Masquage activé', { invalidate: OPP_DOMAINS });
            }}>Valider le masquage</Button>
          </span>
        </div>
      )}
      <div className="v-filters">
        <label className="v-sr" htmlFor="opp-filter">Filtrer les opportunités</label>
        <input id="opp-filter" className="v-input v-fsearch" type="search" placeholder="Filtrer (intitulé, entreprise)" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className={`v-fchip ${staleOnly ? 'on' : ''}`} aria-pressed={staleOnly} onClick={() => setStaleOnly((v) => !v)}>Sans activité depuis 14 j</button>
        {q.data?.report.active && q.data.report.count > 0 && (
          <button type="button" className={`v-fchip ${showHidden ? 'on' : ''}`} aria-pressed={showHidden} onClick={() => setShowHidden((v) => !v)}>Afficher les opportunités masquées ({q.data.report.count})</button>
        )}
        <span className="v-sp" />
        <span className="v-faint v-sm">Pondéré = montant connu × probabilité de l’étape</span>
      </div>
      <p className="v-kb-hint v-cap" id="opp-kb-hint">
        <Keyboard size={14} aria-hidden="true" /> Clavier : <Kbd>↑</Kbd><Kbd>↓</Kbd> carte · <Kbd>←</Kbd><Kbd>→</Kbd> changer d’étape (avec confirmation) · <Kbd>↵</Kbd> ouvrir · <Kbd>M</Kbd> déplacer vers… · le glisser-déposer reste disponible
      </p>
      <QueryView q={q} empty={(d) => (d.deals.length || search ? null : (
        <EmptyState title="Aucune opportunité ouverte">
          Une opportunité se crée explicitement : depuis une réponse positive, un rendez-vous, un devis ou « Nouvelle opportunité ». Aucune n’est créée automatiquement.
        </EmptyState>
      ))}>
        {(data) => (
          <div className="v-board opp-board" ref={boardRef}>
            {cols.map((c, ci) => (
              <section key={c.group} className={`v-col opp-col ${over === c.stage.id ? 'over' : ''}`} aria-labelledby={`opp-col-${c.stage.id}`}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(c.stage.id); } }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
                onDrop={(e) => { e.preventDefault(); void onDrop(c.stage.id); }}>
                <div className="v-col-h opp-col-h">
                  <h2 id={`opp-col-${c.stage.id}`}>{c.label}</h2>
                  <span className="v-n">{c.deals.length}</span>
                  <span className="v-tot" title="Probabilité de l’étape (seule probabilité utilisée)">{probRange(c)}</span>
                </div>
                <div className="opp-col-s">
                  {c.totals.knownCount ? (
                    <><span className="v-num v-strong">{formatEuro(c.totals.knownCents)}</span><span className="v-faint">pondéré {formatEuro(c.totals.weightedCents)}</span></>
                  ) : <span className="v-faint">Aucun montant connu</span>}
                  <UnknownCount n={c.totals.unknownCount} suffix={c.totals.unknownCount > 1 ? 'inconnus' : 'inconnu'} />
                </div>
                <ul className="opp-cards">
                  {c.deals.map((d, di) => {
                    const stale = isStale(d);
                    const nx = nextActionLabel(d);
                    return (
                      <li key={d.id} className={`v-card opp-card ${dragId === d.id ? 'dragging' : ''} ${d.hidden ? 'hidden-deal' : ''}`} draggable
                        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(d.id)); setDragId(d.id); }}
                        onDragEnd={() => { setDragId(null); setOver(null); }}>
                        <Link to={`/opportunites/${d.id}`} className="opp-card-link" draggable={false} data-deal-link={d.id}
                          aria-describedby="opp-kb-hint" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown M"
                          onKeyDown={(e) => onCardKey(e, d, ci, di)}>
                          <span className="v-card-t">{d.title}</span>
                          <span className="v-card-c">{d.company_name}</span>
                          {d.stage_name !== c.label && <span className="v-faint v-sm opp-card-stage">étape enregistrée : {d.stage_name} · {d.stage_probability} %</span>}
                        </Link>
                        <div className="opp-card-menu">
                          <Menu label={`Déplacer « ${d.title} » vers…`} width={260} open={menuFor === d.id} onOpenChange={(o) => setMenuFor(o ? d.id : null)}
                            trigger={(p) => <IconButton label={`Déplacer « ${d.title} » vers…`} {...p}><MoreHorizontal size={14} aria-hidden="true" /></IconButton>}>
                            {(close) => (<>
                              <div className="v-pop-h">Déplacer « {d.title} » vers…</div>
                              {cols.filter((x) => x.group !== c.group).map((x) => (
                                <MenuItem key={x.group} onSelect={() => { close(); void move(d, x.stage.id, true); }}>{x.label}<span className="v-faint">{x.stage.default_probability} %</span></MenuItem>
                              ))}
                              <MenuItem onSelect={() => { close(); setWon(d); }}><Trophy size={14} aria-hidden="true" />Gagnée…</MenuItem>
                              <MenuItem onSelect={() => { close(); setLost(d); }}><CircleX size={14} aria-hidden="true" />Perdue… <span className="v-faint">motif demandé</span></MenuItem>
                              <MenuItem onSelect={async () => {
                                close();
                                if (await confirm({ title: `Supprimer « ${d.company_name} » du pipeline ?`, message: 'L’opportunité disparaît du pipeline. S’il s’agit d’un prospect sans autre affaire en cours, sa fiche est archivée aussi. L’historique, les devis et les documents sont conservés ; la fiche peut être désarchivée.', confirmLabel: 'Supprimer', danger: true }))
                                  void run(() => removeDealFromPipeline(ctx.db, d.id), 'Supprimé du pipeline', { invalidate: [...OPP_DOMAINS, 'prospection'] });
                              }}><Trash2 size={14} aria-hidden="true" />Supprimer du pipeline…</MenuItem>
                              {d.hidden && <MenuItem onSelect={() => { close(); void run(() => restoreDeal(ctx.db, d.id), 'Opportunité rétablie', { invalidate: OPP_DOMAINS }); }}>Rétablir dans le pipeline</MenuItem>}
                            </>)}
                          </Menu>
                        </div>
                        <div className="v-card-m">
                          <DealAmount d={d} long />
                          {d.hidden && <Pill>Masquée</Pill>}
                          {stale && <><span className="v-sp" /><Pill tone="warn">Sans activité · {idleDays(d)} j</Pill></>}
                        </div>
                        {nx && (
                          <div className={`v-card-next ${nx.late ? 'late' : ''}`}>
                            {nx.late ? <Clock size={12} aria-hidden="true" /> : <ArrowRight size={12} aria-hidden="true" />}
                            <span>{nx.text}</span><span className="opp-when">{nx.late ? 'En retard · ' : ''}{nx.when}</span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            <div className="opp-drops" aria-hidden={dragId ? undefined : true}>
              <div className={`v-drop-z ${over === 'won' ? 'over' : ''}`} onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver('won'); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); void onDrop('won'); }}>
                <Trophy size={18} aria-hidden="true" /><span>Gagnée</span><span className="v-cap">confirmation, projet proposé</span>
              </div>
              <div className={`v-drop-z ${over === 'lost' ? 'over' : ''}`} onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver('lost'); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); void onDrop('lost'); }}>
                <CircleX size={18} aria-hidden="true" /><span>Perdue</span><span className="v-cap">motif demandé</span>
              </div>
            </div>
            {data.deals.length === 0 && <p className="v-muted">Aucun résultat pour ce filtre.</p>}
          </div>
        )}
      </QueryView>
      {won && <WonDialog deal={won} onClose={() => setWon(null)} />}
      {lost && <LostDialog deal={lost} onClose={() => setLost(null)} />}
    </>
  );
}

/** Probabilité affichée en tête de colonne : celle des étapes réellement présentes (plage si elles diffèrent). */
function probRange(c: { stage: { default_probability: number }; deals: { stage_probability: number }[] }): string {
  const ps = [...new Set(c.deals.length ? c.deals.map((d) => d.stage_probability) : [c.stage.default_probability])].sort((a, b) => a - b);
  return ps.length > 1 ? `${ps[0]}–${ps[ps.length - 1]} %` : `${ps[0]} %`;
}
