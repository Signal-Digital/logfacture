/**
 * Agent de prospection — vue d'ensemble, réglages, opposition RGPD et
 * journal réseau. Version 0.5.0 : fondations (aucune recherche automatique
 * n'est encore lancée).
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bot, CheckCircle2, Circle, Globe, PlugZap, ShieldBan, ShieldCheck, Trash2, UserRoundSearch, Wifi } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { useLeaveGuard } from '../../core/guard';
import { Alert, Badge, Button, Card, Checkbox, Empty, Field, Kpi, Loading, PageHead, Switch, Tabs } from '../../components/ui';
import { HEADCOUNT_RANGES, DEFAULT_EXCLUDED_NAF, setSetting, type ProspectingSettings } from '@/domain/settings';
import { logEvent } from '@/domain/audit';
import { agentOverview, setupChecklist } from '@/domain/prospecting/overview';
import { listHttpLog, purgeHttpLog, testConnection, type ConnectionTest } from '@/domain/prospecting/net';
import {
  OPTOUT_KINDS, addOptout, listExpiredCandidates, listOptouts, purgeExpiredCandidates, removeOptout, type OptoutKind, type OptoutResult,
} from '@/domain/prospecting/compliance';
import { formatDate, formatDateTime, formatFileSize, today } from '@/lib/format';

type TabKey = 'apercu' | 'reglages' | 'rgpd' | 'journal';

export function AgentPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('onglet') as TabKey) || 'apercu';
  const setTab = (k: TabKey) => setParams(k === 'apercu' ? {} : { onglet: k }, { replace: true });
  const { settings } = useApp();
  return (
    <>
      <PageHead
        title="Agent de prospection"
        subtitle="Recherche de TPE et PME, analyse de leur site, messages à valider et prise de rendez-vous — sans abonnement"
        actions={settings.prospecting.enabled ? <Badge tone="success">Agent activé</Badge> : <Badge tone="neutral">Agent désactivé</Badge>}
      />
      <div style={{ marginBottom: 16 }}>
        <Tabs<TabKey>
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'apercu', label: "Vue d'ensemble" },
            { key: 'reglages', label: 'Réglages' },
            { key: 'rgpd', label: 'Opposition et RGPD' },
            { key: 'journal', label: 'Journal réseau' },
          ]}
        />
      </div>
      {tab === 'apercu' && <Overview goSettings={() => setTab('reglages')} />}
      {tab === 'reglages' && <SettingsTab />}
      {tab === 'rgpd' && <RgpdTab />}
      {tab === 'journal' && <JournalTab />}
    </>
  );
}

const ROADMAP: { version: string; label: string; done: boolean }[] = [
  { version: '0.5.0', label: 'Fondations : accès réseau sécurisé, réglages, opposition RGPD, journal', done: true },
  { version: '0.6.0', label: "Recherche des TPE et PME dans l'annuaire officiel des entreprises", done: false },
  { version: '0.7.0', label: 'Identification des sites et audit SEO / technique', done: false },
  { version: '0.8.0', label: 'Score sur 100 et messages personnalisés', done: false },
  { version: '0.9.0', label: 'File de validation, envoi, lien de rendez-vous et relances', done: false },
  { version: '0.10.0', label: "Rendez-vous détectés dans votre agenda", done: false },
  { version: '0.11.0', label: 'Rapport quotidien', done: false },
];

function Overview({ goSettings }: { goSettings: () => void }) {
  const { ctx, settings, run, platform } = useApp();
  const [test, setTest] = useState<ConnectionTest | null>(null);
  const { data } = useData((c) => agentOverview(c.db, today()), []);
  const steps = setupChecklist(settings.prospecting, test ? test.ok : null);
  const candidates = data?.candidates ?? {};
  const total = Object.values(candidates).reduce((a, b) => a + b, 0);
  const doTest = async () => {
    const r = await run(() => testConnection(ctx));
    if (r) setTest(r);
  };
  return (
    <div className="col" style={{ gap: 16 }}>
      <Alert tone="info" title="Version 0.5.0 — fondations de l'agent">
        Cette version installe le socle : accès réseau sécurisé (désactivé par défaut), réglages, liste d'opposition RGPD et journal de chaque requête.
        La recherche automatique des entreprises arrive dans la prochaine version. Aucune fiche de votre CRM n'est modifiée par l'agent.
      </Alert>
      {platform.kind === 'browser' && <Alert tone="warning">Mode démonstration : l'accès réseau de l'agent n'est disponible que dans l'application Windows.</Alert>}
      <div className="grid-4">
        <Kpi hero label="Entreprises détectées" value={total} hint="Zone d'attente, hors CRM" icon={UserRoundSearch} />
        <Kpi label="Messages à valider" value={data?.pendingDrafts ?? 0} icon={Bot} />
        <Kpi label="Oppositions (RGPD)" value={data?.optouts ?? 0} icon={ShieldBan} />
        <Kpi label="Requêtes réseau aujourd'hui" value={data?.httpToday ?? 0} hint={data?.httpErrorsToday ? `${data.httpErrorsToday} en erreur` : 'Toutes consignées dans le journal'} icon={Globe} tone={data?.httpErrorsToday ? 'warning' : undefined} />
      </div>
      <div className="grid-2">
        <Card title="Mise en route" actions={<Button size="sm" icon={Wifi} onClick={doTest} disabled={!settings.prospecting.enabled}>Tester la connexion</Button>}>
          <div className="col" style={{ gap: 12 }}>
            {steps.map((s) => (
              <div key={s.key} className="row top">
                {s.done ? <CheckCircle2 size={18} color="var(--success)" /> : <Circle size={18} color="var(--muted)" />}
                <div className="grow">
                  <div className={s.done ? '' : 'strong'}>{s.label}</div>
                  {!s.done && <div className="small muted">{s.hint}</div>}
                </div>
              </div>
            ))}
            {test && <Alert tone={test.ok ? 'success' : 'danger'}>{test.message} ({test.elapsed_ms} ms)</Alert>}
            {!settings.prospecting.enabled && <div><Button variant="primary" icon={PlugZap} onClick={goSettings}>Ouvrir les réglages</Button></div>}
          </div>
        </Card>
        <Card title="Feuille de route">
          <div className="col" style={{ gap: 10 }}>
            {ROADMAP.map((r) => (
              <div key={r.version} className="row top">
                {r.done ? <CheckCircle2 size={18} color="var(--success)" /> : <Circle size={18} color="var(--muted)" />}
                <div className="grow">{r.label}</div>
                <Badge tone={r.done ? 'success' : 'neutral'} plain>{r.version}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <Card title="Règles de fonctionnement">
        <ul className="col" style={{ gap: 6, margin: 0, paddingLeft: 18 }}>
          <li><b>Validation humaine obligatoire</b> : aucune fiche n'entre dans le CRM et aucun message ne part sans votre accord.</li>
          <li><b>LinkedIn</b> : l'agent ne s'y connecte jamais (conditions d'utilisation). Il prépare le message, vous l'envoyez vous-même.</li>
          <li><b>RGPD</b> : données professionnelles publiques uniquement, source conservée, liste d'opposition vérifiée avant chaque proposition, durée de conservation de {settings.prospecting.retention_months} mois.</li>
          <li><b>Transparence</b> : chaque requête réseau est inscrite dans le journal (site, date, motif). Aucun service payant, aucune donnée envoyée à une IA en ligne.</li>
          <li><b>Politesse</b> : respect de robots.txt et {settings.prospecting.crawl_delay_ms / 1000} s minimum entre deux pages d'un même site.</li>
        </ul>
      </Card>
    </div>
  );
}

const listToText = (l: (string | number)[]) => l.join(', ');
const textToList = (t: string) => t.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

function SettingsTab() {
  const { settings, ctx, run, reloadSettings } = useApp();
  const [v, setV] = useState<ProspectingSettings>(settings.prospecting);
  const [deps, setDeps] = useState(listToText(settings.prospecting.departments));
  const [naf, setNaf] = useState(settings.prospecting.excluded_naf.join('\n'));
  const [follow, setFollow] = useState(listToText(settings.prospecting.followup_days));
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);
  const set = (p: Partial<ProspectingSettings>) => {
    setV((x) => ({ ...x, ...p }));
    setDirty(true);
  };
  const depList = textToList(deps).map((d) => d.toUpperCase());
  const badDeps = depList.filter((d) => !/^(\d{2}|2A|2B|97\d)$/.test(d));
  const followList = textToList(follow).map(Number);
  const badFollow = followList.some((n) => !Number.isInteger(n) || n < 1 || n > 60);
  const bookingBad = v.booking_url !== '' && !/^https:\/\/\S+$/.test(v.booking_url);
  const icsBad = v.calendar_ics_url !== '' && !/^https:\/\/\S+$/.test(v.calendar_ics_url);
  const invalid = badDeps.length > 0 || badFollow || bookingBad || icsBad || v.headcount_ranges.length === 0;

  const save = async () => {
    const next: ProspectingSettings = {
      ...v,
      departments: depList,
      excluded_naf: textToList(naf).map((x) => x.toUpperCase()),
      followup_days: followList.sort((a, b) => a - b),
      daily_candidates: clamp(v.daily_candidates, 1, 500),
      daily_drafts: clamp(v.daily_drafts, 1, 100),
      min_score: clamp(v.min_score, 0, 100),
      retention_months: clamp(v.retention_months, 1, 36),
      crawl_delay_ms: clamp(v.crawl_delay_ms, 1000, 10000),
      max_pages_per_site: clamp(v.max_pages_per_site, 1, 15),
      min_company_age_months: clamp(v.min_company_age_months, 0, 120),
    };
    const ok = await run(async () => {
      await setSetting(ctx.db, 'prospecting', next);
      if (next.enabled !== settings.prospecting.enabled) {
        await logEvent(ctx.db, { entity: 'prospection', action: next.enabled ? 'activation' : 'desactivation', summary: next.enabled ? 'Agent de prospection activé (accès réseau autorisé)' : 'Agent de prospection désactivé (accès réseau coupé)' });
      }
      await logEvent(ctx.db, { entity: 'parametres', action: 'modification', summary: "Paramètres modifiés : agent de prospection" });
      await reloadSettings();
      return true;
    }, 'Réglages enregistrés');
    if (ok) {
      setV(next);
      setDirty(false);
    }
  };

  return (
    <div className="col" style={{ gap: 16 }}>
      <Card title="Activation">
        <div className="col" style={{ gap: 8 }}>
          <Switch checked={v.enabled} onChange={(x) => set({ enabled: x })} label={<b>Activer l'agent de prospection</b>} />
          <p className="small muted" style={{ margin: '0 0 0 46px' }}>
            Autorise Signal Desk à interroger l'annuaire public des entreprises et à consulter les sites des entreprises détectées.
            Désactivé, aucune requête ne sort de votre ordinateur. Toutes les requêtes sont visibles dans l'onglet « Journal réseau ».
          </p>
        </div>
      </Card>

      <Card title="Cibles">
        <div className="col" style={{ gap: 14 }}>
          <Field label="Taille des entreprises" required help="TPE : moins de 10 salariés. PME : de 10 à 249 salariés." error={v.headcount_ranges.length === 0 ? 'Choisissez au moins une tranche.' : null}>
            <div className="grid-3" style={{ gap: 6 }}>
              {HEADCOUNT_RANGES.map((h) => (
                <Checkbox
                  key={h.code}
                  checked={v.headcount_ranges.includes(h.code)}
                  onChange={(c) => set({ headcount_ranges: c ? [...v.headcount_ranges, h.code].sort() : v.headcount_ranges.filter((x) => x !== h.code) })}
                  label={<span>{h.label} <span className="muted small">({h.size})</span></span>}
                />
              ))}
            </div>
          </Field>
          <div className="grid-2">
            <Field label="Départements" help="Laissez vide pour toute la France. Exemple : 69, 38, 2A." error={badDeps.length ? `Département(s) non reconnu(s) : ${badDeps.join(', ')}` : null}>
              <input className="input" value={deps} placeholder="Toute la France" onChange={(e) => { setDeps(e.target.value); setDirty(true); }} />
            </Field>
            <Field label="Ancienneté minimale de l'entreprise (mois)" help="Écarte les entreprises trop récentes, encore sans budget.">
              <input className="input" type="number" min={0} max={120} value={v.min_company_age_months} onChange={(e) => set({ min_company_age_months: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label="Activités exclues (codes NAF, un par ligne)" help="Un préfixe exclut toute la division (ex. « 84. » = administration publique).">
            <textarea className="input" rows={5} value={naf} onChange={(e) => { setNaf(e.target.value); setDirty(true); }} />
          </Field>
          <div><Button size="sm" variant="ghost" onClick={() => { setNaf(DEFAULT_EXCLUDED_NAF.join('\n')); setDirty(true); }}>Rétablir la liste par défaut</Button></div>
        </div>
      </Card>

      <Card title="Rythme">
        <div className="grid-3">
          <Field label="Entreprises analysées par jour"><input className="input" type="number" min={1} max={500} value={v.daily_candidates} onChange={(e) => set({ daily_candidates: Number(e.target.value) })} /></Field>
          <Field label="Messages proposés par jour" help="20 à 30 par jour est un bon rythme pour un envoi manuel."><input className="input" type="number" min={1} max={100} value={v.daily_drafts} onChange={(e) => set({ daily_drafts: Number(e.target.value) })} /></Field>
          <Field label="Score minimal pour proposer un prospect (sur 100)"><input className="input" type="number" min={0} max={100} value={v.min_score} onChange={(e) => set({ min_score: Number(e.target.value) })} /></Field>
          <Field label="Relances après le premier message (jours)" help="Exemple : 4, 10" error={badFollow ? 'Indiquez des nombres de jours entre 1 et 60.' : null}>
            <input className="input" value={follow} onChange={(e) => { setFollow(e.target.value); setDirty(true); }} />
          </Field>
          <Field label="Délai entre deux pages d'un site (ms)" help="Politesse envers les sites analysés (1 000 minimum)."><input className="input" type="number" min={1000} max={10000} step={500} value={v.crawl_delay_ms} onChange={(e) => set({ crawl_delay_ms: Number(e.target.value) })} /></Field>
          <Field label="Pages analysées par site"><input className="input" type="number" min={1} max={15} value={v.max_pages_per_site} onChange={(e) => set({ max_pages_per_site: Number(e.target.value) })} /></Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <Switch checked={v.pagespeed_enabled} onChange={(x) => set({ pagespeed_enabled: x })} label="Mesurer la performance avec Google PageSpeed Insights (gratuit)" />
        </div>
      </Card>

      <Card title="Prise de rendez-vous">
        <div className="col" style={{ gap: 14 }}>
          <Field label="Lien public de réservation" help="Inséré dans chaque message : le prospect choisit lui-même un créneau." error={bookingBad ? "L'adresse doit commencer par https://" : null}>
            <input className="input" value={v.booking_url} placeholder="https://calendar.app.google/…" onChange={(e) => set({ booking_url: e.target.value.trim() })} />
          </Field>
          <Field label="Adresse secrète iCal de votre agenda (facultatif)" help="Permettra de détecter automatiquement les rendez-vous pris (version 0.10.0). Elle reste sur votre ordinateur." error={icsBad ? "L'adresse doit commencer par https://" : null}>
            <input className="input" value={v.calendar_ics_url} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" onChange={(e) => set({ calendar_ics_url: e.target.value.trim() })} />
          </Field>
          <details>
            <summary className="strong" style={{ cursor: 'pointer' }}>Créer gratuitement votre lien de réservation avec Google Agenda</summary>
            <ol className="col small" style={{ gap: 4, marginTop: 8 }}>
              <li>Créez un compte Google gratuit si vous n'en avez pas (accounts.google.com), de préférence avec votre adresse professionnelle.</li>
              <li>Ouvrez Google Agenda (calendar.google.com) → bouton <b>Créer</b> → <b>Agenda de réservation</b>.</li>
              <li>Titre : « Échange découverte — 30 min ». Durée : 30 minutes. Indiquez vos disponibilités (par exemple du mardi au jeudi, 9 h–12 h et 14 h–17 h).</li>
              <li>Lieu : « Google Meet » (créé automatiquement) ou « Appel téléphonique ».</li>
              <li>Formulaire : gardez nom et email, ajoutez « Nom de votre entreprise » et « Téléphone ».</li>
              <li>Enregistrez, cliquez sur <b>Partager</b> → <b>Copier le lien</b>, puis collez-le ci-dessus.</li>
              <li>Facultatif : Paramètres de l'agenda → « Intégrer l'agenda » → <b>Adresse secrète au format iCal</b> → collez-la dans le second champ.</li>
            </ol>
          </details>
        </div>
      </Card>

      <Card title="Conservation des données">
        <div className="grid-2">
          <Field label="Durée de conservation des prospects non convertis (mois)" help="Référence CNIL : 3 ans maximum après le dernier contact. Les prospects expirés vous sont proposés à la suppression.">
            <input className="input" type="number" min={1} max={36} value={v.retention_months} onChange={(e) => set({ retention_months: Number(e.target.value) })} />
          </Field>
          <Field label="Conservation suggérée du journal réseau (jours)">
            <input className="input" type="number" min={7} max={365} value={v.http_log_days} onChange={(e) => set({ http_log_days: clamp(Number(e.target.value), 7, 365) })} />
          </Field>
        </div>
      </Card>

      <div className="card" style={{ position: 'sticky', bottom: 0, zIndex: 2, boxShadow: '0 -4px 16px rgba(0,0,0,0.06)' }}>
        <div className="row" style={{ padding: '12px 16px' }}>
          <span className="muted small grow">{invalid ? 'Corrigez les champs signalés.' : dirty ? 'Modifications non enregistrées' : 'Réglages à jour'}</span>
          <Button variant="primary" disabled={!dirty || invalid} onClick={save}>Enregistrer</Button>
        </div>
      </div>
    </div>
  );
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function RgpdTab() {
  const { ctx, run, confirm, toast, settings } = useApp();
  const [kind, setKind] = useState<OptoutKind>('email');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [last, setLast] = useState<OptoutResult | null>(null);
  const { data: optouts, loading } = useData((c) => listOptouts(c.db), []);
  const { data: expired } = useData((c) => listExpiredCandidates(c.db, today()), []);
  const add = async () => {
    const r = await run(() => addOptout(ctx.db, kind, value, reason));
    if (r) {
      setLast(r);
      setValue('');
      setReason('');
      toast(`Opposition enregistrée${r.draftsCancelled ? ` — ${r.draftsCancelled} message(s) en attente annulé(s)` : ''}`, 'success');
    }
  };
  const purge = async () => {
    if (!expired?.length) return;
    const ok = await confirm({
      title: 'Supprimer les prospects expirés',
      message: `${expired.length} prospect(s) détecté(s) par l'agent, jamais ajouté(s) au CRM, ont dépassé la durée de conservation de ${settings.prospecting.retention_months} mois. Leurs analyses et brouillons seront supprimés. Les fiches de votre CRM ne sont pas concernées.`,
      confirmLabel: 'Supprimer définitivement',
      danger: true,
    });
    if (ok) await run(() => purgeExpiredCandidates(ctx.db, expired.map((e) => e.id), today()), 'Prospects expirés supprimés');
  };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="grid-2">
        <Card title="Ajouter une opposition">
          <div className="col" style={{ gap: 12 }}>
            <p className="small muted" style={{ margin: 0 }}>
              Une personne ou une entreprise demande à ne plus être sollicitée (réponse « STOP », appel, email) : enregistrez-la ici.
              Elle ne sera plus jamais proposée par l'agent et les messages en attente qui la visent sont annulés immédiatement.
            </p>
            <div className="grid-2">
              <Field label="Type">
                <select className="input" value={kind} onChange={(e) => setKind(e.target.value as OptoutKind)}>
                  {OPTOUT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                </select>
              </Field>
              <Field label="Valeur" required>
                <input className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'email' ? 'contact@entreprise.fr' : kind === 'domaine' ? 'entreprise.fr' : '552 100 554'} onKeyDown={(e) => e.key === 'Enter' && value.trim() && add()} />
              </Field>
            </div>
            <Field label="Motif (facultatif)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Réponse STOP du 12/12" /></Field>
            <div><Button variant="primary" icon={ShieldBan} disabled={!value.trim()} onClick={add}>Enregistrer l'opposition</Button></div>
            {last && last.crmMatches.length > 0 && (
              <Alert tone="warning" title="Fiches de votre CRM concernées">
                Ces fiches correspondent à l'opposition. Elles n'ont pas été modifiées : vérifiez-les et cessez la prospection si nécessaire.
                <ul style={{ margin: '6px 0 0' }}>{last.crmMatches.map((m) => <li key={m.id}><Link to={`/entreprises/${m.id}`}>{m.name}</Link></li>)}</ul>
              </Alert>
            )}
          </div>
        </Card>
        <Card title="Conservation des données">
          <div className="col" style={{ gap: 12 }}>
            <p className="small muted" style={{ margin: 0 }}>
              Les entreprises détectées mais jamais ajoutées au CRM sont conservées {settings.prospecting.retention_months} mois après la détection ou le dernier contact, puis vous sont proposées à la suppression.
            </p>
            {!expired?.length ? (
              <div className="row"><ShieldCheck size={18} color="var(--success)" /> <span>Aucun prospect n'a dépassé la durée de conservation.</span></div>
            ) : (
              <>
                <div>{expired.length} prospect(s) à supprimer : {expired.slice(0, 5).map((e) => e.name).join(', ')}{expired.length > 5 ? '…' : ''}</div>
                <div><Button variant="danger" icon={Trash2} onClick={purge}>Supprimer les prospects expirés</Button></div>
              </>
            )}
            <p className="small muted" style={{ margin: 0 }}>Le détail du traitement (finalité, base légale, données, durées, droits) figure dans la documentation : <code>docs/RGPD-PROSPECTION.md</code>.</p>
          </div>
        </Card>
      </div>
      <Card pad={false} title={`Liste d'opposition (${optouts?.length ?? 0})`}>
        {loading && !optouts ? <Loading /> : !optouts?.length ? <Empty icon={ShieldBan} title="Aucune opposition enregistrée" /> : (
          <table className="table">
            <thead><tr><th>Date</th><th>Type</th><th>Valeur</th><th>Motif</th><th /></tr></thead>
            <tbody>
              {optouts.map((o) => (
                <tr key={o.id}>
                  <td>{formatDate(o.created_at)}</td>
                  <td>{OPTOUT_KINDS.find((k) => k.key === o.kind)?.label}</td>
                  <td className="cell-title">{o.value}</td>
                  <td className="muted">{o.reason}</td>
                  <td style={{ textAlign: 'right' }}>
                    <Button size="sm" variant="ghost" icon={Trash2} aria-label="Retirer" onClick={async () => {
                      const ok = await confirm({ title: "Retirer l'opposition", message: `« ${o.value} » pourra de nouveau être proposé par l'agent. À ne faire que si la personne vous l'a demandé.`, confirmLabel: 'Retirer', danger: true });
                      if (ok) await run(() => removeOptout(ctx.db, o.id), 'Opposition retirée');
                    }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function JournalTab() {
  const { ctx, run, confirm, settings } = useApp();
  const { data, loading } = useData((c) => listHttpLog(c.db), []);
  const days = settings.prospecting.http_log_days;
  return (
    <Card
      pad={false}
      title="Journal réseau (300 dernières requêtes)"
      actions={<Button size="sm" icon={Trash2} onClick={async () => {
        const ok = await confirm({ title: 'Nettoyer le journal', message: `Supprimer les entrées du journal réseau de plus de ${days} jours ?`, confirmLabel: 'Supprimer', danger: true });
        if (ok) await run(async () => { const n = await purgeHttpLog(ctx.db, days); return n; }, 'Journal nettoyé');
      }}>Supprimer les entrées de plus de {days} jours</Button>}
    >
      {loading && !data ? <Loading /> : !data?.length ? <Empty icon={Globe} title="Aucune requête réseau" text="L'agent n'a encore contacté aucun site." /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Motif</th><th>Site</th><th>Adresse</th><th>Résultat</th><th className="num">Taille</th><th className="num">Durée</th></tr></thead>
            <tbody>
              {data.map((l) => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(l.at)}</td>
                  <td>{l.purpose}</td>
                  <td className="cell-title">{l.host}</td>
                  <td className="muted small" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={l.path}>{l.path}</td>
                  <td>{l.error ? <Badge tone="danger" plain>{l.error.slice(0, 60)}</Badge> : <Badge tone={l.status && l.status < 400 ? 'success' : 'warning'} plain>{l.status}</Badge>}</td>
                  <td className="num">{l.bytes != null ? formatFileSize(l.bytes) : ''}</td>
                  <td className="num">{l.elapsed_ms != null ? `${l.elapsed_ms} ms` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
