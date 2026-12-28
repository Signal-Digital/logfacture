/** Étape 2 — Découverte : champs fixes (phase 3) et questionnaire configurable, sauvegarde automatique. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CornerDownRight, Lock, Plus, Settings2, Trash2 } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, IconButton } from '../../../ds/components';
import {
  FIXED_FIELDS, FIXED_PREFIX, discoveryText, getDiscovery, parseChoice, saveAnswer, saveDiscoveryQuestions, savePrivateNote,
  type DiscoveryQuestion, type DiscoveryState, type QuestionKind, type SalesSession,
} from '@/domain/v2/studio';
import { FreshView, studioPath, Unknown, useAutosave, useStudioRefresh } from './shared';
import type { StudioOpp } from './StudioPage';

export function DiscoveryStep({ opp, session }: { opp: StudioOpp; session: SalesSession }) {
  const q = useQ('opportunites', ['studio', opp.id, 'discovery', session.id], (c) => getDiscovery(c.db, session.id));
  const [version, setVersion] = useState(0);
  return (
    <FreshView q={q}>
      {(d) => <DiscoveryForm key={`${session.id}-${version}`} opp={opp} session={session} initial={d} onQuestionsChanged={() => setVersion((v) => v + 1)} />}
    </FreshView>
  );
}

function DiscoveryForm({ opp, session, initial, onQuestionsChanged }: { opp: StudioOpp; session: SalesSession; initial: DiscoveryState; onQuestionsChanged: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    const a: Record<string, string> = { ...initial.answers };
    for (const f of FIXED_FIELDS) a[FIXED_PREFIX + f.key] = initial.fixed[f.key] ?? (f.kind === 'decision' ? 'inconnu' : '');
    return a;
  });
  const [editing, setEditing] = useState(false);
  const set = (k: string, v: string) => setAnswers((a) => ({ ...a, [k]: v }));
  const questions = initial.questions;
  const answeredCount = Object.entries(answers).filter(([, v]) => v.trim() && v !== '[]' && v !== 'inconnu').length;
  const state: DiscoveryState = { ...initial, answers, fixed: Object.fromEntries(FIXED_FIELDS.map((f) => [f.key, answers[FIXED_PREFIX + f.key]])) };
  const budget = parseChoice(answers.budget)[0] || answers[FIXED_PREFIX + 'budget'];

  return (
    <div className="v-grid-2b">
      <div>
        <div className="v-row v-wrap" style={{ marginBottom: 4 }}>
          <h2>Découverte</h2>
          <span className="v-faint v-sm">{answeredCount} réponse(s) sur {initial.total} · enregistrement automatique</span>
          <span className="v-sp" />
          <Button size="sm" variant="ghost" icon={<Settings2 size={14} aria-hidden="true" />} onClick={() => setEditing(true)}>Personnaliser le questionnaire</Button>
        </div>

        <section aria-labelledby="ss-fixed" className="ss-block">
          <div className="v-sec-h"><h3 id="ss-fixed">Qualification du rendez-vous</h3>
            <span className="v-meta">{initial.linkedToCandidate ? 'reprise dans la fiche de la piste (phase 3)' : 'opportunité sans piste de prospection : enregistrée dans la session'}</span>
          </div>
          <div className="ss-fixed-grid">
            {FIXED_FIELDS.map((f) => f.kind === 'decision' ? (
              <AnswerField key={f.key} sessionId={session.id} oppId={opp.id} k={FIXED_PREFIX + f.key} value={answers[FIXED_PREFIX + f.key]} onChange={set}>
                {(id, value, onChange) => (
                  <div className="v-field"><label htmlFor={id}>{f.label}</label>
                    <select id={id} className="v-select" value={value} onChange={(e) => onChange(e.target.value)}>
                      <option value="inconnu">Inconnu</option><option value="oui">Oui</option><option value="non">Non (identifier le décideur)</option>
                    </select>
                  </div>
                )}
              </AnswerField>
            ) : (
              <AnswerField key={f.key} sessionId={session.id} oppId={opp.id} k={FIXED_PREFIX + f.key} value={answers[FIXED_PREFIX + f.key]} onChange={set}>
                {(id, value, onChange) => (
                  <div className="v-field"><label htmlFor={id}>{f.label}</label>
                    <input id={id} className="v-input" value={value} onChange={(e) => onChange(e.target.value)} />
                  </div>
                )}
              </AnswerField>
            ))}
          </div>
        </section>

        <section aria-labelledby="ss-questions">
          <h3 id="ss-questions" className="v-sr">Questionnaire</h3>
          {questions.map((qq, i) => (
            <AnswerField key={qq.key} sessionId={session.id} oppId={opp.id} k={qq.key} value={answers[qq.key] ?? ''} onChange={set}>
              {(id, value, onChange) => <Question n={i + 1} q={qq} id={id} value={value} onChange={onChange} />}
            </AnswerField>
          ))}
        </section>

        <PrivateNote sessionId={session.id} initial={initial.privateNote} />
        <div className="v-row" style={{ gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Link className="v-btn v-btn-primary" to={studioPath(opp.id, 'presentation')}>Continuer vers la présentation</Link>
        </div>
      </div>
      <aside className="v-stack">
        <div className="v-panel">
          <div className="v-panel-h"><b>Résumé pour l’offre</b></div>
          <div className="v-panel-b v-sm v-stack">
            <div><span className="v-faint">Besoin</span><div>{answers[FIXED_PREFIX + 'need'] || <Unknown>non renseigné</Unknown>}</div></div>
            <div><span className="v-faint">Objectif</span><div>{parseChoice(answers.objectif).join(', ') || <Unknown>non renseigné</Unknown>}</div></div>
            <div><span className="v-faint">Budget</span><div>{budget || <Unknown>non renseigné</Unknown>}</div></div>
            <div><span className="v-faint">Délai</span><div>{parseChoice(answers.delai)[0] || answers[FIXED_PREFIX + 'deadline'] || <Unknown>non renseigné</Unknown>}</div></div>
            <Link className="v-btn v-btn-secondary v-btn-sm" to={studioPath(opp.id, 'offre')} style={{ width: '100%' }}>Aller à l’offre</Link>
          </div>
        </div>
        <div className="v-subtle v-sm v-muted">
          Les étapes sont libres : vous pouvez configurer l’offre puis revenir ici, dans n’importe quel ordre. Tout est enregistré en continu.
          {discoveryText(state) ? '' : ' Aucune réponse pour l’instant.'}
        </div>
      </aside>
      {editing && <QuestionsDialog questions={questions} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onQuestionsChanged(); }} />}
    </div>
  );
}

/** Champ de réponse enregistré automatiquement (pause de saisie). */
function AnswerField({ sessionId, oppId, k, value, onChange, children }: {
  sessionId: number; oppId: number; k: string; value: string; onChange: (k: string, v: string) => void;
  children: (id: string, value: string, onChange: (v: string) => void) => JSX.Element;
}) {
  const { ctx } = useApp();
  const refresh = useStudioRefresh();
  useAutosave(value, async (v) => { await saveAnswer(ctx.db, sessionId, k, v); void refresh(oppId, 'progress'); void refresh(oppId, 'discovery'); });
  return children(`ss-a-${k.replace(/\W/g, '-')}`, value, (v) => onChange(k, v));
}

