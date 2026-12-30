/**
 * S-21 — Assistant de campagne (5 étapes : segment, zone, offre, critères, limites).
 * Crée la campagne EN BROUILLON (moteur `createCampaign`) : rien n'est recherché
 * ni envoyé avant l'activation, qui se fait depuis la fiche campagne.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, PageHeader, Pill, QueryView } from '../../../ds/components';
import {
  FAMILY_LABELS, SEGMENTS, TEMPLATE_CHOICES, createCampaign, getCampaign, updateCampaign, validateCampaign, type Campaign, type CampaignInput,
} from '@/domain/prospecting/campaigns';
import { OTHER_SEGMENT, REGIONS, customSegmentError, parseNafCodes, zoneLabel, type CampaignZone, type CustomSegment, type Family } from '@/domain/prospecting/segments';
import { SECTOR_PRESETS } from '@/domain/prospecting/targeting';
import { ALL_DEPARTMENTS, DEPARTMENT_NAMES } from '@/domain/prospecting/naf';
import { SCORE_RULE } from '@/domain/v2/prospection';
import { SuspensionBanner } from './common';

const STEPS = ['Segment', 'Zone', 'Offre', 'Critères', 'Limites'] as const;

const EMPTY: CampaignInput = { name: '', family: 'direct', segments: [], zone: { mode: 'region', region: 'bourgogne' }, daily_new_cap: 10, offer_key: null, template_key: null, objective: null };

export function CampaignWizardPage() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const q = useQ('prospection', ['campagne-edition', editId], async (c) => (editId ? (await getCampaign(c.db, editId)) ?? null : null));
  if (!editId) return <Wizard initial={null} />;
  return <QueryView q={q}>{(c) => (c ? <Wizard initial={c} /> : <p>Campagne introuvable.</p>)}</QueryView>;
}

function Wizard({ initial }: { initial: Campaign | null }) {
  const nav = useNavigate();
  const { ctx, run, settings } = useApp();
  const [step, setStep] = useState(0);
  const [v, setV] = useState<CampaignInput>(initial ? {
    name: initial.name, family: initial.family, segments: initial.segments, zone: initial.zone, daily_new_cap: initial.daily_new_cap,
    offer_key: initial.offer_key, template_key: initial.template_key, objective: initial.objective, custom_segment: initial.custom_segment ?? null,
  } : EMPTY);
  const [nafText, setNafText] = useState((initial?.custom_segment?.codes ?? []).join(', '));
  const custom: CustomSegment = v.custom_segment ?? { label: '', sector: null, codes: [], keyword: null };
  const setCustom = (p: Partial<CustomSegment>) => set({ custom_segment: { ...custom, ...p } });
  const otherOn = v.segments.includes(OTHER_SEGMENT);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<CampaignInput>) => { setV((x) => ({ ...x, ...p })); setError(null); };
  const setZone = (z: CampaignZone) => set({ zone: z });
  const offers = settings.commercial.offers.filter((o) => o.family === v.family);
  const offer = offers.find((o) => o.key === v.offer_key) ?? null;
  const s = settings.prospecting;

  const stepError = (i: number): string | null => {
    if (i === 0) {
      if (!v.name.trim()) return 'Donnez un nom à la campagne.';
      if (!v.segments.filter((k) => k === OTHER_SEGMENT || SEGMENTS.find((x) => x.key === k)?.family === v.family).length) return `Choisissez au moins un segment « ${FAMILY_LABELS[v.family]} » ou « Autre activité ».`;
      if (otherOn) {
        const bad = parseNafCodes(nafText).invalid;
        if (bad.length) return `Autre activité : code d’activité illisible (${bad.join(', ')}). Format attendu : 74.20Z.`;
        const e = customSegmentError(custom);
        if (e) return e;
      }
    }
    if (i === 1) {
      if (v.family === 'partenaire' && v.zone.mode !== 'france') return 'Les campagnes de partenariat couvrent la France entière.';
      if (v.zone.mode === 'departements' && !(v.zone.departments ?? []).length) return 'Indiquez au moins un département.';
      if (v.zone.mode === 'region' && !v.zone.region) return 'Choisissez une région.';
    }
    if (i === 4) {
      const n = Number(v.daily_new_cap);
      if (!Number.isFinite(n) || n < 1 || n > 50) return 'Volume quotidien : entre 1 et 50 nouveaux contacts.';
    }
    return null;
  };
  const next = () => { const e = stepError(step); if (e) { setError(e); return; } setStep(step + 1); };
  const save = async () => {
    for (let i = 0; i < STEPS.length; i++) { const e = stepError(i); if (e) { setStep(i); setError(e); return; } }
    try { validateCampaign(v); } catch (e) { setError(e instanceof Error ? e.message : String(e)); return; }
    const newId = await run(async () => {
      if (initial) { await updateCampaign(ctx.db, initial.id, v); return initial.id; }
      return createCampaign(ctx.db, v);
    }, initial ? 'Campagne modifiée' : 'Campagne créée en brouillon : rien n’est recherché ni envoyé avant son activation', { invalidate: ['prospection'] });
    if (newId) nav(`/prospection/campagnes/${newId}`);
  };

  const title = initial ? `Modifier « ${initial.name} »` : 'Nouvelle campagne';
  return (
    <>
      <PageHeader title={title} sub="La campagne est enregistrée en brouillon. Elle ne recherche et ne contacte personne avant que vous l’activiez." />
      <SuspensionBanner />
      <ol className="pro-steps" aria-label="Étapes de l’assistant">
        {STEPS.map((l, i) => (
          <li key={l} aria-current={i === step ? 'step' : undefined} className={i < step ? 'done' : ''}>
            {i < step ? <Check size={12} aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
            {l}{i < step && <span className="v-sr"> (terminée)</span>}
          </li>
        ))}
      </ol>
      <section className="v-panel" aria-labelledby="wz-h" style={{ maxWidth: 760 }}>
        <div className="v-panel-h"><h2 id="wz-h" style={{ fontSize: 'var(--fs-h3)', margin: 0 }}>Étape {step + 1} sur {STEPS.length} : {STEPS[step]}</h2></div>
        <div className="v-panel-b v-stack" style={{ gap: 16 }}>
          {step === 0 && (
            <>
              <div className="v-field">
                <label htmlFor="wz-name">Nom de la campagne</label>
                <input id="wz-name" className="v-input" value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex. Couvreurs Côte-d’Or" />
              </div>
              <fieldset className="v-field" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="v-sm" style={{ fontWeight: 500, color: 'var(--text-2)', marginBottom: 6 }}>Famille</legend>
                <div className="v-seg" role="group" aria-label="Famille">
                  {(Object.keys(FAMILY_LABELS) as Family[]).map((f) => (
                    <button key={f} type="button" aria-pressed={v.family === f}
                      onClick={() => set({ family: f, segments: v.family === f ? v.segments : [], offer_key: v.family === f ? v.offer_key : null, zone: f === 'partenaire' ? { mode: 'france' } : v.zone })}>
                      {FAMILY_LABELS[f]}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="v-field" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="v-sm" style={{ fontWeight: 500, color: 'var(--text-2)', marginBottom: 6 }}>Segments</legend>
                <div className="pro-checks">
                  {SEGMENTS.filter((x) => x.family === v.family).map((x) => (
                    <label key={x.key}>
                      <input type="checkbox" checked={v.segments.includes(x.key)} onChange={(e) => set({ segments: e.target.checked ? [...v.segments, x.key] : v.segments.filter((k) => k !== x.key) })} />
                      <span><b>{x.label}</b> <span className="v-faint">· {x.hint}</span></span>
                    </label>
                  ))}
                  <label>
                    <input type="checkbox" checked={otherOn} onChange={(e) => set({ segments: e.target.checked ? [...v.segments, OTHER_SEGMENT] : v.segments.filter((k) => k !== OTHER_SEGMENT) })} />
                    <span><b>Autre activité</b> <span className="v-faint">· activité de votre choix : secteur prédéfini ou code d’activité (NAF)</span></span>
                  </label>
                </div>
              </fieldset>
              {otherOn && (
                <fieldset className="v-field v-stack" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, margin: 0, gap: 12 }}>
                  <legend className="v-sm" style={{ fontWeight: 500, color: 'var(--text-2)', padding: '0 4px' }}>Autre activité</legend>
                  <div className="v-field">
                    <label htmlFor="wz-o-label">Nom de l’activité</label>
                    <input id="wz-o-label" className="v-input" value={custom.label} onChange={(e) => setCustom({ label: e.target.value })} placeholder="Ex. Photographes" />
                  </div>
                  <div className="v-field">
                    <label htmlFor="wz-o-naf">Codes d’activité (NAF)</label>
                    <input id="wz-o-naf" className="v-input" value={nafText} placeholder="Ex. 74.20Z (plusieurs codes séparés par des virgules)"
                      onChange={(e) => { setNafText(e.target.value); setCustom({ codes: parseNafCodes(e.target.value).codes }); }} />
                    <span className="v-help">Le code figure sur l’avis de situation ou l’annuaire des entreprises (annuaire-entreprises.data.gouv.fr). Prioritaire sur le secteur.</span>
                  </div>
                  <div className="v-field">
                    <label htmlFor="wz-o-sector">Ou un secteur prédéfini</label>
                    <select id="wz-o-sector" className="v-select" value={custom.sector ?? ''} onChange={(e) => setCustom({ sector: e.target.value || null })}>
                      <option value="">—</option>
                      {SECTOR_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                    </select>
                  </div>
                  <div className="v-field">
                    <label htmlFor="wz-o-kw">Mot du nom de l’entreprise (facultatif)</label>
                    <input id="wz-o-kw" className="v-input" value={custom.keyword ?? ''} onChange={(e) => setCustom({ keyword: e.target.value })} placeholder="Ex. photo" />
                    <span className="v-help">Ne retient que les entreprises dont le nom ou l’enseigne contient ce mot.</span>
                  </div>
                </fieldset>
              )}
            </>
          )}

          {step === 1 && (
            v.family === 'partenaire' ? (
              <p className="v-sm">Les campagnes de partenariat couvrent la <b>France entière</b> (règle du moteur).</p>
            ) : (
              <>
                <div className="v-field">
                  <label htmlFor="wz-zone">Type de zone</label>
                  <select id="wz-zone" className="v-select" value={v.zone.mode} onChange={(e) => {
                    const m = e.target.value as CampaignZone['mode'];
                    setZone(m === 'region' ? { mode: 'region', region: 'bourgogne' } : m === 'departements' ? { mode: 'departements', departments: [] } : m === 'rayon' ? v.zone : { mode: 'france' });
                  }}>
                    <option value="region">Région</option>
                    <option value="departements">Départements</option>
                    <option value="france">France entière</option>
                    {v.zone.mode === 'rayon' && <option value="rayon">Rayon autour d’une ville (conservé)</option>}
                  </select>
                  {v.zone.mode === 'rayon' && <span className="v-help">Zone actuelle : {zoneLabel(v.zone)}. Le rayon se recalcule dans l’ancienne interface (il interroge le service public des communes).</span>}
                </div>
                {v.zone.mode === 'region' && (
                  <div className="v-field">
                    <label htmlFor="wz-region">Région</label>
                    <select id="wz-region" className="v-select" value={v.zone.region ?? ''} onChange={(e) => setZone({ mode: 'region', region: e.target.value })}>
                      {REGIONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                    </select>
                  </div>
                )}
                {v.zone.mode === 'departements' && (() => {
                  const deps = v.zone.departments ?? [];
                  return (
                    <div className="v-field">
                      <label htmlFor="wz-dep">Ajouter un département</label>
                      <select id="wz-dep" className="v-select" value="" onChange={(e) => {
                        const d = e.target.value;
                        if (d && !deps.includes(d)) setZone({ mode: 'departements', departments: [...deps, d] });
                      }}>
                        <option value="">Choisir dans la liste…</option>
                        {ALL_DEPARTMENTS.filter((d) => !deps.includes(d)).map((d) => <option key={d} value={d}>{d} — {DEPARTMENT_NAMES[d] ?? d}</option>)}
                      </select>
                      {deps.length ? (
                        <ul className="v-row" style={{ listStyle: 'none', padding: 0, margin: '6px 0 0', flexWrap: 'wrap', gap: 6 }} aria-label="Départements choisis">
                          {deps.map((d) => (
                            <li key={d}>
                              <Button size="sm" variant="ghost" aria-label={`Retirer ${d} ${DEPARTMENT_NAMES[d] ?? ''}`} onClick={() => setZone({ mode: 'departements', departments: deps.filter((x) => x !== d) })}>
                                {d} — {DEPARTMENT_NAMES[d] ?? d} ✕
                              </Button>
                            </li>
                          ))}
                        </ul>
                      ) : <span className="v-help">Aucun département choisi : la campagne ne peut pas être enregistrée.</span>}
                    </div>
                  );
                })()}
              </>
            )
          )}

          {step === 2 && (
            <>
              <div className="v-field">
                <label htmlFor="wz-offer">Offre proposée</label>
                <select id="wz-offer" className="v-select" value={v.offer_key ?? ''} onChange={(e) => set({ offer_key: e.target.value || null })}>
                  <option value="">Aucune offre (message de prise de contact)</option>
                  {offers.map((o) => <option key={o.key} value={o.key}>{o.label}{o.validated ? '' : ' (non validée)'}</option>)}
                </select>
                <span className="v-help">{offer ? offer.summary : 'Les offres se règlent dans Paramètres → Prospection et IA.'}</span>
              </div>
              {(!offer || !offer.validated) && (
                <div className="v-banner info" role="note" style={{ marginBottom: 0 }}>
                  Tant qu’aucune offre de cette famille n’est validée, le validateur d’affirmations refuse tout premier message de campagne.{' '}
                  <Link to="/parametres/prospection">Valider une offre</Link>
                </div>
              )}
              <div className="v-field">
                <label htmlFor="wz-tpl">Modèle de message</label>
                <select id="wz-tpl" className="v-select" value={v.template_key ?? ''} onChange={(e) => set({ template_key: e.target.value || null })}>
                  {TEMPLATE_CHOICES.filter((t) => t.family === v.family).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <p className="v-sm" style={{ margin: 0 }}>Chaque piste reçoit le <b>score commercial</b> (sur 100, somme de 5 critères), calculé sur des faits vérifiés et des indices ; un inconnu n’est jamais compté comme un zéro.</p>
              <p className="v-sm v-muted" style={{ margin: 0 }}>{SCORE_RULE}.</p>
              <div className="v-field">
                <label htmlFor="wz-obj">Objectif (facultatif)</label>
                <input id="wz-obj" className="v-input" value={v.objective ?? ''} onChange={(e) => set({ objective: e.target.value })} placeholder="Ex. 3 rendez-vous qualifiés en janvier" />
              </div>
              <div className="v-alerts v-sm">
                <div className="v-row"><Pill tone="ok">Toujours actif</Pill><span>Mode pilote : chaque piste et chaque premier message sont validés par vous.</span></div>
                <div className="v-row"><Pill tone="ok">Toujours actif</Pill><span>Critères éliminatoires : opposition, email non vérifié, déjà contacté, données contradictoires.</span></div>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div className="v-field" style={{ maxWidth: 260 }}>
                <label htmlFor="wz-cap">Nouveaux contacts par jour pour cette campagne</label>
                <input id="wz-cap" className="v-input" type="number" min={1} max={50} value={v.daily_new_cap} onChange={(e) => set({ daily_new_cap: Number(e.target.value) })} />
                <span className="v-help">Entre 1 et 50, dans la limite des plafonds communs.</span>
              </div>
              <p className="v-sm v-muted" style={{ margin: 0 }}>Plafonds communs à toutes les campagnes : {s.daily_new_contacts_cap} nouveaux contacts et {s.daily_send_cap} envois par jour, aucun envoi le week-end.</p>
              <h3 style={{ fontSize: 'var(--fs-h3)', margin: '8px 0 0' }}>Récapitulatif</h3>
              <dl className="pro-recap">
                <dt>Nom</dt><dd>{v.name || '—'}</dd>
                <dt>Famille</dt><dd>{FAMILY_LABELS[v.family]}</dd>
                <dt>Segments</dt><dd>{v.segments.map((k) => (k === OTHER_SEGMENT ? `Autre : ${custom.label || '—'}` : SEGMENTS.find((x) => x.key === k)?.label ?? k)).join(', ') || '—'}</dd>
                <dt>Zone</dt><dd>{zoneLabel(v.family === 'partenaire' ? { mode: 'france' } : v.zone)}</dd>
                <dt>Offre</dt><dd>{offer ? `${offer.label}${offer.validated ? '' : ' (non validée)'}` : 'Aucune'}</dd>
                <dt>Statut à l’enregistrement</dt><dd>{initial ? 'Inchangé' : 'Brouillon (rien n’est recherché ni envoyé)'}</dd>
              </dl>
            </>
          )}

          {error && <p role="alert" className="v-neg v-sm" style={{ margin: 0 }}>{error}</p>}
        </div>
        <div className="v-sheet-f" style={{ borderRadius: '0 0 var(--r-md) var(--r-md)' }}>
          <Button variant="ghost" onClick={() => nav(initial ? `/prospection/campagnes/${initial.id}` : '/prospection')}>Annuler</Button>
          <span className="v-sp" />
          {step > 0 && <Button onClick={() => { setError(null); setStep(step - 1); }}>Précédent</Button>}
          {step < STEPS.length - 1
            ? <Button variant="primary" onClick={next}>Suivant</Button>
            : <Button variant="primary" onClick={save}>{initial ? 'Enregistrer' : 'Créer la campagne (brouillon)'}</Button>}
        </div>
      </section>
    </>
  );
}
