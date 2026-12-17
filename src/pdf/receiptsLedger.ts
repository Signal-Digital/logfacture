/**
 * Rendu PDF du livre des recettes : en-tête (entrepreneur, SIRET, activité,
 * année), tableau chronologique numéroté, sous-totaux mensuels et total annuel.
 */
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { embedFonts, sanitize, wrapText, type Fonts } from './render';
import type { ReceiptsLedger } from '@/domain/receiptsLedger';

const PAGE = { w: 841.89, h: 595.28 }; // A4 paysage
const M = { left: 36, right: 36, top: 36, bottom: 40 };
const W = PAGE.w - M.left - M.right;
const C = { text: rgb(0.12, 0.14, 0.18), muted: rgb(0.42, 0.45, 0.5), line: rgb(0.85, 0.87, 0.9), band: rgb(0.94, 0.95, 0.97), accent: rgb(0.11, 0.33, 0.66) };
// N°, date, client, nature, pièce, mode, référence, montant
const COLS = [30, 62, 150, 170, 110, 85, 85, 77.89];
const HEAD = ['N°', 'Date', 'Client', 'Nature', 'Pièce justificative', 'Mode', 'Réf. règlement', 'Montant (€)'];

const euro = (cents: number) => (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\u202f|\u00a0/g, ' ');
const frDate = (d: string) => d.split('-').reverse().join('/');

function fit(t: string, font: PDFFont, size: number, width: number): string {
  const lines = wrapText(sanitize(t), font, size, width);
  if (lines.length <= 1) return lines[0] ?? '';
  let s = lines[0];
  while (s.length > 1 && font.widthOfTextAtSize(s + '…', size) > width) s = s.slice(0, -1);
  return s + '…';
}

export async function renderReceiptsLedgerPdf(l: ReceiptsLedger): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(sanitize(`Livre des recettes ${l.year} — ${l.owner.trade_name || l.owner.name}`));
  doc.setAuthor(sanitize(l.owner.name));
  doc.setCreator('Signal Desk');
  doc.setProducer('Signal Desk');
  const f: Fonts = await embedFonts(doc);
  let page: PDFPage;
  let y = 0;
  const pages: PDFPage[] = [];
  const size = 8.5;
  const rowH = 15;
  const header = () => {
    const xs = [M.left];
    for (const w of COLS) xs.push(xs[xs.length - 1] + w);
    page.drawRectangle({ x: M.left, y: y - rowH, width: W, height: rowH, color: C.accent });
    HEAD.forEach((h, i) => {
      const t = sanitize(h);
      const x = i === HEAD.length - 1 ? xs[i + 1] - 4 - f.bold.widthOfTextAtSize(t, size) : xs[i] + 4;
      page.drawText(t, { x, y: y - rowH + 4.5, size, font: f.bold, color: rgb(1, 1, 1) });
    });
    y -= rowH;
  };
  const newPage = (first: boolean) => {
    page = doc.addPage([PAGE.w, PAGE.h]);
    pages.push(page);
    y = PAGE.h - M.top;
    if (first) {
      page.drawText(sanitize(`Livre des recettes — ${l.year}`), { x: M.left, y: y - 16, size: 16, font: f.bold, color: C.accent });
      y -= 24;
      const who = [l.owner.name, l.owner.trade_name && l.owner.trade_name !== l.owner.name ? l.owner.trade_name : '', l.owner.siret ? `SIRET ${l.owner.siret}` : ''].filter(Boolean).join(' — ');
      for (const t of [who, l.owner.address, l.owner.activity ? `Activité : ${l.owner.activity}` : '', 'Recettes encaissées, enregistrées dans l\'ordre chronologique (article 50-0 du CGI).'].filter(Boolean)) {
        y -= 12;
        page.drawText(fit(t, f.regular, 9, W), { x: M.left, y, size: 9, font: f.regular, color: C.muted });
      }
      y -= 14;
    } else {
      y -= 4;
    }
    header();
  };
  newPage(true);
  const ensure = () => { if (y - rowH < M.bottom) newPage(false); };
  const xs = [M.left];
  for (const w of COLS) xs.push(xs[xs.length - 1] + w);
  const row = (cells: string[], o: { bold?: boolean; band?: boolean } = {}) => {
    ensure();
    if (o.band) page.drawRectangle({ x: M.left, y: y - rowH, width: W, height: rowH, color: C.band });
    const font = o.bold ? f.bold : f.regular;
    cells.forEach((c, i) => {
      if (!c) return;
      const last = i === cells.length - 1;
      const t = fit(c, font, size, COLS[i] - 8);
      const x = last ? xs[i + 1] - 4 - font.widthOfTextAtSize(t, size) : xs[i] + 4;
      page.drawText(t, { x, y: y - rowH + 4.5, size, font, color: C.text });
    });
    page.drawLine({ start: { x: M.left, y: y - rowH }, end: { x: M.left + W, y: y - rowH }, thickness: 0.4, color: C.line });
    y -= rowH;
  };
  if (!l.months.length) row(['', '', 'Aucun encaissement enregistré pour cette année.', '', '', '', '', '']);
  for (const m of l.months) {
    for (const x of m.lines) row([String(x.n), frDate(x.date), x.client, x.nature, x.invoice, x.method, x.reference, euro(x.cents)]);
    row(['', '', '', '', '', '', `Total ${m.label}`, euro(m.totalCents)], { bold: true, band: true });
  }
  y -= 4;
  row(['', '', `${l.count} encaissement(s)`, '', '', '', `Total ${l.year}`, euro(l.totalCents)], { bold: true, band: true });
  const gen = new Date(l.generatedAt).toLocaleDateString('fr-FR');
  pages.forEach((p, i) => {
    const t = sanitize(`Édité le ${gen} avec Signal Desk — page ${i + 1}/${pages.length}`);
    p.drawText(t, { x: PAGE.w - M.right - f.regular.widthOfTextAtSize(t, 7.5), y: 20, size: 7.5, font: f.regular, color: C.muted });
  });
  return doc.save();
}