function Question({ n, q, id, value, onChange }: { n: number; q: DiscoveryQuestion; id: string; value: string; onChange: (v: string) => void }) {
  const head = (
    <div className="v-q-h">
      <span className="v-n" aria-hidden="true">{n}</span>
      {q.kind === 'texte' ? <label htmlFor={id}><b>{q.label}</b></label> : <b id={`${id}-l`}>{q.label}</b>}
      {q.feeds && <span className="v-to"><CornerDownRight size={12} aria-hidden="true" />repris dans {q.feeds}</span>}
    </div>
  );
  if (q.kind === 'texte') {
    return <div className="v-q">{head}<input id={id} className="v-input ss-wide" value={value} onChange={(e) => onChange(e.target.value)} /></div>;
  }
  const sel = parseChoice(value);
  const toggle = (o: string) => {
    if (q.kind === 'choix') onChange(sel[0] === o ? '' : JSON.stringify([o]));
    else onChange(JSON.stringify(sel.includes(o) ? sel.filter((x) => x !== o) : [...sel, o]));
  };
  return (
    <div className="v-q">
      {head}
      <div className="v-chips" role="group" aria-labelledby={`${id}-l`}>
        {(q.options ?? []).map((o) => (
          <button key={o} type="button" className={`v-chip ss-chip ${sel.includes(o) ? 'on' : ''}`} aria-pressed={sel.includes(o)} onClick={() => toggle(o)}>{o}</button>
        ))}
      </div>
      <span className="v-cap v-faint">{q.kind === 'choix' ? 'un seul choix' : 'plusieurs choix possibles'}</span>
    </div>
  );
}

