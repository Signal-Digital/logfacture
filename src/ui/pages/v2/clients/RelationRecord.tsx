/**
 * Fiche relation 360° (S-71), adresse `/clients/:id` : 5 onglets au plus
 * (AC-CLI-02) — Vue d'ensemble, Activité, Opportunités et projets, Documents,
 * Facturation. Chiffres lus dans la facturation (AC-CLI-04), historique unifié
 * `v_interactions` avec la piste d'origine (AC-CLI-03), renouvellements
 * (AC-CLI-07). Lecture seule, sauf « Nouvelle opportunité ».
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ban, History, MoreHorizontal, Pencil, Plus, Presentation } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { markOpposition } from '@/domain/v2/messagerie';
import { listDeals } from '@/domain/v2/opportunities';
import { startSession } from '@/domain/v2/studio';
import { studioPath } from '../studio/shared';
import { StudioEntryButton } from '../studio/StudioEntryButton';
import { Button, EmptyState, IconButton, Menu, MenuItem, PageHeader, Pill, QueryView, Tabs } from '../../../ds/components';
import { formatDate, formatDateTime, formatEuro } from '@/lib/format';
import {
  getRelation, relationActivity, relationBilling, relationDeals, relationDocuments, relationOverview,
} from '@/domain/v2/relations';
import { DealAmount, DealFormDialog } from '../opportunites/shared';
import { RelationPills } from './Clients';
import { ProgressSelect } from './Progress';
import { ContactsSection, EditCompanyDialog } from './EditRelation';
import './clients.css';

type TabKey = 'vue' | 'activite' | 'affaires' | 'documents' | 'facturation';

const PERIOD: Record<string, string> = { mensuel: 'mois', trimestriel: 'trimestre', semestriel: 'semestre', annuel: 'an' };
const QUOTE_STATUS: Record<string, string> = { brouillon: 'Brouillon', envoye: 'Envoyé', attente_signature: 'En attente de signature', accepte: 'Accepté', refuse: 'Refusé', expire: 'Expiré', annule: 'Annulé' };
const INVOICE_STATUS: Record<string, string> = { brouillon: 'Brouillon', emise: 'Émise', partiellement_payee: 'Partiellement payée', payee: 'Payée', annulee: 'Annulée' };
const INVOICE_KIND: Record<string, string> = { facture: 'Facture', acompte: 'Acompte', solde: 'Solde', avoir: 'Avoir' };
const SOURCE_LABEL: Record<string, string> = { activite: 'Activité', email_envoye: 'Email envoyé', email_recu: 'Email reçu', journal: 'Journal', signature: 'Signature', document: 'Document' };
const REMINDER: Record<string, string> = { avant_echeance: 'Rappel avant échéance', relance_1: 'Relance 1', relance_finale: 'Relance finale' };

export function RelationRecord() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const [tab, setTab] = useState<TabKey>('vue');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const { ctx, run, toast, confirm } = useApp();
  const head = useQ('clients', ['fiche', id], (c) => getRelation(c.db, id));
  /** Opposition depuis la fiche : même mécanisme que l'agent et la Messagerie (registre, annulation des relances, garde-fou d'envoi). */
  const oppose = async (name: string) => {
    const ok = await confirm({
      title: 'Ne plus contacter cette entreprise ?',
      message: `${name} est inscrite au registre d’opposition : l’agent de prospection ne pourra plus lui écrire, et les relances, appels et messages prévus sont annulés. Les devis, factures et l’historique sont conservés. Cette action ne peut pas être annulée ici.`,
      confirmLabel: 'Enregistrer l’opposition', danger: true,
    });
    if (!ok) return;
    const r = await run(() => markOpposition(ctx, `e${id}`, 'Opposition signalée depuis la fiche entreprise'), undefined, { invalidate: ['clients', 'messagerie', 'accueil', 'prospection', 'opportunites'] });
    if (r) toast(`Opposition enregistrée · ${r.cancelled} élément${r.cancelled > 1 ? 's' : ''} prévu${r.cancelled > 1 ? 's' : ''} annulé${r.cancelled > 1 ? 's' : ''}`, 'success');
  };
  return (
    <QueryView q={head} empty={(h) => (h ? null : <EmptyState title="Fiche introuvable" action={<Link className="v-btn v-btn-secondary" to="/clients">Retour aux clients</Link>}>Elle a peut-être été fusionnée ou supprimée.</EmptyState>)}>
      {(h) => {
        const r = h!;
        const f = r.financials;
        const invoicedNet = f.invoiced_cents - f.credited_cents;
        return (
          <>
            <PageHeader
              title={r.name}
              sub={<span className="v-row v-wrap">
                <RelationPills relationship={r.relationship} dnc={r.do_not_contact} />
                {(r.relationship === 'prospect' || r.relationship === 'partenaire') && <ProgressSelect companyId={r.id} name={r.name} status={r.commercial_status} label="Avancement" />}
                {[r.legal_form, r.city].filter(Boolean).length > 0 && <><span className="v-faint">·</span><span>{[r.legal_form, r.city].filter(Boolean).join(' · ')}</span></>}
                {r.became_client_at && <><span className="v-faint">·</span><span>client depuis le {formatDate(r.became_client_at)}</span></>}
                {r.source && <><span className="v-faint">·</span><span>source : {r.source}</span></>}
              </span>}
              actions={<>
                <Menu label="Plus d’actions" width={260} trigger={(p) => <IconButton label="Plus d’actions" {...p}><MoreHorizontal size={16} aria-hidden="true" /></IconButton>}>
                  {(close) => <>
                    <MenuItem onSelect={() => { close(); nav(`/clients/${r.id}/ancienne`); }}><History size={14} aria-hidden="true" />Ancienne interface (modifier, contacts, import…)</MenuItem>
                    {!r.do_not_contact && <MenuItem onSelect={() => { close(); void oppose(r.name); }}><Ban size={14} aria-hidden="true" />Ne plus contacter…</MenuItem>}
                  </>}
                </Menu>
                <Button icon={<Pencil size={14} aria-hidden="true" />} onClick={() => setEditing(true)}>Modifier</Button>
                <StudioFromRelation companyId={r.id} />
                <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setCreating(true)}>Nouvelle opportunité</Button>
              </>}
            />
            <div className="v-facts cli-facts">
              <div className="v-fact"><div className="v-l">CA signé</div><div className="v-v v-num">{formatEuro(f.quotes_accepted_cents)}</div><div className="v-h">devis acceptés, HT</div></div>
              <div className="v-fact"><div className="v-l">Facturé</div><div className="v-v v-num">{formatEuro(invoicedNet)}</div><div className="v-h">factures émises, avoirs déduits</div></div>
              <div className="v-fact"><div className="v-l">Encaissé</div><div className="v-v v-num">{formatEuro(f.paid_cents)}</div><div className="v-h">paiements enregistrés</div></div>
              <div className="v-fact"><div className="v-l">Créances</div><div className={`v-v v-num ${f.overdue_cents ? 'v-neg' : ''}`}>{formatEuro(f.due_cents)}</div><div className="v-h">{f.overdue_cents ? `dont ${formatEuro(f.overdue_cents)} en retard` : 'aucun retard'}</div></div>
              <div className="v-fact"><div className="v-l">Récurrent</div><div className="v-v v-num">{r.recurring_monthly_cents ? `${formatEuro(r.recurring_monthly_cents)}/mois` : 'Aucun'}</div><div className="v-h">contrats actifs, HT</div></div>
            </div>
            <Tabs<TabKey> label="Sections de la fiche" value={tab} onChange={setTab} tabs={[
              { key: 'vue', label: 'Vue d’ensemble' },
              { key: 'activite', label: 'Activité', count: r.counts.activity },
              { key: 'affaires', label: 'Opportunités et projets', count: r.counts.deals },
              { key: 'documents', label: 'Documents', count: r.counts.documents },
              { key: 'facturation', label: 'Facturation', count: r.counts.billing },
            ]} />
            <div role="tabpanel" className="cli-tabpanel" aria-label={{ vue: 'Vue d’ensemble', activite: 'Activité', affaires: 'Opportunités et projets', documents: 'Documents', facturation: 'Facturation' }[tab]}>
              {tab === 'vue' && <OverviewTab id={id} r={r} />}
              {tab === 'activite' && <ActivityTab id={id} />}
              {tab === 'affaires' && <DealsTab id={id} />}
              {tab === 'documents' && <DocumentsTab id={id} />}
              {tab === 'facturation' && <BillingTab id={id} />}
            </div>
            {creating && <DealFormDialog companyId={id} onClose={() => setCreating(false)} onCreated={(oid) => nav(`/opportunites/${oid}`)} />}
            {editing && <EditCompanyDialog companyId={id} onClose={() => setEditing(false)} />}
          </>
        );
      }}
    </QueryView>
  );
}

