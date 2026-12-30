/**
 * Objectifs (V2, lots 1 et 3c) : suivi de la période, plan et calculateur
 * d'effort, historique. Le réalisé est calculé sur les données du CRM ; chaque
 * valeur affiche sa provenance (Réel, Saisi, Estimation). Aucun réglage de
 * l'agent n'est modifié ici (le plafond d'envoi n'est que lu).
 */
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Info, Target, Trash2 } from 'lucide-react';
import { useApp, useQ } from '../../core/app';
import { Button, EmptyState, IconButton, LinkTabs, PageHeader, QueryView } from '../../ds/components';
import {
  METRICS, deleteObjective, linkedInDailyTarget, saveLinkedInDailyTarget, isClosed, listObjectives, periodBounds, periodLabel, saveObjective, todayIso, type Metric, type PeriodKind,
} from '@/domain/v2/objectives';
import {
  DEFAULT_ASSUMPTIONS, averageBasket, computeEffort, dailyCap, deductiblePipeline, parseAssumptions, plannedUnqualifiedRdv, positiveReplyRate,
  rdvConversionRate, remainingWorkingDays, saveAssumptions, signatureRate, workingDays, type Hypothesis, type PlanAssumptions,
} from '@/domain/v2/objectivesPlan';
import { goalsProgress } from '@/domain/performance';
import { countLinkedIn, periodRange } from '@/domain/prospecting/linkedin';
import { formatEuro } from '@/lib/format';
import './objectives.css';

type Tab = 'suivi' | 'plan' | 'historique';
const PLAN_METRICS: Metric[] = ['ca_signe', 'ca_encaisse', 'recurrent', 'nouveaux_clients', 'rdv_qualifies'];

function Prov({ kind }: { kind: 'reel' | 'saisi' | 'estimation' }) {
  const l = { reel: 'Réel', saisi: 'Saisi', estimation: 'Estimation' }[kind];
  const t = { reel: 'Calculé à partir de vos données', saisi: 'Valeur saisie par vous', estimation: 'Estimation : lecture des données, pas un résultat garanti' }[kind];
  return <span className={`v-pill obj-prov ${kind}`} title={t}>{l}</span>;
}

const fmt = (m: Metric, n: number) => (METRICS[m].money ? formatEuro(n) : String(n));
const pct = (a: number, t: number) => (t > 0 ? Math.round((a / t) * 100) : 0);
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const nextMonth = (d: string) => { const [y, m] = d.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };

export function ObjectivesPage() {
  const [params] = useSearchParams();
  const tab = (params.get('vue') as Tab) || 'suivi';
  return (
    <>
      <PageHeader title="Objectifs" sub="Pilotage de l’activité · réalisé calculé depuis vos devis, paiements, contrats et rendez-vous · aucune estimation n’est un résultat garanti" />
      <LinkTabs label="Vues des objectifs" current={`/objectifs${tab === 'suivi' ? '' : `?vue=${tab}`}`}
        tabs={[{ label: 'Suivi', to: '/objectifs' }, { label: 'Plan et effort', to: '/objectifs?vue=plan' }, { label: 'Historique', to: '/objectifs?vue=historique' }]} />
      <div style={{ marginTop: 20 }}>
        {tab === 'suivi' && <FollowUp />}
        {tab === 'plan' && <Plan />}
        {tab === 'historique' && <History />}
      </div>
    </>
  );
}

