/**
 * Fiche devis (V2, S-91) : aperçu du document figé, actions selon le statut
 * (finaliser, accepter, faire signer, transformer en facture), versions,
 * facturation liée et journal. Toutes les actions appellent le moteur de
 * devis existant ; l'édition d'un brouillon reste dans l'ancien éditeur.
 */
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Download, Ellipsis, Eye, FileText, Lock, PenLine, Receipt, Send } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, Menu, MenuItem, PageHeader, QueryView } from '../../../ds/components';
import { PdfPreviewModal } from '../../../doc/PdfActions';
import { EmailComposer } from '../../../forms/EmailComposer';
import {
  acceptQuote, archiveQuote, cancelQuote, checkQuote, deleteDraftQuote, duplicateQuote, finalizeQuote, getQuote, listVersions, newVersion,
  previewSnapshot, refuseQuote, type QuoteFull, type QuoteSnapshot,
} from '@/domain/quotes';
import { previewQuotePdf, storeQuoteVersionPdf } from '@/domain/docgen';
import { createSignatureRequest } from '@/domain/signatures';
import { listEvents } from '@/domain/audit';
import { getCompany } from '@/domain/companies';
import { listProjectTemplates } from '@/domain/projects';
import { previewInvoiceFromQuote, transformState, transformQuote, type TransformMode, type TransformState } from '@/domain/v2/facturation';
import { bpToInput, parseEuros, parsePercent, type DiscountType } from '@/lib/money';
import { formatDate, formatDateTime, formatEuro, formatRate, today } from '@/lib/format';
import { createSubscriptionFromQuote, subscriptionProposal } from '@/domain/v2/studioOffer';
import { DocPreview, LegacyLink, QuoteStatusPill, blankDraft, invoiceKindLabel } from './common';

async function loadQuote(db: Parameters<typeof getQuote>[0], id: number) {
  const q = await getQuote(db, id);
  if (!q) return null;
  const versions = await listVersions(db, id);
  const current = versions.find((v) => v.version === q.version) ?? null;
  const snap: QuoteSnapshot = q.status === 'brouillon' || !current ? await previewSnapshot(db, id) : JSON.parse(current.snapshot);
  const transform = q.status === 'accepte' ? await transformState(db, id) : null;
  const events = await listEvents(db, { entity: 'devis', id, limit: 30 });
  const subscription = q.status === 'accepte' ? await subscriptionProposal(db, id) : [];
  return { q, versions, current, snap, transform, events, subscription };
}

