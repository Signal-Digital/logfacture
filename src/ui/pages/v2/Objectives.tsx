/** Objectifs (V2) : cibles par période et avancement calculé sur les données réelles du CRM. */
import { useState } from 'react';
import { Target, Trash2 } from 'lucide-react';
import { useApp, useQ } from '../../core/app';
import { Button, Dialog, EmptyState, IconButton, PageHeader, QueryView } from '../../ds/components';
import { METRICS, deleteObjective, listObjectives, periodLabel, saveObjective, type Metric, type PeriodKind } from '@/domain/v2/objectives';
import { formatEuro, today } from '@/lib/format';

export function ObjectivesPage() {
  const q = useQ('objectifs', ['liste'], (c) => listObjectives(c.db));
  const { ctx, run, confirm } = useApp();
  const [form, setForm] = useState(false);
  return (
    <>
      <PageHeader
        title="Objectifs"
        sub="Vos cibles commerciales et leur avancement, calculé à partir des devis, paiements, rendez-vous et opportunités."
        actions={<Button variant="primary" onClick={() => setForm(true)}>Définir un objectif</Button>}
      />
      <QueryView q={q} empty={(d) => (d.length ? null : (
        <EmptyState title="Aucun objectif défini" icon={<Target className="v-i" aria-hidden="true" />}>
          Fixez par exemple un CA signé mensuel ou un nombre de rendez-vous : l’avancement se calcule automatiquement.
        </EmptyState>
      ))}>
        {(rows) => (
          <table className="v-tbl" aria-label="Objectifs">
            <thead><tr><th scope="col">Période</th><th scope="col">Indicateur</th><th scope="col" className="v-num">Réalisé</th><th scope="col" className="v-num">Cible</th><th scope="col">Avancement</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((o) => {
                const m = METRICS[o.metric];
                const fmt = (n: number) => (m.money ? formatEuro(n) : String(n));
                const pct = Math.min(100, Math.round((o.actual / o.target) * 100));
                return (
                  <tr key={o.id}>
                    <td className="v-main-c">{periodLabel(o.period_kind, o.period_start)}</td>
                    <td title={m.help}>{m.label}</td>
                    <td className="v-num">{fmt(o.actual)}</td>
                    <td className="v-num">{fmt(o.target)}</td>
                    <td style={{ minWidth: 160 }}>
                      <div className="v-row">
                        <div className="v-bar" style={{ flex: 1 }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${m.label} : ${pct} %`}><i style={{ width: `${pct}%` }} /></div>
                        <span className="v-sm">{pct} %</span>
                      </div>
                    </td>
                    <td>
                      <IconButton label={`Supprimer l’objectif ${m.label} ${periodLabel(o.period_kind, o.period_start)}`} onClick={async () => {
                        if (await confirm({ title: 'Supprimer cet objectif ?', message: 'Seule la cible est supprimée ; aucune donnée commerciale n’est touchée.', confirmLabel: 'Supprimer', danger: true }))
                          await run(() => deleteObjective(ctx.db, o.id), 'Objectif supprimé', { invalidate: ['objectifs'] });
                      }}><Trash2 size={16} aria-hidden="true" /></IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </QueryView>
      {form && <ObjectiveForm onClose={() => setForm(false)} />}
    </>
  );
}

function ObjectiveForm({ onClose }: { onClose: () => void }) {
  const { ctx, run } = useApp();
  const [kind, setKind] = useState<PeriodKind>('mois');
  const [start, setStart] = useState(today().slice(0, 7));
  const [metric, setMetric] = useState<Metric>('ca_signe');
  const [target, setTarget] = useState('');
  const money = METRICS[metric].money;
  const value = money ? Math.round(Number(target.replace(',', '.').replace(/\s/g, '')) * 100) : Number(target);
  const valid = target.trim() !== '' && Number.isFinite(value) && value > 0;
  const save = async () => {
    const ok = await run(async () => { await saveObjective(ctx.db, { period_kind: kind, period_start: `${start}-01`, metric, target: Math.round(value) }); return true; }, 'Objectif enregistré', { invalidate: ['objectifs', 'accueil'] });
    if (ok) onClose();
  };
  return (
    <Dialog title="Définir un objectif" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="obj-metric">Indicateur</label>
          <select id="obj-metric" className="v-select" value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            {(Object.keys(METRICS) as Metric[]).map((m) => <option key={m} value={m}>{METRICS[m].label}</option>)}
          </select>
          <span className="v-help">{METRICS[metric].help}</span>
        </div>
        <div className="v-row v-gap3">
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="obj-kind">Période</label>
            <select id="obj-kind" className="v-select" value={kind} onChange={(e) => setKind(e.target.value as PeriodKind)}>
              <option value="mois">Mois</option><option value="trimestre">Trimestre</option><option value="annee">Année</option>
            </select>
          </div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="obj-start">Commençant le mois de</label>
            <input id="obj-start" type="month" className="v-input" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
        </div>
        <div className="v-field"><label htmlFor="obj-target">Cible{money ? ' (€)' : ''}</label>
          <input id="obj-target" className="v-input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={money ? 'ex. 4 000' : 'ex. 8'} />
        </div>
      </div>
    </Dialog>
  );
}
