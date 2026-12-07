/**
 * Rendu PDF de l'audit offert : couverture avec note globale, notes par
 * thème, points forts, points à améliorer (avec recommandations), chiffres
 * clés et invitation à prendre rendez-vous.
 */
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { embedFonts, sanitize, wrapText, type Fonts } from './render';
import type { ReportModel } from '@/domain/prospecting/auditReport';
import type { Severity } from '@/domain/prospecting/audit';

const A4 = { w: 595.28, h: 841.89 };
const M = { left: 50, right: 50, top: 46, bottom: 58 };
const W = A4.w - M.left - M.right;
type Color = ReturnType<typeof rgb>;
const C = {
  text: rgb(0.12, 0.14, 0.18),
  muted: rgb(0.42, 0.45, 0.5),
  accent: rgb(0.11, 0.33, 0.66),
  accentSoft: rgb(0.93, 0.95, 0.99),
  track: rgb(0.9, 0.91, 0.93),
  good: rgb(0.13, 0.55, 0.33),
  warn: rgb(0.85, 0.55, 0.1),
  bad: rgb(0.8, 0.2, 0.2),
  white: rgb(1, 1, 1),
};
const SEV: Record<Severity, { label: string; color: Color }> = {
  critique: { label: 'Prioritaire', color: C.bad },
  important: { label: 'Important', color: C.warn },
  mineur: { label: 'À optimiser', color: C.accent },
  info: { label: 'Bonus', color: C.muted },
};
const scoreColor = (n: number) => (n >= 80 ? C.good : n >= 55 ? C.warn : C.bad);

class Writer {
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = 0;
  constructor(private doc: PDFDocument, readonly f: Fonts) { this.newPage(); }
  newPage() {
    this.page = this.doc.addPage([A4.w, A4.h]);
    this.pages.push(this.page);
    this.y = A4.h - M.top;
  }
  ensure(h: number) { if (this.y - h < M.bottom) this.newPage(); }
  text(t: string, o: { x?: number; width?: number; size?: number; font?: PDFFont; color?: Color; lh?: number; after?: number } = {}) {
    const size = o.size ?? 10;
    const font = o.font ?? this.f.regular;
    const lh = size * (o.lh ?? 1.4);
    for (const line of wrapText(t, font, size, o.width ?? W)) {
      this.ensure(lh);
      this.y -= lh;
      if (line) this.page.drawText(line, { x: o.x ?? M.left, y: this.y + size * 0.28, size, font, color: o.color ?? C.text });
    }
    this.y -= o.after ?? 0;
  }
  heading(t: string) {
    this.ensure(60);
    this.y -= 14;
    this.text(t, { size: 14, font: this.f.bold, color: C.accent, after: 2 });
    this.page.drawRectangle({ x: M.left, y: this.y - 2, width: 36, height: 2.5, color: C.accent });
    this.y -= 12;
  }
  measure(t: string, size: number, font: PDFFont, width: number, lh = 1.4) {
    return wrapText(t, font, size, width).length * size * lh;
  }
}

function pill(p: PDFPage, f: PDFFont, label: string, x: number, y: number, color: Color) {
  const size = 7.5;
  const w = f.widthOfTextAtSize(label, size) + 12;
  p.drawRectangle({ x, y: y - 3, width: w, height: 13, color, opacity: 0.14, borderColor: color, borderWidth: 0.6, borderOpacity: 0.5 });
  p.drawText(label, { x: x + 6, y: y + 0.5, size, font: f, color });
  return w;
}

/** Anneau de score (arc dessiné par segments). */
function ring(p: PDFPage, cx: number, cy: number, r: number, value: number, f: Fonts) {
  const seg = 360;
  const col = scoreColor(value);
  for (let i = 0; i < seg; i++) {
    const a0 = Math.PI / 2 - (i / seg) * 2 * Math.PI;
    const a1 = Math.PI / 2 - ((i + 1) / seg) * 2 * Math.PI;
    p.drawLine({ start: { x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) }, end: { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) }, thickness: 8, color: i / seg < value / 100 ? col : C.track });
  }
  const t = String(value);
  p.drawText(t, { x: cx - f.bold.widthOfTextAtSize(t, 26) / 2, y: cy - 4, size: 26, font: f.bold, color: C.text });
  const s = 'sur 100';
  p.drawText(s, { x: cx - f.regular.widthOfTextAtSize(s, 8) / 2, y: cy - 17, size: 8, font: f.regular, color: C.muted });
}

