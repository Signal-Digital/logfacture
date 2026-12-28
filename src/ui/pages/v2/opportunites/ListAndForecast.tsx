/**
 * Opportunités › Liste (S-41, tableau triable et filtres) et › Prévisions
 * (S-42, par mois de signature prévue : pondéré, brut connu, sans montant,
 * sans date — AC-OPP-05). Montants inconnus jamais comptés comme zéro.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChartNoAxesCombined } from 'lucide-react';
import { useQ } from '../../../core/app';
import { EmptyState, Pill, QueryView } from '../../../ds/components';
import { formatDate, formatEuro } from '@/lib/format';
import { forecastByMonth, idleDays, isStale, listDeals, weightedOf, type Deal, type ForecastRow } from '@/domain/v2/opportunities';
import { DealAmount, UnknownCount, WeightedAmount, monthLabel } from './shared';
import { OpportunitiesHeader } from './Pipeline';

type SortKey = 'title' | 'company_name' | 'stage' | 'amount' | 'weighted' | 'expected_close_date' | 'last_activity_at';
type StatusFilter = 'open' | 'won' | 'lost' | 'all';

const COLS: { key: SortKey; label: string; num?: boolean }[] = [
  { key: 'title', label: 'Opportunité' },
  { key: 'company_name', label: 'Entreprise' },
  { key: 'stage', label: 'Étape' },
  { key: 'amount', label: 'Montant HT', num: true },
  { key: 'weighted', label: 'Pondéré', num: true },
  { key: 'expected_close_date', label: 'Signature prévue' },
  { key: 'last_activity_at', label: 'Dernière activité' },
];

function sortValue(d: Deal, k: SortKey): string | number | null {
  switch (k) {
    case 'stage': return d.stage_kind === 'open' ? d.stage_probability : d.stage_kind === 'won' ? 1000 : -1;
    case 'amount': return d.known ? d.amount_cents : null;
    case 'weighted': return weightedOf(d);
    default: return (d as any)[k] ?? null;
  }
}

export function OpportunitiesList() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('open');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'expected_close_date', dir: 1 });
  const q = useQ('opportunites', ['liste', search], (c) => listDeals(c.db, { search, includeClosed: true }));
  const rows = useMemo(() => {
    const list = (q.data ?? []).filter((d) => status === 'all' || d.status === status);
    // Valeurs inconnues toujours en fin de liste, quel que soit le sens.
    return [...list].sort((a, b) => {
      const va = sortValue(a, sort.key), vb = sortValue(b, sort.key);
      if (va == null && vb == null) return a.id - b.id;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'fr')) * sort.dir;
    });
  }, [q.data, status, sort]);
  return (
    <>
      <OpportunitiesHeader />
      <div className="v-filters">
        <label className="v-sr" htmlFor="opp-list-filter">Filtrer les opportunités</label>
        <input id="opp-list-filter" className="v-input v-fsearch" type="search" placeholder="Filtrer (intitulé, entreprise)" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="v-sr" htmlFor="opp-list-status">Statut</label>
        <select id="opp-list-status" className="v-select" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
          <option value="open">En cours</option><option value="won">Gagnées</option><option value="lost">Perdues</option><option value="all">Toutes</option>
        </select>
        <span className="v-sp" />
        <span className="v-faint v-sm">{rows.length} opportunité{rows.length > 1 ? 's' : ''}</span>
      </div>
      <QueryView q={q} empty={() => (rows.length ? null : <EmptyState title="Aucune opportunité">Aucune opportunité ne correspond à ces filtres.</EmptyState>)}>
        {() => (
          <table className="v-tbl" aria-label="Opportunités">
            <thead><tr>{COLS.map((c) => {
              const active = sort.key === c.key;
              return (
                <th key={c.key} scope="col" className={c.num ? 'num' : undefined} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="opp-sort" onClick={() => setSort({ key: c.key, dir: active ? (sort.dir === 1 ? -1 : 1) : 1 })}>
                    {c.label}{active && (sort.dir === 1 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
                  </button>
                </th>
              );
            })}</tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="main-c"><Link to={`/opportunites/${d.id}`}>{d.title}</Link></td>
                  <td><Link to={`/clients/${d.company_id}`}>{d.company_name}</Link></td>
                  <td>{d.status === 'won' ? <Pill tone="ok">Gagnée</Pill> : d.status === 'lost' ? <Pill tone="err">Perdue</Pill> : <>{d.stage_name} <span className="v-faint">· {d.stage_probability} %</span></>}</td>
                  <td className="v-num"><DealAmount d={d} /></td>
                  <td className="v-num">{d.status === 'open' ? <WeightedAmount d={d} /> : <span className="v-faint">—</span>}</td>
                  <td>{d.expected_close_date ? formatDate(d.expected_close_date) : <span className="v-faint">non définie</span>}</td>
                  <td>{formatDate(d.last_activity_at)}{isStale(d) && <> <Pill tone="warn">Sans activité · {idleDays(d)} j</Pill></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </QueryView>
    </>
  );
}

function ForecastLine({ label, r, strong }: { label: string; r: ForecastRow; strong?: boolean }) {
  return (
    <tr>
      <th scope="row" className={strong ? 'v-strong' : 'main-c'}>{label}</th>
      <td className="v-num">{r.count}</td>
      <td className="v-num">{r.knownCount ? formatEuro(r.knownCents) : <span className="v-faint">—</span>}</td>
      <td className="v-num">{r.knownCount ? <span className={strong ? 'v-strong' : undefined}>{formatEuro(r.weightedCents)}</span> : <span className="v-faint">—</span>}</td>
      <td className="v-num">{r.unknownCount ? <UnknownCount n={r.unknownCount} /> : <span className="v-faint">0</span>}</td>
    </tr>
  );
}

export function OpportunitiesForecast() {
  const q = useQ('opportunites', ['previsions'], async (c) => forecastByMonth(await listDeals(c.db)));
  return (
    <>
      <OpportunitiesHeader sub="Par mois de signature prévue · prévisionnel, non garanti" />
      <QueryView q={q} empty={(f) => (f.total.count ? null : (
        <EmptyState title="Prévision indisponible" icon={<ChartNoAxesCombined className="v-i" aria-hidden="true" />}>Aucune opportunité ouverte : Signal Desk n’extrapole pas sans affaire en cours.</EmptyState>
      ))}>
        {(f) => (
          <>
            <div className="v-banner info" role="note"><span><b>Prévisionnel, non garanti.</b> Pondéré = montant connu × probabilité de l’étape. Les montants inconnus ne sont jamais comptés comme zéro : ils sont dénombrés à part.</span></div>
            <table className="v-tbl" aria-label="Prévisions par mois">
              <thead><tr><th scope="col">Mois de signature prévue</th><th scope="col" className="num">Affaires</th><th scope="col" className="num">Montant connu HT</th><th scope="col" className="num">Pondéré</th><th scope="col" className="num">Sans montant</th></tr></thead>
              <tbody>
                {f.months.map((m) => <ForecastLine key={m.month} label={monthLabel(m.month!)} r={m} />)}
                {f.noDate.count > 0 && <ForecastLine label="Sans date de signature" r={f.noDate} />}
                <ForecastLine label="Total" r={f.total} strong />
              </tbody>
            </table>
          </>
        )}
      </QueryView>
    </>
  );
}
