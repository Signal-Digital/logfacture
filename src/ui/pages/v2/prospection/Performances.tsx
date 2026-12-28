/**
 * S-25 — Prospection, Performances : entonnoir complet (global ou par campagne),
 * variantes A/B, registre des oppositions (consultation et ajout), export CSV.
 * Chaque taux indique son dénominateur et sa période ; « Délivrés » n'existe pas.
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp, useQ } from '../../../core/app';
import { Button, QueryView } from '../../../ds/components';
import { listCampaigns } from '@/domain/prospecting/campaigns';
import { OPTOUT_KINDS, addOptout, listOptouts, type OptoutKind } from '@/domain/prospecting/compliance';
import { performance, performanceCsv } from '@/domain/v2/prospection';
import { formatDate } from '@/lib/format';
import { LegacyLink, ProsHead } from './common';
import { AbTable, FunnelKpis } from './Funnel';

export function PerformancesPage() {
  const [params, setParams] = useSearchParams();
  const { platform, toast } = useApp();
  const cp = params.get('campagne');
  const campaignId = cp && /^\d+$/.test(cp) ? Number(cp) : null;
  const campaigns = useQ('prospection', ['campagnes-liste'], (c) => listCampaigns(c.db));
  const q = useQ('prospection', ['performances', campaignId], (c) => performance(c.db, campaignId));
  const exportCsv = async () => {
    if (!q.data) return;
    const name = `performances-prospection-${campaignId ? `campagne-${campaignId}` : 'global'}.csv`;
    const p = await platform.saveFile(name, new TextEncoder().encode('\ufeff' + performanceCsv(q.data)), { label: 'CSV', extensions: ['csv'] });
    if (p) toast(`Export enregistré : ${p}`, 'success');
  };
  return (
    <>
      <ProsHead actions={<Button variant="primary" disabled={!q.data} onClick={exportCsv}>Exporter (CSV)</Button>} />
      <div className="v-filters">
        <label className="v-sm" htmlFor="pf-camp">Périmètre</label>
        <select id="pf-camp" className="v-select" style={{ width: 'auto' }} value={campaignId ?? ''} onChange={(e) => setParams(e.target.value ? { campagne: e.target.value } : {}, { replace: true })}>
          <option value="">Toutes les pistes (campagnes et historique)</option>
          {(campaigns.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <QueryView q={q}>
        {(p) => (
          <>
            <div className="v-sec-h"><h2>Entonnoir</h2><span className="v-meta">{p.scope} · {p.period.label}</span></div>
            <FunnelKpis p={p} label="Entonnoir de prospection" />
            <section aria-labelledby="ab-h" style={{ marginBottom: 32 }}>
              <div className="v-sec-h"><h2 id="ab-h">Variantes A/B</h2></div>
              <AbTable p={p} />
            </section>
          </>
        )}
      </QueryView>
      <OptoutRegister />
      <LegacyLink />
    </>
  );
}

function OptoutRegister() {
  const { ctx, run, toast } = useApp();
  const q = useQ('prospection', ['oppositions'], (c) => listOptouts(c.db));
  const [kind, setKind] = useState<OptoutKind>('email');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const add = async () => {
    const r = await run(() => addOptout(ctx.db, kind, value, reason), undefined, { invalidate: ['prospection', 'messagerie'] });
    if (!r) return;
    setValue(''); setReason('');
    toast(`Opposition enregistrée : tout envoi est bloqué immédiatement${r.draftsCancelled ? ` · ${r.draftsCancelled} message(s) en attente annulé(s)` : ''}`, 'success', r.crmMatches.length ? [`Fiches Clients concernées (non modifiées) : ${r.crmMatches.map((m) => m.name).join(', ')}`] : undefined);
  };
  return (
    <section aria-labelledby="op-h">
      <div className="v-sec-h"><h2 id="op-h">Registre des oppositions</h2><span className="v-meta">{q.data ? `${q.data.length} entrée(s)` : ''}</span></div>
      <form className="v-row v-wrap" style={{ gap: 8, alignItems: 'flex-end', marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="v-field"><label htmlFor="op-k">Type</label>
          <select id="op-k" className="v-select" value={kind} onChange={(e) => setKind(e.target.value as OptoutKind)}>{OPTOUT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select>
        </div>
        <div className="v-field"><label htmlFor="op-v">Valeur</label><input id="op-v" className="v-input" required value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'email' ? 'nom@domaine.invalid' : kind === 'domaine' ? 'domaine.invalid' : '9 chiffres'} /></div>
        <div className="v-field"><label htmlFor="op-r">Motif (facultatif)</label><input id="op-r" className="v-input" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <Button type="submit" disabled={!value.trim()}>Ajouter l’opposition</Button>
      </form>
      <QueryView q={q}>
        {(rows) => (rows.length ? (
          <table className="v-tbl" aria-label="Oppositions enregistrées">
            <thead><tr><th scope="col">Type</th><th scope="col">Valeur</th><th scope="col">Motif</th><th scope="col">Enregistrée le</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}><td>{OPTOUT_KINDS.find((k) => k.key === r.kind)?.label ?? r.kind}</td><td className="v-main-c">{r.value}</td><td>{r.reason ?? <span className="v-faint">—</span>}</td><td>{formatDate(r.created_at)}</td></tr>
            ))}</tbody>
          </table>
        ) : <p className="v-muted v-sm">Aucune opposition enregistrée.</p>)}
      </QueryView>
    </section>
  );
}
