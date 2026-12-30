/**
 * Agent de prospection : tournée quotidienne, prospects détectés, messages
 * à valider, rapports, réglages, opposition RGPD et journal réseau.
 */
import { recordSendingResumed } from '@/domain/prospecting/addressSafety';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Globe, ShieldBan, ShieldCheck, Trash2 } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { useLeaveGuard } from '../../core/guard';
import { Alert, Badge, Button, Card, Checkbox, Empty, Field, Loading, PageHead, Switch, Tabs } from '../../components/ui';
import { HEADCOUNT_RANGES, DEFAULT_EXCLUDED_NAF, getSetting, setSetting, type ProspectingSettings } from '@/domain/settings';
import { logEvent } from '@/domain/audit';
import { listHttpLog, purgeHttpLog } from '@/domain/prospecting/net';
import {
  OPTOUT_KINDS, addOptout, agentResetPreview, resetAgentData, listExpiredCandidates, listOptouts, purgeExpiredCandidates, removeOptout, type OptoutKind, type OptoutResult,
} from '@/domain/prospecting/compliance';
import { formatDate, formatDateTime, formatFileSize, today } from '@/lib/format';
import { MessagesTab, OverviewTab, ProspectsTab, ReportsTab } from './AgentTabs';
import { useRunner } from './agentUi';
import { ServicesTab } from './ServicesTab';
import { CallsTab } from './CallsTab';
import { CampaignsTab } from './CampaignsTab';
import { CommercialSettingsCard } from './CommercialSettings';
import { DeliverabilityReportCard } from './ConversionUi';
import { callCount } from '@/domain/prospecting/calls';
import { SECTOR_PRESETS, postalCodesWithin, searchCities, type CityRef } from '@/domain/prospecting/targeting';
import { applyContactRequirement } from '@/domain/prospecting/candidates';
import { sendingBudget } from '@/domain/prospecting/sendGuard';

type TabKey = 'apercu' | 'campagnes' | 'prospects' | 'appels' | 'messages' | 'rapports' | 'reglages' | 'services' | 'rgpd' | 'journal';

