/** Facturation › Devis (V2, S-90) : liste, filtres de statut, totaux. Moteur de devis inchangé. */
import { useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { FilePlus2, FileSignature, Search } from 'lucide-react';
import { useQ } from '../../../core/app';
import { Button, EmptyState, PageHeader, QueryView } from '../../../ds/components';
import { QUOTE_STATUSES, listQuotes, type QuoteStatus } from '@/domain/quotes';
import { quoteTotals } from '@/domain/v2/facturation';
import { formatDate, formatEuro, today } from '@/lib/format';
import { LegacyLink, Prov, QuoteStatusPill } from './common';

export function QuotesListPage() {
  const nav = useNavigate();
  const { search: qs } = useLocation();
  const [params] = useSearchParams();
  const initial = params.get('statut');
  const [status, setStatus] = useState<QuoteStatus | ''>(QUOTE_STATUSES.some((s) => s.key === initial) ? (initial as QuoteStatus) : '');
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const opp = Number(params.get('opportunite')) || null;
  const all = useQ('facturation', ['devis', 'tous', archived], (c) => listQuotes(c.db, { archived }));
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (all.data ?? []).filter((q) => (!status || q.status === status) && (!opp || q.opportunity_id === opp)
      && (!s || [q.number, q.title, q.company_name, q.external_ref ?? ''].some((x) => x.toLowerCase().includes(s))));
  }, [all.data, status, search, opp]);
  if (params.get('externe')) return <Navigate to={`/facturation/devis/ancienne${qs}`} replace />;
  const t = quoteTotals(all.data ?? []);
  const count = (k: QuoteStatus) => (all.data ?? []).filter((q) => q.status === k).length;
  return (
    <>
      <PageHeader
        title="Devis"
        sub="Brouillons, envois, signatures et acceptations · un devis envoyé est figé : toute modification crée une nouvelle version"
        actions={<>
          <Button onClick={() => nav('/facturation/devis/ancienne?externe=1')}>Devis externe</Button>
          <Button variant="primary" icon={<FilePlus2 size={16} aria-hidden="true" />} onClick={() => nav('/facturation/devis/nouveau')}>Nouveau devis</Button>
        </>}
      />
      <div className="v-kpis v-kpis-t" aria-label="Synthèse des devis">
        <div className="v-kpi"><div className="v-kpi-l">Devis en cours <Prov t="r" /></div><div className="v-kpi-v v-num">{formatEuro(t.open_ht_cents)}</div><div className="v-kpi-f">{t.open_count} envoyé(s) ou en attente de signature · HT</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Acceptés <Prov t="r" /></div><div className="v-kpi-v v-num">{formatEuro(t.accepted_ht_cents)}</div><div className="v-kpi-f">{t.accepted_count} devis · HT</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Brouillons</div><div className="v-kpi-v v-num">{t.drafts}</div><div className="v-kpi-f">sans valeur contractuelle</div></div>
        <div className="v-kpi"><div className="v-kpi-l">Validité dépassée</div><div className={`v-kpi-v v-num ${t.expiring ? 'fac-warn-t' : ''}`}>{t.expiring}</div><div className="v-kpi-f">en cours, date de validité passée</div></div>
      </div>
      <div className="v-filters">
        <div className="fac-search">
          <Search size={14} aria-hidden="true" />
          <input className="v-input" type="search" aria-label="Rechercher un devis" placeholder="Numéro, objet, client" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="v-row v-wrap" role="group" aria-label="Filtrer par statut">
          <button type="button" className={`v-fchip ${status === '' ? 'on' : ''}`} aria-pressed={status === ''} onClick={() => setStatus('')}>Tous</button>
          {QUOTE_STATUSES.map((s) => (
            <button key={s.key} type="button" className={`v-fchip ${status === s.key ? 'on' : ''}`} aria-pressed={status === s.key} onClick={() => setStatus(s.key)}>
              {s.label}{count(s.key) ? <span className="v-faint"> {count(s.key)}</span> : null}
            </button>
          ))}
        </div>
        <label className="v-row v-sm fac-check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archivés</label>
        <span className="v-sp" />
        <LegacyLink to="/facturation/devis/ancienne" />
      </div>
      {opp && <p className="v-cap v-faint">Devis de l’opportunité sélectionnée · <Link to="/facturation/devis">voir tous les devis</Link></p>}
      <QueryView q={all} empty={() => (rows.length ? null : (
        <EmptyState title={all.data?.length ? 'Aucun devis ne correspond à ces filtres' : 'Aucun devis'} icon={<FileSignature className="v-i" aria-hidden="true" />}>
          Créez un devis depuis une fiche client ou avec « Nouveau devis » : les coordonnées sont reprises automatiquement.
        </EmptyState>
      ))}>
        {() => (
          <table className="v-tbl" aria-label="Devis">
            <thead><tr><th scope="col">Numéro</th><th scope="col">Client</th><th scope="col">Objet</th><th scope="col">Date</th><th scope="col">Validité</th><th scope="col">Statut</th><th scope="col" className="num">Total HT</th><th scope="col" className="num">Total TTC</th></tr></thead>
            <tbody>
              {rows.map((q) => {
                const late = !!q.validity_date && q.validity_date < today() && (q.status === 'envoye' || q.status === 'attente_signature');
                return (
                  <tr key={q.id}>
                    <td className="main-c"><Link className="fac-link" to={`/facturation/devis/${q.id}`}>{q.number}{q.version > 1 ? ` v${q.version}` : ''}</Link>{q.origin === 'externe' && <span className="v-sub">Externe · réf. {q.external_ref}</span>}</td>
                    <td>{q.company_name}</td>
                    <td className="fac-ell" title={q.title}>{q.title || <span className="v-faint">Sans objet</span>}</td>
                    <td>{formatDate(q.issue_date)}</td>
                    <td className={late ? 'fac-err-t' : ''}>{formatDate(q.validity_date)}{late && <span className="v-sr"> (dépassée)</span>}</td>
                    <td><QuoteStatusPill status={q.status} />{q.invoiced_cents > 0 && <span className="v-cap v-faint"> · facturé</span>}</td>
                    <td className="v-num">{formatEuro(q.total_ht_cents)}</td>
                    <td className="v-num">{formatEuro(q.total_ttc_cents)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </QueryView>
    </>
  );
}
