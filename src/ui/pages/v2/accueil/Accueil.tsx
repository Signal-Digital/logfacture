/**
 * Accueil (V2, maquette validée « accueil ») : salutation, état réel de l'agent,
 * 4 indicateurs (inconnu affiché « — »), actions prioritaires selon la règle
 * unique (7 au maximum, une seule action principale), rendez-vous du jour,
 * objectifs du mois et alertes. Lecture seule : chaque action ouvre son contexte.
 */
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, CalendarClock, ChevronRight, CircleAlert, FileText, Handshake, Inbox, ListChecks, MailPlus, MapPin, Minus, Phone,
  Presentation, Receipt, Repeat, ShieldAlert, ShieldCheck, TriangleAlert, Video, Wallet, type LucideIcon,
} from 'lucide-react';
import type { Ctx } from '@/domain/context';
import { errorMessage, useApp } from '../../../core/app';
import { EmptyState, QueryView } from '../../../ds/components';
import { Spark, Unknown } from '../../../ds/Spark';
import { agentState, greeting, homeAlerts, homeKpis, todayAgenda, type Kpi } from '@/domain/v2/accueil';
import { homePriorities, type PriorityItem, type PriorityKind } from '@/domain/v2/priorities';
import { listObjectives, METRICS } from '@/domain/v2/objectives';
import { formatEuro } from '@/lib/format';
import './accueil.css';

const ICONS: Record<PriorityKind, LucideIcon> = {
  reponse: MailPlus, message_a_lire: Inbox, reprise: CalendarClock, rdv_preparer: Video, rdv_qualifier: ListChecks, opportunite: Handshake,
  facture: Receipt, devis: FileText, urssaf: CalendarClock, premiers_messages: ListChecks, relances_prospection: Repeat, relance: Repeat,
  appels: Phone, pistes: ListChecks, tache: ListChecks, depenses: Wallet, sauvegarde: ShieldAlert, agent: CircleAlert,
};

async function loadHome(ctx: Ctx) {
  const now = new Date();
  const db = ctx.db;
  const month = now.toISOString().slice(0, 7);
  const [hello, agent, kpis, prios, agenda, alerts, objectives] = await Promise.all([
    greeting(db, now), agentState(db, now), homeKpis(db, now), homePriorities(db, { now }), todayAgenda(db, now), homeAlerts(db, now),
    listObjectives(db).then((l) => l.filter((o) => o.period_kind === 'mois' && o.period_start.slice(0, 7) === month).slice(0, 2)),
  ]);
  return { hello, agent, kpis, prios, agenda, alerts, objectives };
}

/** Les données de l'Accueil sont relues à chaque affichage : une action traitée ailleurs disparaît au retour. */
function useHome() {
  const { ctx } = useApp();
  const q = useQuery({ queryKey: ['accueil', 'tableau'], queryFn: () => loadHome(ctx), staleTime: 0, refetchOnMount: 'always', placeholderData: keepPreviousData });
  return { data: q.data, loading: q.isPending, error: q.error ? errorMessage(q.error).text : null, reload: () => void q.refetch() };
}

function pctDelta(cur: number | null, prev: number | null): { txt: string; dir: 'up' | 'down' | 'flat' } | null {
  if (cur == null || prev == null) return null;
  if (prev === 0) return cur === 0 ? { txt: 'stable', dir: 'flat' } : { txt: 'pas de base de comparaison', dir: 'flat' };
  const p = ((cur - prev) / prev) * 100;
  if (Math.abs(p) < 0.05) return { txt: 'stable', dir: 'flat' };
  return { txt: `${p > 0 ? '+' : '−'}${Math.abs(p).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`, dir: p > 0 ? 'up' : 'down' };
}
function countDelta(cur: number | null, prev: number | null): { txt: string; dir: 'up' | 'down' | 'flat' } | null {
  if (cur == null || prev == null) return null;
  const d = cur - prev;
  return { txt: d === 0 ? 'stable' : `${d > 0 ? '+' : '−'}${Math.abs(d)}`, dir: d > 0 ? 'up' : d < 0 ? 'down' : 'flat' };
}
function Delta({ d, vs }: { d: { txt: string; dir: 'up' | 'down' | 'flat' } | null; vs: string }) {
  if (!d) return <div className="v-kpi-f">Comparaison indisponible</div>;
  const Icon = d.dir === 'up' ? ArrowUpRight : d.dir === 'down' ? ArrowDownRight : Minus;
  return <div className="v-kpi-f"><span className={`v-delta ${d.dir}`}><Icon size={14} aria-hidden="true" />{d.txt}</span> {vs}</div>;
}

