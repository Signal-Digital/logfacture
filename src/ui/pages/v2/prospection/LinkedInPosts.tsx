/**
 * LinkedIn → Publications : suivi manuel (date, sujet, lien, format) et relevés
 * J+1, J+3, J+7 qui s'ajoutent sans écraser les précédents. Aucune API, aucun
 * scraping ; contacts entrants et rendez-vous sont saisis par vous.
 */
import { useState } from 'react';
import { ExternalLink, MoreHorizontal } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, IconButton, Menu, MenuItem, QueryView } from '../../../ds/components';
import {
  CHECKPOINTS, METRIC_FIELDS, METRIC_LABELS, POST_FORMATS, addMetrics, addPost, deleteMetrics, deletePost, listPosts,
  type Checkpoint, type MetricField, type Post, type PostFormat, type PostPeriod,
} from '@/domain/prospecting/linkedinPosts';
import { localStamp } from '@/domain/prospecting/linkedin';
import { formatDate } from '@/lib/format';

const INV = { invalidate: ['prospection' as const] };
const PERIODS: { key: PostPeriod; label: string }[] = [{ key: 'semaine', label: 'Semaine' }, { key: 'mois', label: 'Mois' }, { key: 'tout', label: 'Tout' }];
const today = () => localStamp().slice(0, 10);
const SHORT: Record<MetricField, string> = { impressions: 'Impr.', reactions: 'Réact.', comments: 'Comm.', reposts: 'Repub.', inbound_contacts: 'Contacts', rdv: 'RDV' };
const n = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('fr-FR'));

