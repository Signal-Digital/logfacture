/**
 * Clients (S-70) : une seule liste d'entreprises et 5 vues enregistrées
 * (Toutes, Prospects validés, Clients actifs, Anciens clients, Partenaires),
 * sans duplication (AC-CLI-01). Statut de relation = `relationship_status`,
 * sinon le type ; « Ne plus contacter » = registre d'opposition. Contacts en
 * sous-vue. Montants lus dans la facturation, jamais recopiés.
 */
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { History, Plus, Users } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, LinkTabs, PageHeader, Pill, QueryView } from '../../../ds/components';
import { formatDate, formatEuro } from '@/lib/format';
import { createCompany, type CompanyKind } from '@/domain/companies';
import { RELATIONSHIP_LABELS, type Relationship } from '@/domain/v2/model';
import { RELATION_VIEWS, isRelationView, listAllContacts, listRelations, progressCounts, relationCounts } from '@/domain/v2/relations';
import { COMMERCIAL_STATUS_DEFS } from '@/domain/prospectStatus';
import { ProgressDot, ProgressSelect } from './Progress';
import './clients.css';

export const RELATION_TONE: Record<Relationship, 'ok' | 'info' | 'acc' | undefined> = { prospect: 'info', client: 'ok', ancien_client: undefined, partenaire: 'acc' };

export function RelationPills({ relationship, dnc }: { relationship: Relationship; dnc: boolean }) {
  return (
    <span className="cli-pills">
      <Pill tone={RELATION_TONE[relationship]}>{RELATIONSHIP_LABELS[relationship]}</Pill>
      {dnc && <span title="Registre d’opposition : aucun email de prospection ne peut partir"><Pill tone="err">Ne plus contacter</Pill></span>}
    </span>
  );
}

function ClientsHeader() {
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  return (
    <>
      <PageHeader
        title="Clients"
        sub="Une seule fiche par entreprise : la piste validée, ses opportunités et le client sont la même fiche, sans copie."
        actions={<>
          <Link className="v-btn v-btn-ghost" to="/clients/ancienne"><History size={14} aria-hidden="true" />Ancienne interface</Link>
          <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setCreating(true)}>Nouvelle entreprise</Button>
        </>}
      />
      {creating && <CompanyDialog onClose={() => setCreating(false)} onCreated={(id) => nav(`/clients/${id}`)} />}
    </>
  );
}