function FollowUp() {
  const today = todayIso();
  const [kind, setKind] = useState<PeriodKind>('mois');
  const q = useQ('objectifs', ['suivi', kind, today], async (c) => {
    const start = periodBounds(kind, today).start;
    const all = await listObjectives(c.db);
    const current = all.filter((o) => o.period_kind === kind && o.period_start === start);
    const b = periodBounds(kind, start);
    const total = workingDays(b.start, b.end);
    const left = remainingWorkingDays(kind, start, today);
    const daily = await goalsProgress(c.db);
    return { start, current, total, left, elapsed: total - left, daily };
  });
  const { ctx, run, confirm } = useApp();
  return (
    <QueryView q={q}>
      {(d) => (
        <>
          <div className="v-row obj-period">
            <b>{periodLabel(kind, d.start)}</b>
            <span className="v-faint">· {d.left} jour{d.left > 1 ? 's' : ''} ouvré{d.left > 1 ? 's' : ''} restant{d.left > 1 ? 's' : ''} sur {d.total}</span>
            <span className="v-sp" />
            <div className="v-seg" role="group" aria-label="Période">
              {(['mois', 'trimestre', 'annee'] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'mois' ? 'Mois' : k === 'trimestre' ? 'Trimestre' : 'Année'}</button>
              ))}
            </div>
          </div>
          {d.current.length === 0 ? (
            <EmptyState title={`Aucun objectif pour ${periodLabel(kind, d.start)}`} icon={<Target className="v-i" aria-hidden="true" />}
              action={<a className="v-btn v-btn-primary" href="#/objectifs?vue=plan">Planifier</a>}>
              Fixez vos cibles dans « Plan et effort » : le réalisé et le rythme nécessaire se calculent automatiquement.
            </EmptyState>
          ) : (
            <div className="obj-grid">
              {d.current.map((o) => {
                const p = pct(o.actual, o.target);
                const projected = d.elapsed > 0 && o.metric !== 'recurrent' ? Math.round((o.actual / d.elapsed) * d.total) : null;
                return (
                  <section key={o.id} className="obj-card" aria-label={METRICS[o.metric].label}>
                    <div className="v-row"><span className="v-muted v-sm">{METRICS[o.metric].label}</span><span className="v-sp" /><Prov kind="reel" /></div>
                    <div className="v-row obj-v"><span className="v-num">{fmt(o.metric, o.actual)}</span><span className="v-faint v-num">/ {fmt(o.metric, o.target)}</span><span className="v-sp" /><b className="v-num">{p} %</b></div>
                    <div className="v-bar" role="progressbar" aria-label={`${METRICS[o.metric].label} : ${p} %`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, p)}><i style={{ width: `${Math.min(100, p)}%` }} /></div>
                    <div className="v-sm obj-foot">
                      {o.actual >= o.target ? <span className="v-pos">Objectif atteint</span> : <>Reste {fmt(o.metric, o.target - o.actual)}</>}
                      {projected != null && o.actual < o.target && (
                        <span> · fin de période ≈ {fmt(o.metric, projected)} <Prov kind="estimation" /></span>
                      )}
                    </div>
                    {!isClosed(o) && (
                      <IconButton className="obj-del" label={`Supprimer l’objectif ${METRICS[o.metric].label}`} onClick={async () => {
                        if (await confirm({ title: 'Supprimer cet objectif ?', message: 'Seule la cible est supprimée ; aucune donnée commerciale n’est touchée.', confirmLabel: 'Supprimer', danger: true }))
                          await run(() => deleteObjective(ctx.db, o.id), 'Objectif supprimé', { invalidate: ['objectifs'] });
                      }}><Trash2 size={14} aria-hidden="true" /></IconButton>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          <section className="obj-daily" aria-labelledby="daily-h">
            <div className="v-sec-h"><h2 id="daily-h">Objectifs quotidiens et hebdomadaires</h2><span className="v-meta">repris de la version 0.13 · réglables dans l’Accueil (ancienne interface)</span></div>
            <table className="v-tbl compact" aria-labelledby="daily-h">
              <thead><tr><th scope="col">Objectif</th><th scope="col">Période</th><th scope="col" className="v-num">Réalisé</th><th scope="col" className="v-num">Cible</th></tr></thead>
              <tbody>{d.daily.map((g) => (
                <tr key={g.key}><td className="v-main-c">{g.label}</td><td>{g.period}</td><td className="v-num">{g.money ? formatEuro(g.done) : g.done}</td><td className="v-num">{g.money ? formatEuro(g.target) : g.target}</td></tr>
              ))}</tbody>
            </table>
          </section>
          <LinkedInGoals />
        </>
      )}
    </QueryView>
  );
}

/** Invitations LinkedIn : cible quotidienne (20 par défaut, réglable) et réalisé saisi à la main. */
function LinkedInGoals() {
  const { ctx, run, confirm } = useApp();
  const q = useQ('objectifs', ['linkedin', todayIso()], async (c) => {
    const target = await linkedInDailyTarget(c.db);
    const rows = [];
    for (const k of ['jour', 'semaine', 'mois'] as const) {
      const r = periodRange(k);
      const days = k === 'jour' ? 1 : k === 'semaine' ? 5 : workingDays(r.from, periodBounds('mois', r.from).end);
      rows.push({ k, label: r.label, done: await countLinkedIn(c.db, 'invitation', r.from, r.to), rdv: await countLinkedIn(c.db, 'rdv', r.from, r.to), target: target * days });
    }
    return { target, rows };
  });
  const edit = async (current: number) => {
    const v = await confirm({ title: 'Invitations LinkedIn par jour', message: 'Ajustez la cible selon les limites de votre compte LinkedIn (environ 100 à 200 invitations par semaine selon les comptes).', confirmLabel: 'Enregistrer', input: { label: 'Invitations par jour', initial: String(current), required: true } });
    if (typeof v === 'string') await run(() => saveLinkedInDailyTarget(ctx.db, Number(v.trim())), 'Cible enregistrée', { invalidate: ['objectifs'] });
  };
  return (
    <QueryView q={q}>
      {(d) => (
        <section className="obj-daily" aria-labelledby="li-goals-h" data-testid="linkedin-goals">
          <div className="v-sec-h"><h2 id="li-goals-h">LinkedIn</h2><span className="v-meta">{d.target} invitations par jour ouvré · saisie dans Prospection → LinkedIn</span><span className="v-sp" /><Button size="sm" onClick={() => edit(d.target)}>Modifier la cible</Button></div>
          <table className="v-tbl compact" aria-labelledby="li-goals-h">
            <thead><tr><th scope="col">Période</th><th scope="col" className="v-num">Invitations</th><th scope="col" className="v-num">Cible</th><th scope="col" className="v-num">RDV obtenus</th></tr></thead>
            <tbody>{d.rows.map((r) => (
              <tr key={r.k}><td className="v-main-c">{r.label}</td><td className="v-num">{r.done}</td><td className="v-num">{r.target}</td><td className="v-num">{r.rdv}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </QueryView>
  );
}

function History() {
  const today = todayIso();
  const q = useQ('objectifs', ['historique', today], async (c) => (await listObjectives(c.db)).filter((o) => isClosed(o, today)));
  return (
    <QueryView q={q} empty={(d) => (d.length ? null : <EmptyState title="Aucune période clôturée">Les périodes terminées apparaîtront ici avec leur cible d’origine, sans réécriture.</EmptyState>)}>
      {(rows) => (
        <table className="v-tbl" aria-label="Historique des objectifs">
          <thead><tr><th scope="col">Période</th><th scope="col">Indicateur</th><th scope="col" className="v-num">Cible d’origine</th><th scope="col" className="v-num">Réalisé</th><th scope="col" className="v-num">Écart</th><th scope="col" className="v-num">Taux</th></tr></thead>
          <tbody>{rows.map((o) => (
            <tr key={o.id}>
              <td className="v-main-c">{periodLabel(o.period_kind, o.period_start)}</td><td>{METRICS[o.metric].label}</td>
              <td className="v-num">{fmt(o.metric, o.target)}</td><td className="v-num">{fmt(o.metric, o.actual)}</td>
              <td className={`v-num ${o.actual >= o.target ? 'v-pos' : 'v-neg'}`}>{o.actual >= o.target ? '+' : '−'}{fmt(o.metric, Math.abs(o.actual - o.target))}</td>
              <td className="v-num">{pct(o.actual, o.target)} %</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </QueryView>
  );
}

type HypKey = keyof Required<PlanAssumptions>;
const HYP: { key: HypKey; label: string; money?: boolean }[] = [
  { key: 'basket_cents', label: 'Panier moyen', money: true },
  { key: 'rdv_conversion', label: 'Conversion des RDV qualifiés en signature' },
  { key: 'reply_to_rdv', label: 'Réponse positive → RDV qualifié' },
  { key: 'positive_reply_rate', label: 'Taux de réponse positive' },
];

function Plan() {
  const today = todayIso();
  const { ctx, run } = useApp();
  const [start, setStart] = useState(() => (remainingWorkingDays('mois', monthStart(today), today) <= 3 ? nextMonth(today) : monthStart(today)));
  const [deduct, setDeduct] = useState(true);
  const q = useQ('objectifs', ['plan', start, today], async (c) => {
    const objectives = (await listObjectives(c.db)).filter((o) => o.period_kind === 'mois' && o.period_start === start);
    const [basket, conv, sig, reply, pipeline, planned, cap] = await Promise.all([
      averageBasket(c.db), rdvConversionRate(c.db), signatureRate(c.db), positiveReplyRate(c.db), deductiblePipeline(c.db, 'mois', start), plannedUnqualifiedRdv(c.db, 'mois', start), dailyCap(c.db),
    ]);
    return { objectives, basket, conv, sig, reply, pipeline, planned, cap, days: remainingWorkingDays('mois', start, today) };
  });
  const [targets, setTargets] = useState<Record<Metric, string>>({} as Record<Metric, string>);
  const [hyp, setHyp] = useState<Required<PlanAssumptions>>(DEFAULT_ASSUMPTIONS);
  useEffect(() => {
    if (!q.data) return;
    const t = {} as Record<Metric, string>;
    for (const m of PLAN_METRICS) {
      const o = q.data.objectives.find((x) => x.metric === m);
      t[m] = o ? String(METRICS[m].money ? o.target / 100 : o.target) : '';
    }
    setTargets(t);
    const signed = q.data.objectives.find((x) => x.metric === 'ca_signe');
    setHyp(parseAssumptions(signed?.assumptions_json));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data?.objectives, start]);

  const num = (s: string | undefined) => Number(String(s ?? '').replace(/\s/g, '').replace(',', '.'));
  const signedObj = q.data?.objectives.find((o) => o.metric === 'ca_signe');
  const targetCents = Math.round(num(targets.ca_signe) * 100) || 0;
  const effort = useMemo(() => q.data && computeEffort({
    targetCents, signedCents: signedObj?.actual ?? 0, pipelineCents: deduct ? q.data.pipeline.cents : 0,
    basketCents: hyp.basket_cents.value, rdvConversion: hyp.rdv_conversion.value, replyToRdv: hyp.reply_to_rdv.value, positiveReplyRate: hyp.positive_reply_rate.value,
    workingDaysLeft: q.data.days, plannedUnqualifiedRdv: q.data.planned, dailyCap: q.data.cap,
  }), [q.data, targetCents, signedObj, deduct, hyp]);

  const setH = (k: HypKey, h: Hypothesis) => setHyp((p) => ({ ...p, [k]: h }));
  const save = () => run(async () => {
    for (const m of PLAN_METRICS) {
      const v = num(targets[m]);
      if (!targets[m] || !(v > 0)) continue;
      await saveObjective(ctx.db, { period_kind: 'mois', period_start: start, metric: m, target: METRICS[m].money ? Math.round(v * 100) : Math.round(v) });
    }
    const o = (await listObjectives(ctx.db)).find((x) => x.period_kind === 'mois' && x.period_start === start && x.metric === 'ca_signe');
    if (o) await saveAssumptions(ctx.db, o.id, hyp);
    return true;
  }, `Plan de ${periodLabel('mois', start)} enregistré`, { invalidate: ['objectifs', 'accueil'] });

  const measured = (k: HypKey) => {
    const d = q.data!;
    if (k === 'basket_cents') return { m: d.basket, value: d.basket.cents, show: d.basket.cents != null ? formatEuro(d.basket.cents) : '—' };
    if (k === 'rdv_conversion') return { m: d.conv, value: d.conv.value, show: d.conv.value != null ? `${(d.conv.value * 100).toFixed(1).replace('.', ',')} %` : '—' };
    if (k === 'positive_reply_rate') return { m: d.reply, value: d.reply.value, show: d.reply.value != null ? `${(d.reply.value * 100).toFixed(1).replace('.', ',')} %` : '—' };
    return null;
  };

  return (
    <QueryView q={q}>
      {(d) => (
        <div className="v-grid-2b">
          <section>
            <div className="v-sec-h">
              <h2>Objectifs de {periodLabel('mois', start)}</h2>
              <span className="v-sp" />
              <label className="v-sm" htmlFor="plan-month">Mois</label>
              {/* Liste de mois plutôt qu'un champ « month », non pris en charge par WebKit (macOS) */}
              <select id="plan-month" className="v-select" style={{ width: 190 }} value={start.slice(0, 7)} onChange={(e) => setStart(`${e.target.value}-01`)}>
                {Array.from({ length: 18 }, (_, i) => {
                  const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + i, 1));
                  const v = d.toISOString().slice(0, 7);
                  return <option key={v} value={v}>{periodLabel('mois', `${v}-01`)}</option>;
                })}
                {start.slice(0, 7) < today.slice(0, 7) && <option value={start.slice(0, 7)}>{periodLabel('mois', start)}</option>}
              </select>
            </div>
            <div className="obj-form">
              {PLAN_METRICS.map((m) => (
                <div className="v-field" key={m}>
                  <label htmlFor={`t-${m}`}>{METRICS[m].label}{METRICS[m].money && m !== 'recurrent' ? ' (€)' : ''}</label>
                  <input id={`t-${m}`} className="v-input v-num" inputMode="decimal" value={targets[m] ?? ''} onChange={(e) => setTargets((t) => ({ ...t, [m]: e.target.value }))} />
                </div>
              ))}
            </div>

            <div className="v-sec-h" style={{ marginTop: 24 }}><h2>Hypothèses</h2><span className="v-meta">chaque valeur indique sa source</span></div>
            <table className="v-tbl" aria-label="Hypothèses du calcul">
              <thead><tr><th scope="col">Hypothèse</th><th scope="col">Valeur</th><th scope="col">Provenance</th><th scope="col"><span className="v-sr">Proposition</span></th></tr></thead>
              <tbody>
                {HYP.map(({ key, label, money }) => {
                  const h = hyp[key];
                  const meas = measured(key);
                  const display = money ? String(h.value / 100) : String(Math.round(h.value * 1000) / 10);
                  return (
                    <tr key={key}>
                      <td className="v-main-c">{label}<span className="v-sub">{h.source === 'saisie' ? 'saisie' : h.detail}{meas && meas.m.denominator > 0 && !meas.m.reliable ? ` · mesuré : ${meas.show} (${meas.m.denominator} observations, seuil de fiabilité 10 : non proposé)` : ''}</span></td>
                      <td>
                        <div className="v-input-affix" style={{ width: 130 }}>
                          <input className="v-input v-num" aria-label={`${label}${money ? ' (€)' : ' (%)'}`} defaultValue={display} key={`${key}-${h.value}`}
                            onBlur={(e) => { const v = num(e.target.value); if (v > 0) setH(key, { value: money ? Math.round(v * 100) : v / 100, source: 'saisie', detail: 'saisie' }); }} />
                          <span>{money ? '€' : '%'}</span>
                        </div>
                      </td>
                      <td><Prov kind={h.source === 'saisie' ? 'saisi' : 'reel'} /></td>
                      <td>
                        {meas && meas.m.reliable && meas.value != null && (
                          <Button size="sm" onClick={() => setH(key, { value: meas.value!, source: 'calculee', detail: meas.m.detail })}>Utiliser {meas.show}</Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="v-sm v-faint">Taux de signature (gagnées ÷ clôturées) : {d.sig.value != null ? `${Math.round(d.sig.value * 100)} % (${d.sig.numerator}/${d.sig.denominator})` : 'inconnu'} — indicateur distinct, non utilisé dans le calcul. Le calcul utilise la conversion des RDV qualifiés.</p>

            <div className="v-sec-h" style={{ marginTop: 24 }}>
              <h2>Calculateur d’effort</h2><span className="v-meta">en remontant depuis l’objectif</span> <Prov kind="estimation" />
              <span className="v-sp" />
              <div className="v-seg" role="group" aria-label="Scénario">
                <button type="button" aria-pressed={deduct} onClick={() => setDeduct(true)}>Pipeline déduit</button>
                <button type="button" aria-pressed={!deduct} onClick={() => setDeduct(false)}>Sans déduction</button>
              </div>
            </div>
            {!targetCents ? <p className="v-muted v-sm">Saisissez un objectif de CA signé pour calculer l’effort.</p> : effort && (
              <>
                {effort.reached ? <div className="v-banner info"><Info size={16} aria-hidden="true" /><span><b>Objectif atteint.</b> Aucun effort supplémentaire n’est nécessaire pour ce montant.</span></div> : (
                  <ol className="obj-effort" aria-label="Étapes du calcul">
                    {effort.steps.map((s, i) => (
                      <li key={s.label} className={i === 5 && effort.overCap ? 'over' : ''}>
                        <span className="v-cap v-faint">{s.label}</span><span className="obj-ef-v v-num">{s.value}</span><span className="v-cap v-faint">{s.formula}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {effort.plannedUnqualifiedRdv > 0 && <p className="v-sm">dont {effort.plannedUnqualifiedRdv} RDV planifié{effort.plannedUnqualifiedRdv > 1 ? 's' : ''}, pas encore qualifié{effort.plannedUnqualifiedRdv > 1 ? 's' : ''} : décomptés une fois qualifiés.</p>}
                {effort.overCap && (
                  <div className="v-banner warn" role="status">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <span><b>Non atteignable à plafond constant :</b> {effort.perDay} premiers messages par jour ouvré, au-dessus du plafond de {d.cap}, qui <b>n’est pas modifié</b>. Leviers : {effort.levers.join(' ')}</span>
                  </div>
                )}
              </>
            )}
          </section>
          <aside className="v-stack">
            <section>
              <div className="v-sec-h"><h2>{deduct ? 'Pipeline déduit' : 'Pipeline en cours'}</h2><span className="v-meta">{deduct ? 'offre ou négociation, signature prévue ce mois' : 'non déduit dans ce scénario'}</span></div>
              {d.pipeline.items.length === 0 ? <p className="v-sm v-muted">Aucune affaire à l’offre ou en négociation avec une signature prévue sur la période.</p> : (
                <table className="v-tbl compact" aria-label="Pipeline pondéré"><tbody>
                  {d.pipeline.items.map((it) => <tr key={it.id}><td className="v-main-c">{it.company}<span className="v-sub">{it.stage} · {it.probability} % · prévue {it.close}</span></td><td className="v-num">{formatEuro(it.weighted)}</td></tr>)}
                  <tr><td className="v-main-c">Pondéré</td><td className="v-num v-strong">{formatEuro(d.pipeline.cents)}</td></tr>
                </tbody></table>
              )}
            </section>
            <section>
              <div className="v-sec-h"><h2>Garde-fou</h2></div>
              <p className="v-sm v-muted">Si le rythme dépasse le plafond de {d.cap} nouveaux contacts par jour, Signal Desk propose des leviers. <b>Le plafond n’est jamais modifié.</b> Jours ouvrés restants : {d.days}.</p>
            </section>
            <Button variant="primary" onClick={save}>Enregistrer le plan</Button>
          </aside>
        </div>
      )}
    </QueryView>
  );
}
