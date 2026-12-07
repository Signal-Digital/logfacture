/**
 * Espace « Contrats et signatures » : contrats de prestation (PDF que vous
 * importez) et devis à faire signer, réunis au même endroit.
 *
 * Signature : sur place dans Signal Desk (devis, signature électronique
 * simple), ou hors de Signal Desk avec enregistrement du PDF signé. La
 * signature à distance par un prestataire (DocuSign) viendra se brancher ici.
 */
import type { Db } from '@/lib/db';
import { BusinessError, assert, type Ctx } from './context';
import { logEvent } from './audit';
import { createActivity } from './activities';
import { storeDocument } from './documents';
import { acceptQuote } from './quotes';
import { getAllSettings, getSetting, setSetting } from './settings';
import { createContract } from './contracts';
import { addMonths, today } from '@/lib/format';
import { buildContract, validateParams, type ContractClient, type ContractDoc, type ContractOffer, type ContractParams } from './contractTemplate';

export type AgreementStatus = 'brouillon' | 'a_signer' | 'signe' | 'refuse' | 'annule';

export const AGREEMENT_STATUS: Record<AgreementStatus, { label: string; tone: string }> = {
  brouillon: { label: 'À envoyer', tone: 'neutral' },
  a_signer: { label: 'En attente de signature', tone: 'warning' },
  signe: { label: 'Signé', tone: 'success' },
  refuse: { label: 'Refusé', tone: 'danger' },
  annule: { label: 'Annulé', tone: 'neutral' },
};

export interface Agreement {
  id: number;
  title: string;
  company_id: number;
  quote_id: number | null;
  document_id: number;
  signed_document_id: number | null;
  status: AgreementStatus;
  signature_channel: string | null;
  signer_name: string | null;
  signer_email: string | null;
  sent_at: string | null;
  signed_at: string | null;
  notes: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  data: string | null;
  periodic_contract_id: number | null;
}

function isPdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
}

export async function createAgreement(
  ctx: Ctx,
  input: { title: string; companyId: number; quoteId?: number | null; file: { name: string; bytes: Uint8Array }; signerName?: string; signerEmail?: string; notes?: string },
): Promise<number> {
  if (!input.title.trim()) throw new BusinessError('Indiquez le titre du contrat.');
  if (!isPdf(input.file.bytes)) throw new BusinessError('Le contrat doit être un fichier PDF.');
  if (input.signerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.signerEmail.trim())) throw new BusinessError('Adresse email du signataire invalide.');
  const company = await ctx.db.get<{ name: string }>('SELECT name FROM companies WHERE id = ?', [input.companyId]);
  assert(company, 'Client introuvable.');
  const doc = await storeDocument(ctx, { title: input.title.trim(), docType: 'contrat', fileName: input.file.name, bytes: input.file.bytes, companyId: input.companyId, quoteId: input.quoteId ?? null, locked: true });
  const r = await ctx.db.run(
    'INSERT INTO agreements (title, company_id, quote_id, document_id, signer_name, signer_email, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [input.title.trim(), input.companyId, input.quoteId ?? null, doc.id, input.signerName?.trim() || null, input.signerEmail?.trim() || null, input.notes?.trim() || null],
  );
  await logEvent(ctx.db, { entity: 'contrat', id: r.lastInsertId, action: 'creation', summary: `Contrat créé : ${input.title.trim()}`, companyId: input.companyId });
  return r.lastInsertId;
}

export async function getAgreement(db: Db, id: number): Promise<Agreement | undefined> {
  return db.get<Agreement>('SELECT * FROM agreements WHERE id = ?', [id]);
}