const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function seriesLabel(what: string, values: number[]): string {
  const m = new Date().getMonth();
  const parts = values.map((v, i) => `${SHORT[(m - (values.length - 1 - i) + 12) % 12]} ${formatEuro(v)}`);
  return `${what} par mois sur 6 mois : ${parts.join(', ')} (mois en cours à date)`;
}

function KpiMoney({ label, k, month, sparkWhat, vs }: { label: string; k: Kpi; month: string; sparkWhat: string; vs: string }) {
  return (
    <div className="v-kpi">
      <div className="v-kpi-l">{label} · {month} à date<span className="acc-kpi-p">6 mois</span></div>
      <div className="v-kpi-row">
        <div className="v-kpi-v">{k.value == null ? <Unknown reason={k.unknownReason} /> : formatEuro(k.value)}</div>
        {k.series && <Spark values={k.series} label={seriesLabel(sparkWhat, k.series)} />}
      </div>
      <Delta d={pctDelta(k.value, k.previous)} vs={`${vs} (${k.previous == null ? '—' : formatEuro(k.previous)})`} />
    </div>
  );
}

function KpiCount({ label, k, vs }: { label: string; k: Kpi; vs: string }) {
  return (
    <div className="v-kpi">
      <div className="v-kpi-l">{label}</div>
      <div className="v-kpi-row">
        <div className="v-kpi-v">{k.value == null ? <Unknown reason={k.unknownReason} /> : k.value}</div>
        {k.side && <span className="v-kpi-side">{k.side}</span>}
      </div>
      {k.value == null ? <div className="v-kpi-f">{k.unknownReason}</div> : <Delta d={countDelta(k.value, k.previous)} vs={`${vs} (${k.previous ?? '—'})`} />}
    </div>
  );
}

function PrioRow({ p, n }: { p: PriorityItem; n: number }) {
  const Icon = ICONS[p.kind] ?? ListChecks;
  return (
    <Link className="v-prio-r" to={p.route} data-priority={p.key}>
      <span className="v-prio-n" aria-hidden="true">{n}</span>
      <span className={`v-act-ic ${p.critical || p.rank === 4 ? 'r4' : 'r1'}`} aria-hidden="true"><Icon size={16} /></span>
      <span className="v-prio-tx">
        <span className="v-act-t">{p.title}</span>
        <span className="v-act-d">{p.detail}</span>
        <span className="v-why">{p.critical ? 'Exception critique · ' : ''}{p.why}</span>
      </span>
      <span className="v-btn v-btn-secondary v-btn-sm" aria-hidden="true">{p.cta}</span>
    </Link>
  );
}

