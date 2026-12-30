/** Onglets opérationnels de l'agent : tournée, prospects détectés, messages, rapports. */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarCheck, CheckCircle2, Circle, Copy, Inbox, Mail, Play, PlugZap, Search, Send, Square, Target, UserRoundSearch, Wifi } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { Alert, Badge, Button, Card, Empty, Kpi, Loading, Progress } from '../../components/ui';
import { agentRunner } from '@/domain/prospecting/runner';
import { setupChecklist } from '@/domain/prospecting/overview';
import { testConnection, type ConnectionTest } from '@/domain/prospecting/net';
import { CANDIDATE_STATUS, WEBSITE_STATUS, executivesOf, listCandidates, listDrafts, type CandidateStatus } from '@/domain/prospecting/candidates';
import { listReports, reportText, type DailyReport } from '@/domain/prospecting/report';
import { displayName } from '@/domain/prospecting/sirene';
import { REPLY_CATEGORIES, prepareReplyDraft, setReplyCategory, type ReplyCategory } from '@/domain/prospecting/replies';
import { INBOX_KIND, bounceReason, inboxCount, inboxStatus, listInbox, prepareResend, setInboxStatus, syncInbox, technicalBounces } from '@/domain/prospecting/inbox';
import { applyContactRequirement, pendingEmailRewrites, recordReply, rewritePendingEmails } from '@/domain/prospecting/candidates';
import { HEADCOUNT_RANGES } from '@/domain/settings';
import { formatDate, formatDateTime } from '@/lib/format';
import { DraftCard, FollowUpBatch, ScoreBadge, SiteBadge, linkedinSearchUrl, useRunner } from './agentUi';

