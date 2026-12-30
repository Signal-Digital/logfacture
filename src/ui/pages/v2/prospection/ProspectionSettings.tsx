/**
 * S-B1 (essentiel) et S-B4 (réanalyse) pour la Prospection : activation,
 * suspension, plafonds en lecture, recherche générale (`legacy_discovery`),
 * clé PageSpeed dans le trousseau du système, réanalyse sélective.
 * Le reste des réglages de la 0.13 reste dans « Réglages avancés ».
 */
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Pill, QueryView } from '../../../ds/components';
import { logEvent } from '@/domain/audit';
import { lastAutoSuspension, recordSendingResumed } from '@/domain/prospecting/addressSafety';
import { patchSetting, type ProspectingSettings } from '@/domain/settings';
import { listCampaigns, reanalyseCandidates, reanalysisCandidates } from '@/domain/prospecting/campaigns';
import { deletePageSpeedKey, migratePageSpeedKey, pageSpeedKeyStatus, prospectionEssentials, savePageSpeedKey } from '@/domain/v2/prospection';
import './prospection.css';

export function ProspectionEssentialsCard() {
  const { ctx, run, confirm, reloadSettings } = useApp();
  const q = useQ('parametres', ['prospection-essentiel'], (c) => prospectionEssentials(c.db));
  const patch = async (p: Partial<ProspectingSettings>, msg: string) => {
    await run(async () => {
      await patchSetting(ctx.db, 'prospecting', p);
      // Même journal que l'ancienne interface.
      if (p.sending_paused === false) await recordSendingResumed(ctx.db);
      if (p.sending_paused !== undefined) await logEvent(ctx.db, { entity: 'prospection', action: p.sending_paused ? 'suspension_envois' : 'reprise_envois', summary: p.sending_paused ? 'Envois de prospection suspendus' : 'Envois de prospection réactivés' });
      if (p.enabled !== undefined) await logEvent(ctx.db, { entity: 'prospection', action: p.enabled ? 'activation' : 'desactivation', summary: p.enabled ? 'Agent de prospection activé (accès réseau autorisé)' : 'Agent de prospection désactivé (accès réseau coupé)' });
      await reloadSettings();
    }, msg, { invalidate: ['parametres', 'prospection', 'coquille'] });
  };
  return (
    <section className="card" aria-labelledby="pe-h" style={{ marginBottom: 16 }}>
      <h2 id="pe-h" className="v-h-card">Prospection : l’essentiel</h2>
      <QueryView q={q}>
        {(e) => (
          <div className="v-stack" style={{ gap: 14 }}>
            <label className="pro-switch">
              <input type="checkbox" checked={e.enabled} onChange={(ev) => patch({ enabled: ev.target.checked }, ev.target.checked ? 'Agent activé : il peut rechercher et analyser des entreprises' : 'Agent désactivé : aucune requête réseau')} />
              <span><b>Agent activé</b><br /><span className="v-faint">Désactivé : aucune recherche ni analyse, aucune requête réseau.</span></span>
            </label>
            <label className="pro-switch">
              <input type="checkbox" checked={e.paused} data-testid="toggle-suspension" onChange={async (ev) => {
                if (ev.target.checked) return patch({ sending_paused: true }, 'Envois de prospection suspendus');
                const auto = await lastAutoSuspension(ctx.db);
                const ok = await confirm({ title: 'Lever la suspension des envois ?', message: `${auto ? `Suspension automatique du ${new Date(auto.at).toLocaleDateString('fr-FR')} : ${auto.reason}. Vérifiez d’abord la cause (adresses, délivrabilité). Les adresses exclues ou en quarantaine restent bloquées. ` : ''}Le seuil d’échecs repart de zéro à partir de maintenant. Les premiers emails approuvés et les relances pourront être envoyés, toujours par votre clic « Envoyer », dans la limite de ${e.newCap} nouveaux contacts et ${e.totalCap} envois par jour, jamais le week-end.`, confirmLabel: 'Lever la suspension' });
                if (ok) await patch({ sending_paused: false }, 'Suspension levée');
              }} />
              <span><b>Suspendre les envois de prospection</b><br /><span className="v-faint">Premiers emails et relances ne partent pas ; les réponses aux personnes qui vous ont écrit restent possibles.</span></span>
            </label>
            <label className="pro-switch">
              <input type="checkbox" checked={e.legacyDiscovery} onChange={(ev) => patch({ legacy_discovery: ev.target.checked }, ev.target.checked ? 'Recherche générale réactivée' : 'Recherche générale désactivée dès qu’une campagne existe')} />
              <span><b>Recherche générale en plus des campagnes</b><br /><span className="v-faint">{e.legacyDiscovery ? `Activée : l’agent cherche aussi hors campagnes, même si des campagnes existent (${e.campaigns} actuellement).` : `Désactivée : dès qu’une campagne existe (${e.campaigns} actuellement), seules les campagnes actives recherchent de nouvelles pistes.`}</span></span>
            </label>
            <label className="pro-switch">
              <input type="checkbox" checked={e.autoDailyRun} onChange={(ev) => patch({ auto_daily_run: ev.target.checked }, 'Réglage enregistré')} />
              <span><b>Exécution quotidienne automatique</b><br /><span className="v-faint">À l’ouverture de Signal Desk : recherche et analyse uniquement, aucun envoi.</span></span>
            </label>
            <div className="pro-set-grid">
              <div className="v-field"><span className="v-sm v-strong">Nouveaux contacts par jour</span><span>{e.newCap} <span className="v-faint v-sm">(plafond commun, lecture seule)</span></span></div>
              <div className="v-field"><span className="v-sm v-strong">Envois par jour</span><span>{e.totalCap} <span className="v-faint v-sm">(premiers emails et relances)</span></span></div>
              <div className="v-field"><span className="v-sm v-strong">Jours d’envoi</span><span>Lundi à vendredi <span className="v-faint v-sm">(aucun envoi le week-end)</span></span></div>
              <div className="v-field"><span className="v-sm v-strong">Espacement entre deux envois</span><span>{e.spacingSeconds} s</span></div>
            </div>
          </div>
        )}
      </QueryView>
    </section>
  );
}

