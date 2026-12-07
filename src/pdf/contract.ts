/**
 * Rendu PDF d'un contrat de prestation (mise en page proche du contrat
 * d'origine : logo, deux encadrés parties, articles, encadrés bleutés,
 * cases « à compléter » surlignées, blocs de signature, pied de page).
 */
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { embedFonts, sanitize, type Fonts } from './render';
import type { Block, ContractDoc } from '@/domain/contractTemplate';

const A4 = { w: 595.28, h: 841.89 };
const M = { left: 48, right: 48, top: 42, bottom: 50 };
const W = A4.w - M.left - M.right;
const C = {
  text: rgb(0.12, 0.14, 0.18),
  muted: rgb(0.42, 0.45, 0.5),
  accent: rgb(0.11, 0.33, 0.66),
  boxBg: rgb(0.94, 0.96, 0.99),
  boxBorder: rgb(0.84, 0.89, 0.96),
  border: rgb(0.86, 0.88, 0.91),
  highlight: rgb(0.99, 0.91, 0.45),
};
const SIZE = 9.1;
const LH = 1.36;

interface Word {
  text: string;
  bold: boolean;
  mark: boolean;
  space: boolean; // espace avant le mot
}

/** « **gras** » et « [à compléter] » (ou tout texte entre crochets) surligné. */
export function parseRich(text: string): Word[] {
  const words: Word[] = [];
  let bold = false;
  const parts = sanitize(text).split(/(\*\*)/);
  let pendingSpace = false;
  for (const part of parts) {
    if (part === '**') { bold = !bold; continue; }
    const pieces = part.split(/(\[[^\]]{1,40}\])/);
    for (const piece of pieces) {
      if (!piece) continue;
      const mark = /^\[[^\]]+\]$/.test(piece);
      if (mark) {
        words.push({ text: piece, bold, mark: true, space: pendingSpace || (words.length > 0 && /\s$/.test(prevText(words))) });
        pendingSpace = false;
        continue;
      }
      const tokens = piece.split(/(\s+)/);
      for (const t of tokens) {
        if (!t) continue;
        if (/^\s+$/.test(t)) { pendingSpace = true; continue; }
        words.push({ text: t, bold, mark: false, space: pendingSpace });
        pendingSpace = false;
      }
    }
  }
  if (words.length) words[0].space = false;
  return words;
}

function prevText(words: Word[]): string {
  return words[words.length - 1]?.text ?? '';
}

interface Line {
  words: { w: Word; font: PDFFont; x: number; width: number }[];
}

function layoutRich(text: string, fonts: Fonts, size: number, width: number): Line[] {
  const lines: Line[] = [];
  let cur: Line = { words: [] };
  let x = 0;
  const spaceW = fonts.regular.widthOfTextAtSize(' ', size);
  for (const w of parseRich(text)) {
    const font = w.bold ? fonts.bold : fonts.regular;
    const ww = font.widthOfTextAtSize(w.text, size);
    const sp = w.space && cur.words.length ? spaceW : 0;
    if (cur.words.length && x + sp + ww > width) {
      lines.push(cur);
      cur = { words: [] };
      x = 0;
      cur.words.push({ w, font, x: 0, width: ww });
      x = ww;
      continue;
    }
    cur.words.push({ w, font, x: x + sp, width: ww });
    x += sp + ww;
  }
  if (cur.words.length) lines.push(cur);
  return lines;
}

