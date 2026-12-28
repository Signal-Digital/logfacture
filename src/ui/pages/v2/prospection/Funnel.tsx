/** Entonnoir et A/B partagés par la fiche campagne (S-22) et les Performances (S-25). */
import { AB_MIN_SAMPLE } from '@/domain/prospecting/conversion';
import type { Performance } from '@/domain/v2/prospection';
import { formatEuro } from '@/lib/format';

const pct = (p: number | null) => (p == null ? '—' : `${String(p).replace('.', ',')} %`);

export function FunnelKpis({ p, label }: { p: Performance; label: string }) {
  return (
    <>
      <ul className="v-kpis pro-funnel" aria-label={label} style={{ listStyle: 'none', padding: 0 }}>
        {p.funnel.map((f) => (
          <li key={f.key} className="v-kpi" data-testid={`funnel-${f.key}`}>
            <div className="v-kpi-l">{f.label}</div>
            <div className="v-kpi-v">{f.value ?? '—'}</div>
            <div className="v-kpi-f">
              {f.rate ? (f.rate.den > 0 ? `${pct(f.rate.pct)} · ${f.rate.num} / ${f.rate.den}` : `taux non calculable : aucune base (${f.rate.label.split(' / ')[1]})`) : 'point de départ'}
              {f.rate && <span className="v-sr"> ({f.rate.label})</span>}
              {f.note && <div>{f.note}</div>}
            </div>
          </li>
        ))}
        <li className="v-kpi" data-testid="funnel-ca">
          <div className="v-kpi-l">CA attribuable</div>
          <div className="v-kpi-v">{p.revenue.cents == null ? '—' : formatEuro(p.revenue.cents)}</div>
          <div className="v-kpi-f">{p.revenue.cents == null ? 'aucune opportunité issue de la prospection' : `${p.revenue.quotes} devis accepté(s) sur ${p.revenue.opportunities} opportunité(s)`}</div>
        </li>
      </ul>
      <p className="v-faint v-sm" style={{ marginTop: -16, marginBottom: 24 }}>
        Période : {p.period.label} · chaque taux indique son numérateur et son dénominateur. La remise en boîte de réception n’est jamais connue : seuls les emails acceptés par le serveur et les rebonds sont comptés.
      </p>
    </>
  );
}

export function AbTable({ p }: { p: Performance }) {
  const v = p.dashboard.ab.variants;
  return (
    <>
      <table className="v-tbl" aria-label="Variantes A/B">
        <thead><tr><th scope="col">Variante</th><th scope="col" className="v-num">Contactés</th><th scope="col" className="v-num">Réponses humaines</th><th scope="col" className="v-num">Taux de réponse</th><th scope="col" className="v-num">Réponses positives</th><th scope="col" className="v-num">RDV</th></tr></thead>
        <tbody>
          {v.map((x) => (
            <tr key={x.variant}>
              <td className="v-main-c">Variante {x.variant}</td>
              <td className="v-num">{x.contacted}</td>
              <td className="v-num">{x.humanReplies}</td>
              <td className="v-num">{x.replyRate.den ? `${pct(x.replyRate.pct)} (${x.replyRate.num} / ${x.replyRate.den})` : '—'}</td>
              <td className="v-num">{x.positive}</td>
              <td className="v-num">{x.meetings}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!p.dashboard.ab.conclusive && (
        <div className="v-banner info" role="note" style={{ marginTop: 12 }}>
          Échantillon insuffisant : aucune conclusion avant {AB_MIN_SAMPLE} premiers emails par variante. {p.dashboard.ab.note}
        </div>
      )}
    </>
  );
}