/** Clé PageSpeed : jamais affichée ; trousseau du système dans l'application de bureau. */
export function PageSpeedKeyCard() {
  const { ctx, run, toast } = useApp();
  const q = useQ('parametres', ['pagespeed-cle'], (c) => pageSpeedKeyStatus(c));
  const [value, setValue] = useState('');
  return (
    <section className="card" aria-labelledby="ps-h" style={{ marginBottom: 16 }}>
      <h2 id="ps-h" className="v-h-card"><KeyRound size={14} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />Clé PageSpeed Insights (facultative, gratuite)</h2>
      <QueryView q={q}>
        {(st) => (
          <div className="v-stack" style={{ gap: 10 }}>
            <p className="v-sm" style={{ margin: 0 }} data-testid="pagespeed-status">
              {st.state === 'trousseau' && <><Pill tone="ok">Dans le trousseau du système</Pill> La clé n’est jamais affichée ni enregistrée en clair.</>}
              {st.state === 'en_clair' && (st.keychain
                ? <><Pill tone="warn">Enregistrée en clair</Pill> Elle sera déplacée dans le trousseau du système (copie en clair effacée après vérification).</>
                : <><Pill tone="warn">Enregistrée dans les réglages locaux</Pill> Le trousseau du système n’est disponible que dans l’application de bureau.</>)}
              {st.state === 'absente' && <><Pill>Aucune clé</Pill> Sans clé, le quota gratuit de Google est vite atteint ; la vitesse des sites reste alors « inconnue ».</>}
            </p>
            {st.state === 'en_clair' && st.keychain && (
              <div><Button onClick={() => run(async () => {
                const r = await migratePageSpeedKey(ctx);
                if (r !== 'migree') throw new Error(r === 'verification_echouee' ? 'Le trousseau n’a pas pu être relu : la clé reste enregistrée en clair.' : 'Trousseau indisponible.');
              }, 'Clé déplacée dans le trousseau du système', { invalidate: ['parametres'] })}>Déplacer dans le trousseau</Button></div>
            )}
            <form className="v-row v-wrap" style={{ gap: 8, alignItems: 'flex-end' }} onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() => savePageSpeedKey(ctx, value), undefined, { invalidate: ['parametres'] });
              if (r) { setValue(''); toast(r === 'trousseau' ? 'Clé enregistrée dans le trousseau du système' : 'Clé enregistrée dans les réglages locaux', 'success'); }
            }}>
              <div className="v-field"><label htmlFor="ps-k">{st.state === 'absente' ? 'Nouvelle clé' : 'Remplacer la clé'}</label>
                <input id="ps-k" className="v-input" type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="AIza…" style={{ width: 280 }} />
              </div>
              <Button type="submit" disabled={!value.trim()}>Enregistrer</Button>
              {st.state !== 'absente' && <Button variant="ghost" onClick={() => run(() => deletePageSpeedKey(ctx), 'Clé supprimée', { invalidate: ['parametres'] })}>Supprimer la clé</Button>}
            </form>
            <p className="v-faint v-sm" style={{ margin: 0 }}>Créez une clé gratuite : console.cloud.google.com → API et services → Identifiants, puis activez « PageSpeed Insights API ».</p>
          </div>
        )}
      </QueryView>
    </section>
  );
}

