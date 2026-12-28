/**
 * S-22 — Fiche campagne : entonnoir, A/B, délivrabilité, protections et pistes.
 * Activer exige une confirmation qui rappelle l'état de la suspension ;
 * Suspendre se fait en un clic, sans confirmation.
 */
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, PageHeader, Pill, QueryView } from '../../../ds/components';
import { CAMPAIGN_STATUS_LABELS, FAMILY_LABELS, getCampaign, setCampaignStatus, type Campaign } from '@/domain/prospecting/campaigns';
import { segmentLabel, zoneLabel } from '@/domain/prospecting/segments';
import { countToValidate, listPistes, performance, type Performance, type PisteRow } from '@/domain/v2/prospection';
import { formatDate } from '@/lib/format';
import { CategoryPill, SuspensionBanner } from './common';
import { AbTable, FunnelKpis } from './Funnel';
import { STATUS_TONE } from './Campaigns';

export function CampaignDetailPage() {
  const id = Number(useParams().id);
  const q = useQ('prospection', ['campagne', id], async (c) => {
    const campaign = await getCampaign(c.db, id);
    if (!campaign) return null;
    return {
      campaign,
      perf: await performance(c.db, id),
      toValidate: await countToValidate(c.db, id),
      top: (await listPistes(c.db, { status: 'a_valider', campaign: id })).slice(0, 5),
    };
  });
  return <QueryView q={q}>{(d) => (d ? <Detail d={d} /> : <p>Campagne introuvable. <Link to="/prospection">Retour aux campagnes</Link></p>)}</QueryView>;
}

interface Data { campaign: Campaign; perf: Performance; toValidate: number; top: PisteRow[] }

