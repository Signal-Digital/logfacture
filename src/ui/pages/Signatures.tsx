/**
 * Contrats et signatures : devis à faire signer et contrats de prestation,
 * au même endroit, avec leur suivi.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Ban, CheckCircle2, Eye, FilePlus2, FileSignature, PenLine, Send, Upload } from 'lucide-react';
import { useApp, useData } from '../core/app';
import { Alert, Badge, Button, Card, Empty, Field, Loading, Modal, PageHead, Tabs } from '../components/ui';
import { CompanyPicker } from '../components/inputs';
import { agreementParams, createAgreement, getAgreement, listSignatureItems, markAgreementSent, markAgreementSigned, setAgreementStatus, type SignatureItem } from '@/domain/agreements';
import { createSignatureRequest } from '@/domain/signatures';
import { getDocument } from '@/domain/documents';
import { formatDate, formatEuro } from '@/lib/format';
import type { PickedFile } from '@/platform/types';

type View = 'a_signer' | 'signes' | 'tous';

export function SignaturesPage() {
  const { ctx, run, platform, toast, confirm } = useApp();
  const nav = useNavigate();
  const [view, setView] = useState<View>('a_signer');
  const [creating, setCreating] = useState(false);
  const [signing, setSigning] = useState<SignatureItem | null>(null);
  const { data, loading } = useData((c) => listSignatureItems(c.db, view), [view]);
  const { data: counts } = useData(async (c) => ({ a: (await listSignatureItems(c.db, 'a_signer')).length, s: (await listSignatureItems(c.db, 'signes')).length }), []);

  const openDoc = (docId: number | null) => run(async () => {
    if (!docId) return;
    const d = await getDocument(ctx.db, docId);
    if (d) await platform.openManagedFile(d.file_path);
  });
  const signOnSite = (quoteId: number) => run(async () => {
    const req = await createSignatureRequest(ctx, quoteId);
    await platform.openSignatureWindow(req.token);
    toast('Écran de signature ouvert : faites signer votre client.');
  });

  return (
    <>
      <PageHead
        title="Contrats et signatures"
        subtitle="Vos devis et contrats de prestation à faire signer, et ceux déjà signés"
        actions={<>
          <Button icon={Upload} onClick={() => setCreating(true)}>Importer un PDF</Button>
          <Button variant="accent" icon={FilePlus2} onClick={() => nav('/signatures/nouveau')}>Nouveau contrat</Button>
        </>}
      />
      <div style={{ marginBottom: 16 }}>
        <Alert tone="info" title="Signature à distance (DocuSign) : bientôt">
          Aujourd'hui, un devis se signe <b>sur place</b> dans Signal Desk (écran de signature) ; un contrat se signe hors de Signal Desk, puis vous enregistrez le PDF signé.
          La connexion à <b>DocuSign</b>, pour envoyer contrats et devis en signature par email depuis cet écran, est en préparation : elle nécessite votre compte DocuSign avec accès API.
        </Alert>
      </div>
      <div style={{ marginBottom: 12 }}>
        <Tabs<View> value={view} onChange={setView} tabs={[{ key: 'a_signer', label: 'À faire signer', count: counts?.a || undefined }, { key: 'signes', label: 'Signés', count: counts?.s || undefined }, { key: 'tous', label: 'Tous' }]} />
      </div>
      <Card pad={false}>
        {loading && !data ? <Loading /> : !data?.length ? (
          <Empty icon={FileSignature} title={view === 'a_signer' ? 'Rien en attente de signature' : 'Aucun document'} text={view === 'a_signer' ? 'Les devis envoyés et les contrats à signer apparaissent ici.' : undefined} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Document</th><th>Client</th><th className="num">Montant HT</th><th>Envoyé</th><th>Signé</th><th>Statut</th><th /></tr></thead>
              <tbody>
                {data.map((i) => (
                  <tr key={`${i.kind}-${i.id}`}>
                    <td>
                      <div className="cell-title">{i.kind === 'devis' ? <Link to={`/devis/${i.id}`}>{i.title}</Link> : i.title}</div>
                      <div className="tiny muted">{i.kind === 'devis' ? 'Devis' : 'Contrat de prestation'}</div>
                    </td>
                    <td><Link to={`/entreprises/${i.company_id}`}>{i.company_name}</Link></td>
                    <td className="num">{i.amount_cents != null ? formatEuro(i.amount_cents) : '—'}</td>
                    <td className="small">{formatDate(i.sent_at)}</td>
                    <td className="small">{formatDate(i.signed_at)}</td>
                    <td><Badge tone={i.tone} plain>{i.status_label}</Badge></td>
                    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      {i.kind === 'devis' && i.pending && <Button size="sm" icon={PenLine} onClick={() => signOnSite(i.id)}>Faire signer sur place</Button>}
                      {i.kind === 'devis' && !i.pending && <Button size="sm" variant="ghost" icon={Eye} onClick={() => nav(`/devis/${i.id}`)}>Voir</Button>}
                      {i.kind === 'contrat' && (
                        <>
                          <Button size="sm" variant="ghost" icon={Eye} onClick={() => openDoc(i.signed_document_id ?? i.document_id)}>{i.signed_document_id ? 'PDF signé' : 'PDF'}</Button>
                          {i.status === 'brouillon' && <Button size="sm" icon={Send} onClick={() => run(() => markAgreementSent(ctx.db, i.id), 'Contrat marqué comme envoyé')}>Envoyé</Button>}
                          {i.pending && <Button size="sm" variant="primary" icon={CheckCircle2} onClick={() => setSigning(i)}>Signé</Button>}
                          {i.pending && <Button size="sm" variant="ghost" icon={Ban} aria-label="Annuler ou refusé" onClick={async () => {
                            const r = await confirm({ title: 'Contrat refusé ou annulé', message: 'Le contrat sort de la liste « À faire signer ». Le PDF est conservé.', confirmLabel: 'Confirmer', input: { label: 'Motif (facultatif)' } });
                            if (r !== false) await run(() => setAgreementStatus(ctx.db, i.id, 'refuse', r));
                          }} />}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <NewAgreementModal onClose={() => setCreating(false)} />}
      {signing && <SignedModal item={signing} onClose={() => setSigning(null)} />}
    </>
  );
}

function NewAgreementModal({ onClose }: { onClose: () => void }) {
  const { ctx, run, platform } = useApp();
  const [title, setTitle] = useState('Contrat de prestation');
  const [companyId, setCompanyId] = useState<number | null>(null);
  const [quoteId, setQuoteId] = useState<number | null>(null);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [signerName, setSignerName] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const { data: quotes } = useData(async (c) => (companyId ? c.db.all<any>("SELECT id, number, title, total_ht_cents, status FROM quotes WHERE company_id = ? AND status IN ('envoye','attente_signature','accepte') ORDER BY id DESC", [companyId]) : []), [companyId]);
  const save = async () => {
    const ok = await run(async () => {
      await createAgreement(ctx, { title, companyId: companyId!, quoteId, file: file!, signerName, signerEmail });
      return true;
    }, 'Contrat enregistré');
    if (ok) onClose();
  };
  return (
    <Modal title="Importer un contrat (PDF)" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!companyId || !file || !title.trim()} onClick={save}>Enregistrer</Button></>}>
      <div className="col">
        <Field label="Titre" required><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Client" required><CompanyPicker value={companyId} onChange={(id) => { setCompanyId(id); setQuoteId(null); }} /></Field>
        {companyId && (
          <Field label="Devis lié (facultatif)" help="Le devis passera à « Accepté » quand le contrat sera signé, si vous le souhaitez.">
            <select className="input" value={quoteId ?? ''} onChange={(e) => setQuoteId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Aucun</option>
              {quotes?.map((q) => <option key={q.id} value={q.id}>{q.number}{q.title ? ` — ${q.title}` : ''} ({formatEuro(q.total_ht_cents)} HT)</option>)}
            </select>
          </Field>
        )}
        <Field label="Contrat (PDF)" required help="Votre contrat de prestation rempli, enregistré en PDF depuis Word, Google Docs ou Pages.">
          <div className="row">
            <Button icon={FilePlus2} onClick={async () => { const f = await platform.pickFile({ title: 'Contrat (PDF)', extensions: ['pdf'], label: 'PDF' }); if (f) setFile(f); }}>Choisir le PDF</Button>
            <span className="small muted">{file?.name ?? 'Aucun fichier'}</span>
          </div>
        </Field>
        <div className="grid-2">
          <Field label="Signataire (nom)"><input className="input" value={signerName} onChange={(e) => setSignerName(e.target.value)} /></Field>
          <Field label="Email du signataire"><input className="input" value={signerEmail} onChange={(e) => setSignerEmail(e.target.value)} placeholder="Servira pour la signature à distance" /></Field>
        </div>
      </div>
    </Modal>
  );
}

function SignedModal({ item, onClose }: { item: SignatureItem; onClose: () => void }) {
  const { ctx, run, platform } = useApp();
  const [file, setFile] = useState<PickedFile | null>(null);
  const [accept, setAccept] = useState(true);
  const [billing, setBilling] = useState(true);
  const { data: ag } = useData((c) => getAgreement(c.db, item.id), [item.id]);
  const linked = ag?.quote_id ?? null;
  const params = ag ? agreementParams(ag) : null;
  const recurring = params?.kind === 'recurrent' && !ag?.periodic_contract_id;
  const save = async () => {
    const ok = await run(async () => {
      await markAgreementSigned(ctx, item.id, { signedFile: file ?? undefined, acceptLinkedQuote: accept, createBilling: recurring && billing });
      return true;
    }, 'Contrat signé enregistré');
    if (ok) onClose();
  };
  return (
    <Modal title="Contrat signé" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer la signature</Button></>}>
      <div className="col">
        <div><b>{item.title}</b> — {item.company_name}</div>
        <Field label="PDF signé (recommandé)" help="Le contrat signé par votre client (scan ou PDF signé). Il est conservé et verrouillé.">
          <div className="row">
            <Button icon={FilePlus2} onClick={async () => { const f = await platform.pickFile({ title: 'Contrat signé (PDF)', extensions: ['pdf'], label: 'PDF' }); if (f) setFile(f); }}>Choisir le PDF signé</Button>
            <span className="small muted">{file?.name ?? 'Aucun fichier'}</span>
          </div>
        </Field>
        {linked && <label className="check"><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> Passer le devis lié à « Accepté » (le prospect devient client)</label>}
        {recurring && params && <label className="check"><input type="checkbox" checked={billing} onChange={(e) => setBilling(e.target.checked)} /> Préparer la facturation récurrente ({(params.priceCents / 100).toLocaleString('fr-FR')} € {params.periodicity}, à partir du {params.startDate.split('-').reverse().join('/')}) dans « Contrats récurrents »</label>}
      </div>
    </Modal>
  );
}