class Writer {
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = 0;
  constructor(private doc: PDFDocument, private fonts: Fonts) {
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([A4.w, A4.h]);
    this.pages.push(this.page);
    this.y = A4.h - M.top;
  }
  ensure(h: number) {
    if (this.y - h < M.bottom) this.newPage();
  }
  drawLine(l: Line, x: number, color = C.text, size = SIZE) {
    const base = this.y - size;
    for (const it of l.words) {
      if (it.w.mark) this.page.drawRectangle({ x: x + it.x - 1, y: base - 2.2, width: it.width + 2, height: size + 3.2, color: C.highlight });
      this.page.drawText(it.w.text, { x: x + it.x, y: base, size, font: it.font, color });
    }
    this.y -= size * LH;
  }
  paragraph(text: string, opts: { x?: number; width?: number; color?: ReturnType<typeof rgb>; size?: number; after?: number } = {}) {
    const size = opts.size ?? SIZE;
    const x = opts.x ?? M.left;
    const lines = layoutRich(text, this.fonts, size, opts.width ?? W);
    for (const l of lines) {
      this.ensure(size * LH);
      this.drawLine(l, x, opts.color, size);
    }
    this.y -= opts.after ?? 4;
  }
  bullets(items: string[]) {
    for (const it of items) {
      const lines = layoutRich(it, this.fonts, SIZE, W - 16);
      lines.forEach((l, i) => {
        this.ensure(SIZE * LH);
        if (i === 0) this.page.drawCircle({ x: M.left + 6, y: this.y - SIZE * 0.62, size: 1.5, color: C.text });
        this.drawLine(l, M.left + 14);
      });
      this.y -= 1.8;
    }
    this.y -= 2.5;
  }
  /** Encadré bleuté, découpé proprement s'il franchit une page. */
  box(paragraphs: string[]) {
    const pad = 9;
    const all: (Line | 'gap')[] = [];
    paragraphs.forEach((p, i) => {
      if (i) all.push('gap');
      all.push(...layoutRich(p, this.fonts, SIZE, W - pad * 2));
    });
    let chunk: (Line | 'gap')[] = [];
    const flush = (first: boolean, last: boolean) => {
      if (!chunk.length) return;
      const h = chunk.reduce((a, l) => a + (l === 'gap' ? 3 : SIZE * LH), 0) + (first ? pad : 3) + (last ? pad - 3 : 3);
      const top = this.y;
      this.page.drawRectangle({ x: M.left, y: top - h, width: W, height: h, color: C.boxBg, borderColor: C.boxBorder, borderWidth: 0.6 });
      this.y -= first ? pad : 3;
      for (const l of chunk) {
        if (l === 'gap') this.y -= 3;
        else this.drawLine(l, M.left + pad);
      }
      this.y = top - h;
      chunk = [];
    };
    let first = true;
    for (const l of all) {
      const need = (l === 'gap' ? 3 : SIZE * LH) + (chunk.length ? 0 : first ? pad : 3) + pad;
      const used = chunk.reduce((a, x) => a + (x === 'gap' ? 3 : SIZE * LH), 0);
      if (this.y - used - need < M.bottom) {
        flush(first, false);
        first = false;
        this.newPage();
      }
      chunk.push(l);
    }
    flush(first, true);
    this.y -= 6;
  }
  checkboxes(options: string[]) {
    this.ensure(SIZE * LH + 4);
    let x = M.left;
    for (const o of options) {
      this.page.drawRectangle({ x, y: this.y - SIZE - 0.5, width: 8.5, height: 8.5, borderColor: C.text, borderWidth: 0.7 });
      this.page.drawText(o, { x: x + 13, y: this.y - SIZE, size: SIZE, font: this.fonts.regular, color: C.text });
      x += 13 + this.fonts.regular.widthOfTextAtSize(o, SIZE) + 34;
    }
    this.y -= SIZE * LH + 6;
  }
}

function drawBlock(w: Writer, b: Block) {
  if (b.type === 'p') w.paragraph(b.text, { color: b.muted ? C.muted : undefined });
  else if (b.type === 'list') w.bullets(b.items);
  else if (b.type === 'box') w.box(b.paragraphs);
  else w.checkboxes(b.options);
}

