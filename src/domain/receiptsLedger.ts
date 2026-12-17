/**
 * Livre des recettes de la micro-entreprise (article 50-0 du CGI, art.
 * L123-28 du Code de commerce) : encaissements enregistrés dans Signal Desk
 * (page Paiements), dans l'ordre chronologique, avec pour chacun la date,
 * l'identité du client, la nature de l'opération, le montant, le mode de
 * règlement et la référence de la pièce justificative (facture).
 * Lecture seule : rien n'est saisi deux fois, rien n'est modifié.
 */
import type { Db } from '@/lib/db';
import { getAllSettings } from './settings';
import { MICRO_PRESETS } from './micro';

export const PAYMENT_METHODS: Record<string, string> = { virement: 'Virement', carte: 'Carte bancaire', cheque: 'Chèque', especes: 'Espèces', prelevement: 'Prélèvement', autre: 'Autre' };

export interface LedgerLine {
  n: number;
  date: string;
  invoice: string;
  client: string;
  nature: string;
  method: string;
  reference: string;
  cents: number;
}

export interface LedgerMonth {
  month: string;
  label: string;
  lines: LedgerLine[];
  totalCents: number;
}

export interface ReceiptsLedger {
  year: number;
  months: LedgerMonth[];
  count: number;
  totalCents: number;
  owner: { name: string; trade_name: string; siret: string; address: string; activity: string };
  generatedAt: string;
}

/** Années pour lesquelles au moins un encaissement est enregistré (plus l'année en cours). */
export async function ledgerYears(db: Db, current = new Date().getFullYear()): Promise<number[]> {
  const rows = await db.all<{ y: string }>("SELECT DISTINCT substr(paid_at, 1, 4) AS y FROM payments ORDER BY y DESC");
  const ys = new Set([current, ...rows.map((r) => Number(r.y)).filter((y) => y > 1900)]);
  return [...ys].sort((a, b) => b - a);
}

export async function receiptsLedger(db: Db, year: number): Promise<ReceiptsLedger> {
  const s = await getAllSettings(db);
  const preset = s.micro.activity ? MICRO_PRESETS[s.micro.activity] : null;
  const defaultNature = s.micro.activity === 'bic_vente' ? 'Vente' : 'Prestation de services';
  const rows = await db.all<any>(
    `SELECT p.paid_at, p.amount_cents, p.method, p.reference, i.number, i.kind, i.title, c.name
     FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN companies c ON c.id = i.company_id
     WHERE substr(p.paid_at, 1, 4) = ? ORDER BY p.paid_at, p.id`,
    [String(year)],
  );
  const months: LedgerMonth[] = [];
  let n = 0;
  for (const r of rows) {
    const month = String(r.paid_at).slice(0, 7);
    let m = months[months.length - 1];
    if (!m || m.month !== month) {
      const d = new Date(`${month}-01T12:00:00`);
      const label = d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
      m = { month, label: label.charAt(0).toUpperCase() + label.slice(1), lines: [], totalCents: 0 };
      months.push(m);
    }
    const kind = r.kind === 'acompte' ? ' (acompte)' : r.kind === 'solde' ? ' (solde)' : '';
    m.lines.push({
      n: ++n,
      date: String(r.paid_at).slice(0, 10),
      invoice: `Facture ${r.number ?? ''}${kind}`.trim(),
      client: r.name,
      nature: (r.title && String(r.title).trim()) || defaultNature,
      method: PAYMENT_METHODS[r.method] ?? r.method,
      reference: r.reference ?? '',
      cents: r.amount_cents,
    });
    m.totalCents += r.amount_cents;
  }
  const c = s.company;
  return {
    year,
    months,
    count: n,
    totalCents: months.reduce((a, m) => a + m.totalCents, 0),
    owner: {
      name: c.legal_name || c.manager || '',
      trade_name: c.trade_name || '',
      siret: c.siret || '',
      address: [c.address_line1, c.address_line2, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      activity: preset?.label ?? '',
    },
    generatedAt: new Date().toISOString(),
  };
}

const euro = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const frDate = (d: string) => d.split('-').reverse().join('/');

/** Export CSV (séparateur « ; », compatible Excel) avec sous-totaux mensuels et total annuel. */
export function ledgerCsv(l: ReceiptsLedger): string {
  const q = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const out = [['N°', 'Date d\'encaissement', 'Client', 'Nature', 'Pièce justificative', 'Mode de règlement', 'Référence du règlement', 'Montant (€)'].join(';')];
  for (const m of l.months) {
    for (const x of m.lines) out.push([String(x.n), frDate(x.date), x.client, x.nature, x.invoice, x.method, x.reference, euro(x.cents)].map(q).join(';'));
    out.push(['', '', '', '', '', '', q(`Total ${m.label}`), euro(m.totalCents)].join(';'));
  }
  out.push(['', '', '', '', '', '', q(`Total ${l.year}`), euro(l.totalCents)].join(';'));
  return '\uFEFF' + out.join('\r\n') + '\r\n';
}
