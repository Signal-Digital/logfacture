/**
 * Fiche facture (V2, S-93) : aperçu, émission, paiements, avoir, relance
 * préparée et journal. Toutes les écritures passent par le moteur de
 * facturation existant (numérotation, immuabilité, PDF figé, journal).
 * Aucun envoi : la relance est copiée ou ouverte dans la messagerie du poste,
 * à la main, et seul ce geste est journalisé.
 */
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Copy, Download, Ellipsis, Eye, FileText, Lock, Mail, Send, Trash2, Wallet } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, IconButton, Menu, MenuItem, PageHeader, QueryView } from '../../../ds/components';
import { PdfPreviewModal } from '../../../doc/PdfActions';
import { EmailComposer } from '../../../forms/EmailComposer';
import {
  PAYMENT_METHODS, addPayment, archiveInvoice, checkInvoice, createCreditNote, deleteDraftInvoice, deletePayment, duplicateInvoice, getInvoice,
  invoiceSnapshot, issueInvoice, listReminders, recordReminder, type InvoiceFull,
} from '@/domain/invoices';
import { previewInvoicePdf, storeInvoicePdf } from '@/domain/docgen';
import { invoiceToCii } from '@/domain/facturx';
import { listEvents } from '@/domain/audit';
import { getCompany } from '@/domain/companies';
import { emptyLine } from '@/domain/docCommon';
import { mailtoLink } from '@/domain/emails';
import { REMINDER_LABEL, prepareReminder, type PreparedReminder } from '@/domain/v2/reminders';
import { centsToInput, parseEuros } from '@/lib/money';
import { addDays, formatDate, formatDateTime, formatEuro, today } from '@/lib/format';
import { DocPreview, InvoiceStatusPill, LegacyLink, blankDraft, invoiceKindLabel } from './common';

const INV = ['facturation', 'finances', 'clients', 'accueil', 'objectifs'] as const;

async function loadInvoice(db: Parameters<typeof getInvoice>[0], id: number) {
  const inv = await getInvoice(db, id);
  if (!inv) return null;
  const snap = await invoiceSnapshot(db, id);
  const reminders = await listReminders(db, id);
  const prepared = await prepareReminder(db, id);
  const events = await listEvents(db, { entity: 'facture', id, limit: 30 });
  return { inv, snap, reminders, prepared, events };
}

