/**
 * Finances › Trésorerie (V2, S-101) : soldes saisis (réel), projection à 90
 * jours (estimation) à partir des factures émises à échéance, des abonnements
 * et des dépenses récurrentes ; exclusions explicites et rapprochement.
 * Aucune connexion bancaire : les soldes sont saisis à la main.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Landmark, Trash2 } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, IconButton, PageHeader, QueryView } from '../../../ds/components';
import { addCashSnapshot, cashProjection, deleteCashSnapshot, reconciliation, type CashProjection, type ProjectionPoint } from '@/domain/v2/finances';
import { parseEuros } from '@/lib/money';
import { formatDate, formatEuro, today } from '@/lib/format';
import { Prov } from '../facturation/common';
import './finances.css';

const SOURCE: Record<string, string> = { facture: 'Facture émise', abonnement: 'Abonnement', depense: 'Dépense prévue' };

export function TresoreriePage() {
  const { ctx, run, confirm } = useApp();
  const [entry, setEntry] = useState(false);
  const proj = useQ('finances', ['tresorerie'], (c) => cashProjection(c.db));
  const rec = useQ('finances', ['rapprochement'], (c) => reconciliation(c.db));
  return (
    <>
      <PageHeader
        title="Trésorerie"
        sub="Soldes saisis par vous et projection à 90 jours · sans connexion bancaire"
        actions={<Button variant="primary" icon={<Landmark size={16} aria-hidden="true" />} onClick={() => setEntry(true)}>Saisir le solde du jour</Button>}
      />
      <QueryView q={proj}>
        {(p) => !p.base ? (
          <EmptyState title="Aucun solde saisi" icon={<Landmark className="v-i" aria-hidden="true" />} action={<Button onClick={() => setEntry(true)}>Saisir le solde du jour</Button>}>
            Indiquez le solde de votre compte professionnel tel qu’affiché par votre banque. Sans solde, aucune projection n’est calculée : Signal Desk ne suppose jamais un solde à zéro.
          </EmptyState>
        ) : <Projection p={p} />}
      </QueryView>
      {proj.data?.base && (
        <div className="v-grid-2 fin-mid">
          <section aria-labelledby="tr-rec">
            <div className="v-sec-h"><h2 id="tr-rec">Rapprochement</h2></div>
            {rec.data ? (
              <div className="v-calc">
                <div className="v-row"><span>Solde du {formatDate(rec.data.from.date)} <Prov t="s" /></span><span className="v-sp" /><span className="v-num">{formatEuro(rec.data.from.balance_cents)}</span></div>
                <div className="v-row"><span>+ encaissements enregistrés <Prov t="r" /></span><span className="v-sp" /><span className="v-num">{formatEuro(rec.data.collected_cents)}</span></div>
                <div className="v-row"><span>− dépenses saisies <Prov t="s" /></span><span className="v-sp" /><span className="v-num">{formatEuro(rec.data.expenses_cents)}</span></div>
                <div className="v-row"><span>= solde attendu au {formatDate(rec.data.to.date)}</span><span className="v-sp" /><span className="v-num">{formatEuro(rec.data.expected_cents)}</span></div>
                <div className="v-row"><span>Solde saisi</span><span className="v-sp" /><span className="v-num">{formatEuro(rec.data.to.balance_cents)}</span></div>
                <div className={`v-row v-strong ${rec.data.gap_cents ? 'fac-warn-t' : 'fac-ok-t'}`}><span>Écart non expliqué</span><span className="v-sp" /><span className="v-num" data-testid="ecart">{formatEuro(rec.data.gap_cents)}</span></div>
              </div>
            ) : <p className="v-sm v-faint">Le rapprochement apparaît à partir de deux soldes saisis.</p>}
            {rec.data && rec.data.gap_cents !== 0 && <p className="v-cap v-faint">L’écart est affiché tel quel : retraits personnels, frais bancaires, dépenses non saisies… Il n’est jamais réparti automatiquement.</p>}
          </section>
          <section aria-labelledby="tr-hist">
            <div className="v-sec-h"><h2 id="tr-hist">Soldes saisis</h2><span className="v-meta">{proj.data.history.length}</span></div>
            <ul className="fac-list">
              {proj.data.history.slice(0, 8).map((s) => (
                <li key={s.id} className="v-row">
                  <span>{formatDate(s.date)} · <b className="v-num">{formatEuro(s.balance_cents)}</b>{s.note ? <span className="v-faint"> · {s.note}</span> : null}</span>
                  <span className="v-sp" />
                  <IconButton label={`Supprimer le solde du ${formatDate(s.date)}`} onClick={async () => {
                    if (await confirm({ title: 'Supprimer ce solde', message: `Supprimer le solde saisi le ${formatDate(s.date)} ?`, danger: true, confirmLabel: 'Supprimer' }))
                      await run(() => deleteCashSnapshot(ctx.db, s.id), 'Solde supprimé', { invalidate: ['finances'] });
                  }}><Trash2 size={14} aria-hidden="true" /></IconButton>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      {entry && <SnapshotDialog onClose={() => setEntry(false)} />}
    </>
  );
}

function Projection({ p }: { p: CashProjection }) {
  const last = p.points[p.points.length - 1];
  const min = p.points.filter((x) => x.kind === 'estimation').reduce<ProjectionPoint | null>((m, x) => (!m || x.cents < m.cents ? x : m), null);
  const sum = (src: string) => p.movements.filter((m) => m.source === src).reduce((a, m) => a + m.cents, 0);
  return (
    <>
      {p.stale_days > 7 && <div className="v-banner warn" role="status"><span>Dernier solde saisi il y a {p.stale_days} jours : la projection part d’un chiffre ancien. Saisissez le solde du jour pour la fiabiliser.</span></div>}
      <div className="v-kpis v-kpis-t" aria-label="Trésorerie">
        <div className="v-kpi"><div className="v-kpi-l">Solde saisi <Prov t="s" /></div><div className="v-kpi-v v-num" data-testid="solde">{formatEuro(p.base!.balance_cents)}</div><div className="v-kpi-f">le {formatDate(p.base!.date)}</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Entrées attendues <Prov t="e" /></div><div className="v-kpi-v v-num">{formatEuro(sum('facture') + sum('abonnement'))}</div><div className="v-kpi-f">factures à échéance et abonnements</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Sorties prévues <Prov t="e" /></div><div className="v-kpi-v v-num">{formatEuro(-sum('depense'))}</div><div className="v-kpi-f">dépenses récurrentes ou datées</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Projection au {formatDate(p.horizon)} <Prov t="e" /></div><div className="v-kpi-v v-num" data-testid="projection">{formatEuro(last?.cents ?? p.base!.balance_cents)}</div><div className="v-kpi-f">{min ? `point bas : ${formatEuro(min.cents)} fin ${formatDate(min.date)}` : 'aucun mouvement prévu'}</div></div>
      </div>
      <section aria-labelledby="tr-chart" className="fin-chart">
        <div className="v-sec-h"><h2 id="tr-chart">Évolution</h2><span className="v-meta">trait plein : soldes saisis · pointillés : projection</span></div>
        <Chart points={p.points} />
      </section>
      <div className="v-grid-2 fin-mid">
        <section aria-labelledby="tr-mv">
          <div className="v-sec-h"><h2 id="tr-mv">Mouvements pris en compte</h2><span className="v-meta">{p.movements.length}</span></div>
          {p.movements.length === 0 ? <p className="v-sm v-faint">Aucun mouvement prévu sur 90 jours.</p> : (
            <table className="v-tbl compact" aria-label="Mouvements projetés">
              <thead><tr><th scope="col">Date</th><th scope="col">Origine</th><th scope="col">Libellé</th><th scope="col" className="num">Montant</th></tr></thead>
              <tbody>{p.movements.map((m, i) => <tr key={i}><td>{formatDate(m.date)}</td><td>{SOURCE[m.source]}</td><td>{m.label}</td><td className={`v-num ${m.cents < 0 ? '' : 'fac-ok-t'}`}>{m.cents > 0 ? '+' : '−'}{formatEuro(Math.abs(m.cents))}</td></tr>)}</tbody>
            </table>
          )}
        </section>
        <section aria-labelledby="tr-ex">
          <div className="v-sec-h"><h2 id="tr-ex">Non pris en compte</h2></div>
          <ul className="fac-list">
            {p.excluded.map((x) => <li key={x.label}><b>{x.label}</b>{x.cents !== null ? <> · <span className="v-num">{formatEuro(x.cents)}</span></> : <span className="v-unknown"> · montant inconnu</span>}<span className="v-faint"> · {x.reason}</span></li>)}
          </ul>
          <p className="v-cap v-faint">Les factures en retard ne sont pas projetées : leur date de paiement est inconnue. <Link className="fac-link" to="/facturation/factures?statut=en_retard">Voir les retards</Link></p>
        </section>
      </div>
    </>
  );
}

/** Courbe : trait plein pour les soldes saisis, pointillés pour l'estimation. */
function Chart({ points }: { points: ProjectionPoint[] }) {
  if (points.length < 2) return <p className="v-sm v-faint">Pas assez de points pour tracer une courbe.</p>;
  const W = 720, H = 200, L = 64, R = 16, T = 12, B = 28;
  const vals = points.map((p) => p.cents);
  let lo = Math.min(0, ...vals), hi = Math.max(...vals);
  if (hi === lo) hi = lo + 100;
  const x = (i: number) => L + (i * (W - L - R)) / (points.length - 1);
  const y = (c: number) => T + ((hi - c) * (H - T - B)) / (hi - lo);
  const lastReal = points.reduce((k, p, i) => (p.kind === 'reel' ? i : k), 0);
  const path = (from: number, to: number) => points.slice(from, to + 1).map((p, j) => `${j ? 'L' : 'M'}${x(from + j).toFixed(1)},${y(p.cents).toFixed(1)}`).join(' ');
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <figure className="fin-fig">
      <svg className="v-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Solde de trésorerie : ${points.map((p) => `${formatDate(p.date)} ${formatEuro(p.cents)} (${p.kind === 'reel' ? 'saisi' : 'estimation'})`).join(', ')}`}>
        {ticks.map((t) => <g key={t}><line className="v-gl" x1={L} x2={W - R} y1={y(t)} y2={y(t)} /><text className="v-ax" x={L - 8} y={y(t) + 4} textAnchor="end">{Math.round(t / 100).toLocaleString('fr-FR')} €</text></g>)}
        {lastReal > 0 && <path className="v-ln-r" d={path(0, lastReal)} />}
        {lastReal < points.length - 1 && <path className="v-ln-e" d={path(lastReal, points.length - 1)} />}
        {points.map((p, i) => <circle key={i} className={p.kind === 'reel' ? 'v-pt-r' : 'v-pt-e'} cx={x(i)} cy={y(p.cents)} r={4} />)}
        {points.map((p, i) => <text key={`t${i}`} className="v-ax" x={x(i)} y={H - 8} textAnchor="middle">{formatDate(p.date).slice(0, 5)}</text>)}
      </svg>
    </figure>
  );
}

