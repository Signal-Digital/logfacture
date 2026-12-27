/**
 * Campagnes commerciales : création, segments, zone, volume, offre et modèle ;
 * prospects retenus et écartés avec leur justification ; aperçu des variantes
 * A et B avant validation ; tableau de bord commercial ; campagnes pilotes à
 * validation manuelle (phase 3). Rien n'est envoyé d'ici.
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, FlaskConical, Megaphone, Pause, Play, Plus, RefreshCw, Search } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { Alert, Badge, Button, Card, Checkbox, Empty, Field, Loading, Modal } from '../../components/ui';
import {
  CAMPAIGN_STATUS_LABELS, FAMILY_LABELS, SEGMENTS, TEMPLATE_CHOICES, campaignProspects, campaignStats, createCampaign, getCampaign, listCampaigns,
  previewCampaignMessages, reanalyseCandidates, reanalysisCandidates, runCampaign, setCampaignStatus, updateCampaign,
  type Campaign, type CampaignInput, type CampaignProspect,
} from '@/domain/prospecting/campaigns';
import { REGIONS, segmentLabel, zoneLabel, type CampaignZone, type Family } from '@/domain/prospecting/segments';
import { postalCodesWithin, searchCities, type CityRef } from '@/domain/prospecting/targeting';
import { getCandidate } from '@/domain/prospecting/candidates';
import { EVIDENCE_LABELS, scoreV2Of, TIER_LABELS, type V2Result } from '@/domain/prospecting/scoringV2';
import { PILOT_CAMPAIGNS, preparePilotCampaigns, reviewCandidate } from '@/domain/prospecting/conversion';
import { CommercialDashboardCard } from './ConversionUi';

const TIER_TONE: Record<string, string> = { prioritaire: 'success', eligible: 'info', a_approfondir: 'warning', non_retenu: 'neutral' };
const KIND_TONE: Record<string, string> = { fait: 'success', indice: 'info', inconnu: 'neutral' };

export function CampaignsTab() {
  const [params, setParams] = useSearchParams();
  const id = Number(params.get('campagne')) || null;
  const open = (cid: number | null) => setParams(cid ? { onglet: 'campagnes', campagne: String(cid) } : { onglet: 'campagnes' }, { replace: true });
  return id ? <CampaignDetail id={id} back={() => open(null)} /> : <CampaignList open={open} />;
}

function PausedNote() {
  const { settings } = useApp();
  if (!settings.prospecting.sending_paused) return null;
  return (
    <Alert tone="warning" title="Envois de prospection suspendus">
      Les campagnes préparent et classent les prospects, mais aucun email ne part tant que la suspension est active (Réglages → Envois). Une campagne doit aussi être « Active » pour envoyer.
    </Alert>
  );
}

function CampaignList({ open }: { open: (id: number) => void }) {
  const { ctx, run, confirm } = useApp();
  const { data, loading } = useData((c) => listCampaigns(c.db), []);
  const [edit, setEdit] = useState<Campaign | 'new' | null>(null);
  if (loading || !data) return <Loading />;
  const missingPilots = PILOT_CAMPAIGNS.filter((p) => !data.some((c) => c.name === p.name));
  const preparePilots = async () => {
    const ok = await confirm({ title: 'Préparer les deux campagnes pilotes ?', message: `Création en brouillon (rien n'est activé ni envoyé) :\n• ${PILOT_CAMPAIGNS.map((p) => `${p.name} : ${p.daily_new_cap} nouveaux contacts / jour au plus`).join('\n• ')}\n\nPlafonds globaux inchangés (20 nouveaux contacts et 40 emails par jour, relances comprises). Chaque prospect et chaque premier email devront être validés à la main.`, confirmLabel: 'Préparer' });
    if (ok) await run(() => preparePilotCampaigns(ctx.db), 'Campagnes pilotes créées en brouillon');
  };
  return (
    <>
      <PausedNote />
      {missingPilots.length > 0 && (
        <Alert tone="info" title="Campagnes pilotes">
          <div className="row wrap" style={{ justifyContent: 'space-between' }}>
            <span>Partenaires (France, 10 / jour) et clients directs (couvreurs, piscinistes, rénovation en Bourgogne, 10 / jour), répartition A/B équilibrée, validation manuelle de chaque prospect et de chaque premier email.</span>
            <Button size="sm" icon={FlaskConical} onClick={preparePilots}>Préparer les campagnes pilotes</Button>
          </div>
        </Alert>
      )}
      <CommercialDashboardCard />
      <Card title="Campagnes" actions={<Button variant="primary" size="sm" icon={Plus} onClick={() => setEdit('new')}>Nouvelle campagne</Button>}>
        {!data.length ? (
          <Empty icon={Megaphone} title="Aucune campagne" text="Créez une campagne « Clients directs » (couvreurs, piscinistes, rénovation, entreprises récentes) ou « Partenaires » (agences, studios, consultants SEO). La Bourgogne est proposée comme zone pilote." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Campagne</th><th>Famille</th><th>Segments</th><th>Zone</th><th>Volume / jour</th><th>Statut</th><th>Suivi</th></tr></thead>
              <tbody>{data.map((c) => <CampaignRow key={c.id} c={c} open={() => open(c.id)} />)}</tbody>
            </table>
          </div>
        )}
      </Card>
      <ReanalysisCard />
      {edit && <CampaignEditor initial={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={(nid) => { setEdit(null); open(nid); }} />}
    </>
  );
}

function CampaignRow({ c, open }: { c: Campaign; open: () => void }) {
  const { data: st } = useData((x) => campaignStats(x.db, c.id), [c.id]);
  return (
    <tr className="clickable" onClick={open}>
      <td><b>{c.name}</b>{c.objective && <div className="small muted">{c.objective}</div>}</td>
      <td><Badge tone={c.family === 'direct' ? 'accent' : 'info'}>{FAMILY_LABELS[c.family]}</Badge></td>
      <td className="small">{c.segments.map(segmentLabel).join(', ')}</td>
      <td className="small">{zoneLabel(c.zone)}</td>
      <td>{c.daily_new_cap}</td>
      <td><Badge tone={c.status === 'active' ? 'success' : c.status === 'suspendue' ? 'warning' : 'neutral'}>{CAMPAIGN_STATUS_LABELS[c.status]}</Badge></td>
      <td className="small">{st ? `${st.prospects} prospect(s) · ${st.retained} retenu(s) · ${st.sent} envoyé(s) · ${st.replies} réponse(s) · ${st.meetings} RDV` : '…'}</td>
    </tr>
  );
}

const emptyInput = (family: Family): CampaignInput => ({
  name: '',
  family,
  segments: family === 'direct' ? ['couvreur', 'pisciniste', 'renovation', 'recente'] : ['agence_web', 'agence_com', 'studio', 'consultant_seo'],
  objective: '',
  zone: family === 'direct' ? { mode: 'region', region: 'bourgogne' } : { mode: 'france' },
  daily_new_cap: 10,
  offer_key: null,
  template_key: family === 'direct' ? 'direct-standard' : 'partenaire-standard',
});

function CampaignEditor({ initial, onClose, onSaved }: { initial: Campaign | null; onClose: () => void; onSaved: (id: number) => void }) {
  const { ctx, run, settings } = useApp();
  const [v, setV] = useState<CampaignInput>(initial ? { ...initial } : emptyInput('direct'));
  const [deps, setDeps] = useState((initial?.zone.departments ?? []).join(', '));
  const [cityQ, setCityQ] = useState(initial?.zone.city?.nom ?? '');
  const [cities, setCities] = useState<CityRef[]>([]);
  const set = (p: Partial<CampaignInput>) => setV((x) => ({ ...x, ...p }));
  const setZone = (z: Partial<CampaignZone>) => setV((x) => ({ ...x, zone: { ...x.zone, ...z } }));
  const offers = settings.commercial.offers.filter((o) => o.family === v.family);
  const save = async () => {
    const input: CampaignInput = { ...v, zone: v.zone.mode === 'departements' ? { ...v.zone, departments: deps.split(/[\s,;]+/).map((d) => d.trim().toUpperCase()).filter(Boolean) } : v.zone };
    const r = await run(async () => (initial ? (await updateCampaign(ctx.db, initial.id, input), initial.id) : createCampaign(ctx.db, input)), initial ? 'Campagne enregistrée' : 'Campagne créée (brouillon : rien ne part)');
    if (r) onSaved(r);
  };
  return (
    <Modal title={initial ? `Modifier « ${initial.name} »` : 'Nouvelle campagne'} onClose={onClose} size="lg"
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Nom" required><input className="input" value={v.name} placeholder="Ex. Artisans Bourgogne — janvier" onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Famille">
          <div className="row wrap">
            {(['direct', 'partenaire'] as Family[]).map((f) => (
              <button key={f} className={`chip ${v.family === f ? 'on' : ''}`} disabled={!!initial && initial.family !== f} onClick={() => setV({ ...emptyInput(f), name: v.name, objective: v.objective })}>{FAMILY_LABELS[f]}</button>
            ))}
          </div>
        </Field>
        <Field label="Segments" help={v.family === 'partenaire' ? "Leur site n'est jamais audité pour leur vendre une refonte : on cherche seulement des indices de collaboration." : 'Segments du bâtiment (votre expérience du métier).'}>
          <div className="col" style={{ gap: 4 }}>
            {SEGMENTS.filter((s) => s.family === v.family).map((s) => (
              <Checkbox key={s.key} checked={v.segments.includes(s.key)} onChange={(on) => set({ segments: on ? [...v.segments, s.key] : v.segments.filter((k) => k !== s.key) })} label={<span>{s.label} <span className="small muted">— {s.hint}</span></span>} />
            ))}
          </div>
        </Field>
        <Field label="Objectif commercial" help="Ex. 4 rendez-vous qualifiés en janvier. Repris dans le suivi de la campagne.">
          <input className="input" value={v.objective ?? ''} onChange={(e) => set({ objective: e.target.value })} />
        </Field>
        <Field label="Zone" help={v.family === 'partenaire' ? 'Partenariats : France entière.' : 'La Bourgogne est proposée comme zone pilote ; vos réglages généraux ne sont pas modifiés.'}>
          {v.family === 'partenaire' ? <div className="small">France entière</div> : (
            <div className="col" style={{ gap: 8 }}>
              <select className="input" value={v.zone.mode} onChange={(e) => setZone({ mode: e.target.value as CampaignZone['mode'] })}>
                <option value="region">Région</option>
                <option value="departements">Départements</option>
                <option value="rayon">Rayon autour d'une ville</option>
                <option value="france">France entière</option>
              </select>
              {v.zone.mode === 'region' && (
                <select className="input" value={v.zone.region ?? ''} onChange={(e) => setZone({ region: e.target.value })}>
                  <option value="">Choisir…</option>
                  {REGIONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </select>
              )}
              {v.zone.mode === 'departements' && <input className="input" value={deps} placeholder="21, 71, 89" onChange={(e) => setDeps(e.target.value)} />}
              {v.zone.mode === 'rayon' && (
                <div className="col" style={{ gap: 6 }}>
                  <div className="row">
                    <input className="input" value={cityQ} placeholder="Ville ou code postal" onChange={(e) => setCityQ(e.target.value)} />
                    <Button size="sm" icon={Search} disabled={!settings.prospecting.enabled} onClick={async () => { const r = await run(() => searchCities(ctx, cityQ)); if (r) setCities(r); }}>Chercher</Button>
                  </div>
                  {cities.length > 0 && (
                    <div className="row wrap">{cities.map((c) => <button key={c.code} className={`chip ${v.zone.city?.code === c.code ? 'on' : ''}`} onClick={() => { setZone({ city: c, postal_codes: [] }); setCities([]); setCityQ(c.nom); }}>{c.nom} ({c.codeDepartement})</button>)}</div>
                  )}
                  <div className="row">
                    <input className="input" type="number" min={1} max={80} value={v.zone.radius_km ?? 30} onChange={(e) => setZone({ radius_km: Number(e.target.value), postal_codes: [] })} style={{ width: 90 }} /> <span className="small">km</span>
                    <Button size="sm" disabled={!v.zone.city || !settings.prospecting.enabled} onClick={async () => { const r = await run(() => postalCodesWithin(ctx, v.zone.city as CityRef, v.zone.radius_km ?? 30)); if (r) setZone({ postal_codes: r.codes }); }}>Calculer la zone</Button>
                    {!!v.zone.postal_codes?.length && <span className="small muted">{v.zone.postal_codes.length} codes postaux</span>}
                  </div>
                  {!settings.prospecting.enabled && <span className="small muted">Le calcul du rayon interroge le service géographique public : activez d'abord l'agent.</span>}
                </div>
              )}
            </div>
          )}
        </Field>
        <Field label="Nouveaux contacts par jour (cette campagne)" help="S'ajoute au plafond global commun à toutes les campagnes ; les relances dues passent toujours en premier.">
          <input className="input" type="number" min={1} max={50} value={v.daily_new_cap} onChange={(e) => set({ daily_new_cap: Number(e.target.value) })} style={{ width: 120 }} />
        </Field>
        <Field label="Offre" help="Seules les offres « validées » (Réglages → Offres et références) sont citées dans les messages.">
          <select className="input" value={v.offer_key ?? ''} onChange={(e) => set({ offer_key: e.target.value || null })}>
            <option value="">Première offre validée (ou texte générique)</option>
            {offers.map((o) => <option key={o.key} value={o.key}>{o.label}{o.validated ? '' : ' (non validée : ne sera pas citée)'}</option>)}
          </select>
        </Field>
        <Field label="Modèle de message">
          <select className="input" value={v.template_key ?? ''} onChange={(e) => set({ template_key: e.target.value })}>
            {TEMPLATE_CHOICES.filter((t) => t.family === v.family).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

function CampaignDetail({ id, back }: { id: number; back: () => void }) {
  const { ctx, run, settings, confirm } = useApp();
  const { data: c, loading } = useData((x) => getCampaign(x.db, id), [id]);
  const { data: pr } = useData((x) => campaignProspects(x.db, id), [id]);
  const { data: st } = useData((x) => campaignStats(x.db, id), [id]);
  const [edit, setEdit] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  if (loading) return <Loading />;
  if (!c) return <Empty icon={Megaphone} title="Campagne introuvable" action={<Button onClick={back}>Retour</Button>} />;
  const activate = async () => {
    const ok = await confirm({ title: 'Activer la campagne ?', message: `La campagne pourra envoyer jusqu'à ${c.daily_new_cap} premier(s) email(s) par jour, toujours après votre validation de chaque message${settings.prospecting.sending_paused ? ". Les envois restent suspendus tant que vous ne levez pas la suspension (Réglages → Envois)" : ''}.`, confirmLabel: 'Activer' });
    if (ok) await run(() => setCampaignStatus(ctx.db, id, 'active'), 'Campagne activée');
  };
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}><Button size="sm" onClick={back}>← Toutes les campagnes</Button></div>
      <PausedNote />
      <Card
        title={<div className="row"><h3>{c.name}</h3><Badge tone={c.family === 'direct' ? 'accent' : 'info'}>{FAMILY_LABELS[c.family]}</Badge><Badge tone={c.status === 'active' ? 'success' : 'neutral'}>{CAMPAIGN_STATUS_LABELS[c.status]}</Badge></div>}
        actions={<>
          <Button size="sm" onClick={() => setEdit(true)}>Modifier</Button>
          {c.status === 'active'
            ? <Button size="sm" icon={Pause} onClick={() => run(() => setCampaignStatus(ctx.db, id, 'suspendue'), 'Campagne suspendue')}>Suspendre</Button>
            : <Button size="sm" icon={Play} onClick={activate}>Activer</Button>}
          <Button size="sm" variant="primary" icon={RefreshCw} disabled={!settings.prospecting.enabled || !!progress}
            onClick={async () => {
              setProgress('Démarrage…');
              const r = await run(() => runCampaign(ctx, id, { onProgress: setProgress }));
              setProgress(null);
              if (r) await confirm({ title: 'Recherche terminée', message: `${r.discovery?.added ?? 0} entreprise(s) trouvée(s), ${r.analysed} analysée(s), ${r.drafted} message(s) préparé(s) à valider. Rien n'a été envoyé.${r.errors.length ? `\n\n${r.errors.slice(0, 3).join('\n')}` : ''}`, confirmLabel: 'OK' });
            }}>Rechercher et analyser</Button>
        </>}>
        <div className="small col" style={{ gap: 4 }}>
          <div>Segments : <b>{c.segments.map(segmentLabel).join(', ')}</b> · Zone : <b>{zoneLabel(c.zone)}</b> · {c.daily_new_cap} nouveaux contacts / jour au plus</div>
          {c.objective && <div>Objectif : <b>{c.objective}</b></div>}
          <div>Offre : {settings.commercial.offers.find((o) => o.key === c.offer_key)?.label ?? 'première offre validée'} · Modèle : {TEMPLATE_CHOICES.find((t) => t.key === c.template_key)?.label ?? '—'}</div>
          {st && <div>Suivi : {st.prospects} prospect(s), {st.retained} retenu(s), {st.sent} premier(s) email(s) envoyé(s) dont {st.sentToday} aujourd'hui, {st.replies} réponse(s), {st.meetings} rendez-vous.</div>}
          {!settings.prospecting.enabled && <div className="muted">Activez l'agent (Réglages) pour rechercher des prospects : seules les sources publiques gratuites sont interrogées.</div>}
          {progress && <div className="muted">{progress}</div>}
        </div>
      </Card>
      {c.manual_review ? <Alert tone="info" title="Validation manuelle (pilote)">Chaque prospect retenu doit être validé (« Valider »), puis chaque premier email approuvé dans Messages, avant tout envoi.</Alert> : null}
      <CommercialDashboardCard campaignId={id} />
      {pr && (
        <>
          <ProspectTable title={`Prospects retenus (${pr.retained.length})`} rows={pr.retained} onPreview={setPreview} empty="Aucun prospect retenu pour l'instant."
            onReview={c.manual_review ? (pid, ok) => run(() => reviewCandidate(ctx.db, pid, ok), ok ? 'Prospect validé' : 'Validation retirée') : undefined} />
          <ProspectTable title={`Prospects écartés (${pr.excluded.length})`} rows={pr.excluded} onPreview={setPreview} empty="Aucun prospect écarté." />
          {pr.pending > 0 && <div className="small muted" style={{ margin: '6px 0 14px' }}>{pr.pending} entreprise(s) en attente d'analyse.</div>}
        </>
      )}
      {edit && <CampaignEditor initial={c} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {preview && <PreviewModal candidateId={preview} onClose={() => setPreview(null)} />}
    </>
  );
}

function ProspectTable({ title, rows, onPreview, empty, onReview }: { title: string; rows: CampaignProspect[]; onPreview: (id: number) => void; empty: string; onReview?: (id: number, ok: boolean) => void }) {
  return (
    <Card title={title} pad={!rows.length}>
      {!rows.length ? <div className="small muted">{empty}</div> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Entreprise</th><th>Segment</th><th>Score</th><th>Justification</th><th>Envoi</th>{onReview && <th>Validation</th>}<th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link to={`/agent/prospects/${r.id}`}><b>{r.name}</b></Link>{r.city && <div className="small muted">{r.city}</div>}</td>
                  <td className="small">{segmentLabel(r.segment)}</td>
                  <td>{r.score_v2 != null ? <Badge tone={TIER_TONE[r.tier ?? ''] ?? 'neutral'}>{r.score_v2} · {r.tier_label}</Badge> : '—'}</td>
                  <td className="small">{r.reason}</td>
                  <td className="small">{r.blockers.length ? <span style={{ color: "var(--danger, #b42318)" }} title={r.blockers.join('\n')}>Bloqué : {r.blockers[0]}</span> : <span className="muted">possible après validation</span>}</td>
                  {onReview && (
                    <td>{r.reviewed_at
                      ? <Button size="sm" variant="ghost" icon={CheckCircle2} title="Retirer la validation" onClick={() => onReview(r.id, false)}>Validé</Button>
                      : <Button size="sm" disabled={r.blockers.length > 0} title={r.blockers.length ? 'Bloqué : voir la colonne Envoi' : 'Valider ce prospect pour la campagne pilote'} onClick={() => onReview(r.id, true)}>Valider</Button>}</td>
                  )}
                  <td><Button size="sm" icon={Eye} onClick={() => onPreview(r.id)}>Aperçu</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Détail du score commercial : faits vérifiés, indices et données inconnues, ligne par ligne. */
