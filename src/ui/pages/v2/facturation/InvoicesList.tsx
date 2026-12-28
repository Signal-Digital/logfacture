/** Facturation › Factures et avoirs (V2, S-92) : liste, statuts, échéances, retards et relances à préparer. */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BellRing, Plus, Receipt, Search } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, PageHeader, QueryView } from '../../../ds/components';
import { INVOICE_KINDS, INVOICE_STATUSES, listInvoices, type DisplayStatus, type InvoiceKind } from '@/domain/invoices';
import { invoiceTotals } from '@/domain/v2/facturation';
import { REMINDER_LABEL, reminderCandidates } from '@/domain/v2/reminders';
import { formatDate, formatEuro } from '@/lib/format';
import { InvoiceStatusPill, LegacyLink, Prov, invoiceKindLabel } from './common';

type StatusFilter = DisplayStatus | 'impayees' | '';
const UNPAID: DisplayStatus[] = ['emise', 'partiellement_payee', 'en_retard'];

export function InvoicesListPage() {
  const nav = useNavigate();
  const { settings } = useApp();
  const [params] = useSearchParams();
  const initial = params.get('statut') ?? '';
  const [status, setStatus] = useState<StatusFilter>(initial === 'impayees' || INVOICE_STATUSES.some((s) => s.key === initial) ? (initial as StatusFilter) : '');
  const [kind, setKind] = useState<InvoiceKind | ''>('');
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const all = useQ('facturation', ['factures', 'toutes', archived], (c) => listInvoices(c.db, { archived }));
  const reminders = useQ('facturation', ['relances'], (c) => reminderCandidates(c.db));
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (all.data ?? []).filter((i) => (!kind || i.kind === kind)
      && (!status || (status === 'impayees' ? UNPAID.includes(i.display_status) : i.display_status === status))
      && (!s || [i.number ?? '', i.title, i.company_name].some((x) => x.toLowerCase().includes(s))));
  }, [all.data, status, kind, search]);
  const t = invoiceTotals(all.data ?? []);
  const shown = invoiceTotals(rows);
  const franchise = settings.vat.regime === 'franchise';
  return (
    <>
      <PageHeader
        title="Factures et avoirs"
        sub="Numéro définitif attribué à l’émission · une facture émise n’est jamais modifiée : la correction passe par un avoir"
        actions={<Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => nav('/facturation/factures/nouvelle')}>Nouvelle facture</Button>}
      />
      <div className="v-kpis v-kpis-t" aria-label="Synthèse des factures">
        <div className="v-kpi"><div className="v-kpi-l">À encaisser <Prov t="r" /></div><div className="v-kpi-v v-num">{formatEuro(t.due_cents)}</div><div className="v-kpi-f">factures émises non soldées</div></div>
        <div className="v-kpi"><div className="v-kpi-l">En retard <Prov t="r" /></div><div className={`v-kpi-v v-num ${t.overdue_count ? 'fac-err-t' : ''}`}>{formatEuro(t.overdue_cents)}</div><div className="v-kpi-f">{t.overdue_count} facture(s) échue(s)</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Émis <Prov t="r" /></div><div className="v-kpi-v v-num">{formatEuro(t.issued_ttc_cents)}</div><div className="v-kpi-f">{franchise ? 'montants nets' : 'TTC'}, avoirs déduits</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Brouillons</div><div className="v-kpi-v v-num">{t.drafts}</div><div className="v-kpi-f">sans numéro ni valeur légale</div></div>
      </div>
      {reminders.data && reminders.data.length > 0 && (
        <section className="fac-todo" aria-labelledby="fac-rel">
          <div className="v-sec-h"><h2 id="fac-rel">À relancer</h2><span className="v-meta">{reminders.data.length} · relance préparée, jamais envoyée sans votre clic</span></div>
          <div className="v-acts v-reco">
            {reminders.data.map((r) => (
              <div key={r.invoice_id} className="v-act-r">
                <span className="v-act-ic"><BellRing size={16} aria-hidden="true" /></span>
                <span><span className="v-act-t">{r.number} · {r.company_name}</span><span className="v-act-d">{formatEuro(r.due_cents)} restant dû · échue le {formatDate(r.due_date)} ({r.days_late} j) · {REMINDER_LABEL[r.level].toLowerCase()} préparée{r.reminders_done ? ` · ${r.reminders_done} relance(s) déjà faite(s)` : ''}</span></span>
                <Link className="v-btn v-btn-secondary v-btn-sm" to={`/facturation/factures/${r.invoice_id}`} aria-label={`Relire la relance de ${r.number}`}>Relire</Link>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="v-filters">
        <div className="fac-search">
          <Search size={14} aria-hidden="true" />
          <input className="v-input" type="search" aria-label="Rechercher une facture" placeholder="Numéro, objet, client" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="v-row v-wrap" role="group" aria-label="Filtrer par statut">
          <button type="button" className={`v-fchip ${status === '' ? 'on' : ''}`} aria-pressed={status === ''} onClick={() => setStatus('')}>Toutes</button>
          <button type="button" className={`v-fchip ${status === 'impayees' ? 'on' : ''}`} aria-pressed={status === 'impayees'} onClick={() => setStatus('impayees')}>Impayées</button>
          {INVOICE_STATUSES.map((s) => <button key={s.key} type="button" className={`v-fchip ${status === s.key ? 'on' : ''}`} aria-pressed={status === s.key} onClick={() => setStatus(s.key)}>{s.label}</button>)}
        </div>
        <select className="v-select" aria-label="Type de document" value={kind} onChange={(e) => setKind(e.target.value as InvoiceKind | '')}>
          <option value="">Tous les types</option>
          {INVOICE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
        <label className="v-row v-sm fac-check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archivées</label>
        <span className="v-sp" />
        <LegacyLink to="/facturation/factures/ancienne" />
      </div>
      <QueryView q={all} empty={() => (rows.length ? null : (
        <EmptyState title={all.data?.length ? 'Aucune facture ne correspond à ces filtres' : 'Aucune facture'} icon={<Receipt className="v-i" aria-hidden="true" />}>
          Facturez un devis accepté depuis sa fiche (« Facturer ») ou créez une facture ponctuelle.
        </EmptyState>
      ))}>
        {() => (
          <table className="v-tbl" aria-label="Factures et avoirs">
            <thead><tr><th scope="col">Numéro</th><th scope="col">Client</th><th scope="col">Type</th><th scope="col">Émise le</th><th scope="col">Échéance</th><th scope="col">Statut</th><th scope="col" className="num">Montant</th><th scope="col" className="num">Reste dû</th></tr></thead>
            <tbody>
              {rows.map((i) => {
                const late = i.display_status === 'en_retard';
                const days = late && i.due_date ? Math.round((Date.now() - Date.parse(i.due_date)) / 86400000) : 0;
                return (
                  <tr key={i.id} className={late ? 'sel' : ''}>
                    <td className="main-c"><Link className="fac-link" to={`/facturation/factures/${i.id}`}>{i.number ?? 'Brouillon'}</Link>{i.title && <span className="v-sub fac-ell">{i.title}</span>}</td>
                    <td>{i.company_name}</td>
                    <td>{invoiceKindLabel(i.kind)}</td>
                    <td>{formatDate(i.issue_date)}</td>
                    <td className={late ? 'fac-err-t' : ''}>{formatDate(i.due_date)}</td>
                    <td><InvoiceStatusPill status={i.display_status} daysLate={days} /></td>
                    <td className="v-num">{i.kind === 'avoir' ? '−' : ''}{formatEuro(i.total_ttc_cents)}</td>
                    <td className="v-num">{i.due_cents > 0 ? formatEuro(i.due_cents) : <span className="v-faint">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="tot"><td colSpan={6} className="v-sm">Documents émis affichés (avoirs déduits)</td><td className="v-num v-strong">{formatEuro(shown.issued_ttc_cents)}</td><td className="v-num v-strong">{formatEuro(shown.due_cents)}</td></tr>
            </tfoot>
          </table>
        )}
      </QueryView>
      <p className="v-cap v-faint">Brouillons sans valeur légale · numéro définitif à l’émission{franchise ? ` · ${settings.vat.franchise_mention || 'TVA non applicable, art. 293 B du CGI'}` : ''}.</p>
    </>
  );
}
