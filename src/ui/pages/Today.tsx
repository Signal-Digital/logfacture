/**
 * « Aujourd'hui » : la page d'accueil. Objectifs et progression, ce qu'il
 * faut faire maintenant, rendez-vous, signatures en attente et statistiques.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarCheck, Check, FileSignature, Inbox, Mail, Pencil, Phone, Receipt, Send, Target, TrendingUp, UserRoundSearch } from 'lucide-react';
import { useApp, useData } from '../core/app';
import { Button, Card, Empty, Field, Loading, Modal, Progress } from '../components/ui';
import { MoneyInput } from '../components/inputs';
import { goalsProgress, performanceStats, saveGoals, todayBoard, type GoalProgress } from '@/domain/performance';
import { setActivityStatus } from '@/domain/activities';
import { formatDateLong, formatDateTime, formatEuro } from '@/lib/format';
import type { GoalSettings } from '@/domain/settings';

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
}

function encouragement(goals: GoalProgress[]): string {
  const reached = goals.filter((g) => g.reached).length;
  const contacts = goals.find((g) => g.key === 'contacts');
  if (reached === goals.length) return 'Tous vos objectifs sont atteints. Superbe travail !';
  if (contacts && !contacts.reached && contacts.target > 0) {
    const left = contacts.target - contacts.done;
    return contacts.done === 0 ? `Objectif du jour : ${contacts.target} prises de contact. Premier appel ou premier email, et c'est parti !` : `Encore ${left} prise${left > 1 ? 's' : ''} de contact pour atteindre l'objectif du jour.`;
  }
  return reached ? `${reached} objectif${reached > 1 ? 's' : ''} atteint${reached > 1 ? 's' : ''} sur ${goals.length}. Continuez !` : 'Chaque contact vous rapproche du prochain client.';
}

export function TodayPage() {
  const { settings, ctx, run } = useApp();
  const nav = useNavigate();
  const [editGoals, setEditGoals] = useState(false);
  const { data: goals } = useData((c) => goalsProgress(c.db), []);
  const { data: board, loading } = useData((c) => todayBoard(c.db), []);
  const { data: stats } = useData((c) => performanceStats(c.db, 30), []);
  const first = (settings.company.manager || '').split(' ')[0];

  if (loading && !board) return <Loading />;
  const actions = board ? [
    { n: board.toValidate, label: 'prospect(s) à valider', hint: "Trouvés et analysés par l'agent", icon: UserRoundSearch, to: '/agent?onglet=prospects' },
    { n: board.toSend, label: 'message(s) à envoyer', hint: 'Emails, LinkedIn, appels et relances préparés', icon: Send, to: '/agent?onglet=messages' },
    { n: board.awaitingSignature.length, label: 'devis en attente de signature', hint: 'À relancer ou à faire signer', icon: FileSignature, to: '/signatures' },
    { n: board.overdueInvoices.count, label: 'facture(s) en retard', hint: board.overdueInvoices.count ? `${formatEuro(board.overdueInvoices.cents)} à encaisser` : '', icon: Receipt, to: '/factures?statut=en_retard' },
  ].filter((a) => a.n > 0) : [];

  return (
    <div className="today">
      <div className="today-hero">
        <div>
          <div className="today-date">{formatDateLong(new Date().toISOString().slice(0, 10))}</div>
          <h1>{greeting()}{first ? ` ${first}` : ''} 👋</h1>
          {goals && <div className="today-sub">{encouragement(goals)}</div>}
        </div>
        <Button icon={Pencil} onClick={() => setEditGoals(true)}>Mes objectifs</Button>
      </div>

      <div className="grid-4" style={{ marginBottom: 16 }}>
        {goals?.map((g) => {
          const pct = g.target > 0 ? Math.min(100, (g.done / g.target) * 100) : 0;
          return (
            <div key={g.key} className={`goal-card ${g.reached ? 'reached' : ''}`}>
              <div className="goal-label">{g.label} <span className="muted">· {g.period}</span></div>
              <div className="goal-value">
                {g.money ? formatEuro(g.done) : g.done}
                <span className="goal-target"> / {g.money ? formatEuro(g.target) : g.target}</span>
              </div>
              <Progress value={pct} label={`${g.label} · ${g.period}`} />
              <div className="goal-foot">{g.reached ? <><Check size={14} /> Objectif atteint</> : `${Math.round(pct)} %`}</div>
            </div>
          );
        })}
      </div>

      <div className="grid-3" style={{ alignItems: 'start' }}>
        <div className="col span-2" style={{ gap: 16 }}>
          <Card title="À faire maintenant">
            {!actions.length && !board?.todo.length ? (
              <Empty icon={Inbox} title="Rien en attente" text="Lancez une tournée de l'agent ou ajoutez des prospects pour remplir votre journée." />
            ) : (
              <div className="col" style={{ gap: 8 }}>
                {actions.map((a) => (
                  <button key={a.label} className="today-action" onClick={() => nav(a.to)}>
                    <a.icon size={18} />
                    <span className="grow" style={{ textAlign: 'left' }}><b>{a.n} {a.label}</b>{a.hint && <span className="muted small"> — {a.hint}</span>}</span>
                    <span className="muted small">Ouvrir →</span>
                  </button>
                ))}
                {board!.todo.map((t) => (
                  <div key={t.id} className="today-task">
                    {t.type === 'appel' ? <Phone size={16} /> : t.type === 'email' ? <Mail size={16} /> : <CalendarCheck size={16} />}
                    <div className="grow">
                      <div className="strong small">{t.title}</div>
                      <div className="tiny muted">
                        {t.company_id ? <Link to={`/entreprises/${t.company_id}`}>{t.company_name}</Link> : null}
                        {t.late ? <span style={{ color: 'var(--danger)' }}> · en retard ({formatDateTime(t.due_at)})</span> : <span> · {formatDateTime(t.due_at)}</span>}
                      </div>
                    </div>
                    <Button size="sm" icon={Check} onClick={() => run(() => setActivityStatus(ctx.db, t.id, 'fait'), 'Bien joué !')}>Fait</Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
          {board && board.awaitingSignature.length > 0 && (
            <Card title="En attente de signature" actions={<Button size="sm" onClick={() => nav('/signatures')}>Tout voir</Button>}>
              <div className="col" style={{ gap: 6 }}>
                {board.awaitingSignature.map((q) => (
                  <Link key={q.id} to={`/devis/${q.id}`} className="row" style={{ color: 'inherit' }}>
                    <FileSignature size={15} /> <span className="strong small grow">{q.company_name}</span>
                    <span className="small">{formatEuro(q.total_ht_cents)} HT</span>
                    <span className="tiny muted">envoyé le {formatDateTime(q.sent_at)}</span>
                  </Link>
                ))}
              </div>
            </Card>
          )}
        </div>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Rendez-vous">
            {!board?.rdvToday.length && !board?.rdvUpcoming.length ? (
              <div className="muted small">Aucun rendez-vous prévu dans les 7 jours. Votre prochain rendez-vous est peut-être dans les messages à envoyer !</div>
            ) : (
              <div className="col" style={{ gap: 8 }}>
                {board!.rdvToday.map((r) => (
                  <div key={r.id} className="today-rdv now"><b>Aujourd'hui {r.due_at!.slice(11, 16).replace(':', ' h ')}</b><br />{r.company_id ? <Link to={`/entreprises/${r.company_id}`}>{r.company_name}</Link> : r.title}</div>
                ))}
                {board!.rdvUpcoming.map((r) => (
                  <div key={r.id} className="today-rdv"><span className="small">{formatDateTime(r.due_at)}</span><br />{r.company_id ? <Link to={`/entreprises/${r.company_id}`}>{r.company_name}</Link> : r.title}</div>
                ))}
              </div>
            )}
          </Card>
          {stats && (
            <Card title="Vos 30 derniers jours">
              <div className="col small" style={{ gap: 8 }}>
                <StatLine icon={Target} label="Prises de contact" value={stats.contacts} />
                <StatLine icon={Mail} label="Taux de réponse" value={stats.replyRate == null ? '—' : `${stats.replyRate} %`} hint={`${stats.replies} réponse(s)`} />
                <StatLine icon={CalendarCheck} label="Rendez-vous obtenus" value={stats.rdv} hint={stats.rdvRate == null ? undefined : `${stats.rdvRate} % des contacts`} />
                <StatLine icon={FileSignature} label="Devis envoyés / signés" value={`${stats.quotesSent} / ${stats.quotesSigned}`} hint={stats.signRate == null ? undefined : `${stats.signRate} % signés`} />
                <StatLine icon={TrendingUp} label="Chiffre signé" value={formatEuro(stats.signedCents)} />
              </div>
            </Card>
          )}
          {board && board.overdueInvoices.count > 0 && (
            <div className="today-alert"><AlertTriangle size={16} /> {board.overdueInvoices.count} facture(s) en retard : <Link to="/factures?statut=en_retard">relancer</Link></div>
          )}
        </div>
      </div>
      {editGoals && <GoalsModal initial={settings.goals} onClose={() => setEditGoals(false)} />}
    </div>
  );
}

function StatLine({ icon: Icon, label, value, hint }: { icon: typeof Target; label: string; value: string | number; hint?: string }) {
  return (
    <div className="row">
      <Icon size={15} className="muted" />
      <span className="grow">{label}{hint && <span className="tiny muted"> · {hint}</span>}</span>
      <b>{value}</b>
    </div>
  );
}

function GoalsModal({ initial, onClose }: { initial: GoalSettings; onClose: () => void }) {
  const { ctx, run, reloadSettings } = useApp();
  const [g, setG] = useState<GoalSettings>(initial);
  const num = (k: 'daily_contacts' | 'weekly_rdv' | 'monthly_quotes') => (
    <input className="input" type="number" min={0} max={500} value={g[k]} onChange={(e) => setG({ ...g, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
  );
  return (
    <Modal title="Mes objectifs" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={async () => { const ok = await run(async () => { await saveGoals(ctx.db, g); await reloadSettings(); return true; }, 'Objectifs enregistrés'); if (ok) onClose(); }}>Enregistrer</Button></>}>
      <div className="col">
        <div className="small muted">Des objectifs ambitieux mais atteignables entretiennent la motivation. Vous pourrez les ajuster à tout moment.</div>
        <div className="grid-2">
          <Field label="Prises de contact par jour" help="Emails, appels et messages LinkedIn envoyés.">{num('daily_contacts')}</Field>
          <Field label="Rendez-vous par semaine">{num('weekly_rdv')}</Field>
          <Field label="Devis envoyés par mois">{num('monthly_quotes')}</Field>
          <Field label="Chiffre signé par mois (HT)"><MoneyInput value={g.monthly_signed_cents} onChange={(v) => setG({ ...g, monthly_signed_cents: Math.max(0, v) })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={g.celebrations} onChange={(e) => setG({ ...g, celebrations: e.target.checked })} /> Célébrer les objectifs atteints, les rendez-vous décrochés et les devis signés</label>
      </div>
    </Modal>
  );
}