function SnapshotDialog({ onClose }: { onClose: () => void }) {
  const { ctx, run } = useApp();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  let cents: number | null = null;
  let err: string | null = null;
  try { cents = amount.trim() ? parseEuros(amount) : null; } catch (e) { err = (e as Error).message; }
  const save = async () => {
    const ok = await run(async () => { await addCashSnapshot(ctx.db, { date, balance_cents: cents!, note: note || null }); return true; }, 'Solde enregistré', { invalidate: ['finances'] });
    if (ok) onClose();
  };
  return (
    <Dialog title="Saisir le solde du jour" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={cents === null || !!err} onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        <p className="v-sm v-muted">Recopiez le solde affiché par votre banque pour le compte professionnel. Un solde négatif s’écrit avec un signe moins.</p>
        <div className="v-row v-gap3">
          <div className="v-field fin-f"><label htmlFor="cs-amount">Solde (€)</label><input id="cs-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!err} data-autofocus /></div>
          <div className="v-field fin-f"><label htmlFor="cs-date">Date</label><input id="cs-date" type="date" className="v-input" max={today()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        {err && <p className="v-cap fac-err-t">{err}</p>}
        <div className="v-field"><label htmlFor="cs-note">Note</label><input id="cs-note" className="v-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Relevé du…" /></div>
      </div>
    </Dialog>
  );
}
