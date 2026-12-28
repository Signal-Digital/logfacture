/**
 * Export PDF d'un support de présentation (V2, lot 5).
 * - `deckPdf` : une page 16:9 par diapositive publique. Il ne reçoit que des
 *   `PublicSlide` : les notes privées n'existent pas dans ses entrées.
 * - `presenterSheetPdf` : fiche présentateur (titres + notes), document
 *   personnel distinct, jamais partagé automatiquement.
 */
import { PDFDocument, rgb, type PDFFont, type PDFPage, type PDFImage } from 'pdf-lib';
import { embedFonts, hexColor, sanitize, wrapText, type Fonts } from './render';
import type { PublicDeck, PublicSlide } from '@/domain/v2/deck';
import { EVIDENCE_LABEL } from '@/domain/v2/deck';

const W = 960, H = 540, M = 64;
const BG = rgb(0.055, 0.102, 0.122);
const FG = rgb(0.957, 0.961, 0.969);
const MUTED = rgb(0.706, 0.733, 0.769);
const FAINT = rgb(0.545, 0.576, 0.616);

/** Caractères absents de la police : remplacés plutôt que de faire échouer l'export. */
function safe(font: PDFFont, s: string): string {
  const t = sanitize(s ?? '').replace(/[→⟶]/g, '->').replace(/[“”]/g, '"').replace(/…/g, '...');
  let out = '';
  for (const ch of t) {
    try { font.encodeText(ch); out += ch; } catch { out += '?'; }
  }
  return out;
}

function text(page: PDFPage, font: PDFFont, s: string, x: number, y: number, size: number, color = FG, maxWidth = W - 2 * M, maxLines = 6): number {
  const lines = wrapText(safe(font, s), font, size, maxWidth).slice(0, maxLines);
  for (const l of lines) {
    page.drawText(l, { x, y, size, font, color });
    y -= size * 1.25;
  }
  return y;
}

async function embedImage(pdf: PDFDocument, dataUrl: string | null | undefined): Promise<PDFImage | null> {
  if (!dataUrl?.startsWith('data:image/')) return null;
  const [head, b64] = dataUrl.split(',');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (head.includes('image/png')) return pdf.embedPng(bytes);
  if (head.includes('image/jpeg')) return pdf.embedJpg(bytes);
  return null; // SVG et WebP : non intégrables par pdf-lib, la légende reste.
}