export function AccueilPage() {
  const q = useHome();
  return (
    <div className="acc-page">
      <QueryView q={q}>
        {(d) => {
          const top = d.prios.items.slice(0, 3);
          const next = d.prios.items.slice(3);
          const first = d.prios.items[0];
          const rdvToday = d.agenda.length;
          return (
            <>
              <div className="v-ph">
                <div>
                  <h1>{d.hello.hello}</h1>
                  <div className="v-sub">
                    {d.hello.date} · {d.hello.time} · {d.prios.total} action{d.prios.total > 1 ? 's' : ''} à traiter, {rdvToday} rendez-vous aujourd’hui
                  </div>
                </div>
                <div className="v-ph-act">
                  {first
                    ? <Link className="v-btn v-btn-primary" to={first.route} data-testid="accueil-commencer"><ArrowRight size={16} aria-hidden="true" />Commencer : {first.title.charAt(0).toLowerCase() + first.title.slice(1)}</Link>
                    : <Link className="v-btn v-btn-secondary" to="/messagerie">Ouvrir la Messagerie</Link>}
                </div>
              </div>

              <Link className={`acc-agent ${d.agent.state}`} to="/prospection" title={d.agent.detail}>
                <span className={`v-dot ${d.agent.state === 'actif' ? 'ok' : d.agent.state === 'desactive' ? '' : 'warn'}`} aria-hidden="true" />
                <span className="v-strong">{d.agent.label}</span>
                <span className="v-muted v-sm">{d.agent.detail}</span>
                <span className="v-sp" />
                <span className="v-faint v-sm">
                  {d.agent.lastRun ? `Dernière exécution : ${new Date(d.agent.lastRun.at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Aucune exécution enregistrée'}
                  {` · ${d.agent.sentToday} / ${d.agent.cap} envois de prospection aujourd’hui`}
                </span>
              </Link>

              <section className="v-kpis v-kpis-t" aria-label="Indicateurs principaux">
                <KpiMoney label="CA signé" k={d.kpis.signed} month={d.kpis.monthLabel} sparkWhat="CA signé" vs="vs même période du mois précédent" />
                <KpiMoney label="CA encaissé" k={d.kpis.cashed} month={d.kpis.monthLabel} sparkWhat="CA encaissé" vs="vs même période du mois précédent" />
                <KpiCount label="RDV qualifiés · 30 jours" k={d.kpis.qualified} vs="vs les 30 jours précédents" />
                <KpiCount label="Réponses positives · 30 jours" k={d.kpis.positive} vs="vs les 30 jours précédents" />
              </section>

              <div className="v-grid-2">
                <section aria-labelledby="acc-prio-h">
                  <div className="v-sec-h"><h2 id="acc-prio-h">Priorités</h2><span className="v-meta">{top.length} · urgence puis valeur</span></div>
                  {top.length === 0 ? (
                    <EmptyState title="Rien d’urgent pour l’instant" action={<Link className="v-btn v-btn-secondary v-btn-sm" to="/messagerie">Ouvrir la Messagerie</Link>}>
                      Aucune réponse, rendez-vous, échéance ni relance à traiter selon la règle de priorité.
                    </EmptyState>
                  ) : (
                    <div className="v-prio" data-testid="accueil-priorites">{top.map((p, i) => <PrioRow key={p.key} p={p} n={i + 1} />)}</div>
                  )}
                  {next.length > 0 && (
                    <>
                      <div className="v-sec-h acc-next-h">
                        <h3>Ensuite</h3><span className="v-meta">{next.length} sur {d.prios.total - top.length} restante{d.prios.total - top.length > 1 ? 's' : ''}</span>
                        <Link className="v-act v-btn v-btn-ghost v-btn-sm" to="/messagerie">Tout voir<ChevronRight size={14} aria-hidden="true" /></Link>
                      </div>
                      <div className="v-acts">
                        {next.map((p) => {
                          const Icon = ICONS[p.kind] ?? ListChecks;
                          return (
                            <Link key={p.key} className="v-act-r compact" to={p.route} data-priority={p.key}>
                              <span className="v-act-ic" aria-hidden="true"><Icon size={14} /></span>
                              <span><span className="v-act-t">{p.title}</span><span className="v-act-d"> · {p.detail}</span></span>
                              <span className="v-btn v-btn-ghost v-btn-sm" aria-hidden="true">{p.cta}<ChevronRight size={14} /></span>
                            </Link>
                          );
                        })}
                      </div>
                    </>
                  )}
                </section>

                <aside className="v-stack-l" aria-label="Agenda, objectifs et alertes">
                  <section aria-labelledby="acc-today-h">
                    <div className="v-sec-h"><h2 id="acc-today-h">Aujourd’hui</h2><span className="v-meta">{rdvToday} rendez-vous planifié{rdvToday > 1 ? 's' : ''}</span></div>
                    {rdvToday === 0 ? <p className="v-muted v-sm">Aucun rendez-vous aujourd’hui.</p> : d.agenda.map((a) => (
                      <div key={a.id} className="v-ev">
                        <div className="v-ev-t">{a.time}<small>{a.durationMin ? `${a.durationMin} min` : 'durée inconnue'}</small></div>
                        <div>
                          <div className="v-strong">{a.company ?? a.title}</div>
                          <div className="v-sm v-muted v-row">
                            {a.mode === 'Visio' ? <Video size={14} aria-hidden="true" /> : a.mode === 'Téléphone' ? <Phone size={14} aria-hidden="true" /> : <MapPin size={14} aria-hidden="true" />}
                            {[a.mode ?? 'Mode non précisé', a.location, a.title].filter(Boolean).join(' · ')}
                          </div>
                          {a.companyId && <Link className="v-btn v-btn-secondary v-btn-sm acc-ev-btn" to={`/clients/${a.companyId}`}><Presentation size={14} aria-hidden="true" />Préparer le rendez-vous</Link>}
                        </div>
                      </div>
                    ))}
                  </section>
                  <section aria-labelledby="acc-obj-h">
                    <div className="v-sec-h"><h2 id="acc-obj-h">Objectifs de {d.kpis.monthLabel}</h2><Link className="v-act v-btn v-btn-ghost v-btn-sm" to="/objectifs">Objectifs<ChevronRight size={14} aria-hidden="true" /></Link></div>
                    {d.objectives.length === 0 ? <p className="v-muted v-sm">Aucun objectif défini pour ce mois.</p> : d.objectives.map((o) => {
                      const m = METRICS[o.metric];
                      const pct = Math.min(100, Math.round((o.actual / o.target) * 100));
                      const fmt = (n: number) => (m.money ? formatEuro(n) : String(n));
                      return (
                        <div key={o.id} className="v-obj">
                          <div className="v-row v-sm"><span>{m.label}</span><span className="v-sp" /><span className="v-strong">{fmt(o.actual)} <span className="v-faint">/ {fmt(o.target)}</span></span></div>
                          <div className="v-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${m.label} : ${pct} %`}><i style={{ width: `${pct}%` }} /></div>
                          <div className="v-cap v-faint">{pct} %{o.actual < o.target ? ` · reste ${fmt(o.target - o.actual)}` : ' · objectif atteint'}</div>
                        </div>
                      );
                    })}
                  </section>
                  <section aria-labelledby="acc-alert-h">
                    <div className="v-sec-h"><h2 id="acc-alert-h">Alertes</h2><span className="v-meta">{d.alerts.filter((a) => a.level !== 'ok').length}</span></div>
                    <div className="v-alerts v-sm">
                      {d.alerts.map((a, i) => {
                        const Icon = a.level === 'ok' ? ShieldCheck : a.level === 'info' ? CalendarClock : TriangleAlert;
                        const body = <><Icon size={16} className={a.level === 'ok' ? 'acc-pos' : a.level === 'danger' ? 'acc-err' : 'acc-wrn'} aria-hidden="true" /><span className={a.level === 'ok' ? 'v-muted' : ''}>{a.text}</span></>;
                        return a.route ? <Link key={i} className="v-row acc-alert" to={a.route}>{body}</Link> : <div key={i} className="v-row">{body}</div>;
                      })}
                    </div>
                  </section>
                </aside>
              </div>
            </>
          );
        }}
      </QueryView>
    </div>
  );
}
