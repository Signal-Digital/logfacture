/** S-20 — Prospection, Campagnes : état et résultats clés de chaque campagne. */
import { Link, useNavigate } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, Pill, QueryView } from '../../../ds/components';
import { listCampaignRows } from '@/domain/v2/prospection';
import { CAMPAIGN_STATUS_LABELS, FAMILY_LABELS, type CampaignStatus } from '@/domain/prospecting/campaigns';
import { formatEuro } from '@/lib/format';
import { LegacyLink, ProsHead } from './common';

export const STATUS_TONE: Record<CampaignStatus, 'ok' | 'warn' | 'info' | undefined> = { active: 'ok', suspendue: 'warn', brouillon: undefined, archivee: undefined };

export function CampaignsPage() {
  const nav = useNavigate();
  const { settings } = useApp();
  const q = useQ('prospection', ['campagnes'], (c) => listCampaignRows(c.db));
  const s = settings.prospecting;
  return (
    <>
      <ProsHead actions={<Button variant="primary" onClick={() => nav('/prospection/campagnes/nouvelle')}>Nouvelle campagne</Button>} />
      <QueryView q={q} empty={(d) => (d.length ? null : (
        <EmptyState title="Aucune campagne" icon={<Megaphone className="v-i" aria-hidden="true" />}>
          Une campagne définit un segment, une zone, une offre et un volume quotidien. Elle est créée en brouillon : rien n’est recherché ni envoyé avant que vous l’activiez.
        </EmptyState>
      ))}>
        {(rows) => (
          <>
            <table className="v-tbl" aria-label="Campagnes">
              <thead>
                <tr>
                  <th scope="col">Campagne</th><th scope="col">Statut</th><th scope="col">Zone</th><th scope="col">Offre</th>
                  <th scope="col" className="v-num">Pistes</th><th scope="col" className="v-num">À valider</th><th scope="col" className="v-num">Contactés</th>
                  <th scope="col" className="v-num">Réponses +</th><th scope="col" className="v-num">RDV qualifiés</th><th scope="col" className="v-num">CA attribuable</th>
                  <th scope="col" className="v-num">Aujourd’hui</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.campaign.id}>
                    <td className="v-main-c">
                      <Link to={`/prospection/campagnes/${r.campaign.id}`}><b>{r.campaign.name}</b></Link>
                      <div className="v-sub v-faint v-sm">{FAMILY_LABELS[r.campaign.family]} · {r.segmentsLabel}</div>
                    </td>
                    <td><Pill tone={STATUS_TONE[r.campaign.status]}>{CAMPAIGN_STATUS_LABELS[r.campaign.status]}</Pill></td>
                    <td>{r.zone}</td>
                    <td>{r.offer ?? <span className="v-faint">Aucune</span>}</td>
                    <td className="v-num">{r.pistes}</td>
                    <td className="v-num">{r.toValidate ? <Link to={`/prospection/pistes?campagne=${r.campaign.id}`}>{r.toValidate}</Link> : 0}</td>
                    <td className="v-num">{r.contacted}</td>
                    <td className="v-num">{r.positive}</td>
                    <td className="v-num">{r.qualifiedMeetings}</td>
                    <td className="v-num">{r.revenueCents == null ? <span title="Aucune opportunité rattachée à cette campagne">—</span> : formatEuro(r.revenueCents)}</td>
                    <td className="v-num">{r.campaign.status === 'active' ? `${r.sentToday} / ${r.campaign.daily_new_cap}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="v-faint v-sm" style={{ marginTop: 12 }}>
              « Contactés » = premiers emails acceptés par le serveur d’envoi (la remise dans la boîte du destinataire n’est pas connue). « — » : non applicable ou inconnu, jamais zéro.
              {' '}Plafonds communs : {s.daily_new_contacts_cap} nouveaux contacts et {s.daily_send_cap} envois par jour, jamais le week-end.
            </p>
          </>
        )}
      </QueryView>
      <LegacyLink />
    </>
  );
}