export function OverviewTab({ goSettings }: { goSettings: () => void }) {
  const { ctx, settings, run, platform, toast } = useApp();
  const nav = useNavigate();
  const p = useRunner();
  const [test, setTest] = useState<ConnectionTest | null>(null);
  const { data: reports } = useData((c) => listReports(c.db, 1), [p.running]);
  const { data: counts } = useData(async (c) => ({
    toValidate: (await c.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'qualifie'"))?.n ?? 0,
    toSend: (await c.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status IN ('brouillon','approuve')"))?.n ?? 0,
  }), [p.running]);
  const report = reports?.[0];
  const steps = setupChecklist(settings.prospecting, test ? test.ok : null);
  const ready = settings.prospecting.enabled && platform.kind === 'tauri';
  const start = () => run(async () => {
    const r = await agentRunner.run(ctx, { reason: 'manuel' });
    if (r?.run) toast(`Tournée terminée : ${r.run.qualified} prospect(s) qualifié(s), ${r.run.drafts} avec messages prêts.`, 'success');
  });
  return (
    <div className="col" style={{ gap: 16 }}>
      {platform.kind === 'browser' && <Alert tone="warning">Mode démonstration : l'agent (accès réseau) fonctionne uniquement dans l'application de bureau (Windows ou Mac).</Alert>}
      <Card title="Tournée de prospection" actions={p.running ? <Button icon={Square} onClick={() => agentRunner.stop()}>Arrêter</Button> : <Button variant="accent" icon={Play} disabled={!ready} onClick={start}>Lancer la tournée maintenant</Button>}>
        {p.running ? (
          <div className="col" style={{ gap: 8 }}>
            <div className="row"><span className="spinner" style={{ width: 16, height: 16 }} /><b>{p.phase}</b><span className="muted small grow">{p.detail}</span></div>
            {p.total > 0 && <><Progress value={(p.done / p.total) * 100} /><div className="small muted">{p.done} / {p.total} entreprise(s) analysée(s)</div></>}
            <div className="small muted">Vous pouvez continuer à utiliser Signal Desk pendant la tournée. Elle ne contacte personne : tout ce qu'elle prépare attend votre validation.</div>
          </div>
        ) : (
          <div className="col" style={{ gap: 6 }}>
            <div>
              La tournée cherche jusqu'à <b>{settings.prospecting.daily_candidates}</b> entreprises par jour ({settings.prospecting.zone_mode === 'rayon' && settings.prospecting.zone_city ? `${settings.prospecting.zone_radius_km} km autour de ${settings.prospecting.zone_city.nom}` : settings.prospecting.departments.length ? `départements ${settings.prospecting.departments.join(', ')}` : 'toute la France'}{settings.prospecting.sectors.length ? `, ${settings.prospecting.sectors.length} secteur(s) ciblé(s)` : ''}), analyse leur site, calcule leur score et prépare des messages pour les <b>{settings.prospecting.daily_drafts}</b> meilleures.
            </div>
            <div className="small muted">
              {settings.prospecting.auto_daily_run ? 'Elle se lance automatiquement une fois par jour à l\'ouverture de Signal Desk.' : 'Lancement automatique désactivé (Réglages).'}
              {report ? ` Dernier rapport : ${formatDateTime(report.generated_at)}.` : ''}
              {' '}Durée indicative : 15 à 40 minutes (politesse envers les sites visités).
            </div>
            {p.lastError && <Alert tone="danger">{p.lastError}</Alert>}
          </div>
        )}
      </Card>
      {steps.some((s) => !s.done) && (
        <Card title="Mise en route" actions={<Button size="sm" icon={Wifi} disabled={!settings.prospecting.enabled} onClick={async () => { const r = await run(() => testConnection(ctx)); if (r) setTest(r); }}>Tester la connexion</Button>}>
          <div className="col" style={{ gap: 10 }}>
            {steps.map((s) => (
              <div key={s.key} className="row top">
                {s.done ? <CheckCircle2 size={18} color="var(--success)" /> : <Circle size={18} color="var(--muted)" />}
                <div className="grow"><div className={s.done ? '' : 'strong'}>{s.label}</div>{!s.done && <div className="small muted">{s.hint}</div>}</div>
              </div>
            ))}
            {test && <Alert tone={test.ok ? 'success' : 'danger'}>{test.message} ({test.elapsed_ms} ms)</Alert>}
            {!settings.prospecting.enabled && <div><Button variant="primary" icon={PlugZap} onClick={goSettings}>Ouvrir les réglages</Button></div>}
          </div>
        </Card>
      )}
      <div className="grid-4">
        <Kpi hero label="Prospects à valider" value={counts?.toValidate ?? 0} hint="Qualifiés, en attente de votre décision" icon={UserRoundSearch} onClick={() => nav('/agent?onglet=prospects')} />
        <Kpi label="Messages à envoyer" value={counts?.toSend ?? 0} hint={report ? `dont ${report.pipeline.followups_due} relance(s)` : undefined} icon={Send} onClick={() => nav('/agent?onglet=messages')} />
        <Kpi label="Envoyés sur 7 jours" value={report?.pipeline.sent_7d ?? 0} hint={`${report?.pipeline.replies_7d ?? 0} réponse(s)`} icon={Mail} />
        <Kpi label="Rendez-vous sur 7 jours" value={report?.pipeline.rdv_7d ?? 0} icon={CalendarCheck} tone="success" />
      </div>
      {report ? <ReportCard report={report} /> : <Card title="Rapport du jour"><Empty icon={Inbox} title="Aucun rapport pour l'instant" text="Le rapport est produit à la fin de chaque tournée." /></Card>}
      <Card title="Règles de fonctionnement">
        <ul className="col" style={{ gap: 6, margin: 0, paddingLeft: 18 }}>
          <li><b>Validation humaine</b> : aucune fiche n'entre dans le CRM et aucun message ne part sans votre clic. Signal Desk n'envoie rien lui-même : vous envoyez depuis votre messagerie, LinkedIn ou votre téléphone.</li>
          <li><b>LinkedIn</b> : l'agent ne s'y connecte jamais (conditions d'utilisation de LinkedIn). Il prépare la note et le message, vous les collez vous-même.</li>
          <li><b>RGPD</b> : données professionnelles publiques, source conservée, entreprises opposées à la prospection écartées, liste d'opposition vérifiée à chaque étape, conservation {settings.prospecting.retention_months} mois.</li>
          <li><b>Gratuit et transparent</b> : annuaire public de l'État, OpenStreetMap, PageSpeed (Google, gratuit). Chaque requête est inscrite dans le journal réseau.</li>
        </ul>
      </Card>
    </div>
  );
}

export function ReportCard({ report, compact }: { report: DailyReport; compact?: boolean }) {
  const { platform, toast } = useApp();
  const r = report.run;
  return (
    <Card title={`Rapport du ${formatDate(report.day)}`} actions={<Button size="sm" icon={Copy} onClick={async () => { await platform.copyText(reportText(report)); toast('Rapport copié', 'success'); }}>Copier</Button>}>
      <div className="col" style={{ gap: 12 }}>
        {r && (
          <div className="row wrap" style={{ gap: 18 }}>
            <span><b>{r.discovered}</b> trouvée(s)</span>
            <span><b>{r.analysed}</b> analysée(s)</span>
            <span><b>{r.qualified}</b> qualifiée(s)</span>
            <span><b>{r.drafts}</b> avec messages prêts</span>
            <span><b>{r.followups_released}</b> relance(s) prête(s)</span>
            <span><b>{r.rdv_detected}</b> rendez-vous détecté(s)</span>
            <span className="muted">{r.requests} requête(s) réseau</span>
          </div>
        )}
        <ul style={{ margin: 0, paddingLeft: 18 }}>{report.advice.map((a, i) => <li key={i}>{a}</li>)}</ul>
        {!compact && report.top.length > 0 && (
          <div>
            <div className="strong small" style={{ marginBottom: 6 }}>Meilleurs prospects à valider</div>
            <div className="col" style={{ gap: 4 }}>
              {report.top.map((t) => (
                <Link key={t.id} to={`/agent/prospects/${t.id}`} className="row" style={{ color: 'inherit' }}>
                  <ScoreBadge score={t.score} /> <span className="strong">{t.name}</span> <span className="muted small">{t.city} · {WEBSITE_STATUS[t.website_status] ?? ''} · {t.summary}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
        {!compact && report.upcoming_rdv.length > 0 && (
          <div>
            <div className="strong small" style={{ marginBottom: 6 }}>Rendez-vous à venir</div>
            {report.upcoming_rdv.map((a, i) => <div key={i}><Link to={`/entreprises/${a.company_id}`}>{a.name}</Link> — {formatDateTime(a.due_at)}</div>)}
          </div>
        )}
        {r && Object.keys(r.skipped).length > 0 && <div className="small muted">Entreprises écartées automatiquement : {Object.entries(r.skipped).map(([k, v]) => `${k} (${v})`).join(', ')}.</div>}
        {r && r.errors.length > 0 && (
          <details><summary className="small" style={{ cursor: 'pointer' }}>{r.errors.length} incident(s)</summary><ul className="small muted">{r.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></details>
        )}
      </div>
    </Card>
  );
}

const FILTERS: { key: CandidateStatus | 'tous'; label: string }[] = [
  { key: 'qualifie', label: 'À valider' },
  { key: 'analyse', label: 'Analysés (incomplets ou sous le seuil)' },
  { key: 'nouveau', label: 'À analyser' },
  { key: 'ajoute_crm', label: 'Dans le CRM' },
  { key: 'ecarte', label: 'Écartés' },
  { key: 'oppose', label: 'Opposition' },
  { key: 'tous', label: 'Tous' },
];

export function ProspectsTab() {
  const nav = useNavigate();
  const [status, setStatus] = useState<CandidateStatus | 'tous'>('qualifie');
  const [search, setSearch] = useState('');
  // Le réglage « coordonnées exigées » est appliqué à l'ouverture de la liste (sans attendre une tournée).
  const { data, loading } = useData(async (c) => { await applyContactRequirement(c.db); return listCandidates(c.db, { status, search: search || undefined }); }, [status, search]);
  const { data: counts } = useData(async (c) => {
    await applyContactRequirement(c.db);
    const rows = await c.db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM prospect_candidates GROUP BY status');
    return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
  }, []);
  const total = Object.values(counts ?? {}).reduce((a, b) => a + b, 0);
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap">
        {FILTERS.map((f) => (
          <button key={f.key} className={`chip ${status === f.key ? 'on' : ''}`} onClick={() => setStatus(f.key)}>
            {f.label} <span className="muted">{f.key === 'tous' ? total : counts?.[f.key] ?? 0}</span>
          </button>
        ))}
        <span className="grow" />
        <div className="row" style={{ gap: 6 }}><Search size={16} /><input className="input sm" style={{ width: 240 }} placeholder="Nom, ville, SIREN, site…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      </div>
      <Card pad={false}>
        {loading && !data ? <Loading /> : !data?.length ? (
          <Empty icon={Target} title="Aucun prospect dans cette liste" text={status === 'qualifie' ? 'Lancez une tournée : les entreprises qualifiées apparaîtront ici.' : undefined} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Score</th><th>Entreprise</th><th>Ville</th><th>Site</th><th>Taille</th><th>Contact</th><th>Détectée le</th><th>Statut</th></tr></thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id} className="clickable" onClick={() => nav(`/agent/prospects/${c.id}`)}>
                    <td><ScoreBadge score={c.score} /></td>
                    <td><div className="cell-title">{displayName(c)}</div><div className="tiny muted">{c.naf_label}</div></td>
                    <td>{c.city}{c.department ? <span className="muted small"> ({c.department})</span> : ''}</td>
                    <td className="small"><SiteBadge c={c} /></td>
                    <td className="small">{HEADCOUNT_RANGES.find((h) => h.code === c.headcount_range)?.label ?? '—'}</td>
                    <td className="small">{[c.email && (['confirmee', 'manuelle'].includes(c.email_status ?? '') ? 'email' : 'email (à vérifier)'), c.phone && 'tél.', c.linkedin_url && 'LinkedIn'].filter(Boolean).join(', ') || '—'}</td>
                    <td className="small">{formatDate(c.found_at)}</td>
                    <td><Badge tone={CANDIDATE_STATUS[c.status].tone} plain>{CANDIDATE_STATUS[c.status].label}</Badge>{c.outcome && <div className="tiny muted">{c.outcome === 'rdv' ? 'RDV obtenu' : c.outcome === 'interesse' ? 'Intéressé' : c.outcome === 'stop' ? 'STOP' : 'Pas intéressé'}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Envois suspendus : rappel visible dans la file des messages. */
function SendingPausedBanner() {
  const { settings } = useApp();
  if (!settings.prospecting.sending_paused) return null;
  return (
    <Alert tone="warning">
      <b>Envois de prospection suspendus</b> : vous pouvez relire et corriger les messages, mais aucun premier email ni relance ne part. Pour reprendre : Réglages de l'agent → Envois.
    </Alert>
  );
}

export function MessagesTab() {
  const [params] = useSearchParams();
  const [view, setView] = useState<'a_traiter' | 'planifie' | 'envoye' | 'reponses'>(params.get('vue') === 'reponses' ? 'reponses' : 'a_traiter');
  const { data, loading } = useData((c) => (view === 'reponses' ? Promise.resolve([]) : listDrafts(c.db, { status: view })), [view]);
  const { data: replies } = useData((c) => inboxCount(c), []);
  const { data: counts } = useData(async (c) => {
    const rows = await c.db.all<{ k: string; n: number }>("SELECT CASE WHEN status IN ('brouillon','approuve') THEN 'a_traiter' ELSE status END AS k, COUNT(*) AS n FROM outreach_drafts GROUP BY k");
    return Object.fromEntries(rows.map((r) => [r.k, r.n])) as Record<string, number>;
  }, []);
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap">
        {([['a_traiter', 'À envoyer'], ['planifie', 'Relances planifiées'], ['envoye', 'Envoyés']] as const).map(([k, l]) => (
          <button key={k} className={`chip ${view === k ? 'on' : ''}`} onClick={() => setView(k)}>{l} <span className="muted">{counts?.[k] ?? 0}</span></button>
        ))}
        <button className={`chip ${view === 'reponses' ? 'on' : ''}`} onClick={() => setView('reponses')}>Réponses <span className={replies ? '' : 'muted'}>{replies ?? 0}</span></button>
      </div>
      {(view === 'a_traiter' || view === 'planifie') && <SendingPausedBanner />}
      {(view === 'a_traiter' || view === 'planifie') && <ToneRewrite />}
      {view === 'reponses' && <RepliesView />}
      {view === 'a_traiter' && <FollowUpBatch />}
      {view === 'a_traiter' && <Alert tone="info">Relisez, modifiez si besoin, puis envoyez <b>vous-même</b> : « Ouvrir dans ma messagerie » prépare l'email dans votre logiciel habituel. Confirmez ensuite l'envoi : le prospect passe à « Contacté » et les relances sont planifiées.</Alert>}
      {view === 'reponses' ? null : loading && !data ? <Loading /> : !data?.length ? <Card><Empty icon={Inbox} title="Aucun message" text={view === 'a_traiter' ? 'Les messages préparés par la tournée apparaîtront ici.' : undefined} /></Card> : (
        <div className="col" style={{ gap: 12 }}>
          {data.map((d) => (
            <DraftCard key={d.id} draft={d} showCandidate candidateId={d.candidate_id!} candidateName={displayName({ name: d.candidate_name, enseigne: d.candidate_enseigne })} inCrm={d.candidate_status === 'ajoute_crm'} linkedinUrl={d.candidate_linkedin} linkedinSearch={linkedinSearchUrl(executivesOf({ executives: d.candidate_executives })[0], displayName({ name: d.candidate_name, enseigne: d.candidate_enseigne }))} />
          ))}
        </div>
      )}
    </div>
  );
}

const TONE_KEY = 'signal-desk.ton-emails-v2';

/** Proposition unique : réécrire avec le nouveau ton (v0.12) les emails pas encore envoyés. */
function ToneRewrite() {
  const { ctx, run, confirm, toast } = useApp();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(TONE_KEY) === '1'; } catch { return false; } });
  const { data } = useData((c) => pendingEmailRewrites(c.db), []);
  const hide = () => { try { localStorage.setItem(TONE_KEY, '1'); } catch { /* préférence non mémorisée */ } setHidden(true); };
  if (hidden || !data || data.first + data.followUps === 0) return null;
  const go = async () => {
    const ok = await confirm({
      title: 'Réécrire les emails pas encore envoyés ?',
      message: `${data.first} premier(s) email(s) et ${data.followUps} relance(s) seront réécrits avec le nouveau ton (plus court, une seule observation, une question simple). Les dates des relances ne changent pas et rien n'est envoyé : les premiers emails repassent en « À envoyer » pour relecture.\n\nSi vous avez modifié certains de ces emails à la main, ces modifications seront remplacées.`,
      confirmLabel: 'Réécrire',
    });
    if (!ok) return;
    await run(async () => {
      const r = await rewritePendingEmails(ctx.db, { ctx, onAiSkip: (w) => toast(`IA non utilisée : ${w}`, 'info') });
      hide();
      toast(`${r.first} email(s) et ${r.followUps} relance(s) réécrits avec le nouveau ton.`, 'success');
      return true;
    });
  };
  return (
    <Alert tone="info" title="Nouveau ton des emails de prospection">
      <div className="col" style={{ gap: 8 }}>
        <span>Les nouveaux emails sont plus courts et plus doux : une seule observation présentée comme une piste, et une simple question (« Voulez-vous que je vous envoie mes idées ? »). {data.first + data.followUps} email(s) pas encore envoyé(s) utilisent encore l'ancien ton.</span>
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" variant="accent" onClick={go}>Réécrire avec le nouveau ton</Button>
          <Button size="sm" variant="ghost" onClick={hide}>Garder tels quels</Button>
        </div>
      </div>
    </Alert>
  );
}

export function ReportsTab() {
  const { data, loading } = useData((c) => listReports(c.db, 60), []);
  if (loading && !data) return <Loading />;
  if (!data?.length) return <Card><Empty icon={Inbox} title="Aucun rapport" text="Un rapport est produit à la fin de chaque tournée." /></Card>;
  return <div className="col" style={{ gap: 12 }}>{data.map((r) => <ReportCard key={r.day} report={r} compact />)}</div>;
}

/** Réponses des prospects lues dans votre boîte de réception. */
function RepliesView() {
  const { ctx, run, toast } = useApp();
  const nav = useNavigate();
  const [all, setAll] = useState(false);
  const { data: st } = useData((c) => inboxStatus(c), []);
  const { data, loading } = useData((c) => listInbox(c, { status: all ? 'tous' : 'a_traiter' }), [all]);
  const check = () => run(async () => {
    const r = await syncInbox(ctx);
    toast(r.matched ? `${r.matched} message(s) de prospects : ${r.replies} réponse(s) dont ${r.interesting} intéressante(s), ${r.stops} STOP, ${r.bounces} rebond(s), ${r.absences} réponse(s) automatique(s) ; ${r.drafts} réponse(s) préparée(s) à relire` : `${r.checked} email(s) lus, aucun nouveau message de prospect`, 'success');
    return true;
  });
  return (
    <div className="col" style={{ gap: 12 }}>
      <Card>
        <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {st?.ready
            ? <span className="small">Boîte de réception vérifiée automatiquement toutes les 15 minutes{st.last ? ` (dernière : ${formatDateTime(st.last)})` : ''}. Les STOP sont appliqués aussitôt ; toute réponse (même automatique) interrompt les relances du prospect. Une réponse est préparée, jamais envoyée sans vous.</span>
            : <span className="small muted">Lecture des réponses inactive : {st?.reason} Activez-la dans Réglages → Services connectés.</span>}
          <span className="grow" />
          <label className="check small"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Afficher aussi les messages traités</label>
          {!!data?.some((m) => m.kind === 'rebond' && m.status === 'a_traiter' && m.candidate_id && bounceReason(m.snippet) === 'technique') && (
            <Button size="sm" onClick={() => run(async () => {
              const ids = await technicalBounces(ctx);
              let n = 0;
              for (const id of ids) if (await prepareResend(ctx, id)) n++;
              toast(`${n} email(s) refusé(s) pour raison technique remis en « À envoyer » : relisez-les puis envoyez-les.`, 'success');
              return true;
            })}>Préparer le renvoi des emails refusés</Button>
          )}
          <Button size="sm" icon={Inbox} disabled={!st?.ready} onClick={check}>Vérifier maintenant</Button>
        </div>
      </Card>
      {loading && !data ? <Loading /> : !data?.length ? <Card><Empty icon={Inbox} title="Aucune réponse à traiter" text="Les réponses de vos prospects apparaîtront ici." /></Card> : data.map((m) => {
        const name = m.candidate_name ? displayName({ name: m.candidate_name, enseigne: m.candidate_enseigne }) : m.from_email;
        const done = (fn: () => Promise<unknown>, msg: string) => run(async () => { await fn(); await setInboxStatus(ctx, m.id, 'traite'); return true; }, msg);
        return (
          <Card key={m.id}>
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {m.category && REPLY_CATEGORIES[m.category]
                  ? <Badge tone={REPLY_CATEGORIES[m.category].tone}>{REPLY_CATEGORIES[m.category].label}</Badge>
                  : <Badge tone={INBOX_KIND[m.kind].tone}>{INBOX_KIND[m.kind].label}</Badge>}
                <b>{name}</b>
                <span className="small muted">{m.from_email}{m.received_iso || m.received_at ? ` · ${formatDateTime(m.received_iso ?? m.received_at!)}` : ''}</span>
                {m.status !== 'a_traiter' && <Badge tone="muted" plain>{m.status === 'traite' ? 'Traité' : 'Ignoré'}</Badge>}
              </div>
              <div className="small"><b>{m.subject}</b></div>
              {m.snippet && <div className="small" style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto', background: 'var(--surface-2, #f6f6f6)', padding: 8, borderRadius: 6 }}>{m.snippet}</div>}
              {m.category_reason && <div className="small muted">Classement : {m.category_reason}</div>}
              {m.action && <div className="small muted">{m.action}</div>}
              {m.status === 'a_traiter' && m.candidate_id && (
                <div className="row wrap" style={{ gap: 6 }}>
                  <Button size="sm" onClick={() => nav(`/agent/prospects/${m.candidate_id}`)}>Ouvrir la fiche</Button>
                  {m.category && m.kind !== 'rebond' && m.kind !== 'stop' && (
                    <select className="input" style={{ width: 'auto', height: 30 }} aria-label="Corriger la catégorie" value={m.category}
                      onChange={(e) => run(async () => { await setReplyCategory(ctx, m.id, e.target.value as ReplyCategory); return true; }, 'Catégorie corrigée')}>
                      {(Object.keys(REPLY_CATEGORIES) as ReplyCategory[]).filter((k) => k !== 'rebond' && k !== 'opposition').map((k) => <option key={k} value={k}>{REPLY_CATEGORIES[k].label}</option>)}
                    </select>
                  )}
                  {m.category && REPLY_CATEGORIES[m.category]?.draft && (
                    <Button size="sm" variant="accent" onClick={() => run(async () => {
                      const id = await prepareReplyDraft(ctx, m.id, { onAiSkip: (why) => toast(`IA non utilisée : ${why}`, 'info') });
                      if (id) nav('/agent?onglet=messages');
                      return true;
                    })}>{m.reply_draft_id ? 'Voir la réponse préparée' : 'Préparer une réponse'}</Button>
                  )}
                  {m.kind === 'rebond' && bounceReason(m.snippet) !== 'adresse' && <Button size="sm" variant="accent" onClick={() => run(async () => {
                    const id = await prepareResend(ctx, m.id);
                    toast(id ? 'Nouvel envoi préparé : Messages → À envoyer' : 'Aucun email envoyé à renvoyer pour ce prospect', id ? 'success' : 'info');
                    return true;
                  })}>Préparer le renvoi</Button>}
                  {m.kind !== 'rebond' && !m.candidate_outcome && <Button size="sm" variant="accent" onClick={() => done(() => recordReply(ctx, m.candidate_id!, 'interesse', { note: m.snippet.slice(0, 300) }), 'Prospect intéressé')}>Intéressé</Button>}
                  {m.kind !== 'rebond' && !m.candidate_outcome && <Button size="sm" onClick={() => done(() => recordReply(ctx, m.candidate_id!, 'pas_interesse'), 'Classé : pas intéressé')}>Pas intéressé</Button>}
                  <Button size="sm" variant="ghost" onClick={() => run(async () => { await setInboxStatus(ctx, m.id, 'traite'); return true; })}>Marquer comme traité</Button>
                </div>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