/** Le contrat a été envoyé au client pour signature (par vous). */
export async function markAgreementSent(db: Db, id: number, channel = 'email'): Promise<void> {
  const a = await getAgreement(db, id);
  assert(a, 'Contrat introuvable.');
  if (!['brouillon', 'a_signer'].includes(a.status)) throw new BusinessError('Ce contrat ne peut plus être envoyé.');
  await db.run("UPDATE agreements SET status = 'a_signer', signature_channel = ?, sent_at = COALESCE(sent_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [channel, id]);
  await logEvent(db, { entity: 'contrat', id, action: 'envoi', summary: `Contrat envoyé pour signature : ${a.title}`, companyId: a.company_id });
}

/**
 * Contrat signé (hors de Signal Desk) : le PDF signé est conservé et verrouillé.
 * Si demandé, le devis lié passe à « Accepté » (le prospect devient client).
 */
export async function markAgreementSigned(
  ctx: Ctx,
  id: number,
  opts: { signedFile?: { name: string; bytes: Uint8Array }; acceptLinkedQuote?: boolean; note?: string; createBilling?: boolean } = {},
): Promise<void> {
  const a = await getAgreement(ctx.db, id);
  assert(a, 'Contrat introuvable.');
  if (a.status === 'signe') return;
  if (a.status === 'annule' || a.status === 'refuse') throw new BusinessError('Ce contrat est annulé ou refusé.');
  let signedDocId: number | null = null;
  if (opts.signedFile) {
    if (!isPdf(opts.signedFile.bytes)) throw new BusinessError('Le contrat signé doit être un fichier PDF.');
    const doc = await storeDocument(ctx, { title: `${a.title} (signé)`, docType: 'contrat', fileName: opts.signedFile.name, bytes: opts.signedFile.bytes, companyId: a.company_id, quoteId: a.quote_id, parentId: a.document_id, locked: true });
    signedDocId = doc.id;
  }
  await ctx.db.tx(async (t) => {
    await t.run("UPDATE agreements SET status = 'signe', signed_document_id = COALESCE(?, signed_document_id), signed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [signedDocId, id]);
    await createActivity(t, { type: 'note', title: `Contrat signé : ${a.title}`, notes: opts.note ?? null, company_id: a.company_id });
    await logEvent(t, { entity: 'contrat', id, action: 'signature', summary: `Contrat signé : ${a.title}`, companyId: a.company_id });
  });
  if (opts.createBilling) await createBillingFromAgreement(ctx.db, id);
  if (opts.acceptLinkedQuote && a.quote_id) {
    const q = await ctx.db.get<{ status: string }>('SELECT status FROM quotes WHERE id = ?', [a.quote_id]);
    if (q && ['envoye', 'attente_signature'].includes(q.status)) await acceptQuote(ctx.db, a.quote_id, { via: 'manuel', note: `contrat « ${a.title} » signé` });
  }
}

export async function setAgreementStatus(db: Db, id: number, status: 'refuse' | 'annule', reason = ''): Promise<void> {
  const a = await getAgreement(db, id);
  assert(a, 'Contrat introuvable.');
  if (a.status === 'signe') throw new BusinessError('Un contrat signé ne peut pas être annulé ici.');
  await db.run("UPDATE agreements SET status = ?, notes = CASE WHEN ? <> '' THEN trim(COALESCE(notes, '') || char(10) || ?) ELSE notes END, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [status, reason, reason, id]);
  await logEvent(db, { entity: 'contrat', id, action: status, summary: `Contrat ${status === 'refuse' ? 'refusé' : 'annulé'} : ${a.title}${reason ? ` (${reason})` : ''}`, companyId: a.company_id });
}

// ---------- Vue unifiée devis + contrats ----------

export interface SignatureItem {
  kind: 'devis' | 'contrat';
  id: number;
  title: string;
  company_id: number;
  company_name: string;
  amount_cents: number | null;
  status: string;
  status_label: string;
  tone: string;
  pending: boolean;
  signed: boolean;
  sent_at: string | null;
  signed_at: string | null;
  document_id: number | null;
  signed_document_id: number | null;
}

const QUOTE_LABEL: Record<string, { label: string; tone: string }> = {
  envoye: { label: 'Envoyé, à faire signer', tone: 'info' },
  attente_signature: { label: 'En attente de signature', tone: 'warning' },
  accepte: { label: 'Signé / accepté', tone: 'success' },
};

export async function listSignatureItems(db: Db, view: 'a_signer' | 'signes' | 'tous' = 'a_signer'): Promise<SignatureItem[]> {
  const quotes = await db.all<any>(
    `SELECT q.id, q.number, q.title, q.status, q.total_ht_cents, q.sent_at, q.accepted_at, q.company_id, c.name AS company_name, q.external_ref,
            (SELECT d.id FROM documents d WHERE d.quote_id = q.id AND d.doc_type = 'devis_signe' ORDER BY d.id DESC LIMIT 1) AS signed_doc
     FROM quotes q JOIN companies c ON c.id = q.company_id
     WHERE q.status IN ('envoye','attente_signature','accepte') AND q.archived_at IS NULL
     ORDER BY COALESCE(q.accepted_at, q.sent_at) DESC LIMIT 300`,
  );
  const agreements = await db.all<any>(
    `SELECT a.*, c.name AS company_name, q.total_ht_cents FROM agreements a JOIN companies c ON c.id = a.company_id LEFT JOIN quotes q ON q.id = a.quote_id
     WHERE a.archived_at IS NULL ORDER BY COALESCE(a.signed_at, a.sent_at, a.created_at) DESC LIMIT 300`,
  );
  const items: SignatureItem[] = [
    ...quotes.map((q) => ({
      kind: 'devis' as const, id: q.id, title: `Devis ${q.number}${q.title ? ` — ${q.title}` : ''}`, company_id: q.company_id, company_name: q.company_name,
      amount_cents: q.total_ht_cents, status: q.status, status_label: QUOTE_LABEL[q.status].label, tone: QUOTE_LABEL[q.status].tone,
      pending: q.status !== 'accepte', signed: q.status === 'accepte', sent_at: q.sent_at, signed_at: q.accepted_at, document_id: null, signed_document_id: q.signed_doc,
    })),
    ...agreements.map((a) => ({
      kind: 'contrat' as const, id: a.id, title: a.title, company_id: a.company_id, company_name: a.company_name, amount_cents: a.total_ht_cents ?? agreementParams(a)?.priceCents ?? null,
      status: a.status, status_label: AGREEMENT_STATUS[a.status as AgreementStatus].label, tone: AGREEMENT_STATUS[a.status as AgreementStatus].tone,
      pending: a.status === 'brouillon' || a.status === 'a_signer', signed: a.status === 'signe', sent_at: a.sent_at, signed_at: a.signed_at, document_id: a.document_id, signed_document_id: a.signed_document_id,
    })),
  ];
  const filtered = view === 'a_signer' ? items.filter((i) => i.pending) : view === 'signes' ? items.filter((i) => i.signed) : items;
  return filtered.sort((a, b) => (b.signed_at ?? b.sent_at ?? '').localeCompare(a.signed_at ?? a.sent_at ?? ''));
}

// ---------- Trame de contrat ----------

/** Coordonnées du client reprises de sa fiche (et de son contact principal). */
export async function clientForContract(db: Db, companyId: number): Promise<ContractClient> {
  const c = await db.get<any>('SELECT * FROM companies WHERE id = ?', [companyId]);
  assert(c, 'Client introuvable.');
  const k = await db.get<any>('SELECT first_name, last_name, job_title, email FROM contacts WHERE company_id = ? AND archived_at IS NULL ORDER BY is_primary DESC, id LIMIT 1', [companyId]);
  const address = [c.address_line1, c.address_line2, [c.postal_code, c.city].filter(Boolean).join(' ')].filter((x: string | null) => x && String(x).trim()).join(', ');
  const rep = k ? [k.first_name, k.last_name].filter(Boolean).join(' ') + (k.job_title ? `, ${k.job_title}` : '') : '';
  return { name: c.name, address, siret: c.siret || c.siren || '', representative: rep, email: (k?.email || c.email || '') as string };
}

/** Prestations et prix repris d'un devis (désignations des lignes, total HT). */
export async function servicesFromQuote(db: Db, quoteId: number): Promise<{ services: string[]; priceCents: number; title: string }> {
  const q = await db.get<{ title: string; total_ht_cents: number }>('SELECT title, total_ht_cents FROM quotes WHERE id = ?', [quoteId]);
  assert(q, 'Devis introuvable.');
  const lines = await db.all<{ designation: string; description: string | null; kind: string }>("SELECT designation, description, kind FROM quote_lines WHERE quote_id = ? AND kind = 'item' ORDER BY position, id", [quoteId]);
  return { services: lines.map((l) => (l.description?.trim() ? `${l.designation} : ${l.description.trim().replace(/\s*\n\s*/g, ' ')}` : l.designation)), priceCents: q.total_ht_cents, title: q.title };
}

export async function contractDoc(db: Db, params: ContractParams): Promise<ContractDoc> {
  const s = await getAllSettings(db);
  return buildContract(params, s.company, s.vat);
}

async function logoOf(ctx: Ctx): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg' } | null> {
  const path = (await getSetting(ctx.db, 'company')).logo_path;
  if (!path || !(await ctx.files.exists(path))) return null;
  return { bytes: await ctx.files.read(path), kind: /\.jpe?g$/i.test(path) ? 'jpg' : 'png' };
}

/** Aperçu PDF (rien n'est enregistré). */
export async function previewContractPdf(ctx: Ctx, params: ContractParams): Promise<{ pdf: Uint8Array; doc: ContractDoc }> {
  const { renderContractPdf } = await import('@/pdf/contract');
  const doc = await contractDoc(ctx.db, params);
  const company = await getSetting(ctx.db, 'company');
  return { pdf: await renderContractPdf(doc, { logo: await logoOf(ctx), tradeName: company.trade_name }), doc };
}

/** Génère le contrat depuis la trame : PDF verrouillé + contrat « à envoyer » dans l'espace Contrats. */
export async function generateAgreement(ctx: Ctx, input: { companyId: number; quoteId?: number | null; params: ContractParams }): Promise<number> {
  const errors = validateParams(input.params);
  if (errors.length) throw new BusinessError(errors[0], errors);
  const { pdf, doc } = await previewContractPdf(ctx, input.params);
  const fileName = `Contrat ${input.params.offerName} - ${input.params.client.name || 'client'} - ${input.params.issueDate}.pdf`;
  const id = await createAgreement(ctx, {
    title: doc.title,
    companyId: input.companyId,
    quoteId: input.quoteId ?? null,
    file: { name: fileName, bytes: pdf },
    signerName: input.params.client.representative.split(',')[0] || undefined,
    signerEmail: input.params.client.email || undefined,
  });
  await ctx.db.run('UPDATE agreements SET data = ? WHERE id = ?', [JSON.stringify(input.params), id]);
  return id;
}

export function agreementParams(a: Pick<Agreement, 'data'>): ContractParams | null {
  try {
    return a.data ? (JSON.parse(a.data) as ContractParams) : null;
  } catch {
    return null;
  }
}

/** Contrat récurrent signé : prépare sa facturation récurrente (« Contrats récurrents »), une seule fois. */
export async function createBillingFromAgreement(db: Db, id: number): Promise<number | null> {
  const a = await getAgreement(db, id);
  assert(a, 'Contrat introuvable.');
  if (a.periodic_contract_id) return a.periodic_contract_id;
  const p = agreementParams(a);
  if (!p || p.kind !== 'recurrent') return null;
  const vat = await getSetting(db, 'vat');
  const start = p.startDate || today();
  const contractId = await createContract(db, {
    company_id: a.company_id,
    title: `${p.offerName} — ${p.client.name}`,
    description: p.services.join('\n'),
    amount_cents: p.priceCents,
    vat_rate_bp: vat.regime === 'franchise' ? 0 : vat.default_rate_bp,
    periodicity: p.periodicity,
    start_date: start,
    next_invoice_date: start,
    renewal_date: addMonths(start, p.engagementMonths),
    termination_terms: p.tacitRenewal ? `Engagement ${p.engagementMonths} mois, reconduction tacite, préavis ${p.noticeMonths} mois` : `Durée ferme de ${p.engagementMonths} mois, sans reconduction tacite`,
    payment_terms_days: p.paymentDays,
    quote_id: a.quote_id,
    notes: `Créé depuis le contrat signé « ${a.title} ».`,
  });
  await db.run('UPDATE agreements SET periodic_contract_id = ? WHERE id = ?', [contractId, id]);
  return contractId;
}

// ---------- Offres préenregistrées ----------

export async function listOffers(db: Db): Promise<ContractOffer[]> {
  return getSetting(db, 'contract_offers');
}

export async function saveOffer(db: Db, params: ContractParams, name: string): Promise<ContractOffer> {
  const offers = await listOffers(db);
  const { client: _c, startDate: _s, issueDate: _i, ...rest } = params;
  void _c; void _s; void _i;
  const id = name.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `offre-${Date.now()}`;
  const offer: ContractOffer = { ...rest, offerName: name.trim() || params.offerName, id };
  await setSetting(db, 'contract_offers', [...offers.filter((o) => o.id !== id), offer]);
  return offer;
}

export async function deleteOffer(db: Db, id: string): Promise<void> {
  const offers = await listOffers(db);
  if (offers.length <= 1) throw new BusinessError('Gardez au moins une offre.');
  await setSetting(db, 'contract_offers', offers.filter((o) => o.id !== id));
}