export async function renderContractPdf(doc: ContractDoc, opts: { logo?: { bytes: Uint8Array; kind: 'png' | 'jpg' } | null; tradeName: string }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.title);
  pdf.setCreator('Signal Desk');
  pdf.setProducer('Signal Desk');
  const fonts = await embedFonts(pdf);
  const w = new Writer(pdf, fonts);
  const p = w.page;

  // En-tête : logo (ou nom commercial) et mention à droite
  let logo: PDFImage | null = null;
  if (opts.logo) logo = opts.logo.kind === 'png' ? await pdf.embedPng(opts.logo.bytes) : await pdf.embedJpg(opts.logo.bytes);
  if (logo) {
    const h = 34;
    const lw = Math.min(150, (logo.width / logo.height) * h);
    p.drawImage(logo, { x: M.left, y: A4.h - M.top - h + 6, width: lw, height: (logo.height / logo.width) * lw });
  } else {
    p.drawText(sanitize(opts.tradeName), { x: M.left, y: A4.h - M.top - 14, size: 17, font: fonts.bold, color: C.text });
  }
  doc.headerRight.forEach((t, i) => {
    const f = fonts.regular;
    const tw = f.widthOfTextAtSize(t, 8.5);
    p.drawText(sanitize(t), { x: A4.w - M.right - tw, y: A4.h - M.top - 8 - i * 12, size: 8.5, font: f, color: C.muted });
  });
  w.y = A4.h - M.top - 50;

  // Titre
  w.paragraph(`**${doc.title}**`, { size: 15.5, after: 2 });
  w.paragraph(doc.subtitle, { color: C.muted, size: 9.5, after: 12 });

  // Parties
  const colW = (W - 14) / 2;
  const pad = 10;
  const sideLines = (lines: string[]) => lines.flatMap((l) => layoutRich(l, fonts, 8.8, colW - pad * 2));
  const left = sideLines(doc.seller.lines);
  const right = sideLines(doc.client.lines);
  const boxH = 22 + Math.max(left.length, right.length) * 8.8 * LH + pad;
  const top = w.y;
  for (const [i, side, lines] of [[0, doc.seller, left], [1, doc.client, right]] as const) {
    const x = M.left + i * (colW + 14);
    w.page.drawRectangle({ x, y: top - boxH, width: colW, height: boxH, borderColor: C.border, borderWidth: 0.7 });
    w.page.drawText(side.title, { x: x + pad, y: top - 16, size: 7.8, font: fonts.bold, color: C.accent });
    w.y = top - 24;
    for (const l of lines) w.drawLine(l, x + pad, C.text, 8.8);
  }
  w.y = top - boxH - 16;

  // Articles
  doc.articles.forEach((a, i) => {
    w.ensure(40);
    w.paragraph(`**Article ${i + 1} – ${a.title}**`, { size: 10.8, after: 2.5 });
    for (const b of a.blocks) drawBlock(w, b);
    w.y -= 3;
  });

  // Clôture et signatures (gardées ensemble)
  const sigH = 70;
  w.ensure(sigH + 8.5 * LH + 12);
  w.paragraph(doc.closing, { color: C.muted, size: 8.5, after: 7 });
  const sTop = w.y;
  [doc.signature.left, doc.signature.right].forEach((lines, i) => {
    const x = M.left + i * (colW + 14);
    w.page.drawRectangle({ x, y: sTop - sigH, width: colW, height: sigH, borderColor: C.border, borderWidth: 0.7 });
    lines.forEach((t, j) => {
      w.page.drawText(sanitize(t), { x: x + pad, y: sTop - 16 - j * 13, size: j === 0 ? 9 : 8.8, font: j === 0 ? fonts.bold : fonts.regular, color: C.text });
    });
  });
  w.y = sTop - sigH;

  // Pied de page
  const n = w.pages.length;
  w.pages.forEach((pg, i) => {
    pg.drawText(sanitize(doc.footer), { x: M.left, y: 26, size: 7.5, font: fonts.regular, color: C.muted });
    const t = `Page ${i + 1} / ${n}`;
    pg.drawText(t, { x: A4.w - M.right - fonts.regular.widthOfTextAtSize(t, 7.5), y: 26, size: 7.5, font: fonts.regular, color: C.muted });
  });
  return pdf.save();
}