export function InvoiceRecordPage() {
  const id = Number(useParams().id);
  const data = useQ('facturation', ['facture', id], (c) => loadInvoice(c.db, id));
  return (
    <QueryView q={data} empty={(d) => (d ? null : <EmptyState title="Facture introuvable">Cette facture n’existe pas ou le brouillon a été supprimé. <Link to="/facturation/factures">Retour aux factures</Link></EmptyState>)}>
      {(d) => (blankDraft(d!.inv) ? <Navigate to={`/facturation/factures/${d!.inv.id}/modifier`} replace /> : <InvoiceRecord key={d!.inv.id} {...d!} />)}
    </QueryView>
  );
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadInvoice>>>;

function InvoiceRecord({ inv, snap, reminders, prepared, events }: Loaded) {
  const { ctx, run, confirm, platform, toast, settings } = useApp();
  const nav = useNavigate();
  const [payment, setPayment] = useState(false);
  const [credit, setCredit] = useState(false);
  const [preview, setPreview] = useState(false);
  const [email, setEmail] = useState(false);
  const [issueDate, setIssueDate] = useState(today());
  const [errors, setErrors] = useState<string[]>([]);
  const company = useQ('facturation', ['entreprise', inv.company_id], (c) => getCompany(c.db, inv.company_id));
  const draft = inv.status === 'brouillon';
  const isCredit = inv.kind === 'avoir';
  const open = !isCredit && (inv.status === 'emise' || inv.status === 'partiellement_payee');
  const franchise = snap.seller.vat_regime === 'franchise';
  const label = invoiceKindLabel(inv.kind);
  const title = draft ? `${label} — brouillon` : `${label} ${inv.number}`;

  const issue = async () => {
    const check = await checkInvoice(ctx.db, inv.id, issueDate);
    setErrors(check.errors);
    if (check.errors.length) return;
    const due = inv.due_date ?? addDays(issueDate, settings.payment.default_terms_days);
    const ok = await confirm({
      title: isCredit ? 'Émettre l’avoir' : 'Émettre la facture',
      message: (
        <div className="v-stack">
          <p>Un numéro définitif sera attribué. Le document ne pourra plus être modifié ni supprimé ; toute correction se fera par avoir.</p>
          <p>Date d’émission : <b>{formatDate(issueDate)}</b>{isCredit ? '' : <> · échéance : <b>{formatDate(due)}</b></>}</p>
          {check.warnings.length > 0 && <ul className="fac-ul">{check.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </div>
      ),
      confirmLabel: 'Émettre',
    });
    if (!ok) return;
    await run(async () => {
      const s = await issueInvoice(ctx.db, inv.id, { issueDate, dueDate: isCredit ? undefined : due });
      await storeInvoicePdf(ctx, inv.id);
      return s;
    }, 'Document émis : numéro attribué, PDF figé', { invalidate: [...INV] });
  };

  const pdfPath = async () => inv.pdf_path ?? (await storeInvoicePdf(ctx, inv.id)).path;
  const fileName = `${isCredit ? 'Avoir' : 'Facture'} ${inv.number}.pdf`;
  const openPdf = () => run(async () => { await platform.openManagedFile(await pdfPath()); }, undefined, { invalidate: ['facturation'] });
  const savePdf = () => run(async () => {
    const saved = await platform.saveFile(fileName, await ctx.files.read(await pdfPath()), { label: 'PDF', extensions: ['pdf'] });
    if (saved) toast(`PDF exporté : ${saved}`, 'success');
  }, undefined, { invalidate: ['facturation'] });
  const exportXml = () => run(async () => {
    const xml = invoiceToCii(await invoiceSnapshot(ctx.db, inv.id));
    const p = await platform.saveFile(`${inv.number}-factur-x.xml`, new TextEncoder().encode(xml), { label: 'XML', extensions: ['xml'] });
    if (p) toast('XML exporté (préparation Factur-X, non validé par un outil officiel).', 'success');
  });

  return (
    <>
      <PageHeader
        title={title}
        sub={<span className="v-row v-wrap">
          <InvoiceStatusPill status={inv.display_status} daysLate={inv.balance.days_late} />
          <Link className="fac-link" to={`/clients/${inv.company_id}`}>{inv.company_name}</Link>
          {inv.issue_date && <><span className="v-faint">·</span>émise le {formatDate(inv.issue_date)}</>}
          {inv.due_date && !isCredit && <><span className="v-faint">·</span>échéance {formatDate(inv.due_date)}</>}
          {inv.quote_id && <><span className="v-faint">·</span><Link className="fac-link" to={`/facturation/devis/${inv.quote_id}`}>devis {inv.quote_number}</Link></>}
          {inv.credited_invoice_id && <><span className="v-faint">·</span>rectifie <Link className="fac-link" to={`/facturation/factures/${inv.credited_invoice_id}`}>{inv.credited_invoice_number}</Link></>}
        </span>}
        actions={<>
          <Menu label="Plus d’actions sur la facture" width={320} trigger={(p) => <Button variant="ghost" aria-label="Plus d’actions" icon={<Ellipsis size={16} aria-hidden="true" />} {...p} />}>
            {(close) => <>
              {draft && <MenuItem onSelect={() => { close(); nav(`/facturation/factures/${inv.id}/modifier`); }}>Modifier le contenu (ancienne interface)</MenuItem>}
              {draft && <MenuItem onSelect={async () => { close(); if (await confirm({ title: 'Supprimer le brouillon', message: 'Ce brouillon n’a pas de numéro : sa suppression ne crée pas de trou dans la numérotation.', danger: true, confirmLabel: 'Supprimer' })) { const ok = await run(async () => { await deleteDraftInvoice(ctx.db, inv.id); return true; }, 'Brouillon supprimé', { invalidate: ['facturation', 'finances'] }); if (ok) nav('/facturation/factures'); } }}>Supprimer le brouillon</MenuItem>}
              {!draft && <MenuItem onSelect={() => { close(); setEmail(true); }}>Préparer l’email d’envoi</MenuItem>}
              {!draft && !isCredit && inv.status !== 'annulee' && <MenuItem onSelect={() => { close(); setCredit(true); }}>Créer un avoir (rectifier ou annuler)</MenuItem>}
              {!isCredit && <MenuItem onSelect={async () => { close(); const nid = await run(() => duplicateInvoice(ctx.db, inv.id), 'Brouillon créé', { invalidate: ['facturation'] }); if (nid) nav(`/facturation/factures/${nid}`); }}>Dupliquer en brouillon</MenuItem>}
              {!draft && <MenuItem onSelect={() => { close(); exportXml(); }}>Exporter le XML (préparation Factur-X)</MenuItem>}
              {!draft && <MenuItem onSelect={() => { close(); run(() => archiveInvoice(ctx.db, inv.id, !inv.archived_at), inv.archived_at ? 'Désarchivée' : 'Archivée', { invalidate: ['facturation'] }); }}>{inv.archived_at ? 'Désarchiver' : 'Archiver'}</MenuItem>}
            </>}
          </Menu>
          {draft ? <>
            <Button icon={<Eye size={16} aria-hidden="true" />} onClick={() => setPreview(true)}>Aperçu PDF</Button>
            <input type="date" className="v-input" value={issueDate} max={today()} onChange={(e) => setIssueDate(e.target.value)} aria-label="Date d’émission" title="Date d’émission" />
            <Button variant="primary" icon={<Send size={16} aria-hidden="true" />} onClick={issue}>Émettre</Button>
          </> : <>
            <Button icon={<FileText size={16} aria-hidden="true" />} onClick={openPdf}>Ouvrir le PDF</Button>
            <Button icon={<Download size={16} aria-hidden="true" />} onClick={savePdf}>Télécharger le PDF</Button>
            {open && <Button variant="primary" icon={<Wallet size={16} aria-hidden="true" />} onClick={() => setPayment(true)}>Enregistrer un paiement</Button>}
          </>}
        </>}
      />
      {errors.length > 0 && (
        <div className="v-banner warn" role="alert">
          <div>
            <b>Émission impossible pour le moment</b>
            <ul className="fac-ul">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
            {errors.some((e) => e.startsWith('Paramètres')) && <Link className="fac-link" to="/parametres/facturation">Compléter les paramètres</Link>}
          </div>
        </div>
      )}
      <div className="v-grid-2b">
        <section aria-label="Document">
          {draft && inv.lines.length === 0 ? (
            <EmptyState title="Ce brouillon est vide" action={<Button onClick={() => nav(`/facturation/factures/${inv.id}/modifier`)}>Ajouter des lignes</Button>}>
              Les lignes se saisissent dans l’éditeur de facture (ancienne interface).
            </EmptyState>
          ) : <DocPreview snap={snap} draft={draft} />}
          <div className="v-cap v-faint v-row fac-note">
            {draft
              ? <>Brouillon sans numéro ni valeur légale · <Link className="fac-link" to={`/facturation/factures/${inv.id}/modifier`}>modifier le contenu</Link> (ancienne interface)</>
              : <><Lock size={12} aria-hidden="true" />Document émis : non modifiable. Une correction passe par un avoir. Le PDF enregistré fait foi.</>}
          </div>
          {!draft && (
            <details className="v-adv-block fac-adv">
              <summary>Détails techniques</summary>
              <dl className="v-kv">
                <dt>Émise le</dt><dd>{formatDateTime(inv.issued_at)}</dd>
                <dt>Empreinte du PDF</dt><dd className="fac-mono">{inv.pdf_sha256 ?? 'générée à la première ouverture'}</dd>
                <dt>Factur-X</dt><dd>export XML de préparation, profil à vérifier avant la mise en production</dd>
              </dl>
            </details>
          )}
        </section>
        <aside className="v-stack-l">
          <section className="fac-amounts" aria-labelledby="i-amounts">
            <div className="v-sec-h"><h2 id="i-amounts">Montants</h2></div>
            <dl className="v-kv">
              <dt>Total HT</dt><dd className="v-num">{formatEuro(inv.totals.total_ht_cents)}</dd>
              <dt>TVA</dt><dd className="v-num">{franchise ? 'non applicable' : formatEuro(inv.totals.total_vat_cents)}</dd>
              <dt>{isCredit ? 'Montant de l’avoir' : franchise ? 'Net à payer' : 'Total TTC'}</dt><dd className="v-num v-strong">{formatEuro(inv.totals.total_ttc_cents)}</dd>
              {!isCredit && !draft && <>
                <dt>Payé</dt><dd className="v-num fac-ok-t">{formatEuro(inv.balance.paid_cents)}</dd>
                {inv.balance.credited_cents > 0 && <><dt>Avoirs</dt><dd className="v-num">−{formatEuro(inv.balance.credited_cents)}</dd></>}
                <dt>Reste dû</dt><dd className={`v-num big ${inv.balance.overdue ? 'fac-err-t' : ''}`} data-testid="reste-du">{formatEuro(Math.max(0, inv.balance.due_cents))}</dd>
                {inv.balance.due_cents < 0 && <><dt>Trop-perçu</dt><dd className="v-num fac-err-t">{formatEuro(-inv.balance.due_cents)} à rembourser</dd></>}
              </>}
            </dl>
            {franchise && <p className="v-cap v-faint">{snap.seller.franchise_mention || 'TVA non applicable, art. 293 B du CGI'}</p>}
          </section>
          {!isCredit && !draft && (
            <section aria-labelledby="i-pay">
              <div className="v-sec-h"><h2 id="i-pay">Paiements</h2><span className="v-meta">{inv.payments.length}</span></div>
              {inv.payments.length === 0 ? <p className="v-sm v-faint">Aucun paiement enregistré.</p> : (
                <ul className="fac-list">
                  {inv.payments.map((p) => (
                    <li key={p.id} className="v-row">
                      <span><b className="v-num">{formatEuro(p.amount_cents)}</b> · {formatDate(p.paid_at)} · {PAYMENT_METHODS.find((m) => m.key === p.method)?.label ?? p.method}{p.reference ? ` · ${p.reference}` : ''}</span>
                      <span className="v-sp" />
                      <IconButton label={`Supprimer le paiement de ${formatEuro(p.amount_cents)} du ${formatDate(p.paid_at)}`} onClick={async () => {
                        const reason = await confirm({ title: 'Supprimer ce paiement', message: 'La suppression est tracée dans le journal. Utilisez-la pour corriger une erreur de saisie ou un chèque rejeté.', input: { label: 'Motif', required: true }, danger: true, confirmLabel: 'Supprimer' });
                        if (reason) await run(() => deletePayment(ctx.db, p.id, reason), 'Paiement supprimé', { invalidate: [...INV] });
                      }}><Trash2 size={14} aria-hidden="true" /></IconButton>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {inv.credit_notes.length > 0 && (
            <section aria-labelledby="i-avoirs">
              <div className="v-sec-h"><h2 id="i-avoirs">Avoirs liés</h2></div>
              <ul className="fac-list">{inv.credit_notes.map((c) => <li key={c.id}><Link className="fac-link" to={`/facturation/factures/${c.id}`}>{c.number ?? 'Brouillon d’avoir'}</Link> · −{formatEuro(c.total_ttc_cents)}</li>)}</ul>
            </section>
          )}
          {!isCredit && !draft && <RemindersSection inv={inv} prepared={prepared} history={reminders} />}
          <section aria-labelledby="i-journal">
            <div className="v-sec-h"><h2 id="i-journal">Journal</h2></div>
            {events.length === 0 ? <p className="v-sm v-faint">Aucun événement.</p> : (
              <ul className="fac-list">{events.slice(0, 8).map((e) => <li key={e.id}>{e.summary}<span className="v-faint"> · {formatDateTime(e.at)}</span></li>)}</ul>
            )}
          </section>
          <p className="v-cap v-faint"><LegacyLink to={`/facturation/factures/${inv.id}/modifier`} /> historique détaillé et relances avant échéance.</p>
        </aside>
      </div>
      {payment && <PaymentDialog inv={inv} onClose={() => setPayment(false)} />}
      {credit && <CreditNoteDialog inv={inv} onClose={() => setCredit(false)} />}
      {preview && <PdfPreviewModal title="Aperçu (brouillon)" fileName="Facture (brouillon).pdf" generate={() => previewInvoicePdf(ctx, inv.id)} onClose={() => setPreview(false)} />}
      {email && company.data && (
        <EmailComposer
          context={{ company: company.data, document: { numero: inv.number, objet: inv.title, date: inv.issue_date, date_echeance: inv.due_date, total_ttc: inv.total_ttc_cents, reste_du: inv.balance.due_cents } }}
          templateKey="envoi_facture"
          categories={['Factures']}
          attachmentHint="Joignez le PDF (« Télécharger le PDF ») à votre message."
          onClose={() => setEmail(false)}
        />
      )}
    </>
  );
}

/**
 * Relance préparée (AC-FAC-06) : texte issu du modèle « Relances de paiement »,
 * modifiable, puis copié ou ouvert dans la messagerie du poste par la
 * personne. Signal Desk n'envoie rien et ne prétend jamais avoir envoyé.
 */
function RemindersSection({ inv, prepared, history }: { inv: InvoiceFull; prepared: PreparedReminder | null; history: { id: number; level: keyof typeof REMINDER_LABEL; channel: string; subject: string; created_at: string }[] }) {
  const { ctx, run, platform } = useApp();
  const [to, setTo] = useState(prepared?.to ?? '');
  const [subject, setSubject] = useState(prepared?.subject ?? '');
  const [body, setBody] = useState(prepared?.body ?? '');
  const record = (channel: 'copie' | 'messagerie') => recordReminder(ctx.db, inv.id, prepared!.level, channel, subject, body);
  return (
    <section aria-labelledby="i-rel">
      <div className="v-sec-h"><h2 id="i-rel">Relances</h2>{prepared && <span className="v-meta">niveau suggéré : {REMINDER_LABEL[prepared.level].toLowerCase()}</span>}</div>
      {history.length > 0 && (
        <ul className="fac-list">
          {history.map((r) => <li key={r.id}>{REMINDER_LABEL[r.level] ?? r.level} · {r.channel === 'copie' ? 'texte copié' : r.channel === 'messagerie' ? 'ouverte dans la messagerie' : 'envoyée par SMTP'}<span className="v-faint"> · {formatDateTime(r.created_at)}</span></li>)}
        </ul>
      )}
      {!prepared ? (
        <p className="v-sm v-faint">{inv.balance.due_cents > 0 && (inv.status === 'emise' || inv.status === 'partiellement_payee') ? `Pas de relance à préparer avant l’échéance du ${formatDate(inv.due_date)}.` : 'Aucune relance nécessaire.'}</p>
      ) : (
        <div className="fac-draft-box">
          <div className="v-cap v-faint">{REMINDER_LABEL[prepared.level]} · modèle « {prepared.template_name} » · sans IA</div>
          <div className="v-stack">
            <div className="v-field"><label htmlFor="rel-to">Destinataire</label><input id="rel-to" className="v-input" type="email" value={to} onChange={(e) => setTo(e.target.value)} /></div>
            <div className="v-field"><label htmlFor="rel-subject">Objet</label><input id="rel-subject" className="v-input" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div className="v-field"><label htmlFor="rel-body">Message</label><textarea id="rel-body" className="v-textarea" value={body} onChange={(e) => setBody(e.target.value)} /></div>
            {prepared.missing.length > 0 && <p className="v-cap fac-warn-t">Champs non remplis : {prepared.missing.join(', ')}</p>}
            <div className="v-row v-wrap">
              <Button size="sm" icon={<Copy size={14} aria-hidden="true" />} onClick={() => run(async () => { await platform.copyText(`${subject}\n\n${body}`); await record('copie'); }, 'Texte copié · relance journalisée (Signal Desk n’envoie rien)', { invalidate: ['facturation'] })}>Copier le texte</Button>
              <span className="v-sp" />
              <Button size="sm" variant="secondary" icon={<Mail size={14} aria-hidden="true" />} disabled={!to} onClick={() => run(async () => { await platform.openUrl(mailtoLink(to, subject, body)); await record('messagerie'); }, 'Relance ouverte dans votre messagerie : envoyez-la depuis celle-ci', { invalidate: ['facturation'] })}>Ouvrir dans la messagerie</Button>
            </div>
          </div>
          <p className="v-cap v-faint">Préparée automatiquement, jamais envoyée sans votre clic : l’envoi se fait depuis votre messagerie.</p>
        </div>
      )}
    </section>
  );
}

function PaymentDialog({ inv, onClose }: { inv: InvoiceFull; onClose: () => void }) {
  const { ctx, run, settings } = useApp();
  const methods = PAYMENT_METHODS.filter((m) => settings.payment.methods.find((x) => x.key === m.key)?.enabled !== false);
  const [amount, setAmount] = useState(centsToInput(Math.max(0, inv.balance.due_cents)));
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState(methods[0]?.key ?? 'virement');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  let cents = 0;
  let err: string | null = null;
  try { cents = parseEuros(amount); } catch (e) { err = (e as Error).message; }
  const remaining = inv.balance.due_cents - cents;
  const save = async () => {
    const ok = await run(async () => { await addPayment(ctx.db, inv.id, { amount_cents: cents, paid_at: date, method, reference, notes }); return true; }, 'Paiement enregistré', { invalidate: [...INV] });
    if (ok) onClose();
  };
  return (
    <Dialog title={`Paiement — ${invoiceKindLabel(inv.kind).toLowerCase()} ${inv.number}`} onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!!err || cents <= 0} onClick={save}>Enregistrer</Button></>}>
      <div className="v-stack">
        <p className="v-sm v-muted">Reste dû : <b className="v-num">{formatEuro(inv.balance.due_cents)}</b></p>
        <div className="v-row v-gap3">
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="pay-amount">Montant reçu (€)</label><input id="pay-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!err} data-autofocus /></div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="pay-date">Date de réception</label><input id="pay-date" type="date" className="v-input" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} /></div>
        </div>
        <div className="v-row v-gap3">
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="pay-method">Moyen de paiement</label>
            <select id="pay-method" className="v-select" value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>
          </div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="pay-ref">Référence</label><input id="pay-ref" className="v-input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="N° de chèque, libellé du virement" /></div>
        </div>
        <div className="v-field"><label htmlFor="pay-note">Note</label><input id="pay-note" className="v-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <p className="v-sm" aria-live="polite">{err ? <span className="fac-err-t">{err}</span> : cents > 0 && remaining > 0 ? <>Paiement partiel : il restera <b className="v-num">{formatEuro(remaining)}</b> à encaisser.</> : cents > 0 && remaining === 0 ? 'La facture sera soldée.' : null}</p>
        {method === 'especes' && <p className="v-cap fac-warn-t">Paiement en espèces : plafonné par la loi (montant à vérifier selon votre situation).</p>}
      </div>
    </Dialog>
  );
}

function CreditNoteDialog({ inv, onClose }: { inv: InvoiceFull; onClose: () => void }) {
  const { ctx, run } = useApp();
  const nav = useNavigate();
  const [mode, setMode] = useState<'total' | 'partiel'>(inv.balance.credited_cents > 0 ? 'partiel' : 'total');
  const [reason, setReason] = useState('');
  const go = async () => {
    const id = await run(() => createCreditNote(ctx.db, inv.id, {
      mode, reason,
      lines: mode === 'partiel' ? [{ ...emptyLine(inv.lines.find((l) => l.kind === 'item')?.vat_rate_bp ?? 0), designation: `Rectification facture ${inv.number}` }] : undefined,
    }), 'Brouillon d’avoir créé', { invalidate: ['facturation'] });
    if (id) nav(mode === 'partiel' ? `/facturation/factures/${id}/modifier` : `/facturation/factures/${id}`);
  };
  return (
    <Dialog title={`Avoir sur la facture ${inv.number}`} onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!reason.trim()} onClick={go}>Préparer l’avoir</Button></>}>
      <div className="v-stack">
        <p className="v-sm v-muted">Une facture émise ne se modifie pas et ne se supprime pas : un avoir, numéroté dans sa propre série, la rectifie totalement ou partiellement. L’avoir est préparé en brouillon, puis émis par vous.</p>
        <fieldset className="fac-fieldset">
          <legend>Type d’avoir</legend>
          <label className="v-row v-sm fac-radio"><input type="radio" name="av-mode" checked={mode === 'total'} disabled={inv.balance.credited_cents > 0} onChange={() => setMode('total')} />Avoir total (annule la facture : {formatEuro(inv.total_ttc_cents)})</label>
          <label className="v-row v-sm fac-radio"><input type="radio" name="av-mode" checked={mode === 'partiel'} onChange={() => setMode('partiel')} />Avoir partiel (lignes à saisir dans l’éditeur)</label>
        </fieldset>
        <div className="v-field"><label htmlFor="av-reason">Motif (obligatoire)</label><input id="av-reason" className="v-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Erreur de prix, prestation annulée, geste commercial…" data-autofocus /></div>
        {inv.balance.paid_cents > 0 && <p className="v-cap fac-warn-t">Cette facture a déjà reçu {formatEuro(inv.balance.paid_cents)} : l’avoir pourra générer un trop-perçu à rembourser.</p>}
      </div>
    </Dialog>
  );
}
