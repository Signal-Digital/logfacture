/** Étape 6 — Conclusion : compte rendu, qualification, objections, décisions, relances, propositions confirmées. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgeCheck, Copy, Plus, Trash2 } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, IconButton, QueryView } from '../../../ds/components';
import { formatEuro } from '@/lib/format';
import {
  applyAmountProposal, applyStageProposal, conclusionProposals, conclusionQualified, draftConclusion, saveConclusion, saveConclusionDraft, OUTCOMES,
  type Conclusion, type SalesSession,
} from '@/domain/v2/studio';
import { listOfferSnapshots, SNAPSHOT_REASONS } from '@/domain/v2/studioOffer';
import { FreshView, studioPath, useAutosave, useStudioRefresh } from './shared';
import type { StudioOpp } from './StudioPage';

export function ConclusionStep({ opp, session }: { opp: StudioOpp; session: SalesSession }) {
  const q = useQ('opportunites', ['studio', opp.id, 'conclusion', session.id], (c) => draftConclusion(c.db, session.id));
  return <FreshView q={q}>{(d) => <ConclusionForm key={session.id} opp={opp} session={session} initial={d} />}</FreshView>;
}

const CRITERIA: { key: keyof Conclusion['criteria']; label: string }[] = [
  { key: 'need', label: 'Besoin confirmé' },
  { key: 'decider', label: 'Décideur présent' },
  { key: 'budget', label: 'Budget confirmé par le prospect' },
  { key: 'deadline', label: 'Échéance connue' },
];

function ConclusionForm({ opp, session, initial }: { opp: StudioOpp; session: SalesSession; initial: Conclusion }) {
  const { ctx, run, confirm, toast } = useApp();
  const navigate = useNavigate();
  const refresh = useStudioRefresh();
  const [c, setC] = useState<Conclusion>(initial);
  const set = <K extends keyof Conclusion>(k: K, v: Conclusion[K]) => setC((x) => ({ ...x, [k]: v }));
  const qualified = conclusionQualified(c);
  // Brouillon conservé localement dans la session (sans créer de relance tant que l'on n'enregistre pas).
  useAutosave(c, async (v) => {
    await saveConclusionDraft(ctx.db, session.id, v);
    void refresh(opp.id, 'progress');
  }, 900);

  const [busy, setBusy] = useState(false);
  const save = async (complete: boolean) => {
    if (busy) return; // un seul enregistrement à la fois (double clic)
    setBusy(true);
    try {
      if (complete && !(await confirm({ title: 'Terminer la session ?', message: 'La conclusion est enregistrée, les relances datées sont créées et la session reste consultable dans l’historique. Elle ne sera plus modifiable.', confirmLabel: 'Terminer la session' }))) return;
      if (complete) {
        // Montant proposé et pas encore confirmé : la question est posée explicitement avant la clôture.
        const p = await conclusionProposals(ctx.db, session.id, qualified).catch(() => null);
        if (p?.amount && await confirm({
          title: 'Mettre à jour le montant de l’opportunité ?',
          message: `${p.amount.from ?? 'Montant inconnu'} → ${formatEuro(p.amount.to_cents)} HT (offre retenue, ponctuel)${p.amount.recurring_monthly_cents ? `, abonnement ${formatEuro(p.amount.recurring_monthly_cents)}/mois en plus` : ''}. « Annuler » conserve le montant actuel.`,
          confirmLabel: 'Mettre à jour le montant',
        })) await run(() => applyAmountProposal(ctx.db, session.id, p.amount!.to_cents), 'Montant mis à jour', { invalidate: ['opportunites'] });
      }
      const r = await run(() => saveConclusion(ctx.db, session.id, c, { complete }), complete ? 'Session terminée' : 'Conclusion enregistrée', { invalidate: ['opportunites', 'messagerie', 'accueil', 'clients'] });
      if (r) {
        setC(r);
        void refresh(opp.id);
        if (complete) navigate(studioPath(opp.id, 'historique'));
      }
    } finally {
      setBusy(false);
    }
  };

  const recap = [
    `Bonjour${opp.contact_name ? ` ${opp.contact_name}` : ''},`,
    '',
    'Merci pour notre échange. Voici ce que nous avons retenu :',
    c.decisions.trim() ? `— Décisions : ${c.decisions.trim()}` : null,
    c.next_steps.trim() ? `— Prochaines étapes : ${c.next_steps.trim()}` : null,
    '',
    'Bien cordialement,',
  ].filter((x) => x !== null).join('\n');

  return (
    <div className="v-grid-2b">
      <section aria-labelledby="ss-cr-h">
        <div className="v-sec-h"><h2 id="ss-cr-h">Compte rendu du rendez-vous</h2><span className="v-meta">pré-rempli depuis la découverte, sans IA</span></div>
        <label className="v-sr" htmlFor="ss-cr">Compte rendu</label>
        <textarea id="ss-cr" className="v-textarea ss-wide" rows={6} value={c.summary} onChange={(e) => set('summary', e.target.value)} />

        <fieldset className="ss-fieldset" style={{ marginTop: 20 }}>
          <legend className="v-sec-h ss-legend"><h2>Qualification</h2><span className="v-meta">{CRITERIA.filter((k) => c.criteria[k.key]).length} critères sur 4</span></legend>
          <div className="v-check-l">
            {CRITERIA.map((k) => (
              <label key={k.key} className="v-c ss-check">
                <input type="checkbox" checked={c.criteria[k.key]} onChange={(e) => set('criteria', { ...c.criteria, [k.key]: e.target.checked })} />
                <span>{k.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="v-field" style={{ marginTop: 8 }}><label htmlFor="ss-budget">Budget annoncé par le prospect (déclaratif)</label>
          <input id="ss-budget" className="v-input" value={c.budget_confirmed} onChange={(e) => set('budget_confirmed', e.target.value)} />
          <span className="v-help">Le critère « Budget » n’est retenu que si le prospect annonce une enveloppe. Une offre seulement présentée ne qualifie pas le RDV.</span>
        </div>
        {qualified && <div className="v-valid v-row"><BadgeCheck size={16} className="v-pos" aria-hidden="true" /><span><b>RDV qualifié</b> · 4 critères sur 4</span></div>}

        <div className="v-row v-wrap v-gap3" style={{ marginTop: 16, alignItems: 'stretch' }}>
          <div className="v-field" style={{ flex: 1, minWidth: 240 }}><label htmlFor="ss-objs">Objections</label>
            <textarea id="ss-objs" className="v-textarea" rows={3} value={c.objections} onChange={(e) => set('objections', e.target.value)} />
          </div>
          <div className="v-field" style={{ flex: 1, minWidth: 240 }}><label htmlFor="ss-decs">Décisions</label>
            <textarea id="ss-decs" className="v-textarea" rows={3} value={c.decisions} onChange={(e) => set('decisions', e.target.value)} />
          </div>
        </div>
        <div className="v-field" style={{ marginTop: 12 }}><label htmlFor="ss-next">Prochaines étapes</label>
          <textarea id="ss-next" className="v-textarea" rows={2} value={c.next_steps} onChange={(e) => set('next_steps', e.target.value)} />
        </div>
        <div className="v-field" style={{ marginTop: 12, maxWidth: 320 }}><label htmlFor="ss-outcome">Résultat</label>
          <select id="ss-outcome" className="v-select" value={c.outcome} onChange={(e) => set('outcome', e.target.value as Conclusion['outcome'])}>
            <option value="">{qualified ? 'Déduit : RDV qualifié' : 'Non précisé'}</option>
            {OUTCOMES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>

        <div className="v-sec-h" style={{ marginTop: 20 }}><h2>Relances</h2><span className="v-meta">activités datées créées à l’enregistrement</span></div>
        {c.follow_ups.map((f, i) => (
          <div key={i} className="v-row v-wrap v-gap3 ss-follow">
            <div className="v-field" style={{ flex: 2, minWidth: 220 }}><label htmlFor={`ss-f-t-${i}`}>Relance {i + 1}</label>
              <input id={`ss-f-t-${i}`} className="v-input" disabled={!!f.activity_id} value={f.title} onChange={(e) => set('follow_ups', c.follow_ups.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
            </div>
            <div className="v-field"><label htmlFor={`ss-f-d-${i}`}>Date</label>
              <input id={`ss-f-d-${i}`} type="date" className="v-input" disabled={!!f.activity_id} value={f.due_date} onChange={(e) => set('follow_ups', c.follow_ups.map((x, j) => (j === i ? { ...x, due_date: e.target.value } : x)))} />
            </div>
            {f.activity_id ? <span className="v-pill ok">créée</span> : <IconButton label={`Retirer la relance ${i + 1}`} onClick={() => set('follow_ups', c.follow_ups.filter((_, j) => j !== i))}><Trash2 size={16} aria-hidden="true" /></IconButton>}
          </div>
        ))}
        <Button size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => set('follow_ups', [...c.follow_ups, { title: 'Relancer', due_date: '' }])}>Ajouter une relance</Button>
      </section>

      <aside className="v-stack-l">
        <Proposals opp={opp} session={session} qualified={qualified} />
        <Snapshots oppId={opp.id} sessionId={session.id} />
        <section aria-labelledby="ss-recap-h">
          <div className="v-sec-h"><h2 id="ss-recap-h">Récapitulatif pour le prospect</h2></div>
          <pre className="ss-recap v-sm">{recap}</pre>
          <Button size="sm" icon={<Copy size={14} aria-hidden="true" />} onClick={async () => {
            try { await navigator.clipboard.writeText(recap); toast('Récapitulatif copié', 'success'); } catch { toast('Copie impossible : sélectionnez le texte manuellement.', 'error'); }
          }}>Copier le récapitulatif</Button>
          <p className="v-cap v-faint">Aucun envoi depuis cet écran : collez-le dans votre messagerie.</p>
        </section>
        <div className="v-row v-wrap" style={{ gap: 8 }}>
          <Button disabled={busy} onClick={() => save(false)}>Enregistrer la conclusion</Button>
          <Button variant="primary" disabled={busy} onClick={() => save(true)}>Terminer la session</Button>
        </div>
      </aside>
    </div>
  );
}

function Proposals({ opp, session, qualified }: { opp: StudioOpp; session: SalesSession; qualified: boolean }) {
  const { ctx, run, confirm } = useApp();
  const refresh = useStudioRefresh();
  const q = useQ('opportunites', ['studio', opp.id, 'proposals', session.id, qualified], (c) => conclusionProposals(c.db, session.id, qualified));
  const [ignored, setIgnored] = useState<string[]>([]);
  return (
    <section aria-labelledby="ss-prop-h">
      <div className="v-sec-h"><h2 id="ss-prop-h">Propositions</h2><span className="v-meta">appliquées seulement après confirmation</span></div>
      <QueryView q={q}>
        {(p) => (
          <>
            {p.stage && !ignored.includes('stage') && (
              <div className="v-prop">
                <div className="v-sm"><b>Étape</b> : {p.stage.from ?? '—'} → {p.stage.to.name}</div>
                <div className="v-row">
                  <Button size="sm" variant="ghost" onClick={() => setIgnored((x) => [...x, 'stage'])}>Ignorer</Button>
                  <Button size="sm" onClick={async () => {
                    if (!(await confirm({ title: 'Changer l’étape de l’opportunité ?', message: `${p.stage!.from ?? '—'} → ${p.stage!.to.name}`, confirmLabel: 'Confirmer' }))) return;
                    await run(() => applyStageProposal(ctx.db, session.id, p.stage!.to.id), 'Étape mise à jour', { invalidate: ['opportunites'] });
                    void refresh(opp.id);
                  }}>Confirmer</Button>
                </div>
              </div>
            )}
            {p.amount && !ignored.includes('amount') && (
              <div className="v-prop">
                <div className="v-sm"><b>Montant</b> : {p.amount.from ?? 'inconnu'} → {formatEuro(p.amount.to_cents)} HT{p.amount.recurring_monthly_cents ? ` + abonnement ${formatEuro(p.amount.recurring_monthly_cents)}/mois` : ''}</div>
                <div className="v-row">
                  <Button size="sm" variant="ghost" onClick={() => setIgnored((x) => [...x, 'amount'])}>Ignorer</Button>
                  <Button size="sm" onClick={async () => {
                    if (!(await confirm({ title: 'Mettre à jour le montant de l’opportunité ?', message: `${p.amount!.from ?? 'inconnu'} → ${formatEuro(p.amount!.to_cents)} HT (offre retenue, ponctuel)`, confirmLabel: 'Confirmer' }))) return;
                    await run(() => applyAmountProposal(ctx.db, session.id, p.amount!.to_cents), 'Montant mis à jour', { invalidate: ['opportunites'] });
                    void refresh(opp.id);
                  }}>Confirmer</Button>
                </div>
              </div>
            )}
            {(!p.stage || ignored.includes('stage')) && (!p.amount || ignored.includes('amount')) && <p className="v-sm v-faint">Aucune proposition en attente.</p>}
            <p className="v-cap v-faint">« Devis envoyé » n’est proposé qu’après l’envoi réel du devis.</p>
          </>
        )}
      </QueryView>
    </section>
  );
}

function Snapshots({ oppId, sessionId }: { oppId: number; sessionId: number }) {
  const q = useQ('opportunites', ['studio', oppId, 'snapshots', sessionId], (c) => listOfferSnapshots(c.db, sessionId));
  return (
    <section aria-labelledby="ss-snap-h">
      <div className="v-sec-h"><h2 id="ss-snap-h">Offre montrée</h2><span className="v-meta">instantanés non modifiables</span></div>
      <QueryView q={q}>
        {(rows) => rows.length ? (
          <ul className="ss-snaps v-sm">
            {rows.slice(0, 4).map((r) => {
              const j = JSON.parse(r.snapshot_json);
              return <li key={r.id}>{SNAPSHOT_REASONS[r.reason]} · « {j.label} » · {formatEuro(j.summary.ht_cents)} HT <span className="v-faint v-cap">· {new Date(r.created_at).toLocaleString('fr-FR')} · empreinte {r.snapshot_sha256.slice(0, 8)}…</span></li>;
            })}
          </ul>
        ) : <p className="v-sm v-faint">Aucun instantané pour l’instant : il est enregistré à l’affichage en vue client plein écran, à la préparation du devis et à la conclusion.</p>}
      </QueryView>
    </section>
  );
}
