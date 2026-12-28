/** Historique des sessions Sales Studio d'une opportunité (consultation, lecture seule). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQ } from '../../../core/app';
import { EmptyState, QueryView } from '../../../ds/components';
import { formatDate, formatDateTime, formatEuro } from '@/lib/format';
import { getDiscovery, listSessions, OUTCOMES, parseChoice, parseConclusion, FIXED_FIELDS, SESSION_STATUS_LABELS, STUDIO_STEPS, type SessionListRow } from '@/domain/v2/studio';
import { listOfferSnapshots, SNAPSHOT_REASONS } from '@/domain/v2/studioOffer';
import { StudioHeader, studioPath } from './shared';
import type { StudioOpp } from './StudioPage';
import './studio.css';

export function StudioHistory({ opp }: { opp: StudioOpp }) {
  const q = useQ('opportunites', ['studio', opp.id, 'sessions'], (c) => listSessions(c.db, { opportunityId: opp.id }));
  const [sel, setSel] = useState<number | null>(null);
  return (
    <div className="ss-page">
      <StudioHeader session={null} opp={opp} actions={<Link className="v-btn v-btn-secondary" to={studioPath(opp.id)}>Retour à la session</Link>} />
      <div className="v-sec-h"><h2>Historique des sessions</h2><span className="v-meta">sessions de cette opportunité, saisies conservées</span></div>
      <QueryView q={q} empty={(rows) => (rows.length ? null : <EmptyState title="Aucune session pour cette opportunité">Démarrez une session depuis l’opportunité avec « Préparer le rendez-vous ».</EmptyState>)}>
        {(rows) => {
          const cur = rows.find((r) => r.id === sel) ?? rows[0];
          return (
            <div className="v-grid-2b hist">
              <section>
                <table className="v-tbl" aria-label="Sessions Sales Studio">
                  <thead><tr><th scope="col">Démarrée le</th><th scope="col">Statut</th><th scope="col">Dernière étape</th><th scope="col">Résultat</th><th scope="col">Devis</th><th scope="col"><span className="v-sr">Détail</span></th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className={r.id === cur.id ? 'sel' : ''}>
                        <td className="main-c">{formatDateTime(r.created_at)}</td>
                        <td>{SESSION_STATUS_LABELS[r.status]}{r.completed_at ? <span className="v-sub">le {formatDate(r.completed_at)}</span> : null}</td>
                        <td>{STUDIO_STEPS.find((s) => s.key === r.current_step)?.label ?? '—'}</td>
                        <td>{OUTCOMES.find((o) => o.key === r.outcome)?.label ?? <span className="v-faint">—</span>}</td>
                        <td>{r.quote_number ? <Link to={`/facturation/devis/${r.quote_id}`}>{r.quote_number}</Link> : <span className="v-faint">—</span>}</td>
                        <td><button type="button" className="v-btn v-btn-ghost v-btn-sm" aria-pressed={r.id === cur.id} onClick={() => setSel(r.id)}>Voir le détail<span className="v-sr"> de la session du {formatDateTime(r.created_at)}</span></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <aside className="v-stack-l"><SessionDetail key={cur.id} row={cur} /></aside>
            </div>
          );
        }}
      </QueryView>
    </div>
  );
}

function SessionDetail({ row }: { row: SessionListRow }) {
  const q = useQ('opportunites', ['studio', row.opportunity_id, 'detail', row.id], async (c) => ({
    discovery: await getDiscovery(c.db, row.id),
    snapshots: await listOfferSnapshots(c.db, row.id),
  }));
  const c = parseConclusion(row.conclusion_json);
  return (
    <>
      <section aria-labelledby="ss-hd-h">
        <div className="v-sec-h"><h2 id="ss-hd-h">Session du {formatDate(row.created_at)}</h2></div>
        <dl className="v-kv">
          <dt>Statut</dt><dd>{SESSION_STATUS_LABELS[row.status]}</dd>
          <dt>Rendez-vous</dt><dd>{row.meeting_at ? formatDateTime(row.meeting_at) : '—'}</dd>
          <dt>Compte rendu</dt><dd className="ss-pre">{c.summary || '—'}</dd>
          <dt>Objections</dt><dd className="ss-pre">{c.objections || '—'}</dd>
          <dt>Décisions</dt><dd className="ss-pre">{c.decisions || '—'}</dd>
          <dt>Prochaines étapes</dt><dd className="ss-pre">{c.next_steps || '—'}</dd>
          <dt>Relances</dt><dd>{c.follow_ups.length ? c.follow_ups.map((f) => `${f.title} (${formatDate(f.due_date)})`).join(' · ') : '—'}</dd>
        </dl>
      </section>
      <QueryView q={q}>
        {({ discovery, snapshots }) => (
          <>
            <section aria-labelledby="ss-hd-d">
              <div className="v-sec-h"><h2 id="ss-hd-d">Découverte</h2><span className="v-meta">{discovery.answered} réponse(s)</span></div>
              <dl className="v-kv">
                {FIXED_FIELDS.filter((f) => discovery.fixed[f.key] && discovery.fixed[f.key] !== 'inconnu').map((f) => <div key={f.key} style={{ display: 'contents' }}><dt>{f.label}</dt><dd>{discovery.fixed[f.key]}</dd></div>)}
                {discovery.questions.filter((qq) => discovery.answers[qq.key]?.trim() && discovery.answers[qq.key] !== '[]').map((qq) => (
                  <div key={qq.key} style={{ display: 'contents' }}><dt>{qq.label}</dt><dd>{qq.kind === 'texte' ? discovery.answers[qq.key] : parseChoice(discovery.answers[qq.key]).join(', ')}</dd></div>
                ))}
              </dl>
            </section>
            <section aria-labelledby="ss-hd-s">
              <div className="v-sec-h"><h2 id="ss-hd-s">Offres figées</h2></div>
              {snapshots.length ? (
                <ul className="ss-snaps v-sm">
                  {snapshots.map((s) => {
                    const j = JSON.parse(s.snapshot_json);
                    return <li key={s.id}>{SNAPSHOT_REASONS[s.reason]} · « {j.label} » · {formatEuro(j.summary.ht_cents)} HT{j.summary.recurring.lines ? ` + ${formatEuro(j.summary.recurring.monthly_ht_cents)}/mois` : ''} <span className="v-faint v-cap">· {formatDateTime(s.created_at)} · SHA-256 {s.snapshot_sha256.slice(0, 8)}…</span></li>;
                  })}
                </ul>
              ) : <p className="v-sm v-faint">Aucune offre figée.</p>}
            </section>
          </>
        )}
      </QueryView>
    </>
  );
}
