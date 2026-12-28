/**
 * Finances › Synthèse (V2, S-100) : chiffres de la période calculés à partir
 * des documents et paiements (réel), des dépenses saisies, et dépenses avec
 * justificatif facultatif. Aucun chiffre inconnu n'est compté comme zéro.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Paperclip, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, IconButton, PageHeader, QueryView } from '../../../ds/components';
import { periodFor, type PeriodKind } from '@/domain/reports';
import { listProjects } from '@/domain/projects';
import {
  EXPENSE_CATEGORIES, RECURRENCES, attachExpenseReceipt, deleteExpense, financeSummary, listExpenses, monthlyExpense, saveExpense, type Expense, type Recurrence,
} from '@/domain/v2/finances';
import { centsToInput, parseEuros } from '@/lib/money';
import { formatDate, formatEuro, today } from '@/lib/format';
import { LegacyLink, Prov } from '../facturation/common';
import './finances.css';

const PERIODS: { key: PeriodKind; label: string }[] = [
  { key: 'mois', label: 'Ce mois' }, { key: 'trimestre', label: 'Ce trimestre' }, { key: 'annee', label: 'Cette année' }, { key: 'mois_precedent', label: 'Mois précédent' },
];

export function FinancesSynthesePage() {
  const { ctx, run, confirm, platform } = useApp();
  const [kind, setKind] = useState<PeriodKind>('mois');
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const period = periodFor(kind);
  const sum = useQ('finances', ['synthese', period.from, period.to], (c) => financeSummary(c.db, period));
  const expenses = useQ('finances', ['depenses', period.from, period.to], (c) => listExpenses(c.db, { from: period.from, to: period.to }));
  const s = sum.data;
  const attach = (e: Expense) => run(async () => {
    const f = await platform.pickFile({ title: 'Justificatif', label: 'Justificatif', extensions: ['pdf', 'png', 'jpg', 'jpeg'] });
    if (!f) return;
    await attachExpenseReceipt(ctx, e.id, { name: f.name, bytes: f.bytes });
  }, 'Justificatif enregistré dans les documents', { invalidate: ['finances', 'projets'] });
  return (
    <>
      <PageHeader
        title="Finances"
        sub={`Synthèse · ${period.label} · chiffres issus des factures, paiements et dépenses enregistrés`}
        actions={<Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setEditing('new')}>Ajouter une dépense</Button>}
      />
      <div className="v-filters">
        <div className="v-row v-wrap" role="group" aria-label="Période">
          {PERIODS.map((p) => <button key={p.key} type="button" className={`v-fchip ${kind === p.key ? 'on' : ''}`} aria-pressed={kind === p.key} onClick={() => setKind(p.key)}>{p.label}</button>)}
        </div>
        <span className="v-sp" />
        <span className="v-prov-l v-cap"><Prov t="r" /> documents et paiements <Prov t="s" /> saisi par vous <Prov t="e" /> calcul indicatif</span>
      </div>
      <QueryView q={sum}>
        {() => s && (
          <>
            <div className="v-kpis v-kpis-t" aria-label="Chiffres de la période">
              <div className="v-kpi"><div className="v-kpi-l">CA encaissé <Prov t="r" /></div><div className="v-kpi-v v-num" data-testid="kpi-encaisse">{formatEuro(s.collected_cents)}</div><div className="v-kpi-f">paiements reçus sur la période</div></div>
              <div className="v-kpi"><div className="v-kpi-l">CA facturé <Prov t="r" /></div><div className="v-kpi-v v-num">{formatEuro(s.invoiced_ht_cents)}</div><div className="v-kpi-f">HT, factures émises, avoirs déduits</div></div>
              <div className="v-kpi"><div className="v-kpi-l">À encaisser <Prov t="r" /></div><div className="v-kpi-v v-num">{formatEuro(s.receivable_cents)}</div><div className="v-kpi-f">{s.receivable_count} facture(s){s.overdue_count ? <> · <Link className="fac-link" to="/facturation/factures?statut=en_retard">{formatEuro(s.overdue_cents)} en retard</Link></> : ''}</div></div>
              <div className="v-kpi"><div className="v-kpi-l">Dépenses <Prov t="s" /></div><div className="v-kpi-v v-num">{formatEuro(s.expenses_cents)}</div><div className="v-kpi-f">{s.expenses_count} saisie(s){s.uncategorized ? ` · ${s.uncategorized} sans catégorie` : ''}</div></div>
            </div>
            <div className="v-grid-2 fin-mid">
              <section aria-labelledby="fin-res">
                <div className="v-sec-h"><h2 id="fin-res">Résultat indicatif</h2><Prov t="e" /></div>
                <div className="v-calc">
                  <div className="v-row"><span>CA encaissé</span><span className="v-sp" /><span className="v-num">{formatEuro(s.collected_cents)}</span></div>
                  <div className="v-row"><span>Dépenses saisies</span><span className="v-sp" /><span className="v-num">−{formatEuro(s.expenses_cents)}</span></div>
                  <div className="v-row v-strong"><span>Écart</span><span className="v-sp" /><span className="v-num">{formatEuro(s.indicative_result_cents)}</span></div>
                </div>
                <p className="v-cap v-faint">Avant cotisations sociales et impôt, non calculés ici. Ce n’est pas un résultat comptable : Signal Desk ne remplace pas un expert-comptable.</p>
              </section>
              <section aria-labelledby="fin-rec">
                <div className="v-sec-h"><h2 id="fin-rec">Récurrent</h2></div>
                <dl className="v-kv">
                  <dt>Abonnements actifs</dt><dd className="v-num">{formatEuro(s.mrr_cents)} / mois HT <Prov t="r" /></dd>
                  <dt>Contrats</dt><dd>{s.contracts_active} actif(s)</dd>
                  <dt>Dépenses récurrentes</dt><dd className="v-num">{formatEuro(s.recurring_monthly_cents)} / mois <Prov t="s" /></dd>
                  <dt>Devis signés</dt><dd className="v-num">{formatEuro(s.signed_cents)} HT · {s.signed_count} sur la période</dd>
                </dl>
              </section>
            </div>
          </>
        )}
      </QueryView>
      <section aria-labelledby="fin-dep">
        <div className="v-sec-h"><h2 id="fin-dep">Dépenses de la période</h2><span className="v-meta">{expenses.data?.length ?? 0}</span></div>
        <QueryView q={expenses} empty={(rows) => (rows.length ? null : (
          <EmptyState title="Aucune dépense sur la période" icon={<Wallet className="v-i" aria-hidden="true" />} action={<Button onClick={() => setEditing('new')}>Ajouter une dépense</Button>}>
            Saisissez vos dépenses professionnelles (logiciels, assurance, matériel…) pour suivre votre résultat et projeter votre trésorerie.
          </EmptyState>
        ))}>
          {(rows) => (
            <table className="v-tbl compact" aria-label="Dépenses">
              <thead><tr><th scope="col">Date</th><th scope="col">Libellé</th><th scope="col">Catégorie</th><th scope="col">Récurrence</th><th scope="col">Justificatif</th><th scope="col" className="num">Montant</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td>{formatDate(e.date)}</td>
                    <td className="main-c">{e.label}{e.project_name && <span className="v-sub">Projet : {e.project_name}</span>}</td>
                    <td>{e.category ?? <span className="v-faint">Sans catégorie</span>}</td>
                    <td>{e.recurring ? `${RECURRENCES.find((r) => r.key === e.recurring)?.label} (${formatEuro(monthlyExpense(e))} / mois)` : <span className="v-faint">Ponctuelle</span>}</td>
                    <td>{e.receipt_path
                      ? <button type="button" className="fin-linkbtn" onClick={() => run(() => platform.openManagedFile(e.receipt_path!))}>Ouvrir</button>
                      : <button type="button" className="fin-linkbtn" onClick={() => attach(e)}><Paperclip size={12} aria-hidden="true" /> Joindre</button>}</td>
                    <td className="v-num">{formatEuro(e.amount_cents)}</td>
                    <td className="v-right fin-acts">
                      <IconButton label={`Modifier la dépense ${e.label}`} onClick={() => setEditing(e)}><Pencil size={14} aria-hidden="true" /></IconButton>
                      <IconButton label={`Supprimer la dépense ${e.label}`} onClick={async () => {
                        if (await confirm({ title: 'Supprimer la dépense', message: `Supprimer « ${e.label} » (${formatEuro(e.amount_cents)}) ? Le justificatif éventuel reste dans les documents.`, danger: true, confirmLabel: 'Supprimer' }))
                          await run(() => deleteExpense(ctx.db, e.id), 'Dépense supprimée', { invalidate: ['finances'] });
                      }}><Trash2 size={14} aria-hidden="true" /></IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </QueryView>
      </section>
      <p className="v-cap v-faint fin-legacy">
        Anciens écrans conservés : <LegacyLink to="/finances/paiements" /> encaissements · <Link className="fac-link" to="/finances/rapports">rapports détaillés</Link> (ancienne interface)
      </p>
      {editing && <ExpenseDialog expense={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ExpenseDialog({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const { ctx, run, platform } = useApp();
  const projects = useQ('finances', ['projets-actifs'], (c) => listProjects(c.db, { activeOnly: true }));
  const [date, setDate] = useState(expense?.date ?? today());
  const [label, setLabel] = useState(expense?.label ?? '');
  const [amount, setAmount] = useState(expense ? centsToInput(expense.amount_cents) : '');
  const [category, setCategory] = useState(expense?.category ?? '');
  const [recurring, setRecurring] = useState<Recurrence | ''>(expense?.recurring ?? '');
  const [project, setProject] = useState<number | ''>(expense?.project_id ?? '');
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  let cents = 0;
  let err: string | null = null;
  try { cents = parseEuros(amount); } catch (e) { err = (e as Error).message; }
  const save = async () => {
    const ok = await run(async () => {
      const id = await saveExpense(ctx.db, { id: expense?.id, date, label, amount_cents: cents, category: category || null, recurring: recurring || null, project_id: project || null, notes: notes || null });
      if (file) await attachExpenseReceipt(ctx, id, file);
      return true;
    }, expense ? 'Dépense modifiée' : 'Dépense ajoutée', { invalidate: ['finances', 'projets'] });
    if (ok) onClose();
  };
  return (
    <Dialog title={expense ? 'Modifier la dépense' : 'Ajouter une dépense'} onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!!err || cents <= 0 || !label.trim()} onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="dep-label">Libellé</label><input id="dep-label" className="v-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Abonnement logiciel, assurance RC Pro…" data-autofocus /></div>
        <div className="v-row v-gap3">
          <div className="v-field fin-f"><label htmlFor="dep-amount">Montant payé (€)</label><input id="dep-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!err && amount !== ''} /></div>
          <div className="v-field fin-f"><label htmlFor="dep-date">Date</label><input id="dep-date" type="date" className="v-input" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        {err && amount !== '' && <p className="v-cap fac-err-t">{err}</p>}
        <div className="v-row v-gap3">
          <div className="v-field fin-f"><label htmlFor="dep-cat">Catégorie</label>
            <select id="dep-cat" className="v-select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Sans catégorie</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="v-field fin-f"><label htmlFor="dep-rec">Récurrence</label>
            <select id="dep-rec" className="v-select" value={recurring} onChange={(e) => setRecurring(e.target.value as Recurrence | '')}>
              <option value="">Ponctuelle</option>
              {RECURRENCES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
            {recurring && <span className="v-help">Reprise dans la projection de trésorerie à chaque échéance.</span>}
          </div>
        </div>
        <div className="v-field"><label htmlFor="dep-proj">Projet (facultatif)</label>
          <select id="dep-proj" className="v-select" value={project} onChange={(e) => setProject(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Aucun</option>
            {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.company_name}</option>)}
          </select>
        </div>
        <div className="v-field"><label htmlFor="dep-notes">Note</label><input id="dep-notes" className="v-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <div className="v-row">
          <Button size="sm" icon={<Paperclip size={14} aria-hidden="true" />} onClick={() => run(async () => {
            const f = await platform.pickFile({ title: 'Justificatif', label: 'Justificatif', extensions: ['pdf', 'png', 'jpg', 'jpeg'] });
            if (f) setFile({ name: f.name, bytes: f.bytes });
          })}>{expense?.receipt_path ? 'Remplacer le justificatif' : 'Joindre un justificatif'}</Button>
          <span className="v-sm v-muted">{file ? file.name : expense?.receipt_path ? 'Justificatif déjà joint' : 'Facultatif · conservé dans les documents avec son empreinte'}</span>
        </div>
      </div>
    </Dialog>
  );
}
