/** Modèles de projets (V2) : « Site vitrine » intégré, modèles existants et personnalisés. Maquette : projetsModeles(). */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, Info, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, IconButton, PageHeader, Pill, QueryView } from '../../../ds/components';
import { deleteTemplate, listTemplates, saveTemplate, templateDuration, templateEstimate, type TemplateDef, type TemplateTaskDef } from '@/domain/v2/projects';
import { formatMinutes, parseDuration } from '@/domain/v2/time';
import { NewProjectDialog } from './NewProjectDialog';
import './projets.css';

export function ProjectTemplatesPage() {
  const q = useQ('projets', ['modeles'], (c) => listTemplates(c.db));
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<TemplateDef | 'new' | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const { ctx, run, confirm } = useApp();
  return (
    <div className="pj">
      <PageHeader title="Modèles de projets" sub="Un modèle crée d’un coup les jalons, les tâches estimées et les livrables d’un projet ; rien n’est ressaisi."
        actions={<Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setEditing('new')}>Nouveau modèle</Button>} />
      <QueryView q={q}>
        {(tpls) => {
          const sel = tpls.find((t) => t.key === params.get('modele')) ?? tpls[0];
          const est = templateEstimate(sel);
          return (
            <div className="v-split-l">
              <nav className="v-tpl-l" aria-label="Modèles">
                {tpls.map((t) => (
                  <button key={t.key} type="button" className={`v-tpl pj-tpl ${t.key === sel.key ? 'sel' : ''}`} aria-current={t.key === sel.key ? 'true' : undefined} onClick={() => setParams({ modele: t.key }, { replace: true })}>
                    <b>{t.name}</b>
                    <span className="v-cap v-faint">{t.tasks.length} tâches · {templateDuration(t)} jours</span>
                    {t.builtin && <Pill tone="info">intégré</Pill>}
                  </button>
                ))}
              </nav>
              <section aria-labelledby="tpl-h">
                <div className="v-sec-h">
                  <h2 id="tpl-h">{sel.name}</h2>
                  <span className="v-meta">{sel.builtin ? 'modèle intégré, non modifiable (dupliquez-le pour l’adapter)' : 'modèle enregistré'}</span>
                  <span className="v-act v-row">
                    <Button size="sm" onClick={() => setCreating(sel.key)}>Créer un projet</Button>
                    {sel.builtin
                      ? <Button size="sm" icon={<Copy size={14} aria-hidden="true" />} onClick={() => setEditing({ ...sel, key: '', id: null, builtin: false, name: `${sel.name} (copie)` })}>Dupliquer</Button>
                      : <>
                        <Button size="sm" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => setEditing(sel)}>Modifier</Button>
                        <IconButton label={`Supprimer le modèle « ${sel.name} »`} onClick={async () => {
                          if (await confirm({ title: `Supprimer le modèle « ${sel.name} » ?`, message: 'Les projets déjà créés avec ce modèle ne sont pas modifiés.', confirmLabel: 'Supprimer', danger: true })) {
                            await run(() => deleteTemplate(ctx.db, sel.id!), 'Modèle supprimé', { invalidate: ['projets'] });
                            setParams({}, { replace: true });
                          }
                        }}><Trash2 size={16} aria-hidden="true" /></IconButton>
                      </>}
                  </span>
                </div>
                {sel.description && <p className="v-muted v-sm">{sel.description}</p>}
                <table className="v-tbl compact" aria-label={`Tâches du modèle ${sel.name}`}>
                  <thead><tr><th scope="col" className="num">Jour</th><th scope="col">Tâche</th><th scope="col">Jalon</th><th scope="col" className="num">Temps estimé</th></tr></thead>
                  <tbody>
                    {sel.tasks.map((k, i) => (
                      <tr key={i}>
                        <td className="v-num v-faint">{k.offset_days ? `+${k.offset_days}` : '0'}</td>
                        <td className="main-c">{k.title}{k.subtasks?.length ? <span className="v-sub">{k.subtasks.length} sous-tâches : {k.subtasks.join(', ')}</span> : null}</td>
                        <td>{k.milestone ? <Pill>{k.milestone}</Pill> : null}</td>
                        <td className="v-num">{k.estimate_minutes == null ? <span className="v-faint">non estimé</span> : formatMinutes(k.estimate_minutes)}</td>
                      </tr>
                    ))}
                    <tr className="tot"><td /><td className="main-c">Total</td><td /><td className="v-num v-strong">{est == null ? 'non estimé' : formatMinutes(est)}</td></tr>
                  </tbody>
                </table>
                <div className="v-banner info pj-mt"><Info className="v-i" size={16} aria-hidden="true" />
                  <span>Temps estimés proposés : à valider par vous ; ils servent au planning et à la rentabilité estimée, jamais à un résultat garanti.</span></div>
                <div className="v-sec-h"><h3>Jalons</h3></div>
                {sel.milestones.length ? <div className="v-chips">{sel.milestones.map((m) => <span key={m.name} className="v-chip pj-chip">{m.name} · J+{m.offset_days}</span>)}</div> : <p className="v-sm v-faint">Aucun jalon (modèle antérieur à la V2 : ajoutez-en en le modifiant).</p>}
                <div className="v-sec-h pj-mt-l"><h3>Livrables par défaut</h3></div>
                {sel.deliverables.length ? <div className="v-chips">{sel.deliverables.map((d) => <span key={d} className="v-chip pj-chip">{d}</span>)}</div> : <p className="v-sm v-faint">Aucun livrable.</p>}
              </section>
            </div>
          );
        }}
      </QueryView>
      {editing && <TemplateEditor tpl={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => setParams({ modele: `db:${id}` }, { replace: true })} />}
      {creating && <NewProjectDialog presetTemplate={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

type Row = { title: string; offset: string; milestone: string; estimate: string; subtasks: string };

function TemplateEditor({ tpl, onClose, onSaved }: { tpl: TemplateDef | null; onClose: () => void; onSaved: (id: number) => void }) {
  const { ctx, run } = useApp();
  const [name, setName] = useState(tpl?.name ?? '');
  const [service, setService] = useState(tpl?.service_type ?? '');
  const [milestones, setMilestones] = useState((tpl?.milestones ?? []).map((m) => `${m.name} ; ${m.offset_days}`).join('\n'));
  const [deliverables, setDeliverables] = useState((tpl?.deliverables ?? []).join('\n'));
  const [rows, setRows] = useState<Row[]>((tpl?.tasks ?? [{ title: '', offset_days: 0, milestone: null, estimate_minutes: null }]).map((k) => ({ title: k.title, offset: String(k.offset_days), milestone: k.milestone ?? '', estimate: k.estimate_minutes == null ? '' : formatMinutes(k.estimate_minutes), subtasks: (k.subtasks ?? []).join(' ; ') })));
  const ms = milestones.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [n, d] = l.split(';'); return { name: n.trim(), offset_days: Math.max(0, Number(d?.trim()) || 0) }; });
  const badEstimate = rows.some((r) => r.estimate.trim() && parseDuration(r.estimate) == null);
  const valid = name.trim() !== '' && !badEstimate;
  const set = (i: number, k: keyof Row, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    const tasks: TemplateTaskDef[] = rows.filter((r) => r.title.trim()).map((r) => ({ title: r.title, offset_days: Math.max(0, Number(r.offset) || 0), milestone: r.milestone || null, estimate_minutes: r.estimate.trim() ? parseDuration(r.estimate) : null, subtasks: r.subtasks.split(';').map((x) => x.trim()).filter(Boolean) }));
    const id = await run(() => saveTemplate(ctx.db, { id: tpl?.id ?? null, name, description: tpl?.description ?? null, service_type: service || null, milestones: ms, deliverables: deliverables.split('\n'), tasks }), 'Modèle enregistré', { invalidate: ['projets'] });
    if (id) { onSaved(id); onClose(); }
  };
  return (
    <Dialog size="lg" title={tpl?.id ? `Modifier « ${tpl.name} »` : 'Nouveau modèle'} onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Enregistrer le modèle</Button></>}>
      <div className="v-stack">
        <div className="v-row v-gap3">
          <div className="v-field" style={{ flex: 2 }}><label htmlFor="te-name">Nom du modèle</label><input id="te-name" className="v-input" value={name} onChange={(e) => setName(e.target.value)} data-autofocus /></div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="te-svc">Type de prestation</label><input id="te-svc" className="v-input" value={service} onChange={(e) => setService(e.target.value)} placeholder="ex. Site Internet" /></div>
        </div>
        <div className="v-row v-gap3 pj-top">
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="te-ms">Jalons (un par ligne : nom ; jour)</label>
            <textarea id="te-ms" className="v-textarea pj-ta" value={milestones} onChange={(e) => setMilestones(e.target.value)} placeholder={'Cadrage ; 0\nMise en ligne ; 35'} /></div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="te-dl">Livrables (un par ligne)</label>
            <textarea id="te-dl" className="v-textarea pj-ta" value={deliverables} onChange={(e) => setDeliverables(e.target.value)} placeholder={'Maquette\nSite en ligne'} /></div>
        </div>
        <table className="v-tbl compact pj-edit-tbl" aria-label="Tâches du modèle">
          <thead><tr><th scope="col">Tâche</th><th scope="col">Jour</th><th scope="col">Jalon</th><th scope="col">Temps estimé</th><th scope="col">Sous-tâches (séparées par ;)</th><th scope="col"><span className="v-sr">Retirer</span></th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td><input className="v-input" aria-label={`Tâche ${i + 1} : intitulé`} value={r.title} onChange={(e) => set(i, 'title', e.target.value)} /></td>
                <td><input className="v-input pj-w-s" aria-label={`Tâche ${i + 1} : jour`} inputMode="numeric" value={r.offset} onChange={(e) => set(i, 'offset', e.target.value)} /></td>
                <td><select className="v-select" aria-label={`Tâche ${i + 1} : jalon`} value={r.milestone} onChange={(e) => set(i, 'milestone', e.target.value)}>
                  <option value="">Aucun</option>{ms.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
                </select></td>
                <td><input className="v-input pj-w-m" aria-label={`Tâche ${i + 1} : temps estimé`} aria-invalid={!!r.estimate.trim() && parseDuration(r.estimate) == null} value={r.estimate} onChange={(e) => set(i, 'estimate', e.target.value)} placeholder="ex. 1 h 30" /></td>
                <td><input className="v-input" aria-label={`Tâche ${i + 1} : sous-tâches`} value={r.subtasks} onChange={(e) => set(i, 'subtasks', e.target.value)} /></td>
                <td><IconButton label={`Retirer la tâche ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><X size={14} aria-hidden="true" /></IconButton></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div><Button size="sm" variant="ghost" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setRows((rs) => [...rs, { title: '', offset: rs.length ? rs[rs.length - 1].offset : '0', milestone: '', estimate: '', subtasks: '' }])}>Ajouter une tâche</Button></div>
        {badEstimate && <p className="v-cap v-err-t" role="alert">Une durée estimée est illisible (ex. 1 h 30, 90 min, 1,5).</p>}
      </div>
    </Dialog>
  );
}