function PrivateNote({ sessionId, initial }: { sessionId: number; initial: string }) {
  const { ctx } = useApp();
  const [v, setV] = useState(initial);
  const refresh = useStudioRefresh();
  useAutosave(v, async (x) => { await savePrivateNote(ctx.db, sessionId, x); void refresh(); });
  return (
    <div className="v-field" style={{ marginTop: 16 }}>
      <label htmlFor="ss-note"><Lock size={12} aria-hidden="true" /> Notes libres (privées, jamais affichées en vue client)</label>
      <textarea id="ss-note" className="v-textarea" rows={3} value={v} onChange={(e) => setV(e.target.value)} />
    </div>
  );
}

const KIND_LABELS: Record<QuestionKind, string> = { texte: 'Texte libre', choix: 'Un seul choix', choix_multiple: 'Plusieurs choix' };

function QuestionsDialog({ questions, onClose, onSaved }: { questions: DiscoveryQuestion[]; onClose: () => void; onSaved: () => void }) {
  const { ctx, run } = useApp();
  const [list, setList] = useState(() => questions.map((q) => ({ ...q, optionsText: (q.options ?? []).join(', ') })));
  const upd = (i: number, p: Partial<(typeof list)[number]>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const save = async () => {
    const ok = await run(async () => {
      await saveDiscoveryQuestions(ctx.db, list.map(({ optionsText, ...q }) => ({ ...q, options: q.kind === 'texte' ? undefined : optionsText.split(',').map((s) => s.trim()).filter(Boolean) })));
      return true;
    }, 'Questionnaire enregistré', { invalidate: ['opportunites'] });
    if (ok) onSaved();
  };
  return (
    <Dialog title="Questionnaire de découverte" size="lg" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer le questionnaire</Button></>}>
      <p className="v-sm v-muted" style={{ marginTop: 0 }}>S’applique à toutes les sessions. Les réponses déjà enregistrées sont conservées.</p>
      <ol className="ss-qedit">
        {list.map((q, i) => (
          <li key={i} className="v-row v-wrap v-gap3">
            <div className="v-field" style={{ flex: 2, minWidth: 220 }}><label htmlFor={`qe-l-${i}`}>Question {i + 1}</label>
              <input id={`qe-l-${i}`} className="v-input" value={q.label} onChange={(e) => upd(i, { label: e.target.value })} />
            </div>
            <div className="v-field" style={{ flex: 1, minWidth: 140 }}><label htmlFor={`qe-k-${i}`}>Type</label>
              <select id={`qe-k-${i}`} className="v-select" value={q.kind} onChange={(e) => upd(i, { kind: e.target.value as QuestionKind })}>
                {(Object.keys(KIND_LABELS) as QuestionKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
              </select>
            </div>
            {q.kind !== 'texte' && (
              <div className="v-field" style={{ flex: 2, minWidth: 220 }}><label htmlFor={`qe-o-${i}`}>Choix (séparés par des virgules)</label>
                <input id={`qe-o-${i}`} className="v-input" value={q.optionsText} onChange={(e) => upd(i, { optionsText: e.target.value })} />
              </div>
            )}
            <IconButton label={`Retirer la question ${i + 1}`} onClick={() => setList((l) => l.filter((_, j) => j !== i))}><Trash2 size={16} aria-hidden="true" /></IconButton>
          </li>
        ))}
      </ol>
      <Button size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setList((l) => [...l, { key: '', label: '', kind: 'texte', optionsText: '' }])}>Ajouter une question</Button>
    </Dialog>
  );
}