export function ClientsPage() {
  const [params] = useSearchParams();
  const vue = isRelationView(params.get('vue')) ? params.get('vue') as any : 'tous';
  const [search, setSearch] = useState('');
  const [withDue, setWithDue] = useState(false);
  // Avancement : par défaut, les fiches en cours (ni perdues ni gagnées) pour les prospects et partenaires.
  const progressView = vue === 'prospects' || vue === 'partenaires' || vue === 'tous';
  const [progressSel, setProgress] = useState<Record<string, string | null>>({});
  const progress = progressView ? (vue in progressSel ? progressSel[vue] : vue === 'tous' ? null : 'en_cours') : null;
  const counts = useQ('clients', ['compteurs'], (c) => relationCounts(c.db));
  const pCounts = useQ('clients', ['avancement', vue], (c) => progressCounts(c.db, vue));
  const q = useQ('clients', ['liste', vue, search, withDue, progress], (c) => listRelations(c.db, { view: vue, search, withDue, progress }));
  const pc = pCounts.data ?? {};
  const enCours = Object.entries(pc).filter(([k]) => k !== 'perdu' && k !== 'client').reduce((a, [, n]) => a + n, 0);
  const total = Object.values(pc).reduce((a, n) => a + n, 0);
  if (params.get('onglet') === 'contacts') return <Navigate to="/clients/contacts" replace />;
  return (
    <>
      <ClientsHeader />
      <LinkTabs label="Vues enregistrées" current={vue === 'tous' ? '/clients' : `/clients?vue=${vue}`}
        tabs={RELATION_VIEWS.map((v) => ({ label: v.label, to: v.key === 'tous' ? '/clients' : `/clients?vue=${v.key}`, count: counts.data?.[v.key] }))} />
      {progressView && (
        <div className="v-filters cli-progress-chips" role="group" aria-label="Filtrer par avancement">
          {[{ key: null as string | null, label: 'Toutes', n: total }, { key: 'en_cours', label: 'En cours', n: enCours },
            ...COMMERCIAL_STATUS_DEFS.filter((d) => d.key !== 'client' || pc.client).map((d) => ({ key: d.key as string | null, label: d.short, n: pc[d.key] ?? 0 }))].map((x) => (
            <button key={x.key ?? 'toutes'} type="button" className={`v-fchip ${progress === x.key ? 'on' : ''}`} aria-pressed={progress === x.key}
              title={x.key ? COMMERCIAL_STATUS_DEFS.find((d) => d.key === x.key)?.hint ?? 'Tout sauf perdus et gagnés' : undefined}
              onClick={() => setProgress({ ...progressSel, [vue]: x.key })}>
              {x.key && x.key !== 'en_cours' && <ProgressDot status={x.key} />}{x.label} <span className="v-faint">{x.n}</span>
            </button>
          ))}
        </div>
      )}
      <div className="v-filters">
        <label className="v-sr" htmlFor="cli-search">Rechercher une entreprise</label>
        <input id="cli-search" type="search" className="v-input v-fsearch" placeholder="Entreprise, contact, ville, SIREN" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className={`v-fchip ${withDue ? 'on' : ''}`} aria-pressed={withDue} onClick={() => setWithDue((v) => !v)}>Avec créances</button>
        <span className="v-sp" />
        {q.data && <span className="v-faint v-sm">{q.data.length} entreprise{q.data.length > 1 ? 's' : ''}</span>}
      </div>
      <QueryView q={q} empty={(rows) => (rows.length ? null : (
        <EmptyState title={search || withDue || progress ? 'Aucun résultat' : 'Aucune entreprise dans cette vue'} icon={<Users className="v-i" aria-hidden="true" />}>
          Une piste validée par la Prospection devient une fiche ; elle passe client à la première affaire gagnée, sans copie.
        </EmptyState>
      ))}>
        {(rows) => (
          <>
            <table className="v-tbl" aria-label="Entreprises">
              <thead><tr>
                <th scope="col">Entreprise</th><th scope="col">Relation</th>{progressView && <th scope="col">Avancement</th>}<th scope="col" className="num">Signé HT</th><th scope="col" className="num">Encaissé</th>
                <th scope="col" className="num">Créances</th><th scope="col" className="num">Opportunités</th><th scope="col" className="num">Récurrent</th><th scope="col">Prochaine action</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="main-c"><Link to={`/clients/${r.id}`}>{r.name}</Link>{r.city && <span className="v-sub">{r.city}</span>}</td>
                    <td><RelationPills relationship={r.relationship} dnc={r.do_not_contact} /></td>
                    {progressView && <td>{r.relationship === 'client' || r.relationship === 'ancien_client' ? <span className="v-faint">—</span> : <ProgressSelect companyId={r.id} name={r.name} status={r.commercial_status} />}</td>}
                    <td className="v-num">{r.signed_cents ? formatEuro(r.signed_cents) : <span className="v-faint">—</span>}</td>
                    <td className="v-num">{r.paid_cents ? formatEuro(r.paid_cents) : <span className="v-faint">—</span>}</td>
                    <td className="v-num">{r.due_cents ? <Pill tone={r.overdue_cents ? 'err' : 'warn'}>{formatEuro(r.due_cents)}{r.overdue_cents ? ' · en retard' : ''}</Pill> : <span className="v-faint">—</span>}</td>
                    <td className="v-num">{r.open_deals || <span className="v-faint">—</span>}</td>
                    <td className="v-num">{r.recurring_monthly_cents ? `${formatEuro(r.recurring_monthly_cents)}/mois` : <span className="v-faint">—</span>}</td>
                    <td>{r.next_action ? <>{r.next_action}{r.next_action_date && <span className="v-sub">{formatDate(r.next_action_date)}</span>}</> : <span className="v-faint">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="v-cap v-faint cli-note">« Signé » = devis acceptés (HT) ; « Encaissé » = paiements enregistrés ; « Créances » = restant dû des factures émises, avoirs déduits.</p>
          </>
        )}
      </QueryView>
    </>
  );
}

export function ContactsPage() {
  const [search, setSearch] = useState('');
  const q = useQ('clients', ['contacts', search], (c) => listAllContacts(c.db, search));
  return (
    <>
      <ClientsHeader />
      <div className="v-filters">
        <label className="v-sr" htmlFor="cli-contact-search">Rechercher un contact</label>
        <input id="cli-contact-search" type="search" className="v-input v-fsearch" placeholder="Nom, email, entreprise" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <QueryView q={q} empty={(rows) => (rows.length ? null : <EmptyState title="Aucun contact">Les contacts se rattachent à une entreprise depuis sa fiche.</EmptyState>)}>
        {(rows) => (
          <table className="v-tbl" aria-label="Contacts">
            <thead><tr><th scope="col">Contact</th><th scope="col">Fonction</th><th scope="col">Entreprise</th><th scope="col">Email</th><th scope="col">Téléphone</th></tr></thead>
            <tbody>{rows.map((k) => (
              <tr key={k.id}>
                <td className="main-c">{k.name}</td>
                <td>{k.job_title ?? <span className="v-faint">—</span>}</td>
                <td>{k.company_id ? <Link to={`/clients/${k.company_id}`}>{k.company_name}</Link> : <span className="v-faint">—</span>}</td>
                <td>{k.email ?? <span className="v-faint">—</span>}</td>
                <td>{k.phone ?? <span className="v-faint">—</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </QueryView>
    </>
  );
}

function CompanyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const { ctx, run } = useApp();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CompanyKind>('prospect');
  const [city, setCity] = useState('');
  const [email, setEmail] = useState('');
  const save = async () => {
    const id = await run(() => createCompany(ctx.db, { name, kind, city: city.trim() || null, email: email.trim() || null }), 'Entreprise créée', { invalidate: ['clients', 'opportunites'] });
    if (id) { onClose(); onCreated(id); }
  };
  return (
    <Dialog title="Nouvelle entreprise" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!name.trim()} onClick={save}>Créer</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="cli-name">Nom</label><input id="cli-name" className="v-input" value={name} onChange={(e) => setName(e.target.value)} data-autofocus /></div>
        <div className="v-field"><label htmlFor="cli-kind">Relation</label>
          <select id="cli-kind" className="v-select" value={kind} onChange={(e) => setKind(e.target.value as CompanyKind)}>
            <option value="prospect">Prospect</option><option value="client">Client</option><option value="partenaire">Partenaire</option>
          </select>
          <span className="v-help">Aucune opportunité n’est créée automatiquement.</span>
        </div>
        <div className="v-field"><label htmlFor="cli-city">Ville</label><input id="cli-city" className="v-input" value={city} onChange={(e) => setCity(e.target.value)} /></div>
        <div className="v-field"><label htmlFor="cli-email">Email</label><input id="cli-email" type="email" className="v-input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      </div>
    </Dialog>
  );
}
