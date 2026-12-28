/**
 * Ma micro-entreprise : chiffre d'affaires encaissé, déclaration URSSAF à
 * faire, cotisations estimées, plafonds. Calcul local, valeurs indicatives.
 */
import { useState } from 'react';
import { BookOpen, CalendarClock, Download, FileText, Landmark, PiggyBank, Settings2, TrendingUp, Wallet } from 'lucide-react';
import { useApp, useData } from '../core/app';
import { Alert, Badge, Button, Card, Field, Kpi, Loading, Modal, PageHead, Progress } from '../components/ui';
import { MICRO_PRESETS, contributionRate, microBoard, setDeclared, type MicroActivity, type MicroSettings } from '@/domain/micro';
import { patchSetting } from '@/domain/settings';
import { formatDate, formatEuro } from '@/lib/format';
import { ledgerCsv, ledgerYears, receiptsLedger } from '@/domain/receiptsLedger';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function MicroPage() {
  const { platform, run } = useApp();
  const { data: b, loading } = useData((c) => microBoard(c.db), []);
  const [edit, setEdit] = useState(false);
  const { ctx } = useApp();
  if (loading && !b) return <Loading />;
  if (!b) return null;
  const s = b.settings;
  const max = Math.max(1, ...b.months.map((m) => m.revenue));
  const rate = contributionRate(s);
  return (
    <div className="col" style={{ gap: 16 }}>
      <PageHead
        title="Ma micro-entreprise"
        subtitle="Chiffre d'affaires encaissé, déclarations URSSAF, cotisations et plafonds"
        actions={<Button icon={Settings2} onClick={() => setEdit(true)}>Réglages</Button>}
      />
      {b.alerts.map((a, i) => <Alert key={i} tone={a.level}>{a.text}</Alert>)}

      {b.toDeclare && (
        <Card title={<span className="row"><CalendarClock size={17} /> Déclaration à faire : {b.toDeclare.label}</span>}>
          <div className="row wrap" style={{ gap: 24, alignItems: 'center' }}>
            <div><div className="small muted">Chiffre d'affaires à déclarer</div><div style={{ fontSize: 26, fontWeight: 700 }}>{formatEuro(b.toDeclare.revenue)}</div></div>
            <div><div className="small muted">Cotisations estimées ({rate.toFixed(1).replace('.', ',')} %)</div><div style={{ fontSize: 20, fontWeight: 600 }}>{formatEuro(b.toDeclare.contributions)}</div></div>
            <div><div className="small muted">Avant le</div><div style={{ fontSize: 20, fontWeight: 600 }}>{formatDate(b.toDeclare.deadline)}</div>
              {!b.toDeclare.declared && <div className="small">{b.toDeclare.days >= 0 ? `dans ${b.toDeclare.days} jour(s)` : `en retard de ${-b.toDeclare.days} jour(s)`}</div>}</div>
            <span className="grow" />
            <div className="col" style={{ gap: 6 }}>
              {b.toDeclare.declared ? <Badge tone="success">Déclarée</Badge> : <Badge tone={b.toDeclare.days < 0 ? 'danger' : 'warning'}>À déclarer</Badge>}
              <Button size="sm" onClick={() => platform.openUrl('https://www.autoentrepreneur.urssaf.fr')}>Déclarer sur l'URSSAF</Button>
              <Button size="sm" variant="ghost" onClick={() => run(async () => { await setDeclared(ctx.db, b.toDeclare!.key, !b.toDeclare!.declared); return true; })}>{b.toDeclare.declared ? 'Annuler « déclarée »' : "J'ai déclaré"}</Button>
            </div>
          </div>
        </Card>
      )}

      <div className="grid-4">
        <Kpi icon={Wallet} label="Encaissé ce mois-ci" value={formatEuro(b.month)} />
        <Kpi icon={TrendingUp} label={cap(b.current.label)} value={formatEuro(b.current.revenue)} hint={`Cotisations estimées : ${formatEuro(b.current.contributions)}`} />
        <Kpi icon={Landmark} label="Encaissé cette année" value={formatEuro(b.year)} hint={`Cotisations estimées : ${formatEuro(b.yearContributions)}`} />
        <Kpi icon={PiggyBank} label="Reste après cotisations" value={formatEuro(b.yearNet)} hint="Avant impôt sur le revenu et frais" tone="success" />
      </div>

      <Card title="Encaissements des 12 derniers mois">
        <div className="micro-chart" role="img" aria-label="Encaissements mensuels">
          {b.months.map((m) => (
            <div key={m.key} className="micro-col" title={`${m.label} : ${formatEuro(m.revenue)}`}>
              <div className="micro-val small">{m.revenue ? formatEuro(m.revenue).replace(/,00\s?€/, ' €') : ''}</div>
              <div className="micro-bar-wrap"><div className="micro-bar" style={{ height: `${(m.revenue / max) * 100}%` }} /></div>
              <div className="micro-lab small muted">{m.label}</div>
            </div>
          ))}
        </div>
        <details className="small" style={{ marginTop: 8 }}>
          <summary>Voir en tableau</summary>
          <table className="table"><tbody>{b.months.map((m) => <tr key={m.key}><td>{m.key}</td><td style={{ textAlign: 'right' }}>{formatEuro(m.revenue)}</td></tr>)}</tbody></table>
        </details>
      </Card>

      <Card title="Plafonds de l'année">
        <div className="col" style={{ gap: 14 }}>
          <div>
            <div className="row" style={{ justifyContent: 'space-between' }}><span>Plafond de la micro-entreprise</span><span className="small">{formatEuro(b.year)} / {formatEuro(s.micro_ceiling_cents)} ({Math.round(b.ceilingPct)} %)</span></div>
            <Progress value={b.ceilingPct} />
          </div>
          {b.vatPct != null ? (
            <div>
              <div className="row" style={{ justifyContent: 'space-between' }}><span>Franchise en base de TVA</span><span className="small">{formatEuro(b.year)} / {formatEuro(s.vat_threshold_cents)} ({Math.round(b.vatPct)} %)</span></div>
              <Progress value={b.vatPct} />
              <div className="small muted">Seuil majoré : {formatEuro(s.vat_threshold_major_cents)}.</div>
            </div>
          ) : <div className="small muted">Suivi de la franchise de TVA : choisissez « franchise en base » dans Paramètres → TVA si c'est votre régime.</div>}
        </div>
      </Card>

      <LedgerCard />

      <Alert tone="info">
        Calculs indicatifs à partir des paiements enregistrés dans Signal Desk (date d'encaissement, montants hors TVA). Taux {s.rates_year} : cotisations {String(s.contribution_rate).replace('.', ',')} %, formation {String(s.cfp_rate).replace('.', ',')} %{s.versement_liberatoire ? `, versement libératoire ${String(s.vl_rate).replace('.', ',')} %` : ''}{s.acre_until ? `, ACRE jusqu'au ${formatDate(s.acre_until)}` : ''}. Vérifiez-les chaque année sur autoentrepreneur.urssaf.fr : seule votre déclaration fait foi.
      </Alert>
      {edit && <MicroSettingsModal value={s} onClose={() => setEdit(false)} />}
    </div>
  );
}

function MicroSettingsModal({ value, onClose }: { value: MicroSettings; onClose: () => void }) {
  const { ctx, run, reloadSettings } = useApp();
  const [v, setV] = useState(value);
  const set = (p: Partial<MicroSettings>) => setV((x) => ({ ...x, ...p }));
  const pickActivity = (a: MicroActivity) => {
    if (!a) return set({ activity: a });
    const p = MICRO_PRESETS[a];
    set({ activity: a, contribution_rate: p.rate, cfp_rate: p.cfp, vl_rate: p.vl, micro_ceiling_cents: p.ceiling, vat_threshold_cents: p.vat, vat_threshold_major_cents: p.vatMajor });
  };
  const euros = (c: number) => Math.round(c / 100);
  const save = async () => {
    const ok = await run(async () => { await patchSetting(ctx.db, 'micro', v); await reloadSettings(); return true; }, 'Réglages enregistrés');
    if (ok) onClose();
  };
  return (
    <Modal title="Réglages micro-entreprise" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Type d'activité" help="Choisir une activité remplit les taux et seuils de référence (modifiables).">
          <select className="input" value={v.activity} onChange={(e) => pickActivity(e.target.value as MicroActivity)}>
            <option value="">— À choisir —</option>
            {Object.entries(MICRO_PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="Déclaration du chiffre d'affaires">
          <select className="input" value={v.periodicity} onChange={(e) => set({ periodicity: e.target.value as MicroSettings['periodicity'] })}>
            <option value="trimestrielle">Trimestrielle</option>
            <option value="mensuelle">Mensuelle</option>
          </select>
        </Field>
        <div className="grid-3">
          <Field label="Cotisations sociales (%)"><input className="input" type="number" step="0.1" value={v.contribution_rate} onChange={(e) => set({ contribution_rate: Number(e.target.value) })} /></Field>
          <Field label="Formation professionnelle (%)"><input className="input" type="number" step="0.1" value={v.cfp_rate} onChange={(e) => set({ cfp_rate: Number(e.target.value) })} /></Field>
          <Field label="Taux valables pour l'année"><input className="input" type="number" value={v.rates_year} onChange={(e) => set({ rates_year: Number(e.target.value) })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={v.versement_liberatoire} onChange={(e) => set({ versement_liberatoire: e.target.checked })} /> Versement libératoire de l'impôt sur le revenu</label>
        {v.versement_liberatoire && <Field label="Taux du versement libératoire (%)"><input className="input" type="number" step="0.1" value={v.vl_rate} onChange={(e) => set({ vl_rate: Number(e.target.value) })} /></Field>}
        <Field label="ACRE : fin de l'exonération partielle" help="Laissez vide si vous n'en bénéficiez pas. Le taux de cotisations est réduit de moitié jusqu'à cette date (vérifiez le taux exact de votre ACRE).">
          <input className="input" type="date" value={v.acre_until} onChange={(e) => set({ acre_until: e.target.value })} />
        </Field>
        <div className="grid-3">
          <Field label="Plafond micro (€)"><input className="input" type="number" value={euros(v.micro_ceiling_cents)} onChange={(e) => set({ micro_ceiling_cents: Number(e.target.value) * 100 })} /></Field>
          <Field label="Seuil franchise TVA (€)"><input className="input" type="number" value={euros(v.vat_threshold_cents)} onChange={(e) => set({ vat_threshold_cents: Number(e.target.value) * 100 })} /></Field>
          <Field label="Seuil majoré TVA (€)"><input className="input" type="number" value={euros(v.vat_threshold_major_cents)} onChange={(e) => set({ vat_threshold_major_cents: Number(e.target.value) * 100 })} /></Field>
        </div>
        <div className="small muted">Valeurs de référence 2026, à confirmer sur autoentrepreneur.urssaf.fr et impots.gouv.fr.</div>
      </div>
    </Modal>
  );
}

/** Livre des recettes (obligatoire en micro-entreprise), construit à partir des paiements enregistrés. */
function LedgerCard() {
  const { platform, run, toast } = useApp();
  const [year, setYear] = useState(new Date().getFullYear());
  const { data: years } = useData((c) => ledgerYears(c.db), []);
  const { data: l } = useData((c) => receiptsLedger(c.db, year), [year]);
  const save = (kind: 'pdf' | 'csv') => run(async () => {
    if (!l) return false;
    const base = `livre-des-recettes-${l.year}`;
    let p;
    if (kind === 'pdf') {
      const { renderReceiptsLedgerPdf } = await import('@/pdf/receiptsLedger');
      p = await platform.saveFile(`${base}.pdf`, await renderReceiptsLedgerPdf(l), { label: 'PDF', extensions: ['pdf'] });
    } else {
      p = await platform.saveFile(`${base}.csv`, new TextEncoder().encode(ledgerCsv(l)), { label: 'CSV', extensions: ['csv'] });
    }
    if (p) toast('Livre des recettes enregistré', 'success');
    return true;
  });
  return (
    <Card
      title={<span className="row"><BookOpen size={17} /> Livre des recettes</span>}
      actions={<div className="row" style={{ gap: 6 }}>
        <select className="input" aria-label="Année" value={year} onChange={(e) => setYear(Number(e.target.value))} style={{ width: 'auto' }}>
          {(years ?? [year]).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <Button size="sm" icon={FileText} onClick={() => save('pdf')}>PDF</Button>
        <Button size="sm" icon={Download} onClick={() => save('csv')}>CSV</Button>
      </div>}
    >
      {!l ? <Loading /> : (
        <div className="col" style={{ gap: 10 }}>
          <div className="small muted">Encaissements enregistrés dans la page Paiements, dans l'ordre chronologique : date, client, nature, montant, mode de règlement et facture correspondante. Total {l.year} : <b>{formatEuro(l.totalCents)}</b> ({l.count} encaissement{l.count > 1 ? 's' : ''}).</div>
          {!l.months.length ? <div className="small muted">Aucun encaissement enregistré en {l.year}.</div> : (
            <div style={{ maxHeight: 420, overflow: 'auto' }}>
              <table className="table">
                <thead><tr><th>N°</th><th>Date</th><th>Client</th><th>Nature</th><th>Pièce</th><th>Mode</th><th style={{ textAlign: 'right' }}>Montant</th></tr></thead>
                <tbody>
                  {l.months.map((m) => [
                    ...m.lines.map((x) => (
                      <tr key={x.n}><td>{x.n}</td><td>{formatDate(x.date)}</td><td>{x.client}</td><td>{x.nature}</td><td>{x.invoice}</td><td>{x.method}{x.reference ? ` (${x.reference})` : ''}</td><td style={{ textAlign: 'right' }}>{formatEuro(x.cents)}</td></tr>
                    )),
                    <tr key={m.month} style={{ fontWeight: 600, background: 'var(--surface-2, #f6f6f6)' }}><td colSpan={6}>Total {m.label}</td><td style={{ textAlign: 'right' }}>{formatEuro(m.totalCents)}</td></tr>,
                  ])}
                  <tr style={{ fontWeight: 700 }}><td colSpan={6}>Total {l.year}</td><td style={{ textAlign: 'right' }}>{formatEuro(l.totalCents)}</td></tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