export async function renderAuditReportPdf(m: ReportModel, opts: { logo?: { bytes: Uint8Array; kind: 'png' | 'jpg' } | null } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(sanitize(`Audit de visibilité en ligne — ${m.company}`));
  doc.setAuthor(sanitize(m.sender.trade_name));
  doc.setCreator('Signal Desk');
  doc.setProducer('Signal Desk');
  const f = await embedFonts(doc);
  const w = new Writer(doc, f);
  const p = w.page;

  // En-tête
  if (opts.logo) {
    const img = opts.logo.kind === 'png' ? await doc.embedPng(opts.logo.bytes) : await doc.embedJpg(opts.logo.bytes);
    const h = 32;
    const lw = Math.min(140, (img.width / img.height) * h);
    p.drawImage(img, { x: M.left, y: A4.h - M.top - 26, width: lw, height: (img.height / img.width) * lw });
  } else {
    p.drawText(sanitize(m.sender.trade_name), { x: M.left, y: A4.h - M.top - 14, size: 16, font: f.bold, color: C.accent });
  }
  const right = [`Audit offert · ${m.date}`, m.sender.website].filter(Boolean).map((x) => sanitize(x));
  right.forEach((t, i) => p.drawText(t, { x: A4.w - M.right - f.regular.widthOfTextAtSize(t, 8.5), y: A4.h - M.top - 8 - i * 12, size: 8.5, font: f.regular, color: C.muted }));
  w.y = A4.h - M.top - 58;

  // Titre
  w.text('Audit de visibilité en ligne', { size: 22, font: f.bold, after: 2 });
  w.text(m.company + (m.city ? ` — ${m.city}` : ''), { size: 13, color: C.accent, font: f.bold, after: 0 });
  if (m.url) w.text(m.url, { size: 9.5, color: C.muted });
  w.y -= 14;

  // Bandeau score
  const bandH = 150;
  const top = w.y;
  p.drawRectangle({ x: M.left, y: top - bandH, width: W, height: bandH, color: C.accentSoft });
  ring(p, M.left + 78, top - bandH / 2 + 4, 46, m.score, f);
  const bx = M.left + 160;
  const bw = W - 180;
  p.drawText('Note globale', { x: bx, y: top - 24, size: 11, font: f.bold, color: C.text });
  wrapText(m.verdict, f.regular, 9.5, bw).forEach((l, i) => p.drawText(l, { x: bx, y: top - 40 - i * 13, size: 9.5, font: f.regular, color: C.text }));
  m.themes.forEach((t, i) => {
    const y = top - 76 - i * 17;
    p.drawText(sanitize(t.label), { x: bx, y, size: 8.8, font: f.regular, color: C.text });
    const tx = bx + 130;
    const tw = bw - 160;
    p.drawRectangle({ x: tx, y: y - 1, width: tw, height: 7, color: C.track });
    p.drawRectangle({ x: tx, y: y - 1, width: (tw * t.score) / 100, height: 7, color: scoreColor(t.score) });
    const s = String(t.score);
    p.drawText(s, { x: tx + tw + 8, y, size: 8.8, font: f.bold, color: C.text });
  });
  w.y = top - bandH - 6;

  // Points forts
  if (m.strengths.length) {
    w.heading('Vos points forts');
    for (const s of m.strengths) {
      const h = w.measure(s, 10, f.regular, W - 16);
      w.ensure(h + 2);
      w.page.drawCircle({ x: M.left + 4, y: w.y - 10, size: 3, color: C.good });
      w.text(s, { x: M.left + 16, width: W - 16, after: 2 });
    }
  }

  // Points à améliorer
  if (m.issues.length) {
    w.heading('Ce qui vous fait perdre des clients');
    for (const it of m.issues) {
      const inner = W - 24;
      const h = 22 + w.measure(it.why, 9.5, f.regular, inner) + (it.advice ? w.measure(`Recommandation : ${it.advice}`, 9.5, f.regular, inner) + 4 : 0) + 14;
      w.ensure(h);
      const y0 = w.y;
      w.page.drawRectangle({ x: M.left, y: y0 - h + 6, width: 3, height: h - 8, color: SEV[it.severity].color });
      const pw = pill(w.page, f.bold, SEV[it.severity].label, M.left + 14, y0 - 14, SEV[it.severity].color);
      w.page.drawText(sanitize(it.title), { x: M.left + 20 + pw, y: y0 - 13, size: 10.5, font: f.bold, color: C.text });
      w.y = y0 - 22;
      w.text(it.why + (it.evidence ? ` (${it.evidence})` : ''), { x: M.left + 14, width: inner, size: 9.5, color: C.text });
      if (it.advice) {
        w.y -= 4;
        w.text(`Recommandation : ${it.advice}`, { x: M.left + 14, width: inner, size: 9.5, color: C.muted });
      }
      w.y -= 12;
    }
  }

  // Chiffres clés
  if (m.figures.length) {
    w.heading('Chiffres clés');
    for (const fig of m.figures) {
      w.ensure(18);
      w.y -= 16;
      w.page.drawText(sanitize(fig.label), { x: M.left, y: w.y + 3, size: 9.5, font: f.regular, color: C.muted });
      const v = sanitize(fig.value);
      w.page.drawText(v, { x: A4.w - M.right - f.bold.widthOfTextAtSize(v, 9.5), y: w.y + 3, size: 9.5, font: f.bold, color: C.text });
      w.page.drawLine({ start: { x: M.left, y: w.y - 2 }, end: { x: A4.w - M.right, y: w.y - 2 }, thickness: 0.4, color: C.track });
    }
  }

  // Invitation
  const cta = [
    'Je peux vous aider à corriger ces points, en commençant par les plus rentables.',
    m.sender.booking_url ? `Réservez 20 minutes d'échange offert : ${m.sender.booking_url}` : 'Répondez simplement à mon email pour fixer 20 minutes d\'échange offert.',
    [m.sender.manager, m.sender.title].filter(Boolean).join(', '),
    [m.sender.phone, m.sender.email].filter(Boolean).join(' · '),
  ].filter(Boolean);
  const ctaH = 46 + cta.reduce((n, l) => n + w.measure(l, 9.8, f.regular, W - 36), 0);
  w.ensure(ctaH + 24);
  w.y -= 20;
  w.page.drawRectangle({ x: M.left, y: w.y - ctaH, width: W, height: ctaH, color: C.accent });
  w.page.drawText('Et maintenant ?', { x: M.left + 18, y: w.y - 22, size: 13, font: f.bold, color: C.white });
  let cy = w.y - 30;
  for (const l of cta) {
    for (const line of wrapText(l, f.regular, 9.8, W - 36)) {
      cy -= 13.7;
      w.page.drawText(line, { x: M.left + 18, y: cy, size: 9.8, font: f.regular, color: C.white });
    }
  }
  w.y -= ctaH;

  // Pieds de page
  const foot = sanitize(`${m.sender.trade_name}${m.sender.siret ? ` · SIRET ${m.sender.siret}` : ''} · Audit indicatif réalisé le ${m.date} à partir d'informations publiques.`);
  w.pages.forEach((pg, i) => {
    const lines = wrapText(foot, f.regular, 7.5, W - 50);
    lines.forEach((l, j) => pg.drawText(l, { x: M.left, y: 30 - j * 9, size: 7.5, font: f.regular, color: C.muted }));
    const n = `${i + 1} / ${w.pages.length}`;
    pg.drawText(n, { x: A4.w - M.right - f.regular.widthOfTextAtSize(n, 7.5), y: 30, size: 7.5, font: f.regular, color: C.muted });
  });
  return doc.save();
}