export function ScoreV2Detail({ v2 }: { v2: V2Result }) {
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row wrap">
        <Badge tone={TIER_TONE[v2.tier]}>{TIER_LABELS[v2.tier]} · {v2.total}/100</Badge>
        <span className="small muted">{v2.summary}</span>
      </div>
      {v2.blockers.length > 0 && <Alert tone="danger" title="Envoi bloqué (indépendamment du score)"><ul style={{ margin: 0, paddingLeft: 18 }}>{v2.blockers.map((b) => <li key={b}>{b}</li>)}</ul></Alert>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Critère</th><th>Détail</th><th style={{ textAlign: 'right' }}>Points</th></tr></thead>
          <tbody>
            {v2.parts.map((p) => (
              <tr key={p.key}>
                <td><b>{p.label}</b><div className="small muted">{p.points} / {p.max}</div></td>
                <td className="small">
                  {p.items.map((i, n) => (
                    <div key={n} className="row" style={{ gap: 6, alignItems: 'baseline' }}>
                      <Badge tone={KIND_TONE[i.kind]}>{EVIDENCE_LABELS[i.kind]}</Badge>
                      <span>{i.label}{i.source ? <span className="muted"> — {i.source}</span> : null}</span>
                      <span className="muted">{i.points > 0 ? `+${i.points}` : i.points < 0 ? i.points : ''}</span>
                    </div>
                  ))}
                </td>
                <td style={{ textAlign: 'right' }}><b>{p.points}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PreviewModal({ candidateId, onClose }: { candidateId: number; onClose: () => void }) {
  const { data, loading, error } = useData(async (x) => ({ c: await getCandidate(x.db, candidateId), p: await previewCampaignMessages(x.db, candidateId) }), [candidateId]);
  const v2 = data?.c ? scoreV2Of(data.c) : null;
  return (
    <Modal title={`Aperçu : ${data?.c?.enseigne ?? data?.c?.name ?? ''}`} subtitle="Messages non enregistrés et non envoyés : ils seront préparés pour validation par « Rechercher et analyser »." onClose={onClose} size="xl">
      {loading ? <Loading /> : error ? <Alert tone="danger">{error}</Alert> : data && (
        <div className="col" style={{ gap: 14 }}>
          {v2 && <ScoreV2Detail v2={v2} />}
          <Alert tone="info">Variante attribuée à ce prospect : <b>{data.p.variant === 'A' ? 'A — question commerciale simple' : 'B — proposition concrète et demande d’un court échange'}</b> (répartition équilibrée dans la campagne).</Alert>
          {[data.p.email, ...data.p.followUps].map((t) => {
            const errs = data.p.errors.find((e) => e.step === t.step)?.errors ?? [];
            return (
              <Card key={t.step} title={t.step === 0 ? 'Premier email' : `Relance ${t.step}`} actions={errs.length ? <Badge tone="danger">Refusé par le validateur</Badge> : <Badge tone="success">Validé</Badge>}>
                <div className="small"><b>Objet :</b> {t.subject}</div>
                <pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: '8px 0 0' }}>{t.body}</pre>
                {errs.length > 0 && <Alert tone="danger">{errs.join(' ')}</Alert>}
              </Card>
            );
          })}
          <details>
            <summary className="small"><b>Voir l'autre variante ({data.p.variant === 'A' ? 'B' : 'A'})</b>, pour comparaison (elle ne sera pas envoyée à ce prospect)</summary>
            <Card title={`Variante ${data.p.variant === 'A' ? 'B' : 'A'}`} actions={data.p.otherErrors.length ? <Badge tone="danger">Refusé par le validateur</Badge> : <Badge tone="success">Validé</Badge>}>
              <div className="small"><b>Objet :</b> {data.p.other.subject}</div>
              <pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: '8px 0 0' }}>{data.p.other.body}</pre>
              {data.p.otherErrors.length > 0 && <Alert tone="danger">{data.p.otherErrors.join(' ')}</Alert>}
            </Card>
          </details>
          {data.p.linkedin && <Card title="LinkedIn (à envoyer vous-même)"><pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{data.p.linkedin.body}</pre></Card>}
        </div>
      )}
    </Modal>
  );
}

/** Réanalyse sélective des anciens prospects (réseau requis ; les oppositions ne sont jamais levées). */
function ReanalysisCard() {
  const { ctx, run, settings } = useApp();
  const [legacyOnly, setLegacyOnly] = useState(true);
  const [withoutV2, setWithoutV2] = useState(false);
  const [limit, setLimit] = useState(20);
  const [progress, setProgress] = useState<string | null>(null);
  const { data } = useData((x) => reanalysisCandidates(x.db, { legacyOnly, withoutV2, limit }), [legacyOnly, withoutV2, limit]);
  return (
    <Card title="Réanalyse sélective des anciens prospects">
      <div className="col" style={{ gap: 8 }}>
        <span className="small muted">Met à jour l'état du site, l'adresse email et le score commercial des prospects choisis. Les prospects en opposition, écartés ou déjà dans le CRM ne sont jamais réanalysés ; aucune opposition n'est levée.</span>
        <div className="row wrap">
          <Checkbox checked={legacyOnly} onChange={setLegacyOnly} label="Analysés avant la phase 1 (site « à réanalyser »)" />
          <Checkbox checked={withoutV2} onChange={setWithoutV2} label="Sans score commercial" />
          <span className="small">Au plus</span>
          <input className="input" type="number" min={1} max={200} value={limit} onChange={(e) => setLimit(Number(e.target.value) || 1)} style={{ width: 80 }} />
        </div>
        <div className="small">{data ? `${data.length} prospect(s) concerné(s)${data.length ? ` : ${data.slice(0, 5).map((d) => d.name).join(', ')}${data.length > 5 ? '…' : ''}` : ''}` : '…'}</div>
        <div className="row">
          <Button size="sm" icon={RefreshCw} disabled={!settings.prospecting.enabled || !data?.length || !!progress}
            onClick={async () => {
              const r = await run(() => reanalyseCandidates(ctx, (data ?? []).map((d) => d.id), { onProgress: (n, d, t) => setProgress(`${d + 1} / ${t} : ${n}`) }), 'Réanalyse terminée');
              setProgress(null);
              void r;
            }}>Réanalyser {data?.length ? `(${data.length})` : ''}</Button>
          {progress && <span className="small muted">{progress}</span>}
          {!settings.prospecting.enabled && <span className="small muted">Activez l'agent pour réanalyser (accès aux sites).</span>}
        </div>
      </div>
    </Card>
  );
}
