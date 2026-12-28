/** Éléments partagés des écrans Facturation (V2) : statuts, provenance, aperçu HTML d'un document figé. */
import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { Pill } from '../../../ds/components';
import { QUOTE_STATUSES } from '@/domain/quotes';
import { INVOICE_KINDS, INVOICE_STATUSES } from '@/domain/invoices';
import { docTypeLabel, formatLines, totalsRows, type DocSnapshot } from '@/pdf/fields';
import { formatDate } from '@/lib/format';
import './facturation.css';

type Tone = 'ok' | 'warn' | 'err' | 'info' | 'acc' | undefined;
const TONE: Record<string, Tone> = { success: 'ok', warning: 'warn', danger: 'err', info: 'info', accent: 'acc', neutral: undefined, muted: undefined };

export function QuoteStatusPill({ status }: { status: string }) {
  const s = QUOTE_STATUSES.find((x) => x.key === status);
  return <Pill tone={TONE[s?.tone ?? 'neutral']}>{s?.label ?? status}</Pill>;
}

export function InvoiceStatusPill({ status, daysLate }: { status: string; daysLate?: number }) {
  const s = INVOICE_STATUSES.find((x) => x.key === status);
  return <Pill tone={TONE[s?.tone ?? 'neutral']}>{s?.label ?? status}{status === 'en_retard' && daysLate ? ` · ${daysLate} j` : ''}</Pill>;
}

export const invoiceKindLabel = (k: string) => INVOICE_KINDS.find((x) => x.key === k)?.label ?? k;

/** Provenance d'un chiffre : Réel (documents et paiements), Saisi (manuel), Estimation (calcul, jamais garanti). */
export function Prov({ t }: { t: 'r' | 's' | 'e' }) {
  const [label, help] = t === 'r' ? ['Réel', 'issu des documents et paiements enregistrés'] : t === 's' ? ['Saisi', 'saisi manuellement par vous'] : ['Estimation', 'calculée, non garantie'];
  return <span className={`v-prov ${t}`} title={`${label} : ${help}`}>{label}</span>;
}

/** Lien vers l'écran repris de la version 0.13 (toutes ses fonctions restent disponibles). */
export function LegacyLink({ to }: { to: string }) {
  return (
    <Link className="v-legacy fac-legacy" to={to} title="Écran repris de la version 0.13 pendant la transition : toutes ses fonctions restent disponibles.">
      <History size={12} aria-hidden="true" />Ancienne interface
    </Link>
  );
}

/**
 * Aperçu HTML d'un devis ou d'une facture à partir de son instantané (le même
 * que celui du PDF) : lignes et totaux mis en forme par les fonctions du
 * générateur PDF (`formatLines`, `totalsRows`), donc mêmes libellés et montants.
 * Le PDF reste la seule pièce faisant foi.
 */
export function DocPreview({ snap, draft }: { snap: DocSnapshot; draft?: boolean }) {
  const lines = formatLines(snap.lines);
  const seller = snap.seller;
  const client = snap.client;
  const isQuote = snap.type === 'devis';
  return (
    <div className={`v-doc fac-doc ${draft ? 'draft' : ''}`} role="document" aria-label={`Aperçu du document ${snap.number}`}>
      {draft && <div className="fac-watermark" aria-hidden="true">Brouillon</div>}
      <div className="v-doc-h">
        <div>
          <b>{seller.display_name || seller.trade_name || <span className="v-faint">Nom de l’entreprise non renseigné</span>}</b><br />
          {[seller.address_line1, seller.address_line2].filter(Boolean).join(', ')}{seller.address_line1 ? <br /> : null}
          {[seller.postal_code, seller.city].filter(Boolean).join(' ')}
          {seller.siret && <><br />SIRET {seller.siret}</>}
        </div>
        <div className="v-right">
          <b className="v-doc-t">{docTypeLabel(snap)} {draft ? '(brouillon)' : snap.number}</b><br />
          Date : {formatDate(snap.issue_date)}<br />
          {isQuote ? (snap.validity_date ? <>Valable jusqu’au {formatDate(snap.validity_date)}</> : null) : snap.due_date ? <>Échéance : {formatDate(snap.due_date)}</> : null}
        </div>
      </div>
      <div className="v-doc-c">
        <span className="v-faint">Client</span><br />
        <b>{client.name}</b>{client.contact_name ? <> · {client.contact_name}</> : null}<br />
        {[client.address_line1, [client.postal_code, client.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || <span className="v-faint">Adresse non renseignée</span>}
      </div>
      {snap.title && <p className="fac-doc-title">Objet : {snap.title}</p>}
      <table className="v-doc-tbl">
        <thead><tr><th scope="col">Désignation</th><th scope="col" className="v-num">Qté</th><th scope="col" className="v-num">Prix unitaire HT</th><th scope="col" className="v-num">TVA</th><th scope="col" className="v-num">Total HT</th></tr></thead>
        <tbody>
          {lines.map((l, i) => l.kind === 'item' ? (
            <tr key={i}>
              <td>{l.designation}{l.description && <div className="v-faint fac-desc">{l.description}</div>}</td>
              <td className="v-num">{l.quantity}{l.unit ? ` ${l.unit}` : ''}</td>
              <td className="v-num">{l.unit_price}{l.discount && <div className="v-faint">{l.discount}</div>}</td>
              <td className="v-num">{l.vat_rate}</td>
              <td className="v-num">{l.total_ht}</td>
            </tr>
          ) : (
            <tr key={i} className="fac-sec"><td colSpan={5}>{l.kind === 'section' ? <b>{l.designation}</b> : l.designation}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="v-doc-tot">
        {totalsRows(snap).map((r) => (
          <div key={r.label} className={`v-row ${r.strong ? 'v-strong' : ''} ${r.muted ? 'v-faint' : ''}`}><span>{r.label}</span><span className="v-sp" /><span className="v-num">{r.value}</span></div>
        ))}
      </div>
      {(snap.legal_mentions.length > 0 || snap.payment_terms) && (
        <div className="v-doc-f">
          {snap.payment_terms && <div>{snap.payment_terms}</div>}
          {snap.legal_mentions.map((m) => <div key={m}>{m}</div>)}
        </div>
      )}
    </div>
  );
}

/** Brouillon encore vide (juste créé) : on ouvre directement l'éditeur pour saisir les lignes. */
export const blankDraft = (d: { status: string; lines: { designation: string }[] }) => d.status === 'brouillon' && d.lines.every((l) => !l.designation.trim());