/** S-B4 : réanalyse sélective (réseau requis ; les oppositions ne sont jamais levées). */
export function ReanalysisCard() {
  const { ctx, run, toast } = useApp();
  const [campaignId, setCampaignId] = useState<number | null>(null);
  const [withoutV2, setWithoutV2] = useState(true);
  const [busy, setBusy] = useState(false);
  const camps = useQ('parametres', ['reanalyse-campagnes'], (c) => listCampaigns(c.db));
  const q = useQ('parametres', ['reanalyse', campaignId, withoutV2], (c) => reanalysisCandidates(c.db, { campaignId, withoutV2 }));
  const n = q.data?.length ?? 0;
  return (
    <section className="card" aria-labelledby="ra-h" style={{ marginBottom: 16 }}>
      <h2 id="ra-h" className="v-h-card">Réanalyse sélective des pistes</h2>
      <div className="v-row v-wrap" style={{ gap: 12, alignItems: 'flex-end', marginBottom: 10 }}>
        <div className="v-field"><label htmlFor="ra-c">Campagne</label>
          <select id="ra-c" className="v-select" value={campaignId ?? ''} onChange={(e) => setCampaignId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Toutes</option>
            {(camps.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <label className="pro-switch"><input type="checkbox" checked={withoutV2} onChange={(e) => setWithoutV2(e.target.checked)} /><span>Seulement les pistes sans score commercial</span></label>
      </div>
      <p className="v-sm v-muted" role="status">{q.data ? `${n} piste(s) à réanalyser (50 au plus par lancement).` : ''}</p>
      <Button disabled={!n || busy} onClick={async () => {
        setBusy(true);
        try {
          const r = await run(() => reanalyseCandidates(ctx, (q.data ?? []).map((x) => x.id)), undefined, { invalidate: ['prospection', 'parametres'] });
          if (r) toast(`${r.done} piste(s) réanalysée(s)`, r.errors.length ? 'info' : 'success', r.errors);
        } finally { setBusy(false); }
      }}>{busy ? 'Réanalyse en cours…' : `Réanalyser ${n} piste(s)`}</Button>
      <p className="v-faint v-sm">Interroge les sites publics des entreprises (réseau requis). Les oppositions, pistes exclues et pistes validées ne sont jamais réanalysées.</p>
    </section>
  );
}