export function QuoteRecordPage() {
  const id = Number(useParams().id);
  const data = useQ('facturation', ['devis', id], (c) => loadQuote(c.db, id));
  return (
    <QueryView q={data} empty={(d) => (d ? null : <EmptyState title="Devis introuvable">Ce devis n’existe pas ou a été supprimé. <Link to="/facturation/devis">Retour aux devis</Link></EmptyState>)}>
      {(d) => (blankDraft(d!.q) ? <Navigate to={`/facturation/devis/${d!.q.id}/modifier`} replace /> : <QuoteRecord {...d!} />)}
    </QueryView>
  );
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadQuote>>>;

function QuoteRecord({ q, versions, current, snap, transform, events, subscription }: Loaded) {
  const { ctx, run, confirm, platform, toast } = useApp();
  const nav = useNavigate();
  const [preview, setPreview] = useState(false);
  const [transformOpen, setTransformOpen] = useState(false);
  const [email, setEmail] = useState(false);
  const [checks, setChecks] = useState<{ errors: string[]; warnings: string[] } | null>(null);
  const company = useQ('facturation', ['entreprise', q.company_id], (c) => getCompany(c.db, q.company_id));
  const inv = ['facturation', 'finances', 'clients', 'accueil', 'objectifs'] as const;
  const draft = q.status === 'brouillon';
  const open = q.status === 'envoye' || q.status === 'attente_signature';
  const external = q.origin === 'externe';

  const finalize = async (awaitingSignature: boolean) => {
    const check = await checkQuote(ctx.db, q.id);
    setChecks(check.errors.length || check.warnings.length ? check : null);
    if (check.errors.length) return;
    const ok = await confirm({
      title: awaitingSignature ? 'Finaliser pour signature' : 'Finaliser et marquer comme envoyé',
      message: `Le devis ${q.number} v${q.version} sera figé : son contenu ne pourra plus être modifié sans créer une nouvelle version. Un PDF définitif sera enregistré avec son empreinte SHA-256.${check.warnings.length ? `\n\nPoints à vérifier : ${check.warnings.join(' ; ')}` : ''}`,
      confirmLabel: 'Finaliser',
    });
    if (!ok) return;
    await run(async () => {
      const v = await finalizeQuote(ctx.db, q.id, { awaitingSignature });
      await storeQuoteVersionPdf(ctx, v.id);
      return v;
    }, `Devis ${q.number} finalisé`, { invalidate: [...inv] });
    setChecks(null);
  };

  const pdfPath = async () => {
    if (!current) return null;
    if (current.pdf_path) return current.pdf_path;
    if (external) return null;
    return (await storeQuoteVersionPdf(ctx, current.id)).path;
  };
  const fileName = `Devis ${q.number}${q.version > 1 ? '-v' + q.version : ''}.pdf`;
  const openPdf = () => run(async () => { const p = await pdfPath(); if (!p) throw new Error('Aucun PDF n’est associé à ce devis.'); await platform.openManagedFile(p); });
  const savePdf = () => run(async () => {
    const p = await pdfPath();
    if (!p) throw new Error('Aucun PDF n’est associé à ce devis.');
    const saved = await platform.saveFile(fileName, await ctx.files.read(p), { label: 'PDF', extensions: ['pdf'] });
    if (saved) toast(`PDF exporté : ${saved}`, 'success');
  });

  const accept = async () => {
    const note = await confirm({ title: 'Enregistrer l’acceptation', message: 'Le client a accepté ce devis hors de Signal Desk (signature papier, email…). L’entreprise passera en client, sur la même fiche.', input: { label: 'Preuve ou commentaire', placeholder: 'Bon pour accord reçu par email le…', required: true }, confirmLabel: 'Marquer accepté' });
    if (note) await run(() => acceptQuote(ctx.db, q.id, { via: 'manuel', note }), 'Devis accepté', { invalidate: [...inv, 'opportunites'] });
  };
  const sign = () => run(async () => {
    const req = await createSignatureRequest(ctx, q.id);
    await platform.openSignatureWindow(req.token);
    toast('Écran de signature ouvert dans une fenêtre séparée.');
  }, undefined, { invalidate: ['facturation'] });

  let primary: JSX.Element | null = null;
  if (draft) {
    primary = (
      <Menu label="Finaliser le devis" width={300} trigger={(p) => <Button variant="primary" icon={<Send size={16} aria-hidden="true" />} {...p}>Finaliser</Button>}>
        {(close) => <>
          <MenuItem onSelect={() => { close(); finalize(false); }}>Finaliser et marquer « envoyé »</MenuItem>
          <MenuItem onSelect={() => { close(); finalize(true); }}>Finaliser pour signature électronique</MenuItem>
        </>}
      </Menu>
    );
  } else if (open) {
    primary = <Button variant="primary" onClick={accept}>Marquer comme accepté</Button>;
  } else if (q.status === 'accepte' && transform) {
    primary = <Button variant="primary" icon={<Receipt size={16} aria-hidden="true" />} disabled={transform.hasFinal} title={transform.hasFinal ? 'Une facture finale a déjà été émise pour ce devis.' : undefined} onClick={() => setTransformOpen(true)}>Facturer</Button>;
  }

  return (
    <>
      <PageHeader
        title={`Devis ${q.number}${q.version > 1 ? ` v${q.version}` : ''}`}
        sub={<span className="v-row v-wrap">
          <QuoteStatusPill status={q.status} />
          <Link className="fac-link" to={`/clients/${q.company_id}`}>{q.company_name}</Link>
          <span className="v-faint">·</span>{q.title || 'Sans objet'}
          <span className="v-faint">·</span>émis le {formatDate(q.issue_date)}{q.validity_date ? ` · valable jusqu’au ${formatDate(q.validity_date)}` : ''}
          {external && <span className="v-faint">· devis externe, réf. {q.external_ref}</span>}
        </span>}
        actions={<>
          <Menu label="Plus d’actions sur le devis" width={300} trigger={(p) => <Button variant="ghost" aria-label="Plus d’actions" icon={<Ellipsis size={16} aria-hidden="true" />} {...p} />}>
            {(close) => <>
              {draft && <MenuItem onSelect={() => { close(); nav(`/facturation/devis/${q.id}/modifier`); }}>Modifier le contenu (ancienne interface)</MenuItem>}
              {!draft && <MenuItem onSelect={() => { close(); setEmail(true); }}>Préparer l’email au client</MenuItem>}
              {open && <MenuItem onSelect={async () => { close(); const r = await confirm({ title: 'Devis refusé', message: 'Indiquez le motif (facultatif).', input: { label: 'Motif' }, confirmLabel: 'Marquer refusé', danger: true }); if (r !== false) await run(() => refuseQuote(ctx.db, q.id, r || undefined), 'Devis marqué refusé', { invalidate: [...inv] }); }}>Marquer comme refusé</MenuItem>}
              {!draft && q.status !== 'annule' && !external && <MenuItem onSelect={async () => { close(); const r = await confirm({ title: 'Créer une nouvelle version', message: q.status === 'accepte' ? 'Ce devis est ACCEPTÉ. La version acceptée et sa signature restent conservées ; la nouvelle version devra être de nouveau acceptée.' : 'La version actuelle est conservée ; une nouvelle version modifiable est créée.', input: { label: 'Motif de la modification', required: true }, confirmLabel: 'Créer la version', danger: q.status === 'accepte' }); if (r) await run(() => newVersion(ctx.db, q.id, r), 'Nouvelle version créée', { invalidate: [...inv] }); }}>Nouvelle version (modifier)</MenuItem>}
              <MenuItem onSelect={async () => { close(); const nid = await run(() => duplicateQuote(ctx.db, q.id), 'Devis dupliqué', { invalidate: ['facturation'] }); if (nid) nav(`/facturation/devis/${nid}`); }}>Dupliquer en brouillon</MenuItem>
              {q.status !== 'annule' && q.status !== 'accepte' && !draft && <MenuItem onSelect={async () => { close(); const r = await confirm({ title: 'Annuler le devis', message: 'Le devis restera consultable, avec le statut « annulé ».', input: { label: 'Motif' }, danger: true, confirmLabel: 'Annuler le devis' }); if (r !== false) await run(() => cancelQuote(ctx.db, q.id, r || undefined), 'Devis annulé', { invalidate: [...inv] }); }}>Annuler le devis</MenuItem>}
              {!draft && <MenuItem onSelect={() => { close(); run(() => archiveQuote(ctx.db, q.id, !q.archived_at), q.archived_at ? 'Devis désarchivé' : 'Devis archivé', { invalidate: ['facturation'] }); }}>{q.archived_at ? 'Désarchiver' : 'Archiver'}</MenuItem>}
              {draft && <MenuItem onSelect={async () => { close(); if (await confirm({ title: 'Supprimer le brouillon', message: `Supprimer définitivement le brouillon ${q.number} ?`, danger: true, confirmLabel: 'Supprimer' })) { const ok = await run(async () => { await deleteDraftQuote(ctx.db, q.id); return true; }, 'Brouillon supprimé', { invalidate: ['facturation'] }); if (ok) nav('/facturation/devis'); } }}>Supprimer le brouillon</MenuItem>}
            </>}
          </Menu>
          {draft
            ? <Button icon={<Eye size={16} aria-hidden="true" />} onClick={() => setPreview(true)}>Aperçu PDF</Button>
            : current && (current.pdf_path || !external) && <>
              <Button icon={<FileText size={16} aria-hidden="true" />} onClick={openPdf}>Ouvrir le PDF</Button>
              <Button icon={<Download size={16} aria-hidden="true" />} onClick={savePdf}>Télécharger le PDF</Button>
            </>}
          {open && !external && <Button icon={<PenLine size={16} aria-hidden="true" />} onClick={sign}>Faire signer</Button>}
          {primary}
        </>}
      />
      {checks && (checks.errors.length > 0 || checks.warnings.length > 0) && (
        <div className={`v-banner ${checks.errors.length ? 'warn' : 'info'}`} role="alert">
          <div>
            <b>{checks.errors.length ? 'Le devis ne peut pas encore être finalisé' : 'Points à vérifier'}</b>
            <ul className="fac-ul">{[...checks.errors, ...checks.warnings].map((e) => <li key={e}>{e}</li>)}</ul>
            {checks.errors.some((e) => e.startsWith('Paramètres')) && <Link className="fac-link" to="/parametres/facturation">Compléter les paramètres</Link>}
          </div>
        </div>
      )}
      <div className="v-grid-2b">
        <section aria-label="Document">
          {draft && q.lines.length === 0 ? (
            <EmptyState title="Ce brouillon est vide" action={<Button variant="secondary" onClick={() => nav(`/facturation/devis/${q.id}/modifier`)}>Ajouter des prestations</Button>}>
              Les lignes se saisissent dans l’éditeur de devis (ancienne interface), avec le catalogue et les remises.
            </EmptyState>
          ) : external && !current?.pdf_path ? (
            <EmptyState title="Devis réalisé hors de Signal Desk">Référence d’origine : {q.external_ref}. Le PDF d’origine se joint depuis l’ancienne interface.</EmptyState>
          ) : <DocPreview snap={snap} draft={draft} />}
          <div className="v-cap v-faint v-row fac-note">
            {draft
              ? <>Brouillon sans valeur contractuelle · numéro {q.number} · <Link className="fac-link" to={`/facturation/devis/${q.id}/modifier`}>modifier le contenu</Link> (ancienne interface)</>
              : <><Lock size={12} aria-hidden="true" />Version {q.version} figée : une modification crée une nouvelle version. Le PDF enregistré fait foi.</>}
          </div>
          {current && (
            <details className="v-adv-block fac-adv">
              <summary>Détails techniques</summary>
              <dl className="v-kv">
                <dt>Version</dt><dd>v{current.version}, figée le {formatDateTime(current.created_at)}</dd>
                <dt>Empreinte du contenu</dt><dd className="fac-mono">{current.snapshot_sha256}</dd>
                <dt>Empreinte du PDF</dt><dd className="fac-mono">{current.pdf_sha256 ?? 'générée à la première ouverture'}</dd>
              </dl>
            </details>
          )}
        </section>
        <aside className="v-stack-l">
          <section aria-labelledby="q-amounts">
            <div className="v-sec-h"><h2 id="q-amounts">Montants</h2></div>
            <dl className="v-kv">
              <dt>Total HT</dt><dd className="v-num">{formatEuro(q.totals.total_ht_cents)}</dd>
              <dt>{snap.seller.vat_regime === 'franchise' ? 'TVA' : 'Total TVA'}</dt><dd className="v-num">{snap.seller.vat_regime === 'franchise' ? 'non applicable' : formatEuro(q.totals.total_vat_cents)}</dd>
              <dt>{snap.seller.vat_regime === 'franchise' ? 'Net à payer' : 'Total TTC'}</dt><dd className="v-num v-strong">{formatEuro(q.totals.total_ttc_cents)}</dd>
              {q.deposit_ttc_cents > 0 && <><dt>Acompte demandé</dt><dd className="v-num">{formatEuro(q.deposit_ttc_cents)}{q.deposit_type === 'percent' ? ` (${formatRate(q.deposit_value)})` : ''}</dd></>}
            </dl>
          </section>
          {(snap.special_conditions || snap.payment_terms) && (
            <section aria-labelledby="q-conds">
              <div className="v-sec-h"><h2 id="q-conds">Conditions</h2><span className="v-meta">reprises sur le PDF</span></div>
              <dl className="v-kv">
                {snap.payment_terms && <><dt>Paiement</dt><dd style={{ whiteSpace: 'pre-line' }}>{snap.payment_terms}</dd></>}
                {snap.special_conditions && <><dt>Particulières</dt><dd style={{ whiteSpace: 'pre-line' }}>{snap.special_conditions}</dd></>}
              </dl>
            </section>
          )}
          {subscription.length > 0 && (
            <section aria-labelledby="q-abo">
              <div className="v-sec-h"><h2 id="q-abo">Abonnement prévu</h2><span className="v-meta">à valider</span></div>
              <ul className="fac-list">{subscription.map((p, i) => <li key={i}><b>{p.designation}</b> · {formatEuro(p.monthly_ht_cents)} {snap.seller.vat_regime === 'franchise' ? '(TVA non applicable)' : 'HT'} par mois{p.months ? ` · ${p.months} mois` : ''}</li>)}</ul>
              <p className="v-sm v-faint">Prévu dans les conditions du devis accepté. Le contrat n’est créé qu’après votre validation ; aucune facture ni aucun prélèvement n’est déclenché (facturation automatique désactivée).</p>
              <Button size="sm" onClick={async () => {
                const start = await confirm({ title: 'Créer le contrat d’abonnement ?', message: `${subscription.map((p) => `${p.designation} : ${formatEuro(p.monthly_ht_cents)} par mois${p.months ? `, ${p.months} mois` : ''}`).join(' ; ')}. Facturation automatique désactivée.`, input: { label: 'Date de début (AAAA-MM-JJ)', required: true, initial: today() }, confirmLabel: 'Créer le contrat' });
                if (typeof start === 'string') await run(() => createSubscriptionFromQuote(ctx.db, q.id, start.trim()), 'Contrat d’abonnement créé (Facturation › Contrats)', { invalidate: [...inv] });
              }}>Créer le contrat d’abonnement…</Button>
            </section>
          )}
          {transform && <InvoicingSection t={transform} />}
          <section aria-labelledby="q-versions">
            <div className="v-sec-h"><h2 id="q-versions">Versions</h2><span className="v-meta">{versions.length}</span></div>
            {versions.length === 0 ? <p className="v-sm v-faint">Aucune version figée : le devis est encore un brouillon.</p> : (
              <ul className="fac-list">
                {versions.map((v) => <li key={v.id}><b>v{v.version}</b>{v.id === q.accepted_version_id ? ' · acceptée' : ''}<span className="v-faint"> · {formatDateTime(v.created_at)} · {v.reason}</span></li>)}
              </ul>
            )}
          </section>
          <section aria-labelledby="q-journal">
            <div className="v-sec-h"><h2 id="q-journal">Journal</h2></div>
            {events.length === 0 ? <p className="v-sm v-faint">Aucun événement.</p> : (
              <ul className="fac-list">{events.slice(0, 8).map((e) => <li key={e.id}>{e.summary}<span className="v-faint"> · {formatDateTime(e.at)}</span></li>)}</ul>
            )}
          </section>
          <p className="v-cap v-faint"><LegacyLink to={`/facturation/devis/${q.id}/modifier`} /> signatures, pièces jointes et historique détaillé.</p>
        </aside>
      </div>
      {preview && <PdfPreviewModal title={`Aperçu — devis ${q.number}`} fileName={`Devis ${q.number} (brouillon).pdf`} generate={() => previewQuotePdf(ctx, q.id)} onClose={() => setPreview(false)} />}
      {transformOpen && transform && <TransformDialog quote={q} state={transform} onClose={() => setTransformOpen(false)} />}
      {email && company.data && (
        <EmailComposer
          context={{ company: company.data, contact: undefined, document: { numero: q.number, objet: q.title, date: q.issue_date, date_validite: q.validity_date, total_ht: q.total_ht_cents, total_ttc: q.total_ttc_cents } }}
          templateKey={q.status === 'accepte' ? 'confirmation_signature' : 'envoi_devis'}
          categories={['Devis']}
          attachmentHint="Joignez le PDF du devis (« Télécharger le PDF ») à votre message : l’ouverture dans la messagerie ne permet pas d’ajouter la pièce jointe automatiquement."
          onClose={() => setEmail(false)}
        />
      )}
    </>
  );
}

function InvoicingSection({ t }: { t: TransformState }) {
  return (
    <section aria-labelledby="q-inv">
      <div className="v-sec-h"><h2 id="q-inv">Facturation</h2></div>
      {t.issued.length === 0 && t.drafts.length === 0 && <p className="v-sm v-faint">Ce devis n’a pas encore été facturé.</p>}
      <ul className="fac-list">
        {t.issued.map((i) => <li key={i.id}><Link className="fac-link" to={`/facturation/factures/${i.id}`}>{i.number}</Link> · {invoiceKindLabel(i.kind)} · {formatEuro(i.total_ttc_cents)}</li>)}
        {t.drafts.map((i) => <li key={i.id}><Link className="fac-link" to={`/facturation/factures/${i.id}`}>Brouillon</Link> · {invoiceKindLabel(i.kind)} · {formatEuro(i.total_ttc_cents)}</li>)}
      </ul>
      {t.project && <p className="v-sm">Projet : <Link className="fac-link" to={`/projets/${t.project.id}`}>{t.project.name}</Link></p>}
    </section>
  );
}

const MODE_LABEL: Record<TransformMode, string> = { totale: 'Facture totale', acompte: 'Facture d’acompte', solde: 'Facture de solde' };

/**
 * Transformation d'un devis accepté (« transformer ») : brouillon de facture
 * (totale, d'acompte ou de solde, calculée par le moteur) et projet facultatif.
 * Rien n'est émis ni envoyé.
 */
function TransformDialog({ quote, state, onClose }: { quote: QuoteFull; state: TransformState; onClose: () => void }) {
  const { ctx, run } = useApp();
  const nav = useNavigate();
  const defMode: TransformMode = state.deposits_ttc_cents > 0 ? 'solde' : quote.deposit_type !== 'none' ? 'acompte' : 'totale';
  const [mode, setMode] = useState<TransformMode>(state.modes.includes(defMode) ? defMode : state.modes[0] ?? 'totale');
  const [depType, setDepType] = useState<DiscountType>(quote.deposit_type === 'amount' ? 'amount' : 'percent');
  const [depInput, setDepInput] = useState(quote.deposit_type === 'percent' ? bpToInput(quote.deposit_value) : quote.deposit_type === 'amount' ? String(quote.deposit_value / 100).replace('.', ',') : '30');
  const [withProject, setWithProject] = useState(false);
  const [projectName, setProjectName] = useState(quote.title || `Projet ${quote.company_name}`);
  const [tpl, setTpl] = useState<number | ''>('');
  const templates = useQ('facturation', ['modeles-projet'], (c) => listProjectTemplates(c.db));
  let depValue = 0;
  let inputError: string | null = null;
  try { depValue = depType === 'percent' ? parsePercent(depInput) : parseEuros(depInput); } catch (e) { inputError = (e as Error).message; }
  const opts = mode === 'acompte' ? { depositType: depType, depositValue: depValue } : {};
  const preview = useQ('facturation', ['apercu-transformation', quote.id, mode, depType, depValue], (c) => previewInvoiceFromQuote(c.db, quote.id, mode, opts), { enabled: !inputError });
  const go = async () => {
    const r = await run(() => transformQuote(ctx.db, quote.id, { mode, ...opts, project: withProject ? { name: projectName, template_id: tpl || null } : null }),
      withProject ? 'Brouillon de facture et projet créés' : 'Brouillon de facture créé', { invalidate: ['facturation', 'finances', 'projets', 'clients'] });
    if (r) nav(`/facturation/factures/${r.invoiceId}`);
  };
  return (
    <Dialog title={`Transformer le devis ${quote.number}`} onClose={onClose} size="lg" footer={<>
      <Button onClick={onClose}>Plus tard</Button>
      <Button variant="primary" disabled={!!inputError || !!preview.error || !state.modes.length || (withProject && !projectName.trim())} onClick={go}>{withProject ? 'Créer le brouillon et le projet' : 'Créer le brouillon'}</Button>
    </>}>
      <div className="v-stack">
        <p className="v-sm v-muted">{quote.company_name} · {formatEuro(quote.total_ht_cents)} HT · accepté le {formatDate(quote.accepted_at)}</p>
        <div className="v-check-l">
          <div className="v-c"><span className="v-chk on" aria-hidden="true">✓</span><span><b>{quote.company_name} est client</b><br /><span className="v-cap v-faint">Passage automatique à l’acceptation : même fiche entreprise, aucun doublon.</span></span></div>
          {quote.opportunity_id && <div className="v-c"><span className="v-chk on" aria-hidden="true">✓</span><span><b>Opportunité passée en « Gagnée »</b><br /><span className="v-cap v-faint">Montant final : celui du devis accepté.</span></span></div>}
        </div>
        <fieldset className="fac-fieldset">
          <legend>Facture à préparer (brouillon)</legend>
          {(['totale', 'acompte', 'solde'] as TransformMode[]).filter((m) => state.modes.includes(m)).map((m) => (
            <label key={m} className="v-row v-sm fac-radio"><input type="radio" name="tr-mode" checked={mode === m} onChange={() => setMode(m)} />{MODE_LABEL[m]}{m === 'solde' && state.deposits_ttc_cents > 0 ? ` (acomptes déjà facturés : ${formatEuro(state.deposits_ttc_cents)}, déduits)` : ''}</label>
          ))}
          {mode === 'acompte' && (
            <div className="v-row v-gap3 fac-dep">
              <div className="v-field"><label htmlFor="tr-dep-type">Acompte</label>
                <select id="tr-dep-type" className="v-select" value={depType} onChange={(e) => { setDepType(e.target.value as DiscountType); setDepInput(''); }}>
                  <option value="percent">En pourcentage</option><option value="amount">Montant TTC</option>
                </select>
              </div>
              <div className="v-field"><label htmlFor="tr-dep-val">{depType === 'percent' ? 'Pourcentage (%)' : 'Montant (€ TTC)'}</label>
                <input id="tr-dep-val" className="v-input" inputMode="decimal" value={depInput} onChange={(e) => setDepInput(e.target.value)} aria-invalid={!!inputError} />
              </div>
            </div>
          )}
          <div className="fac-preview" aria-live="polite">
            {inputError ? <span className="fac-err-t">{inputError}</span>
              : preview.error ? <span className="fac-err-t">{preview.error}</span>
              : preview.data ? <><b>{invoiceKindLabel(preview.data.kind)} : {formatEuro(preview.data.total_ttc_cents)}</b> <span className="v-faint">({formatEuro(preview.data.total_ht_cents)} HT · calcul du moteur de facturation)</span></>
              : <span className="v-faint">Calcul…</span>}
          </div>
        </fieldset>
        <fieldset className="fac-fieldset">
          <legend>Projet</legend>
          {state.project ? (
            <p className="v-sm">Projet déjà créé : <Link className="fac-link" to={`/projets/${state.project.id}`}>{state.project.name}</Link> (aucun doublon).</p>
          ) : <>
            <label className="v-row v-sm"><input type="checkbox" checked={withProject} onChange={(e) => setWithProject(e.target.checked)} />Créer aussi le projet</label>
            {withProject && (
              <div className="v-row v-gap3 fac-dep">
                <div className="v-field fac-f"><label htmlFor="tr-pj-name">Nom du projet</label><input id="tr-pj-name" className="v-input" value={projectName} onChange={(e) => setProjectName(e.target.value)} /></div>
                <div className="v-field fac-f"><label htmlFor="tr-pj-tpl">Modèle</label>
                  <select id="tr-pj-tpl" className="v-select" value={tpl} onChange={(e) => setTpl(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Sans modèle</option>
                    {templates.data?.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.tasks.length} tâches)</option>)}
                  </select>
                </div>
              </div>
            )}
          </>}
        </fieldset>
        <div className="v-banner info" role="note"><span><b>Rien n’est émis ni envoyé.</b> La facture reste un brouillon sans numéro, à vérifier puis émettre. Le numéro définitif n’est attribué qu’à l’émission.</span></div>
      </div>
    </Dialog>
  );
}
