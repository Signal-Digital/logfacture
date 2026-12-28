/** Étape 1 — Préparation : briefing sourcé (données de la base uniquement) et liste de préparation. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { QueryView } from '../../../ds/components';
import { formatDateTime } from '@/lib/format';
import { buildBrief, CHECKLIST, parseChecklist, setChecklistItem, updateSessionMeeting, type BriefItem, type SalesSession } from '@/domain/v2/studio';
import { studioPath, Unknown, useAutosave, useSave, useStudioRefresh } from './shared';
import type { StudioOpp } from './StudioPage';

function Items({ items, empty }: { items: BriefItem[]; empty: string }) {
  if (!items.length) return <p className="v-faint v-sm">{empty}</p>;
  return (
    <ul>
      {items.map((f, i) => (
        <li key={i}>{f.text} <span className="v-faint v-sm">— {f.source}</span></li>
      ))}
    </ul>
  );
}

export function PreparationStep({ opp, session }: { opp: StudioOpp; session: SalesSession }) {
  const brief = useQ('opportunites', ['studio', opp.id, 'brief'], (c) => buildBrief(c, opp.id));
  return (
    <div className="v-grid-2b">
      <QueryView q={brief}>
        {(b) => (
          <div className="v-brief">
            <section aria-labelledby="ss-facts">
              <div className="v-sec-h"><h3 id="ss-facts">Faits enregistrés</h3><span className="v-meta">chaque fait cite sa source</span></div>
              <Items items={b.facts} empty="Aucun fait enregistré." />
              {b.unknowns.length > 0 && (
                <div className="v-sm" style={{ marginTop: 8 }}>
                  <span className="v-faint">Inconnu à ce jour : </span>
                  {b.unknowns.map((u, i) => <span key={i}>{i > 0 && ' · '}<Unknown>{u}</Unknown></span>)}
                </div>
              )}
            </section>
            <section aria-labelledby="ss-said">
              <div className="v-sec-h"><h3 id="ss-said">Ce que le prospect a dit</h3></div>
              <Items items={b.said} empty="Aucun message du prospect enregistré." />
            </section>
            <section aria-labelledby="ss-audit">
              <div className="v-sec-h"><h3 id="ss-audit">Audit de présence numérique</h3></div>
              {b.audit.items.length ? <Items items={b.audit.items} empty="" /> : <p className="v-faint v-sm">{b.audit.note}</p>}
            </section>
            <section aria-labelledby="ss-hist">
              <div className="v-sec-h"><h3 id="ss-hist">Historique des échanges</h3><span className="v-meta">8 derniers</span></div>
              <Items items={b.history} empty="Aucun échange enregistré avec cette entreprise." />
            </section>
            <section aria-labelledby="ss-q">
              <div className="v-sec-h"><h3 id="ss-q">Questions recommandées</h3><span className="v-meta">sans IA, d’après les informations manquantes</span></div>
              <ul>{b.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
            </section>
            <section aria-labelledby="ss-obj">
              <div className="v-sec-h"><h3 id="ss-obj">Objections déjà rencontrées</h3></div>
              <Items items={b.previousObjections} empty="Aucune objection enregistrée lors d’une session précédente." />
            </section>
            {b.qualification && (
              <section aria-labelledby="ss-qual">
                <div className="v-sec-h"><h3 id="ss-qual">Qualification (phase 3)</h3><span className="v-meta">{b.qualification.status.qualified ? 'RDV qualifié' : 'non qualifié'}</span></div>
                {b.qualification.status.missing.length > 0 && <p className="v-sm v-muted">À compléter : {b.qualification.status.missing.join(' · ')}</p>}
                <p className="v-sm v-muted">Budget : {b.qualification.status.budget}</p>
              </section>
            )}
          </div>
        )}
      </QueryView>
      <aside className="v-stack">
        <MeetingPanel opp={opp} session={session} plannedAt={brief.data?.meeting ?? null} />
        <Checklist session={session} oppId={opp.id} />
        <Link className="v-btn v-btn-secondary" to={studioPath(opp.id, 'decouverte')} style={{ width: '100%' }}>Découverte<ChevronRight size={14} aria-hidden="true" /></Link>
      </aside>
    </div>
  );
}

function MeetingPanel({ session, plannedAt }: { opp: StudioOpp; session: SalesSession; plannedAt: { at: string | null; title: string; mode: string | null; location: string | null } | null }) {
  const { ctx, queryClient } = useApp();
  const [at, setAt] = useState(session.meeting_at ? session.meeting_at.slice(0, 16) : '');
  const [mode, setMode] = useState(session.mode ?? '');
  // Le rendez-vous de l'agenda suit la session : fiche opportunité, accueil et agenda sont rafraîchis.
  useAutosave({ at, mode }, async (v) => {
    await updateSessionMeeting(ctx.db, session.id, { meeting_at: v.at || null, mode: (v.mode || null) as SalesSession['mode'] });
    for (const k of ['opportunites', 'clients', 'accueil', 'messagerie']) void queryClient.invalidateQueries({ queryKey: [k] });
  });
  return (
    <div className="v-panel">
      <div className="v-panel-h"><b>Rendez-vous</b></div>
      <div className="v-panel-b v-stack">
        {plannedAt ? (
          <p className="v-sm v-muted">Planifié : {plannedAt.title}{plannedAt.at ? `, ${formatDateTime(plannedAt.at)}` : ''}{plannedAt.mode ? ` · ${plannedAt.mode}` : ''}{plannedAt.location ? ` · ${plannedAt.location}` : ''}</p>
        ) : (
          <p className="v-sm v-muted">Aucun rendez-vous planifié dans l’agenda pour cette opportunité.</p>
        )}
        <div className="v-field"><label htmlFor="ss-at">Date et heure de la session</label>
          <input id="ss-at" type="datetime-local" className="v-input" value={at} onChange={(e) => setAt(e.target.value)} />
        </div>
        <div className="v-field"><label htmlFor="ss-mode">Mode</label>
          <select id="ss-mode" className="v-select" value={mode} onChange={(e) => setMode(e.target.value as any)}>
            <option value="">Non précisé</option><option value="visio">Visio</option><option value="physique">En présentiel</option><option value="telephone">Téléphone</option>
          </select>
        </div>
        {session.meeting_at && <span className="v-cap v-faint">Enregistré : {formatDateTime(session.meeting_at)} · le rendez-vous de l’agenda est mis à jour</span>}
      </div>
    </div>
  );
}

function Checklist({ session, oppId }: { session: SalesSession; oppId: number }) {
  const { ctx } = useApp();
  const { track } = useSave();
  const refresh = useStudioRefresh();
  const [state, setState] = useState(() => parseChecklist(session));
  const toggle = async (key: string, done: boolean) => {
    setState((s) => ({ ...s, [key]: done }));
    await track(setChecklistItem(ctx.db, session.id, key, done));
    void refresh(oppId, 'progress');
  };
  const n = CHECKLIST.filter((c) => state[c.key]).length;
  return (
    <fieldset className="v-panel ss-fieldset">
      <legend className="v-panel-h ss-legend"><b>Prêt pour le rendez-vous</b><span className="v-cap v-faint">{n} sur {CHECKLIST.length}</span></legend>
      <div className="v-panel-b v-check-l">
        {CHECKLIST.map((c) => (
          <label key={c.key} className="v-c ss-check">
            <input type="checkbox" checked={!!state[c.key]} onChange={(e) => toggle(c.key, e.target.checked)} />
            <span>{c.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