export function AgentPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('onglet') as TabKey) || 'apercu';
  const setTab = (k: TabKey) => setParams(k === 'apercu' ? {} : { onglet: k }, { replace: true });
  const { settings } = useApp();
  const p = useRunner();
  const { data: counts } = useData(async (c) => {
    await applyContactRequirement(c.db);
    return {
      q: (await c.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'qualifie'"))?.n ?? 0,
      m: (await c.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status IN ('brouillon','approuve') AND channel <> 'appel'"))?.n ?? 0,
      a: await callCount(c.db),
    };
  }, [p.running]);
  return (
    <>
      <PageHead
        title="Agent de prospection"
        subtitle="TPE et PME de toute la France : recherche, audit du site, score, messages à valider et prise de rendez-vous — sans abonnement"
        actions={p.running ? <Badge tone="info">Tournée en cours…</Badge> : settings.prospecting.enabled ? <Badge tone="success">Agent activé</Badge> : <Badge tone="neutral">Agent désactivé</Badge>}
      />
      <div style={{ marginBottom: 16 }}>
        <Tabs<TabKey>
          value={tab === 'rgpd' || tab === 'journal' || tab === 'services' ? 'reglages' : tab}
          onChange={setTab}
          tabs={[
            { key: 'apercu', label: "Vue d'ensemble" },
            { key: 'campagnes', label: 'Campagnes' },
            { key: 'prospects', label: 'Prospects détectés', count: counts?.q || undefined },
            { key: 'appels', label: 'Appels du jour', count: counts?.a || undefined },
            { key: 'messages', label: 'Messages', count: counts?.m || undefined },
            { key: 'rapports', label: 'Rapports' },
            { key: 'reglages', label: 'Réglages' },
          ]}
        />
      </div>
      {(tab === 'reglages' || tab === 'services' || tab === 'rgpd' || tab === 'journal') && (
        <div className="row wrap" style={{ marginBottom: 14 }}>
          {([['reglages', 'Réglages de l\'agent'], ['services', 'Services connectés (IA, Google, email)'], ['rgpd', 'Opposition et RGPD'], ['journal', 'Journal réseau']] as const).map(([k, l]) => (
            <button key={k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      )}
      {tab === 'apercu' && <OverviewTab goSettings={() => setTab('reglages')} />}
      {tab === 'campagnes' && <CampaignsTab />}
      {tab === 'prospects' && <ProspectsTab />}
      {tab === 'appels' && <CallsTab />}
      {tab === 'messages' && <MessagesTab />}
      {tab === 'rapports' && <ReportsTab />}
      {tab === 'reglages' && <SettingsTab />}
      {tab === 'reglages' && <CommercialSettingsCard />}
      {tab === 'reglages' && <DeliverabilityReportCard />}
      {tab === 'reglages' && <ResetAgentCard />}
      {tab === 'services' && <ServicesTab />}
      {tab === 'rgpd' && <RgpdTab />}
      {tab === 'journal' && <JournalTab />}
    </>
  );
}

/** Envois du jour par rapport aux plafonds. */
function SendingBudgetLine() {
  const { data: b } = useData((c) => sendingBudget(c), []);
  if (!b) return null;
  return (
    <div className="small">
      Aujourd'hui : <b>{b.newToday}</b> / {b.newCap} nouveaux contacts · <b>{b.totalToday}</b> / {b.totalCap} emails de prospection{b.weekend ? ' · week-end : aucun envoi' : ''}
    </div>
  );
}

const listToText = (l: (string | number)[]) => l.join(', ');
const textToList = (t: string) => t.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

export function SettingsTab() {
  const { settings, ctx, run, reloadSettings } = useApp();
  const [v, setV] = useState<ProspectingSettings>(settings.prospecting);
  // V2 (lot 2) : valeurs au moment de l'ouverture ; seuls les champs modifiés ici sont réécrits
  // (la suspension ou l'activation changées entre-temps ailleurs ne sont jamais écrasées).
  const initial = useRef(settings.prospecting);
  const keychain = !!ctx.services?.secretVerify;
  const [deps, setDeps] = useState(listToText(settings.prospecting.departments));
  const [naf, setNaf] = useState(settings.prospecting.excluded_naf.join('\n'));
  const [follow, setFollow] = useState(listToText(settings.prospecting.followup_days));
  const [callFollow, setCallFollow] = useState(listToText(settings.prospecting.call_followup_days));
  const [kw, setKw] = useState((settings.prospecting.excluded_keywords ?? []).join('\n'));
  const [cityQ, setCityQ] = useState(settings.prospecting.zone_city?.nom ?? '');
  const [cities, setCities] = useState<CityRef[]>([]);
  const [zoneInfo, setZoneInfo] = useState<string | null>(null);
  const zoneMissing = v.zone_mode === 'rayon' && !v.zone_postal_codes.length;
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
  const callList = textToList(callFollow).map(Number);
  const badCall = callList.length > 3 || callList.some((n) => !Number.isInteger(n) || n < 1 || n > 60);
  const bookingBad = v.booking_url !== '' && !/^https:\/\/\S+$/.test(v.booking_url);
  const icsBad = v.calendar_ics_url !== '' && !/^https:\/\/\S+$/.test(v.calendar_ics_url);
  const invalid = zoneMissing || badDeps.length > 0 || badFollow || badCall || bookingBad || icsBad || v.headcount_ranges.length === 0 || !v.sender_title.trim() || !v.pitch.trim();

  const save = async () => {
    const next: ProspectingSettings = {
      ...v,
      departments: depList,
      excluded_keywords: kw.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean),
      excluded_naf: textToList(naf).map((x) => x.toUpperCase()),
      followup_days: followList.sort((a, b) => a - b),
      call_followup_days: callList.sort((a, b) => a - b),
      daily_candidates: clamp(v.daily_candidates, 1, 500),
      daily_drafts: clamp(v.daily_drafts, 1, 100),
      min_score: clamp(v.min_score, 0, 100),
      retention_months: clamp(v.retention_months, 1, 36),
      crawl_delay_ms: clamp(v.crawl_delay_ms, 1000, 10000),
      max_pages_per_site: clamp(v.max_pages_per_site, 1, 15),
      min_company_age_months: clamp(v.min_company_age_months, 0, 120),
      daily_new_contacts_cap: clamp(v.daily_new_contacts_cap, 1, 200),
      daily_send_cap: clamp(Math.max(v.daily_send_cap, v.daily_new_contacts_cap), 1, 400),
      send_spacing_seconds: clamp(v.send_spacing_seconds, 30, 3600),
      campaign: v.campaign.trim().slice(0, 60),
    };
    const ok = await run(async () => {
      const fresh = await getSetting(ctx.db, 'prospecting');
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      for (const k of Object.keys(next) as (keyof ProspectingSettings)[]) {
        if (same(next[k], initial.current[k]) && !same(next[k], fresh[k])) (next as any)[k] = fresh[k];
      }
      if (keychain) next.pagespeed_api_key = fresh.pagespeed_api_key;
      await setSetting(ctx.db, 'prospecting', next);
      initial.current = next;
      if (next.sending_paused !== fresh.sending_paused) {
        if (!next.sending_paused) await recordSendingResumed(ctx.db);
        await logEvent(ctx.db, { entity: 'prospection', action: next.sending_paused ? 'suspension_envois' : 'reprise_envois', summary: next.sending_paused ? 'Envois de prospection suspendus' : 'Envois de prospection réactivés' });
      }
      if (next.enabled !== fresh.enabled) {
        await logEvent(ctx.db, { entity: 'prospection', action: next.enabled ? 'activation' : 'desactivation', summary: next.enabled ? 'Agent de prospection activé (accès réseau autorisé)' : 'Agent de prospection désactivé (accès réseau coupé)' });
      }
      await logEvent(ctx.db, { entity: 'parametres', action: 'modification', summary: "Paramètres modifiés : agent de prospection" });
      const moved = await applyContactRequirement(ctx.db);
      if (moved.demoted || moved.promoted) {
        await logEvent(ctx.db, { entity: 'prospection', action: 'modification', summary: `Coordonnées exigées : ${moved.demoted} fiche(s) incomplète(s) retirée(s) de « À valider », ${moved.promoted} ajoutée(s)` });
      }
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
          <Switch checked={v.auto_daily_run} onChange={(x) => set({ auto_daily_run: x })} label="Lancer automatiquement la tournée une fois par jour, à l'ouverture de Signal Desk" />
        </div>
      </Card>

      <Card title="Envois">
        <div className="col" style={{ gap: 12 }}>
          {v.sending_paused
            ? <Alert tone="warning"><b>Envois de prospection suspendus.</b> Aucun premier email ni relance ne part (ni par Signal Desk, ni via votre messagerie depuis l'agent). Les messages restent préparés et relus ; les confirmations et rappels de rendez-vous restent possibles.</Alert>
            : <Alert tone="info">Envois actifs, dans les limites ci-dessous. Elles s'ajoutent à celles de votre fournisseur de messagerie (IONOS…) et ne les contournent jamais.</Alert>}
          <Switch checked={v.sending_paused} onChange={(x) => set({ sending_paused: x })} label={<b>Suspendre les envois de prospection</b>} />
          <div className="grid-3">
            <Field label="Nouveaux contacts par jour" help="Premiers emails. Valeur initiale : 20.">
              <input className="input" type="number" min={1} max={200} value={v.daily_new_contacts_cap} onChange={(e) => set({ daily_new_contacts_cap: Number(e.target.value) })} />
            </Field>
            <Field label="Emails de prospection par jour (total)" help="Premiers emails et relances.">
              <input className="input" type="number" min={1} max={400} value={v.daily_send_cap} onChange={(e) => set({ daily_send_cap: Number(e.target.value) })} />
            </Field>
            <Field label="Intervalle entre deux emails (secondes)" help="30 s au minimum. Aussi appliqué aux envois en lot.">
              <input className="input" type="number" min={30} max={3600} value={v.send_spacing_seconds} onChange={(e) => set({ send_spacing_seconds: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label="Nom de la campagne (facultatif)" help="Enregistré avec chaque message envoyé, pour comparer les résultats plus tard.">
            <input className="input" value={v.campaign} maxLength={60} onChange={(e) => set({ campaign: e.target.value })} placeholder="Ex. artisans-61-janvier" />
          </Field>
          <SendingBudgetLine />
          <div className="small muted">Pas d'envoi de prospection le week-end. Avant chaque relance, la boîte de réception est lue : si la lecture échoue (ou n'est pas configurée), la relance est bloquée. Aucune relance après une réponse, un rebond ou une demande STOP.</div>
        </div>
      </Card>

      <Card title="Vos messages">
        <div className="col" style={{ gap: 12 }}>
          <Field label="Votre présentation (après votre nom)" help={`Exemple : « Je suis ${settings.company.manager || 'Prénom Nom'}, ${v.sender_title} ».`}>
            <input className="input" value={v.sender_title} onChange={(e) => set({ sender_title: e.target.value })} />
          </Field>
          <Field label="Votre offre en une phrase" help="Reprise dans les emails : « Mon métier : … ».">
            <textarea className="input" rows={2} value={v.pitch} onChange={(e) => set({ pitch: e.target.value })} />
          </Field>
          <div className="small muted">Signature des emails : Paramètres → Emails. Nom, email et téléphone : Paramètres → Entreprise.</div>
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
          <Field label="Secteurs ciblés" help="Aucun coché : tous les secteurs, en rotation.">
            <div className="grid-2" style={{ gap: 6 }}>
              {SECTOR_PRESETS.map((p) => (
                <Checkbox
                  key={p.key}
                  checked={v.sectors.includes(p.key)}
                  onChange={(c) => set({ sectors: c ? [...v.sectors, p.key] : v.sectors.filter((x) => x !== p.key) })}
                  label={<span>{p.label} <span className="muted small">— {p.hint}</span></span>}
                />
              ))}
            </div>
          </Field>
          <Field label="Zone de prospection">
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <Button size="sm" variant={v.zone_mode === 'standard' ? 'primary' : 'default'} onClick={() => set({ zone_mode: 'standard' })}>France ou départements</Button>
              <Button size="sm" variant={v.zone_mode === 'rayon' ? 'primary' : 'default'} onClick={() => set({ zone_mode: 'rayon' })}>Autour d'une ville</Button>
            </div>
          </Field>
          {v.zone_mode === 'rayon' && (
            <div className="col" style={{ gap: 8 }}>
              <div className="grid-2">
                <Field label="Ville (nom ou code postal)">
                  <div className="row" style={{ gap: 6 }}>
                    <input className="input" value={cityQ} onChange={(e) => setCityQ(e.target.value)} placeholder="Ex. Lyon, 69003" />
                    <Button size="sm" onClick={() => run(async () => { const r = await searchCities(ctx, cityQ); setCities(r); if (!r.length) setZoneInfo('Aucune ville trouvée.'); return true; })}>Chercher</Button>
                  </div>
                </Field>
                <Field label="Rayon (km)" help="De 1 à 80 km.">
                  <input className="input" type="number" min={1} max={80} value={v.zone_radius_km} onChange={(e) => set({ zone_radius_km: Number(e.target.value), zone_postal_codes: [] })} />
                </Field>
              </div>
              {cities.length > 0 && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {cities.map((c) => (
                    <Button key={c.code} size="sm" variant={v.zone_city?.code === c.code ? 'primary' : 'ghost'} onClick={() => { set({ zone_city: c, zone_postal_codes: [] }); setCityQ(c.nom); setCities([]); }}>
                      {c.nom} ({c.codesPostaux[0] ?? c.codeDepartement})
                    </Button>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Button size="sm" disabled={!v.zone_city} onClick={() => run(async () => {
                  const z = await postalCodesWithin(ctx, v.zone_city!, clamp(v.zone_radius_km, 1, 80));
                  set({ zone_postal_codes: z.codes, zone_radius_km: clamp(v.zone_radius_km, 1, 80) });
                  setZoneInfo(`${z.communes} communes, ${z.codes.length} codes postaux (départements ${z.departments.join(', ')}).`);
                  return true;
                })}>Calculer la zone</Button>
                {v.zone_city && <span className="small">{v.zone_postal_codes.length ? <Badge tone="success">{v.zone_radius_km} km autour de {v.zone_city.nom} : {v.zone_postal_codes.length} codes postaux</Badge> : <Badge tone="warning">Cliquez sur « Calculer la zone » avant d'enregistrer</Badge>}</span>}
                {!v.zone_city && <span className="small muted">Cherchez puis choisissez une ville.</span>}
              </div>
              {zoneInfo && <div className="small muted">{zoneInfo}</div>}
            </div>
          )}
          <Field label="Mots exclus (un par ligne)" help="Les entreprises dont le nom contient l'un de ces mots sont ignorées. Ex. : holding, SCI, franchise.">
            <textarea className="input" rows={3} value={kw} onChange={(e) => { setKw(e.target.value); setDirty(true); }} />
          </Field>
          <div className="grid-2">
            {v.zone_mode === 'standard' ? <Field label="Départements" help="Laissez vide pour toute la France. Exemple : 69, 38, 2A." error={badDeps.length ? `Département(s) non reconnu(s) : ${badDeps.join(', ')}` : null}>
              <input className="input" value={deps} placeholder="Toute la France" onChange={(e) => { setDeps(e.target.value); setDirty(true); }} />
            </Field> : <div />}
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
          <Field label="Coordonnées exigées pour proposer un prospect" help="Les fiches incomplètes restent dans « Analysés » : rien n'est supprimé.">
            <select className="input" value={v.required_contacts} onChange={(e) => set({ required_contacts: e.target.value as ProspectingSettings['required_contacts'] })}>
              <option value="email_et_telephone">Téléphone et email</option>
              <option value="email">Email</option>
              <option value="telephone">Téléphone</option>
              <option value="aucune">Aucune (toutes les fiches)</option>
            </select>
          </Field>
          <Field label="Relances après le premier message (jours)" help="Exemple : 4, 10" error={badFollow ? 'Indiquez des nombres de jours entre 1 et 60.' : null}>
            <input className="input" value={follow} onChange={(e) => { setFollow(e.target.value); setDirty(true); }} />
          </Field>
          <Field label="Relances par téléphone après l'email (jours)" help="Séquence mixte. Exemple : 2, 7 (vide = pas d'appel de relance, 3 au maximum)." error={badCall ? 'Jusqu\'à 3 nombres de jours entre 1 et 60.' : null}>
            <input className="input" value={callFollow} onChange={(e) => { setCallFollow(e.target.value); setDirty(true); }} />
          </Field>
          <Field label="Délai entre deux pages d'un site (ms)" help="Politesse envers les sites analysés (1 000 minimum)."><input className="input" type="number" min={1000} max={10000} step={500} value={v.crawl_delay_ms} onChange={(e) => set({ crawl_delay_ms: Number(e.target.value) })} /></Field>
          <Field label="Pages analysées par site"><input className="input" type="number" min={1} max={15} value={v.max_pages_per_site} onChange={(e) => set({ max_pages_per_site: Number(e.target.value) })} /></Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <Switch checked={v.rdv_reminders} onChange={(x) => set({ rdv_reminders: x })} label="Préparer la confirmation écrite et le rappel de la veille pour chaque rendez-vous (envoi après votre validation)" />
        </div>
        <div style={{ marginTop: 12 }}>
          <Switch checked={v.pagespeed_enabled} onChange={(x) => set({ pagespeed_enabled: x })} label="Mesurer la performance avec Google PageSpeed Insights (gratuit)" />
        </div>
        {v.pagespeed_enabled && (
          <div style={{ marginTop: 12 }}>
            <Field label="Clé PageSpeed (facultative, gratuite)" help="Sans clé, le quota gratuit est vite atteint. Créez une clé gratuite : console.cloud.google.com → API et services → Identifiants → Créer une clé API, puis activez « PageSpeed Insights API ». Cette API est gratuite (quota quotidien) ; Google ne demande normalement pas de moyen de paiement pour elle.">
              {/* V2 (lot 2) : dans l'application de bureau, la clé vit dans le trousseau du système (Paramètres → Prospection et IA). */}
              {keychain ? <span className="small muted">Clé gérée dans le trousseau du système : Paramètres → Prospection et IA → Clé PageSpeed Insights.</span>
                : <input className="input" value={v.pagespeed_api_key} onChange={(e) => set({ pagespeed_api_key: e.target.value.trim() })} placeholder="AIza…" autoComplete="off" />}
            </Field>
          </div>
        )}
      </Card>

      <Card title="Prise de rendez-vous">
        <div className="col" style={{ gap: 14 }}>
          <Field label="Lien public de réservation" help="Inséré dans chaque message : le prospect choisit lui-même un créneau." error={bookingBad ? "L'adresse doit commencer par https://" : null}>
            <input className="input" value={v.booking_url} placeholder="https://calendar.app.google/…" onChange={(e) => set({ booking_url: e.target.value.trim() })} />
          </Field>
          <Field label="Adresse secrète iCal de votre agenda (facultatif)" help="Permet de détecter automatiquement les rendez-vous réservés par vos prospects. Les adresses « webcal:// » (iCloud, Outlook, applications d'agenda) sont acceptées. Elle reste sur votre ordinateur." error={icsBad ? "L'adresse doit commencer par https://" : null}>
            <input className="input" value={v.calendar_ics_url} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" onChange={(e) => set({ calendar_ics_url: e.target.value.trim().replace(/^webcals?:\/\//i, 'https://') })} />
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

export function RgpdTab() {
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

export function JournalTab() {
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

/** Repartir de zéro : efface les résultats de l'agent (pas le CRM ni la liste d'opposition), après une sauvegarde de sécurité. */
export function ResetAgentCard() {
  const { ctx, run, confirm, platform, toast, invalidate } = useApp();
  const { data: p } = useData((c) => agentResetPreview(c.db), []);
  if (!p) return null;
  const reset = async () => {
    const answer = await confirm({
      title: 'Repartir de zéro ?',
      message:
        `Seront supprimés définitivement :\n• ${p.candidates} prospect(s) détecté(s) non ajouté(s) au CRM, avec leurs audits, messages et réponses\n• ${p.reports} rapport(s) de tournée\n\n` +
        `Seront conservés :\n• votre CRM (dont ${p.keptInCrm} prospect(s) ajouté(s) au CRM et leurs relances)\n• la liste d'opposition (${p.optouts}), obligatoire\n• vos réglages\n\n` +
        (platform.kind === 'tauri' ? 'Une sauvegarde de sécurité de toutes vos données est faite juste avant.\n\n' : '') +
        'Tapez SUPPRIMER pour confirmer.',
      confirmLabel: 'Tout effacer et repartir de zéro',
      input: { label: 'Confirmation' },
    });
    if (answer === false || String(answer).trim().toUpperCase() !== 'SUPPRIMER') {
      if (answer !== false) toast('Confirmation incorrecte : rien n\'a été supprimé.', 'error');
      return;
    }
    await run(async () => {
      if (platform.kind === 'tauri') {
        const s = (await import('@/domain/settings')).getAllSettings;
        const dir = (await s(ctx.db)).backup.directory || platform.info.default_backup_dir;
        await platform.backupCreate(dir, null, 'avant-remise-a-zero-agent');
      }
      const r = await resetAgentData(ctx.db);
      invalidate();
      return r;
    }, 'Agent remis à zéro : la prochaine tournée repart avec vos nouveaux réglages');
  };
  return (
    <Card title="Repartir de zéro">
      <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="small" style={{ flex: 1, minWidth: 260 }}>
          Efface les résultats de l'agent ({p.candidates} prospect(s) détecté(s) non ajouté(s) au CRM, {p.drafts} message(s), {p.reports} rapport(s)) pour relancer la recherche avec vos nouveaux réglages.
          Votre CRM et la liste d'opposition sont conservés ; une sauvegarde est faite avant.
        </div>
        <Button variant="danger" icon={Trash2} disabled={!p.candidates && !p.reports} onClick={reset}>Repartir de zéro</Button>
      </div>
    </Card>
  );
}