function drawSlide(page: PDFPage, f: Fonts, s: PublicSlide, accent: ReturnType<typeof rgb>, img: PDFImage | null) {
  const d = s.data;
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: BG });
  if (d.full_bleed && img) {
    const r = Math.min(W / img.width, H / img.height);
    page.drawImage(img, { x: (W - img.width * r) / 2, y: (H - img.height * r) / 2, width: img.width * r, height: img.height * r });
    return;
  }
  let y = H - M;
  if (d.kicker) { page.drawText(safe(f.semibold, d.kicker.toUpperCase()), { x: M, y: y - 12, size: 12, font: f.semibold, color: accent }); y -= 32; }
  if (s.type === 'couverture') {
    y = text(page, f.bold, d.title ?? '', M, H / 2, 40, FG, W * 0.8, 3) - 10;
    text(page, f.regular, d.subtitle ?? '', M, y, 16, MUTED);
    return;
  }
  if (s.type === 'citation') {
    y = text(page, f.italic, `« ${d.quote ?? ''} »`, M, H * 0.65, 28, FG, W * 0.8, 6) - 12;
    text(page, f.regular, d.author ?? '', M, y, 15, MUTED);
    return;
  }
  if (d.title) y = text(page, f.bold, d.title, M, y - 30, 30, FG, W * 0.8, 3) - 18;
  const list = (items: string[], x: number, yy: number, w: number) => {
    for (const it of items.filter(Boolean)) {
      page.drawLine({ start: { x, y: yy + 22 }, end: { x: x + w, y: yy + 22 }, thickness: 0.6, color: rgb(0.3, 0.35, 0.38) });
      yy = text(page, f.regular, it, x, yy, 16, MUTED, w, 2) - 12;
    }
    return yy;
  };
  const cols = <T,>(arr: T[], draw: (t: T, x: number, w: number) => void) => {
    const n = Math.max(1, Math.min(arr.length, 4));
    const w = (W - 2 * M - (n - 1) * 24) / n;
    arr.slice(0, 4).forEach((t, i) => draw(t, M + i * (w + 24), w));
  };
  switch (s.type) {
    case 'texte': text(page, f.regular, d.body ?? '', M, y, 17, MUTED, W * 0.75, 12); break;
    case 'liste': case 'contact': list(d.items ?? [], M, y, W * 0.7); break;
    case 'diagnostic':
      cols(d.findings ?? [], (x0, x, w) => {
        page.drawLine({ start: { x, y: y - 40 }, end: { x: x + w, y: y - 40 }, thickness: 2, color: accent });
        let yy = text(page, f.semibold, x0.title, x, y - 62, 17, FG, w, 2);
        yy = text(page, f.regular, x0.text, x, yy - 4, 13, MUTED, w, 7);
        text(page, f.regular, EVIDENCE_LABEL[x0.evidence], x, yy - 6, 11, FAINT, w, 1);
      });
      break;
    case 'chiffres':
      cols(d.figures ?? [], (g, x, w) => {
        text(page, f.bold, g.value, x, y - 60, 40, accent, w, 1);
        text(page, f.regular, g.label, x, y - 90, 14, MUTED, w, 3);
      });
      break;
    case 'etapes':
      cols(d.steps ?? [], (st, x, w) => {
        page.drawLine({ start: { x, y: y - 40 }, end: { x: x + w, y: y - 40 }, thickness: 2, color: accent });
        const yy = text(page, f.semibold, st.title, x, y - 62, 16, FG, w, 2);
        text(page, f.regular, st.text, x, yy - 4, 13, MUTED, w, 6);
      });
      break;
    case 'tarifs': {
      let yy = y - 10;
      for (const p of (d.prices ?? []).filter((p) => p.label || p.amount)) {
        page.drawText(safe(f.semibold, p.label), { x: M, y: yy, size: 17, font: f.semibold, color: FG });
        const a = safe(f.bold, p.amount);
        page.drawText(a, { x: W - M - f.bold.widthOfTextAtSize(a, 17), y: yy, size: 17, font: f.bold, color: FG });
        if (p.detail) text(page, f.regular, p.detail, M, yy - 20, 12, MUTED, W - 2 * M, 1);
        yy -= 52;
      }
      if (d.note) text(page, f.regular, d.note, M, yy, 12, FAINT, W - 2 * M, 2);
      break;
    }
    case 'deux_colonnes': {
      const w = (W - 2 * M - 32) / 2;
      for (const [c, x] of [[d.left, M], [d.right, M + w + 32]] as const) {
        if (!c) continue;
        text(page, f.semibold, c.title, x, y, 18, accent, w, 1);
        list(c.items, x, y - 36, w);
      }
      break;
    }
    case 'realisations':
      cols(d.references ?? [], (r, x, w) => {
        let yy = text(page, f.semibold, r.client, x, y - 20, 17, FG, w, 2);
        if (r.sector) yy = text(page, f.regular, r.sector, x, yy, 12, FAINT, w, 1);
        yy = text(page, f.regular, r.text, x, yy - 4, 13, MUTED, w, 6);
        if (r.result) text(page, f.semibold, r.result, x, yy - 4, 13, accent, w, 2);
      });
      break;
    case 'image':
      if (img) {
        const maxW = W - 2 * M, maxH = y - 70;
        const r = Math.min(maxW / img.width, maxH / img.height);
        page.drawImage(img, { x: M, y: 70 + (maxH - img.height * r) / 2, width: img.width * r, height: img.height * r });
      }
      if (d.caption) text(page, f.regular, d.caption, M, 48, 12, MUTED, W - 2 * M, 1);
      break;
  }
}

export async function deckPdf(deck: PublicDeck): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitize(deck.title));
  pdf.setCreator('Signal Desk');
  const f = await embedFonts(pdf);
  const accent = hexColor(deck.accent);
  const n = deck.slides.length;
  for (const [i, s] of deck.slides.entries()) {
    const page = pdf.addPage([W, H]);
    const img = await embedImage(pdf, s.data.image ?? null);
    drawSlide(page, f, s, accent, img);
    if (!s.data.full_bleed) {
      page.drawText(safe(f.regular, deck.footer), { x: M, y: 22, size: 10, font: f.regular, color: FAINT });
      const p = `${i + 1} / ${n}`;
      page.drawText(p, { x: W - M - f.regular.widthOfTextAtSize(p, 10), y: 22, size: 10, font: f.regular, color: FAINT });
    }
  }
  return pdf.save();
}

/** Fiche présentateur : titre de chaque diapositive et ses notes privées. Document personnel. */
export async function presenterSheetPdf(deck: PublicDeck, notes: string[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitize(`${deck.title} — fiche présentateur`));
  const f = await embedFonts(pdf);
  const A4: [number, number] = [595, 842];
  let page = pdf.addPage(A4);
  let y = 790;
  const ink = rgb(0.1, 0.1, 0.12), grey = rgb(0.4, 0.4, 0.45);
  const write = (s: string, font: PDFFont, size: number, color = ink) => {
    for (const l of wrapText(safe(font, s), font, size, 595 - 112)) {
      if (y < 60) { page = pdf.addPage(A4); y = 790; }
      page.drawText(l, { x: 56, y, size, font, color });
      y -= size * 1.4;
    }
  };
  write(`${deck.title} — fiche présentateur`, f.bold, 16);
  write('Document personnel : contient les notes privées. Ne pas partager.', f.italic, 10, grey);
  y -= 10;
  deck.slides.forEach((s, i) => {
    write(`${i + 1}. ${s.title}`, f.semibold, 12);
    write(notes[i]?.trim() || '(aucune note)', f.regular, 11, notes[i]?.trim() ? ink : grey);
    y -= 8;
  });
  return pdf.save();
}
