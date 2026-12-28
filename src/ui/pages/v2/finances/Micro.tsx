/**
 * Finances › Micro-entreprise (V2, S-102) : chiffre d'affaires encaissé à
 * déclarer, échéances, seuils et livre des recettes. Calculs repris du module
 * micro existant ; aucune estimation de cotisations tant que le type
 * d'activité n'est pas renseigné (AC-FIN-06).
 */
import { useState } from 'react';
import { Download, Settings2 } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, PageHeader, Pill, QueryView } from '../../../ds/components';
import { MICRO_PRESETS, setDeclared, type MicroActivity } from '@/domain/micro';
import { patchSetting } from '@/domain/settings';
import { ledgerCsv, receiptsLedger } from '@/domain/receiptsLedger';
import { microView } from '@/domain/v2/finances';
import { formatDate, formatEuro } from '@/lib/format';
import { LegacyLink, Prov } from '../facturation/common';
import './finances.css';

const pct = (n: number) => `${n.toFixed(1).replace('.', ',')} %`;

export function MicroV2Page() {
  const { ctx, run, platform, toast } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const view = useQ('finances', ['micro'], (c) => microView(c.db));
  const year = new Date().getFullYear();
  const ledger = useQ('finances', ['livre-recettes', year], (c) => receiptsLedger(c.db, year));
  return (
    <>
      <PageHeader
        title="Micro-entreprise"
        sub="Chiffre d’affaires encaissé à déclarer, échéances et seuils · Signal Desk ne remplace pas un expert-comptable"
        actions={<Button icon={<Settings2 size={16} aria-hidden="true" />} onClick={() => setSettingsOpen(true)}>Type d’activité</Button>}
      />
      <QueryView q={view}>
        {({ board: b, activityKnown, contributions: c }) => (
          <>
            {!activityKnown && (
              <div className="v-banner info" role="status">
                <span><b>Type d’activité non renseigné.</b> Les cotisations sociales ne sont pas estimées : le taux dépend de votre activité (BNC ou BIC). Le chiffre d’affaires encaissé, lui, est réel.</span>
                <Button size="sm" onClick={() => setSettingsOpen(true)}>Renseigner</Button>
              </div>
            )}
            {b.alerts.map((a, i) => <div key={i} className={`v-banner ${a.level === 'info' ? 'info' : 'warn'}`} role="status"><span>{a.text}</span></div>)}
            <div className="v-kpis v-kpis-t" aria-label="Micro-entreprise">
              <div className="v-kpi"><div className="v-kpi-l">{b.toDeclare ? `À déclarer · ${b.toDeclare.label}` : 'Aucune déclaration en attente'} <Prov t="r" /></div>
                <div className="v-kpi-v v-num">{b.toDeclare ? formatEuro(b.toDeclare.revenue) : '—'}</div>
                <div className="v-kpi-f">{b.toDeclare ? <>avant le {formatDate(b.toDeclare.deadline)} · {b.toDeclare.declared ? <Pill tone="ok">Déclarée</Pill> : b.toDeclare.days >= 0 ? `dans ${b.toDeclare.days} j` : `en retard de ${-b.toDeclare.days} j`}</> : 'chiffre d’affaires encaissé'}</div>
              </div>
              <div className="v-kpi"><div className="v-kpi-l">Cotisations estimées <Prov t="e" /></div>
                <div className="v-kpi-v v-num">{c.toDeclare !== null ? formatEuro(c.toDeclare) : <span className="v-unknown">Non estimées</span>}</div>
                <div className="v-kpi-f">{c.rate !== null ? `taux ${pct(c.rate)} (CFP comprise), à vérifier` : 'type d’activité inconnu'}</div>
              </div>
              <div className="v-kpi"><div className="v-kpi-l">{b.current.label} en cours <Prov t="r" /></div><div className="v-kpi-v v-num">{formatEuro(b.current.revenue)}</div><div className="v-kpi-f">encaissé depuis le {formatDate(b.current.start)}</div></div>
              <div className="v-kpi"><div className="v-kpi-l">Encaissé en {year} <Prov t="r" /></div><div className="v-kpi-v v-num" data-testid="micro-annee">{formatEuro(b.year)}</div><div className="v-kpi-f">{c.year !== null ? `cotisations estimées : ${formatEuro(c.year)}` : 'cotisations non estimées'}</div></div>
            </div>
            {b.toDeclare && (
              <p className="v-row v-sm">
                <Button size="sm" onClick={() => run(() => setDeclared(ctx.db, b.toDeclare!.key, !b.toDeclare!.declared), b.toDeclare?.declared ? 'Déclaration marquée à faire' : 'Déclaration notée comme faite', { invalidate: ['finances'] })}>
                  {b.toDeclare.declared ? 'Annuler « déclarée »' : 'J’ai déclaré'}
                </Button>
                <span className="v-faint">La déclaration se fait sur le site de l’URSSAF ; Signal Desk ne transmet rien.</span>
              </p>
            )}
            <div className="v-grid-2 fin-mid">
              <section aria-labelledby="mi-seuils">
                <div className="v-sec-h"><h2 id="mi-seuils">Seuils {b.settings.rates_year}</h2><span className="v-meta">montants à vérifier chaque année</span></div>
                <div className="v-stack">
                  <div>
                    <div className="v-row v-sm"><span>Plafond de la micro-entreprise</span><span className="v-sp" /><span className="v-num">{formatEuro(b.year)} / {formatEuro(b.settings.micro_ceiling_cents)}</span></div>
                    <div className="v-bar" role="img" aria-label={`${Math.round(b.ceilingPct)} % du plafond`}><i style={{ width: `${Math.min(100, b.ceilingPct)}%` }} /></div>
                  </div>
                  {b.vatPct !== null ? (
                    <div>
                      <div className="v-row v-sm"><span>Franchise en base de TVA</span><span className="v-sp" /><span className="v-num">{formatEuro(b.year)} / {formatEuro(b.settings.vat_threshold_cents)}</span></div>
                      <div className="v-bar" role="img" aria-label={`${Math.round(b.vatPct)} % du seuil de franchise`}><i style={{ width: `${Math.min(100, b.vatPct)}%` }} /></div>
                    </div>
                  ) : <p className="v-sm v-faint">Vous n’êtes pas en franchise en base de TVA : pas de seuil de franchise suivi.</p>}
                </div>
              </section>
              <section aria-labelledby="mi-mois">
                <div className="v-sec-h"><h2 id="mi-mois">Encaissements par mois</h2></div>
                <table className="v-tbl compact" aria-label="Encaissements par mois">
                  <tbody>{b.months.map((m) => <tr key={m.key}><td>{m.label}</td><td className="v-num">{formatEuro(m.revenue)}</td></tr>)}</tbody>
                </table>
              </section>
            </div>
          </>
        )}
      </QueryView>
      <section aria-labelledby="mi-livre" className="fin-mid">
        <div className="v-sec-h"><h2 id="mi-livre">Livre des recettes {year}</h2><span className="v-meta">{ledger.data ? `${ledger.data.count} encaissement(s) · ${formatEuro(ledger.data.totalCents)}` : ''}</span>
          <span className="v-act"><Button size="sm" icon={<Download size={14} aria-hidden="true" />} disabled={!ledger.data?.count} onClick={() => run(async () => {
            const p = await platform.saveFile(`livre-des-recettes-${year}.csv`, new TextEncoder().encode(ledgerCsv(ledger.data!)), { label: 'CSV', extensions: ['csv'] });
            if (p) toast(`Livre exporté : ${p}`, 'success');
          })}>Exporter en CSV</Button></span>
        </div>
        <p className="v-cap v-faint">Généré à partir des paiements enregistrés, dans l’ordre chronologique. <LegacyLink to="/finances/micro-entreprise/ancienne" /> pour l’impression PDF du livre et les réglages détaillés.</p>
      </section>
      {settingsOpen && <ActivityDialog onClose={() => setSettingsOpen(false)} />}
    </>
  );
}

function ActivityDialog({ onClose }: { onClose: () => void }) {
  const { ctx, run, settings, reloadSettings } = useApp();
  const [a, setA] = useState<MicroActivity>(settings.micro.activity);
  const save = async () => {
    const p = a ? MICRO_PRESETS[a] : null;
    const patch = p ? { activity: a, contribution_rate: p.rate, cfp_rate: p.cfp, vl_rate: p.vl, micro_ceiling_cents: p.ceiling, vat_threshold_cents: p.vat, vat_threshold_major_cents: p.vatMajor } : { activity: a };
    const ok = await run(async () => { await patchSetting(ctx.db, 'micro', patch); await reloadSettings(); return true; }, 'Type d’activité enregistré', { invalidate: ['finances'] });
    if (ok) onClose();
  };
  return (
    <Dialog title="Type d’activité" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="mi-act">Activité principale</label>
          <select id="mi-act" className="v-select" value={a} onChange={(e) => setA(e.target.value as MicroActivity)}>
            <option value="">Non renseignée</option>
            {Object.entries(MICRO_PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
          <span className="v-help">Les taux et seuils proposés sont indicatifs : vérifiez-les chaque année sur le site de l’URSSAF.</span>
        </div>
      </div>
    </Dialog>
  );
}