function Detail({ d }: { d: Data }) {
  const nav = useNavigate();
  const { ctx, run, confirm, settings } = useApp();
  const c = d.campaign;
  const s = settings.prospecting;
  const k = d.perf.dashboard.counts;
  const activate = async () => {
    const ok = await confirm({
      title: `Activer « ${c.name} » ?`,
      message: s.sending_paused
        ? 'Les envois de prospection sont actuellement SUSPENDUS : la campagne recherchera et préparera des pistes, mais aucun premier email ni relance ne partira tant que la suspension n’est pas levée (Paramètres → Prospection et IA). Chaque piste et chaque premier message restent validés par vous.'
        : `Les envois de prospection sont AUTORISÉS : une fois une piste validée et son premier message approuvé, l’envoi reste déclenché par vous, dans la limite de ${s.daily_new_contacts_cap} nouveaux contacts et ${s.daily_send_cap} envois par jour, jamais le week-end.`,
      confirmLabel: 'Activer la campagne',
    });
    if (ok) await run(() => setCampaignStatus(ctx.db, c.id, 'active'), 'Campagne activée', { invalidate: ['prospection'] });
  };
  const suspend = () => run(() => setCampaignStatus(ctx.db, c.id, 'suspendue'), 'Campagne suspendue : aucun envoi pour cette campagne', { invalidate: ['prospection'] });
  const archive = async () => {
    if (await confirm({ title: `Archiver « ${c.name} » ?`, message: 'La campagne disparaît de la liste ; ses pistes, messages et résultats sont conservés.', confirmLabel: 'Archiver', danger: true }))
      if (await run(() => setCampaignStatus(ctx.db, c.id, 'archivee'), 'Campagne archivée', { invalidate: ['prospection'] }) !== undefined) nav('/prospection');
  };
  const active = c.status === 'active';
  return (
    <>
      <PageHeader
        title={c.name}
        sub={<span className="pro-sum"><Pill tone={STATUS_TONE[c.status]}>{CAMPAIGN_STATUS_LABELS[c.status]}</Pill><span>{FAMILY_LABELS[c.family]} · {c.segments.map(segmentLabel).join(', ')} · {zoneLabel(c.zone)} · {c.daily_new_cap} nouveaux contacts par jour au plus · créée le {formatDate(c.created_at)}</span></span>}
        actions={(
          <>
            <Button variant="ghost" onClick={() => nav(`/prospection/campagnes/${c.id}/modifier`)}>Modifier</Button>
            {active ? <Button onClick={suspend}>Suspendre</Button> : <Button variant={d.toValidate ? 'secondary' : 'primary'} onClick={activate}>Activer</Button>}
            {d.toValidate > 0 && <Button variant="primary" onClick={() => nav(`/prospection/pistes?campagne=${c.id}`)}>Valider {d.toValidate} piste{d.toValidate > 1 ? 's' : ''}</Button>}
          </>
        )}
      />
      <SuspensionBanner />

      <div className="v-sec-h"><h2>Entonnoir</h2><span className="v-meta">{d.perf.period.label}</span></div>
      <FunnelKpis p={d.perf} label={`Entonnoir de la campagne ${c.name}`} />

      <div className="v-grid-2" style={{ gap: 24, marginBottom: 24 }}>
        <section aria-labelledby="ab-h">
          <div className="v-sec-h"><h2 id="ab-h">Variantes A/B</h2></div>
          <AbTable p={d.perf} />
        </section>
        <section aria-labelledby="dl-h">
          <div className="v-sec-h"><h2 id="dl-h">Délivrabilité</h2><Link className="v-act v-sm" to="/parametres/prospection">Rapport complet</Link></div>
          <dl className="v-kv">
            <dt>Acceptés par le serveur</dt><dd>{k.emailsSent}</dd>
            <dt>Refusés par le serveur</dt><dd>{k.smtpRejected}</dd>
            <dt>Rebonds</dt><dd>{k.bounces}</dd>
            <dt>Oppositions</dt><dd>{k.oppositions}</dd>
          </dl>
          <p className="v-faint v-sm">« Délivrés » n’est pas mesurable : un email accepté par le serveur peut ne jamais arriver en boîte de réception.</p>
        </section>
      </div>

      <div className="v-grid-2" style={{ gap: 24 }}>
        <section aria-labelledby="pi-h">
          <div className="v-sec-h"><h2 id="pi-h">Pistes à valider</h2><span className="v-meta">{d.toValidate}</span><Link className="v-act v-sm" to={`/prospection/pistes?campagne=${c.id}`}>Toutes les pistes de la campagne</Link></div>
          {d.top.length ? (
            <table className="v-tbl" aria-label="Meilleures pistes à valider">
              <thead><tr><th scope="col">Entreprise</th><th scope="col" className="v-num">Score</th><th scope="col">Catégorie</th></tr></thead>
              <tbody>
                {d.top.map((p) => (
                  <tr key={p.id}>
                    <td className="v-main-c"><Link to={`/prospection/pistes/${p.id}?campagne=${c.id}`}>{p.name}</Link>{p.city && <div className="v-faint v-sm">{p.city}</div>}</td>
                    <td className="v-num"><span className="v-score-n">{p.score ?? '—'}</span></td>
                    <td><CategoryPill category={p.category} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="v-muted v-sm">Aucune piste en attente de validation pour cette campagne.</p>}
        </section>
        <section aria-labelledby="pr-h">
          <div className="v-sec-h"><h2 id="pr-h">Protections actives</h2></div>
          <ul className="v-alerts v-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {[
              'Chaque piste est validée par vous avant tout contact (mode pilote).',
              'Chaque premier message est approuvé par vous, après le validateur d’affirmations.',
              `Plafonds communs : ${s.daily_new_contacts_cap} nouveaux contacts et ${s.daily_send_cap} envois par jour ; ${c.daily_new_cap} au plus pour cette campagne.`,
              'Aucun envoi le week-end.',
              s.sending_paused ? 'Suspension générale des envois : ACTIVE (rien ne part).' : 'Suspension générale des envois : levée.',
              'Registre des oppositions vérifié avant chaque envoi.',
            ].map((t) => <li key={t} className="v-row"><ShieldCheck size={14} className="v-i" aria-hidden="true" style={{ color: 'var(--success)' }} /><span>{t}</span></li>)}
          </ul>
          <p style={{ marginTop: 16 }}><Button variant="ghost" size="sm" onClick={archive}>Archiver la campagne…</Button></p>
        </section>
      </div>
    </>
  );
}
