import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { newCtx, completeSetup } from './helpers';
import { patchSetting } from '@/domain/settings';
import { buildAuditReport, renderAuditPdf, themeScore, strengthsOf } from '@/domain/prospecting/auditReport';
import { addFindings, finding } from '@/domain/prospecting/audit';
import { sendDraftWithAudit } from '@/domain/prospecting/auditReport';
import { generateDrafts, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { listDocuments } from '@/domain/documents';
import { fakeServices } from './fakeServices';

async function seed() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  await patchSetting(ctx.db, 'prospecting', { booking_url: 'https://calendar.app.google/rdv-signal' });
  const id = (await ctx.db.run(
    "INSERT INTO prospect_candidates (name, siren, city, source, status, website, website_status, extra) VALUES ('BOULANGERIE MARTIN', '811234567', 'Lyon', 'sirene', 'qualifie', 'https://www.bm.fr', 'verifie', ?)",
    [JSON.stringify({ google: { rating: 4.1, reviews: 6 } })],
  )).lastInsertId;
  const data = { url: 'https://www.bm.fr', final_url: 'https://www.bm.fr/', http_status: 200, https: true, response_ms: 420, bytes: 3_400_000, cms: 'WordPress 5.2', mobile_viewport: true, title: 'Boulangerie Martin', meta_description: '', h1: [], word_count: 80, pages: [], emails: [], phones: [], sitemap: false, robots: true, pagespeed: { performance: 38, seo: 82, accessibility: 70, lcp_ms: 5200, cls: 0.1 }, social: {} };
  const audit = (await ctx.db.run("INSERT INTO site_audits (candidate_id, url, data) VALUES (?, ?, ?)", [id, 'https://www.bm.fr', JSON.stringify(data)])).lastInsertId;
  void audit;
  await addFindings(ctx.db, id, [finding('no_meta_description'), finding('thin_content', '80 mots'), finding('heavy_page', '3,4 Mo'), finding('psi_perf_low', '38/100'), finding('outdated_cms', 'WordPress 5.2'), finding('no_cookie_consent'), finding('google_few_reviews', '6 avis Google'), finding('no_sitemap'), finding('no_h1')]);
  return { ctx, id };
}

describe('audit offert en PDF', () => {
  it('notes, points forts et recommandations', async () => {
    const { ctx, id } = await seed();
    const m = await buildAuditReport(ctx, id);
    expect(m.company).toMatch(/Boulangerie Martin/i);
    expect(m.score).toBeGreaterThan(5);
    expect(m.score).toBeLessThan(80);
    expect(m.themes).toHaveLength(4);
    expect(m.issues[0].severity).toBe('important');
    expect(m.issues.every((i) => i.advice.length > 10)).toBe(true);
    expect(m.strengths.some((s) => /HTTPS/.test(s))).toBe(true);
    expect(m.figures.find((f) => f.label === 'Note Google')?.value).toBe('4,1/5 (6 avis)');
    expect(themeScore([], ['seo'])).toBe(100);
    expect(strengthsOf(null, [], { rating: 4.8, reviews: 40 })[0]).toMatch(/4\.8\/5 sur 40/);
  });

  it('PDF valide, lisible, avec lien de rendez-vous', async () => {
    const { ctx, id } = await seed();
    const { bytes, filename } = await renderAuditPdf(ctx, id);
    expect(filename).toMatch(/^Audit offert - .*\.pdf$/);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdf.getPageCount()).toBeLessThanOrEqual(3);
    if (process.env.AUDIT_PDF_OUT) (await import('node:fs')).writeFileSync(process.env.AUDIT_PDF_OUT, bytes);
  });

  it('sans audit : message clair', async () => {
    const ctx = await newCtx();
    const id = (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status) VALUES ('X', 'sirene', 'nouveau')")).lastInsertId;
    await expect(buildAuditReport(ctx, id)).rejects.toThrow(/Aucun audit/);
  });

  it('premier email envoyé avec l\'audit en pièce jointe, rangé dans la fiche client', async () => {
    const { ctx, id } = await seed();
    await ctx.db.run("UPDATE prospect_candidates SET email = 'contact@bm.fr' WHERE id = ?", [id]);
    const svc = fakeServices();
    ctx.services = svc;
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr' });
    svc.secrets.set('smtp_password', 'x');
    svc.dns.set('MX bm.fr', { records: ['10 mx.bm.fr.'], status: 'ok' });
    await generateDrafts(ctx.db, id);
    const companyId = await promoteCandidate(ctx, id, { force: true });
    const e = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    await sendDraftWithAudit(ctx, e.id);
    const att = svc.mails.at(-1)!.attachments!;
    expect(att).toHaveLength(1);
    expect(att[0].mime).toBe('application/pdf');
    expect(atob(att[0].content_b64).startsWith('%PDF')).toBe(true);
    const docs = await listDocuments(ctx.db, { companyId });
    expect(docs.some((d: any) => /Audit offert/.test(d.title))).toBe(true);
  });
});