function OverviewTab({ id, r }: { id: number; r: NonNullable<Awaited<ReturnType<typeof getRelation>>> }) {
  const q = useQ('clients', ['fiche', id, 'vue'], (c) => relationOverview(c.db, id));
  const { platform } = useApp();
  return (
    <QueryView q={q}>
      {(o) => (
        <div className="v-grid-2b">
          <section>
            <div className="v-sec-h"><h2>Prochaines actions</h2><span className="v-meta">{o.nextActions.length + o.overdueInvoices.length}</span></div>
            {o.nextActions.length + o.overdueInvoices.length === 0 ? <p className="v-muted v-sm">Aucune action prévue.</p> : (
              <ul className="cli-list">
                {o.overdueInvoices.map((i) => <li key={`f${i.id}`}><Link to={`/facturation/factures/${i.id}`}>Relancer la facture {i.number}</Link> <Pill tone="err">Échue le {formatDate(i.due_date)}</Pill></li>)}
                {o.nextActions.map((a) => (
                  <li key={a.id}>{a.opportunity_id ? <Link to={`/opportunites/${a.opportunity_id}`}>{a.title}</Link> : a.project_id ? <Link to={`/projets/${a.project_id}`}>{a.title}</Link> : a.title}
                    {a.due_at && <span className="v-faint"> · {formatDate(a.due_at)}</span>}</li>
                ))}
              </ul>
            )}
            <div className="v-sec-h cli-mt"><h2>Prestations souscrites</h2></div>
            {o.services.length ? (
              <table className="v-tbl compact" aria-label="Prestations souscrites">
                <thead><tr><th scope="col">Prestation</th><th scope="col">Devis</th><th scope="col">Type</th><th scope="col" className="num">Montant HT</th></tr></thead>
                <tbody>{o.services.map((s, i) => (
                  <tr key={i}><td className="main-c">{s.designation}</td><td><Link to={`/facturation/devis/${s.quote_id}`}>{s.quote_number}</Link></td><td>{s.recurring ? 'récurrent' : 'ponctuel'}</td><td className="v-num">{formatEuro(s.total_ht_cents)}</td></tr>
                ))}</tbody>
              </table>
            ) : <p className="v-muted v-sm">Aucun devis accepté.</p>}
            <div className="v-sec-h cli-mt"><h2>Renouvellements et échéances</h2></div>
            {o.renewals.length ? (
              <dl className="v-kv">{o.renewals.map((k) => (
                <div key={k.id} className="cli-kv-row"><dt>{k.title}</dt><dd>{formatEuro(k.amount_cents)} HT / {PERIOD[k.periodicity] ?? k.periodicity}
                  {k.renewal_date && ` · renouvellement le ${formatDate(k.renewal_date)}`}{k.end_date && ` · fin le ${formatDate(k.end_date)}`}{k.next_invoice_date && ` · prochaine facture le ${formatDate(k.next_invoice_date)}`}</dd></div>
              ))}</dl>
            ) : <p className="v-muted v-sm">Aucun abonnement ni contrat actif.</p>}
          </section>
          <aside className="v-stack-l">
            <section>
              <dl className="v-kv">
                {r.siren && <><dt>SIREN</dt><dd>{r.siren}</dd></>}
                {r.sector && <><dt>Activité</dt><dd>{r.sector}</dd></>}
                <dt>Adresse</dt><dd>{[r.address_line1, [r.postal_code, r.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || <span className="v-faint">non renseignée</span>}</dd>
                <dt>Email</dt><dd>{r.email ?? <span className="v-faint">—</span>}</dd>
                <dt>Téléphone</dt><dd>{r.phone ?? <span className="v-faint">—</span>}</dd>
                <dt>Site</dt><dd>{r.website ? <button type="button" style={{ background: 'none', border: 0, padding: 0, color: 'var(--accent)', cursor: 'pointer', font: 'inherit', textDecoration: 'underline' }} onClick={() => void platform.openUrl(r.website!)}>{r.website.replace(/^https?:\/\//, '')}</button> : <span className="v-faint">—</span>}</dd>
              </dl>
            </section>
            <ContactsSection companyId={id} />
          </aside>
        </div>
      )}
    </QueryView>
  );
}

function ActivityTab({ id }: { id: number }) {
  const q = useQ('clients', ['fiche', id, 'activite'], (c) => relationActivity(c.db, id));
  return (
    <QueryView q={q}>
      {({ origin, interactions }) => (
        <>
          {origin.length > 0 && (
            <section className="cli-origin">
              <div className="v-sec-h"><h2>Piste d’origine</h2></div>
              <dl className="v-kv">{origin.map((o) => (
                <div key={o.id} className="cli-kv-row"><dt>Détectée le {formatDate(o.found_at)}</dt>
                  <dd><Link to={`/prospection/pistes/${o.id}`}>{o.name}</Link> · source : {o.source} · score : {o.score ?? <span className="v-unknown" title="Score non calculé">inconnu</span>}</dd></div>
              ))}</dl>
            </section>
          )}
          <div className="v-sec-h cli-mt"><h2>Historique</h2><span className="v-meta">{interactions.length}</span></div>
          {interactions.length ? (
            <ol className="v-tl cli-tl" aria-label="Historique de l’entreprise">
              {interactions.map((e) => (
                <li key={`${e.source}-${e.source_id}`} className="v-t">
                  <span className="v-cap v-faint">{SOURCE_LABEL[e.source] ?? e.source}</span>
                  <span>{e.title || e.kind}{e.detail && e.source !== 'email_envoye' ? <span className="v-faint"> · {e.detail.slice(0, 140)}</span> : null}</span>
                  <span className="v-cap v-faint">{formatDateTime(e.at)}</span>
                </li>
              ))}
            </ol>
          ) : <p className="v-muted v-sm">Aucun échange enregistré.</p>}
        </>
      )}
    </QueryView>
  );
}

function DealsTab({ id }: { id: number }) {
  const q = useQ('clients', ['fiche', id, 'affaires'], (c) => relationDeals(c.db, id));
  return (
    <QueryView q={q}>
      {({ deals, projects, contracts }) => (
        <>
          <div className="v-sec-h"><h2>Opportunités</h2><span className="v-meta">{deals.length}</span></div>
          {deals.length ? (
            <table className="v-tbl" aria-label="Opportunités de l’entreprise">
              <thead><tr><th scope="col">Opportunité</th><th scope="col">Étape</th><th scope="col" className="num">Montant HT</th><th scope="col">Signature prévue</th></tr></thead>
              <tbody>{deals.map((d) => (
                <tr key={d.id}>
                  <td className="main-c"><Link to={`/opportunites/${d.id}`}>{d.title}</Link>{d.hidden && <span className="v-sub">masquée du pipeline (aucune affaire réelle)</span>}</td>
                  <td>{d.status === 'won' ? <Pill tone="ok">Gagnée</Pill> : d.status === 'lost' ? <Pill tone="err">Perdue</Pill> : `${d.stage_name} · ${d.stage_probability} %`}</td>
                  <td className="v-num"><DealAmount d={d} /></td>
                  <td>{d.expected_close_date ? formatDate(d.expected_close_date) : <span className="v-faint">—</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="v-muted v-sm">Aucune opportunité.</p>}
          <div className="v-sec-h cli-mt"><h2>Projets</h2><span className="v-meta">{projects.length}</span></div>
          {projects.length ? (
            <table className="v-tbl" aria-label="Projets de l’entreprise">
              <thead><tr><th scope="col">Projet</th><th scope="col">Statut</th><th scope="col" className="num">Montant HT</th><th scope="col">Échéance</th></tr></thead>
              <tbody>{projects.map((p) => (
                <tr key={p.id}><td className="main-c"><Link to={`/projets/${p.id}`}>{p.name}</Link></td><td>{p.status ?? '—'}</td><td className="v-num">{formatEuro(p.contract_amount_cents)}</td><td>{p.due_date ? formatDate(p.due_date) : <span className="v-faint">—</span>}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="v-muted v-sm">Aucun projet.</p>}
          <div className="v-sec-h cli-mt"><h2>Abonnements</h2><span className="v-meta">{contracts.length}</span></div>
          {contracts.length ? (
            <table className="v-tbl" aria-label="Abonnements de l’entreprise">
              <thead><tr><th scope="col">Abonnement</th><th scope="col">Statut</th><th scope="col" className="num">Montant HT</th><th scope="col">Prochaine facture</th></tr></thead>
              <tbody>{contracts.map((k) => (
                <tr key={k.id}><td className="main-c">{k.title}</td><td>{k.status}</td><td className="v-num">{formatEuro(k.amount_cents)} / {PERIOD[k.periodicity] ?? k.periodicity}</td><td>{k.next_invoice_date ? formatDate(k.next_invoice_date) : <span className="v-faint">—</span>}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="v-muted v-sm">Aucun abonnement.</p>}
        </>
      )}
    </QueryView>
  );
}

function DocumentsTab({ id }: { id: number }) {
  const q = useQ('clients', ['fiche', id, 'documents'], (c) => relationDocuments(c.db, id));
  return (
    <QueryView q={q} empty={(d) => (d.quotes.length + d.invoices.length + d.agreements.length + d.files.length ? null : <EmptyState title="Aucun document">Les devis et factures émis, contrats et pièces jointes de l’entreprise apparaîtront ici.</EmptyState>)}>
      {(d) => (
        <table className="v-tbl" aria-label="Documents de l’entreprise">
          <thead><tr><th scope="col">Document</th><th scope="col">Type</th><th scope="col">Statut</th><th scope="col">Date</th></tr></thead>
          <tbody>
            {d.agreements.map((a) => <tr key={`a${a.id}`}><td className="main-c">{a.title}</td><td>Contrat</td><td>{a.status === 'signe' ? 'Signé' : a.status}</td><td>{formatDate(a.signed_at)}</td></tr>)}
            {d.quotes.map((x) => <tr key={`q${x.id}`}><td className="main-c"><Link to={`/facturation/devis/${x.id}`}>{x.number ?? 'Devis'}</Link>{x.title && <span className="v-sub">{x.title}</span>}</td><td>Devis</td><td>{QUOTE_STATUS[x.status] ?? x.status}</td><td>{formatDate(x.issue_date)}</td></tr>)}
            {d.invoices.map((x) => <tr key={`i${x.id}`}><td className="main-c"><Link to={`/facturation/factures/${x.id}`}>{x.number ?? 'Facture'}</Link></td><td>{INVOICE_KIND[x.kind] ?? x.kind}</td><td>{INVOICE_STATUS[x.status] ?? x.status}</td><td>{formatDate(x.issue_date)}</td></tr>)}
            {d.files.map((x) => <tr key={`d${x.id}`}><td className="main-c">{x.title}<span className="v-sub">{x.file_name}</span></td><td>Pièce jointe</td><td>{x.locked ? 'Empreinte enregistrée' : '—'}</td><td>{formatDate(x.created_at)}</td></tr>)}
          </tbody>
        </table>
      )}
    </QueryView>
  );
}

function BillingTab({ id }: { id: number }) {
  const q = useQ('clients', ['fiche', id, 'facturation'], (c) => relationBilling(c.db, id));
  return (
    <QueryView q={q}>
      {(b) => (
        <>
          <div className="v-sec-h"><h2>Devis</h2><span className="v-meta">{b.quotes.length}</span><Link className="v-btn v-btn-secondary v-btn-sm v-act" to={`/facturation/devis/nouveau?entreprise=${id}`}>Nouveau devis</Link></div>
          {b.quotes.length ? (
            <table className="v-tbl" aria-label="Devis de l’entreprise">
              <thead><tr><th scope="col">Numéro</th><th scope="col">Objet</th><th scope="col">Statut</th><th scope="col" className="num">Total HT</th></tr></thead>
              <tbody>{b.quotes.map((x) => <tr key={x.id}><td className="main-c"><Link to={`/facturation/devis/${x.id}`}>{x.number ?? 'Brouillon'}</Link></td><td>{x.title || '—'}</td><td>{QUOTE_STATUS[x.status] ?? x.status}</td><td className="v-num">{formatEuro(x.total_ht_cents)}</td></tr>)}</tbody>
            </table>
          ) : <p className="v-muted v-sm">Aucun devis.</p>}
          <div className="v-sec-h cli-mt"><h2>Factures</h2><span className="v-meta">{b.invoices.length}</span></div>
          {b.invoices.length ? (
            <table className="v-tbl" aria-label="Factures de l’entreprise">
              <thead><tr><th scope="col">Numéro</th><th scope="col">Type</th><th scope="col">Statut</th><th scope="col">Échéance</th><th scope="col" className="num">Total TTC</th><th scope="col" className="num">Restant dû</th></tr></thead>
              <tbody>{b.invoices.map((x) => (
                <tr key={x.id}><td className="main-c"><Link to={`/facturation/factures/${x.id}`}>{x.number ?? 'Brouillon'}</Link></td><td>{INVOICE_KIND[x.kind] ?? x.kind}</td><td>{INVOICE_STATUS[x.status] ?? x.status}</td>
                  <td>{x.due_date ? formatDate(x.due_date) : '—'}</td><td className="v-num">{formatEuro(x.total_ttc_cents)}</td><td className="v-num">{x.balance_cents ? formatEuro(x.balance_cents) : <span className="v-faint">—</span>}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="v-muted v-sm">Aucune facture.</p>}
          <div className="v-sec-h cli-mt"><h2>Paiements</h2><span className="v-meta">{b.payments.length}</span></div>
          {b.payments.length ? (
            <table className="v-tbl" aria-label="Paiements de l’entreprise">
              <thead><tr><th scope="col">Date</th><th scope="col">Facture</th><th scope="col">Moyen</th><th scope="col" className="num">Montant</th></tr></thead>
              <tbody>{b.payments.map((p) => <tr key={p.id}><td>{formatDate(p.paid_at)}</td><td><Link to={`/facturation/factures/${p.invoice_id}`}>{p.invoice_number}</Link></td><td>{p.method}</td><td className="v-num">{formatEuro(p.amount_cents)}</td></tr>)}</tbody>
            </table>
          ) : <p className="v-muted v-sm">Aucun paiement.</p>}
          <div className="v-sec-h cli-mt"><h2>Relances</h2><span className="v-meta">{b.reminders.length}</span></div>
          {b.reminders.length ? (
            <ul className="cli-list">{b.reminders.map((x) => <li key={x.id}>{REMINDER[x.level] ?? x.level} · facture {x.invoice_number} · {formatDate(x.created_at)}</li>)}</ul>
          ) : <p className="v-muted v-sm">Aucune relance.</p>}
        </>
      )}
    </QueryView>
  );
}

/** Accès direct au Sales Studio quand une opportunité ouverte est associée à l'entreprise (AC-SS-01). */
function StudioFromRelation({ companyId }: { companyId: number }) {
  const { ctx, run } = useApp();
  const nav = useNavigate();
  const q = useQ('opportunites', ['entreprise', companyId, 'ouvertes'], (c) => listDeals(c.db, { companyId, includeHidden: true }));
  const open = (q.data ?? []).filter((d) => d.stage_kind === 'open');
  if (!open.length) return null;
  if (open.length === 1) return <StudioEntryButton opportunityId={open[0].id} variant="secondary" />;
  return (
    <Menu label="Sales Studio" width={300} trigger={(p) => <Button variant="secondary" icon={<Presentation size={16} aria-hidden="true" />} {...p}>Sales Studio</Button>}>
      {(close) => open.map((d) => (
        <MenuItem key={d.id} onSelect={async () => {
          close();
          const s = await run(() => startSession(ctx.db, d.id), undefined, { invalidate: ['opportunites'] });
          if (s) nav(studioPath(d.id, s.current_step ?? 'preparation'));
        }}>{d.title}</MenuItem>
      ))}
    </Menu>
  );
}
