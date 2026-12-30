/**
 * S-23 — Prospection, Pistes : file triée par score commercial, filtres
 * (campagne, statut, « Sans campagne (historique) »), sélection et validation
 * par lot. La fiche de la piste (S-24) s'ouvre à droite, sans quitter l'écran.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Lock, SearchX, UserRoundSearch } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, QueryView } from '../../../ds/components';
import { listCampaigns } from '@/domain/prospecting/campaigns';
import { PISTE_STATUS_LABELS, SCORE_RULE, listPistes, validatePistes, type PisteStatusFilter } from '@/domain/v2/prospection';
import { formatDate } from '@/lib/format';
import { CategoryPill, LegacyLink, ProsHead } from './common';
import { PistePanel } from './PistePanel';

const STATUSES = Object.keys(PISTE_STATUS_LABELS) as PisteStatusFilter[];

export function PistesPage() {
  const { id } = useParams();
  const openId = id ? Number(id) : null;
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { ctx, run, toast } = useApp();
  const campParam = params.get('campagne');
  const campaign: number | 'sans' | null = campParam === 'sans' ? 'sans' : campParam && /^\d+$/.test(campParam) ? Number(campParam) : null;
  const status = (STATUSES.includes(params.get('statut') as PisteStatusFilter) ? params.get('statut') : 'a_valider') as PisteStatusFilter;
  const search = params.get('q') ?? '';
  const [draft, setDraft] = useState(search);
  useEffect(() => setDraft(search), [search]);

  const campaigns = useQ('prospection', ['campagnes-liste'], (c) => listCampaigns(c.db));
  const q = useQ('prospection', ['pistes', status, campaign, search], (c) => listPistes(c.db, { status, campaign, search }));
  const rows = q.data ?? [];

  // Sélection : toujours restreinte aux pistes visibles avec les filtres actifs (AC-PRO-20).
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const visibleIds = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const sel = rows.filter((r) => selected.has(r.id));
  const eligibleSel = sel.filter((r) => r.eligibility.ok);
  const eligibleVisible = rows.filter((r) => r.eligibility.ok);
  useEffect(() => { setSelected((s) => new Set([...s].filter((x) => visibleIds.has(x)))); }, [visibleIds]);

  const qs = (p: URLSearchParams) => (p.toString() ? `?${p.toString()}` : '');
  const setFilter = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setSelected(new Set());
    setParams(p, { replace: true });
  };
  const open = (pid: number) => nav(`/prospection/pistes/${pid}${qs(params)}`);
  const close = () => nav(`/prospection/pistes${qs(params)}`);

  // Piste suivante : position mémorisée si la piste courante quitte la liste (validée, exclue).
  const lastIndex = useRef(0);
  const idx = openId ? rows.findIndex((r) => r.id === openId) : -1;
  if (idx >= 0) lastIndex.current = idx;
  const nextId = idx >= 0 ? rows[idx + 1]?.id ?? null : rows[lastIndex.current]?.id ?? null;
  const prevId = idx > 0 ? rows[idx - 1].id : idx < 0 && lastIndex.current > 0 ? rows[lastIndex.current - 1]?.id ?? null : null;

  const batch = async () => {
    const r = await run(() => validatePistes(ctx, eligibleSel.map((x) => x.id)), undefined, { invalidate: ['prospection', 'clients'] });
    if (!r) return;
    setSelected(new Set());
    const skipped = r.skipped.length + (sel.length - eligibleSel.length);
    toast(`${r.validated.length} piste(s) validée(s)${skipped ? ` · ${skipped} non validée(s) (bloquée ou doublon à résoudre)` : ''} · premiers messages à approuver, rien n’est envoyé`, 'success', r.skipped.map((x) => `${x.name} : ${x.reasons.join(' ')}`));
  };

  const campaignName = (cid: number | 'sans' | null) => (cid === 'sans' ? 'Sans campagne (historique)' : cid ? campaigns.data?.find((c) => c.id === cid)?.name ?? `Campagne ${cid}` : 'Toutes les campagnes');

  return (
    <>
      <ProsHead actions={<Link className="v-btn v-btn-secondary" to="/prospection/linkedin">Suivi LinkedIn</Link>} />
      <div className={`pro-split ${openId ? 'open' : ''}`}>
        <div className="pro-left">
          <form className="v-filters pro-filters" role="search" aria-label="Filtrer les pistes" onSubmit={(e) => { e.preventDefault(); setFilter('q', draft.trim() || null); }}>
            <label className="v-sr" htmlFor="pi-q">Rechercher une piste</label>
            <input id="pi-q" type="search" className="v-input v-fsearch" placeholder="Nom, ville, SIREN…" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft.trim() !== search && setFilter('q', draft.trim() || null)} />
            <label className="v-sr" htmlFor="pi-camp">Campagne</label>
            <select id="pi-camp" className="v-select" value={campaign == null ? '' : String(campaign)} onChange={(e) => setFilter('campagne', e.target.value || null)}>
              <option value="">Toutes les campagnes</option>
              {(campaigns.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="sans">Sans campagne (historique)</option>
            </select>
            <label className="v-sr" htmlFor="pi-st">Statut</label>
            <select id="pi-st" className="v-select" value={status} onChange={(e) => setFilter('statut', e.target.value === 'a_valider' ? null : e.target.value)}>
              {STATUSES.map((s) => <option key={s} value={s}>{PISTE_STATUS_LABELS[s]}</option>)}
            </select>
            <span className="pro-count" role="status" data-testid="pistes-count">
              {q.data ? `${rows.length} piste${rows.length > 1 ? 's' : ''} · ${PISTE_STATUS_LABELS[status].toLowerCase()} · ${campaignName(campaign)} · tri : score décroissant` : ''}
            </span>
          </form>

          {sel.length > 0 && (
            <div className="v-bulk" role="region" aria-label="Sélection">
              <span>
                <b>{sel.length} sélectionnée{sel.length > 1 ? 's' : ''}</b> · {eligibleSel.length} validable{eligibleSel.length > 1 ? 's' : ''}
                {sel.length - eligibleSel.length > 0 && <> · {sel.length - eligibleSel.length} bloquée(s) ou doublon à résoudre</>}
              </span>
              <span className="v-sp" />
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Tout désélectionner</Button>
              <Button variant="primary" size="sm" disabled={!eligibleSel.length} onClick={batch}>Valider {eligibleSel.length} piste{eligibleSel.length > 1 ? 's' : ''}</Button>
            </div>
          )}

          <QueryView q={q} empty={(d) => (d.length ? null : (
            search || campaign != null || status !== 'a_valider'
              ? <EmptyState title="Aucune piste avec ces filtres" icon={<SearchX className="v-i" aria-hidden="true" />} action={<Button onClick={() => { setSelected(new Set()); setParams({}, { replace: true }); }}>Effacer les filtres</Button>} />
              : <EmptyState title="Aucune piste à valider" icon={<UserRoundSearch className="v-i" aria-hidden="true" />}>Les pistes détectées et analysées par vos campagnes actives apparaissent ici, triées par score commercial.</EmptyState>
          ))}>
            {() => (
              <table className="v-tbl pro-tbl" aria-label="Pistes">
                <thead>
                  <tr>
                    <th scope="col" className="pro-sel">
                      <input type="checkbox" aria-label="Sélectionner toutes les pistes validables affichées" disabled={!eligibleVisible.length}
                        checked={eligibleVisible.length > 0 && eligibleVisible.every((r) => selected.has(r.id))}
                        onChange={(e) => setSelected(e.target.checked ? new Set(eligibleVisible.map((r) => r.id)) : new Set())} />
                    </th>
                    <th scope="col">Entreprise</th><th scope="col" className="v-num">Score</th><th scope="col">Catégorie</th>
                    <th scope="col">Raison principale</th><th scope="col">Campagne</th><th scope="col">Détectée</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={r.id === openId ? 'sel' : ''} aria-current={r.id === openId ? 'true' : undefined} data-testid={`piste-${r.id}`}>
                      <td className="pro-sel">
                        {r.eligibility.ok || selected.has(r.id)
                          ? <input type="checkbox" aria-label={`Sélectionner ${r.name}`} checked={selected.has(r.id)} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} />
                          : <span className="pro-lock" title={r.eligibility.reasons.join(' ')}><Lock size={13} aria-hidden="true" /><span className="v-sr">Non validable : {r.eligibility.reasons.join(' ')}</span></span>}
                      </td>
                      <td className="v-main-c">
                        <Link className="pro-open" to={`/prospection/pistes/${r.id}${qs(params)}`}>{r.name}</Link>
                        {r.dup === 'a_resoudre' && <span className="v-pill warn" style={{ marginLeft: 6 }}>Doublon possible</span>}
                        {r.city && <div className="v-faint v-sm">{r.city}</div>}
                      </td>
                      <td className="v-num"><span className="v-score-n">{r.score ?? '—'}</span></td>
                      <td><CategoryPill category={r.category} /></td>
                      <td className="v-sm" style={{ maxWidth: 320 }}>{r.mainReason}</td>
                      <td className="v-sm">{r.campaignName ?? <span className="v-faint">Sans campagne</span>}</td>
                      <td className="v-sm v-muted">{formatDate(r.detectedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </QueryView>
          <p className="v-faint v-sm" style={{ marginTop: 12 }}>{SCORE_RULE}.</p>
          <LegacyLink />
        </div>
        {openId && (
          <PistePanel
            key={openId}
            id={openId}
            position={idx >= 0 ? { index: idx + 1, total: rows.length } : null}
            nextId={nextId}
            prevId={prevId}
            onOpen={open}
            onClose={close}
          />
        )}
      </div>
    </>
  );
}