export function LinkedInPosts({ params, set }: { params: URLSearchParams; set: (k: string, v: string) => void }) {
  const { ctx, run, confirm, platform } = useApp();
  const period = (params.get('pub') as PostPeriod) || 'mois';
  const q = useQ('prospection', ['linkedin-posts', period], (c) => listPosts(c.db, period));
  const [adding, setAdding] = useState(false);
  const [measure, setMeasure] = useState<Post | null>(null);
  return (
    <>
      <div className="li-bar-f">
        <div role="group" aria-label="Période des publications" className="v-row" style={{ gap: 4 }}>
          {PERIODS.map((p) => <Button key={p.key} size="sm" variant={p.key === period ? 'primary' : 'secondary'} aria-pressed={p.key === period} onClick={() => set('pub', p.key === 'mois' ? '' : p.key)}>{p.label}</Button>)}
        </div>
        <span className="v-sp" />
        <Button variant="primary" onClick={() => setAdding(true)}>Ajouter une publication</Button>
      </div>
      <QueryView q={q}>
        {(d) => (
          <>
            <ul className="li-stats" aria-label={`Totaux des publications ${d.label}`} data-testid="linkedin-post-totals">
              <li><div className="l">Publications</div><div className="v">{d.totals.count}</div><div className="f">{d.totals.measured} avec relevé</div></li>
              {METRIC_FIELDS.map((f) => <li key={f}><div className="l">{METRIC_LABELS[f]}</div><div className="v">{n(d.totals[f])}</div></li>)}
            </ul>
            <p className="v-faint v-sm" style={{ margin: '-8px 0 12px' }}>Totaux {d.label} : somme du dernier relevé de chaque publication. Contacts et rendez-vous : saisis par vous, aucune attribution automatique.</p>
            {d.posts.length === 0 ? <EmptyState title="Aucune publication sur cette période">Ajoutez vos publications LinkedIn pour suivre leurs performances.</EmptyState> : (
              <table className="v-tbl li-tbl compact" aria-label="Publications LinkedIn">
                <colgroup><col style={{ width: 92 }} /><col />{METRIC_FIELDS.map((f) => <col key={f} style={{ width: f === 'inbound_contacts' ? 76 : 60 }} />)}<col style={{ width: 124 }} /><col style={{ width: 104 }} /></colgroup>
                <thead><tr><th scope="col">Date</th><th scope="col">Sujet</th>{METRIC_FIELDS.map((f) => <th key={f} scope="col" className="v-num" title={METRIC_LABELS[f]}><abbr title={METRIC_LABELS[f]} style={{ textDecoration: 'none' }}>{SHORT[f]}</abbr></th>)}<th scope="col">Relevés</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
                <tbody>
                  {d.posts.map((p) => (
                    <tr key={p.id}>
                      <td className="v-sm">{formatDate(p.published_on)}</td>
                      <td><span className="li-name">{p.subject}</span><span className="li-sub">{POST_FORMATS[p.format]}</span></td>
                      {METRIC_FIELDS.map((f) => <td key={f} className="v-num">{n(p.latest?.[f])}</td>)}
                      <td className="v-sm">{(['J+1', 'J+3', 'J+7'] as const).map((c) => <span key={c} style={{ marginRight: 6, color: p.metrics.some((m) => m.checkpoint === c) ? 'var(--success)' : 'var(--text-3)' }}>{c}</span>)}</td>
                      <td>
                        <div className="li-act">
                          <Button size="sm" onClick={() => setMeasure(p)}>Relevé</Button>
                          <Menu label={`Autres actions pour « ${p.subject} »`} width={220}
                            trigger={(t) => <IconButton label={`Autres actions pour « ${p.subject} »`} {...t}><MoreHorizontal size={14} aria-hidden="true" /></IconButton>}>
                            {(close) => (<>
                              {p.url && <MenuItem onSelect={() => { close(); void platform.openUrl(p.url!); }}><ExternalLink size={14} aria-hidden="true" />Ouvrir sur LinkedIn</MenuItem>}
                              <MenuItem onSelect={async () => {
                                close();
                                if (await confirm({ title: 'Supprimer la publication ?', message: 'La publication et tous ses relevés sont supprimés.', confirmLabel: 'Supprimer', danger: true }))
                                  await run(() => deletePost(ctx.db, p.id), 'Publication supprimée', INV);
                              }}>Supprimer…</MenuItem>
                            </>)}
                          </Menu>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </QueryView>
      {adding && <AddPost onClose={() => setAdding(false)} />}
      {measure && <MeasureDialog post={q.data?.posts.find((p) => p.id === measure.id) ?? measure} onClose={() => setMeasure(null)} />}
    </>
  );
}

function AddPost({ onClose }: { onClose: () => void }) {
  const { ctx, run } = useApp();
  const [f, setF] = useState({ published_on: today(), subject: '', url: '', format: 'texte' as PostFormat });
  const save = async () => {
    const id = await run(() => addPost(ctx.db, f), 'Publication enregistrée', INV);
    if (id) onClose();
  };
  return (
    <Dialog title="Ajouter une publication" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={f.subject.trim().length < 2} onClick={save}>Ajouter</Button></>}>
      <div className="li-fields">
        <div className="v-field"><label htmlFor="li-p-date">Date de publication</label><input id="li-p-date" type="date" className="v-input" max={today()} value={f.published_on} onChange={(e) => setF({ ...f, published_on: e.target.value })} /></div>
        <div className="v-field"><label htmlFor="li-p-format">Format</label>
          <select id="li-p-format" className="v-select" value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as PostFormat })}>
            {Object.entries(POST_FORMATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="v-field full"><label htmlFor="li-p-subject">Sujet</label><input id="li-p-subject" className="v-input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></div>
        <div className="v-field full"><label htmlFor="li-p-url">Lien LinkedIn (facultatif)</label><input id="li-p-url" className="v-input" placeholder="https://www.linkedin.com/posts/…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></div>
      </div>
    </Dialog>
  );
}

function MeasureDialog({ post, onClose }: { post: Post; onClose: () => void }) {
  const { ctx, run } = useApp();
  const next = (['J+1', 'J+3', 'J+7'] as const).find((c) => !post.metrics.some((m) => m.checkpoint === c)) ?? 'autre';
  const dateFor = (c: Checkpoint) => {
    const d = new Date(`${post.published_on}T12:00:00`);
    d.setDate(d.getDate() + (c === 'J+1' ? 1 : c === 'J+3' ? 3 : c === 'J+7' ? 7 : 0));
    const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return c === 'autre' || s > today() ? today() : s;
  };
  const [cp, setCp] = useState<Checkpoint>(next);
  const [day, setDay] = useState(dateFor(next));
  const [vals, setVals] = useState<Record<MetricField, string>>({ impressions: '', reactions: '', comments: '', reposts: '', inbound_contacts: '', rdv: '' });
  const save = async () => {
    const m = Object.fromEntries(METRIC_FIELDS.map((f) => [f, vals[f].trim() === '' ? null : Number(vals[f].replace(/\s/g, ''))])) as Record<MetricField, number | null>;
    const ok = await run(async () => { await addMetrics(ctx.db, post.id, { checkpoint: cp, measured_on: day, ...m }); return true; }, `Relevé ${cp} enregistré`, INV);
    if (ok) onClose();
  };
  return (
    <Dialog title={`Relevé · ${post.subject}`} size="lg" onClose={onClose} footer={<><Button onClick={onClose}>Fermer</Button><Button variant="primary" onClick={save}>Enregistrer le relevé</Button></>}>
      <div className="v-stack">
        <div className="li-fields">
          <div className="v-field"><label htmlFor="li-m-cp">Relevé</label>
            <select id="li-m-cp" className="v-select" value={cp} onChange={(e) => { const c = e.target.value as Checkpoint; setCp(c); setDay(dateFor(c)); }}>
              {CHECKPOINTS.map((c) => <option key={c} value={c} disabled={c !== 'autre' && post.metrics.some((m) => m.checkpoint === c)}>{c === 'autre' ? 'Autre date' : c}</option>)}
            </select>
          </div>
          <div className="v-field"><label htmlFor="li-m-date">Date du relevé</label><input id="li-m-date" type="date" className="v-input" min={post.published_on} max={today()} value={day} onChange={(e) => setDay(e.target.value)} /></div>
          {METRIC_FIELDS.map((f) => (
            <div className="v-field" key={f}><label htmlFor={`li-m-${f}`}>{METRIC_LABELS[f]}</label><input id={`li-m-${f}`} className="v-input" inputMode="numeric" value={vals[f]} onChange={(e) => setVals({ ...vals, [f]: e.target.value })} /></div>
          ))}
        </div>
        <p className="v-faint v-sm" style={{ margin: 0 }}>Valeurs cumulées lues sur LinkedIn à cette date. Chaque relevé s’ajoute aux précédents sans les écraser.</p>
        {post.metrics.length > 0 && (
          <table className="v-tbl li-tbl compact" aria-label="Relevés enregistrés">
            <thead><tr><th scope="col">Relevé</th><th scope="col">Date</th>{METRIC_FIELDS.map((f) => <th key={f} scope="col" className="v-num">{SHORT[f]}</th>)}<th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
            <tbody>{post.metrics.map((m) => (
              <tr key={m.id}><td>{m.checkpoint === 'autre' ? 'Autre' : m.checkpoint}</td><td className="v-sm">{formatDate(m.measured_on)}</td>
                {METRIC_FIELDS.map((f) => <td key={f} className="v-num">{n(m[f])}</td>)}
                <td><Button size="sm" variant="ghost" aria-label={`Supprimer le relevé ${m.checkpoint} du ${formatDate(m.measured_on)}`} onClick={() => run(() => deleteMetrics(ctx.db, m.id), 'Relevé supprimé', INV)}>Supprimer</Button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </Dialog>
  );
}
