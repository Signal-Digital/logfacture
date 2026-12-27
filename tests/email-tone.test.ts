import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx, completeSetup, allowTestSending } from './helpers';
import { patchSetting } from '@/domain/settings';
import { fakeServices } from './fakeServices';
import { generateDrafts, listDrafts, pendingEmailRewrites, promoteCandidate, rewritePendingEmails } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp } from '@/domain/prospecting/smtp';

async function setup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const svc = fakeServices();
  ctx.services = svc;
  await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr' });
  svc.secrets.set('smtp_password', 'x');
  svc.dns.set('MX bm.fr', { records: ['10 mx.'], status: 'ok' });
  await allowTestSending(ctx.db);
  // Absence de site confirmée par vous, adresse confirmée par vous.
  const id = (await ctx.db.run(
    "INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, website_status, site_state, no_site_confirmed_at, email_status) VALUES ('Boulangerie Martin', '811234567', 'Lyon', 'sirene', 'qualifie', 70, 'contact@bm.fr', 'absent', 'non_trouve', '2026-12-01T10:00:00Z', 'manuelle')",
  )).lastInsertId;
  await generateDrafts(ctx.db, id);
  await promoteCandidate(ctx, id, { force: true });
  return { ctx, svc, id };
}

afterEach(() => { vi.useRealTimers(); });

describe('ton des emails et relances dans la même conversation', () => {
  it('premier email court, sans lien ni alarme ; relance rattachée au premier email', async () => {
    const { ctx, svc, id } = await setup();
    const first = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    expect(first.body).toMatch(/Est-ce un sujet qui vous intéresse \?/);
    expect(first.body).not.toMatch(/concurrents|perdre/);
    await sendDraftBySmtp(ctx, first.id);
    const sentId = svc.mails[0].message_id!;
    expect(sentId).toMatch(/^<\d{14}\.[0-9a-f]{24}@signal-digital\.fr>$/);
    expect(svc.mails[0].in_reply_to).toBeNull();
    const follow = (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).find((d) => d.channel === 'email' && d.step === 1)!;
    expect(follow.subject).toBe(`Re: ${first.subject}`);
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE id = ?", [follow.id]);
    await sendDraftBySmtp(ctx, follow.id);
    expect(svc.mails[1]).toMatchObject({ subject: `Re: ${first.subject}`, in_reply_to: sentId });
    expect(svc.mails[1].message_id).not.toBe(sentId);
  });

  it('relance sans premier email identifié (envoi ancien) : pas de faux « Re: »', async () => {
    const { ctx, svc, id } = await setup();
    const first = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    await sendDraftBySmtp(ctx, first.id);
    await ctx.db.run('UPDATE outreach_drafts SET message_id = NULL WHERE id = ?', [first.id]);
    const follow = (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).find((d) => d.step === 1)!;
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE id = ?", [follow.id]);
    await sendDraftBySmtp(ctx, follow.id);
    expect(svc.mails[1].subject).toBe(first.subject);
    expect(svc.mails[1].in_reply_to).toBeNull();
  });

  it('réécriture des emails pas encore envoyés avec le nouveau ton (rien n’est envoyé, dates conservées)', async () => {
    const { ctx, svc, id } = await setup();
    const first = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    await ctx.db.run("UPDATE outreach_drafts SET body = 'ancien texte : vous perdez des clients', status = 'approuve' WHERE id = ?", [first.id]);
    expect(await pendingEmailRewrites(ctx.db)).toEqual({ first: 1, followUps: 0 });
    const r = await rewritePendingEmails(ctx.db);
    expect(r).toEqual({ first: 1, followUps: 0 });
    const d = (await listDrafts(ctx.db, { candidateId: id })).find((x) => x.id === first.id)!;
    expect(d.status).toBe('brouillon');
    expect(d.body).not.toContain('ancien texte');
    expect(svc.mails).toHaveLength(0);
    // Relances planifiées : réécrites, date inchangée.
    await sendDraftBySmtp(ctx, first.id);
    const f = (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).find((x) => x.step === 2)!;
    await ctx.db.run("UPDATE outreach_drafts SET body = 'ancienne relance' WHERE id = ?", [f.id]);
    const r2 = await rewritePendingEmails(ctx.db);
    expect(r2.followUps).toBe(2);
    const f2 = (await listDrafts(ctx.db, { candidateId: id })).find((x) => x.id === f.id)!;
    expect(f2).toMatchObject({ status: 'planifie', scheduled_for: f.scheduled_for });
    expect(f2.body).toContain('dernier message');
  });
});

describe("email d'essai", () => {
  it("vers une adresse perso, sous forme d'exemple de prospection ; bilan des envois", async () => {
    const { ctx, svc, id } = await setup();
    const { sendTestEmail, sendingStats } = await import('@/domain/prospecting/smtp');
    const r = await sendTestEmail(ctx, { to: 'giovani.perso@gmail.com', sample: true });
    expect(r.to).toBe('giovani.perso@gmail.com');
    expect(svc.mails[0].to).toBe('giovani.perso@gmail.com');
    expect(svc.mails[0].subject).toMatch(/^\[EXEMPLE\] /);
    expect(svc.mails[0].body).toContain('Boulangerie Exemple');
    expect(svc.mails[0].message_id).toMatch(/@signal-digital\.fr>$/);
    await sendTestEmail(ctx);
    expect(svc.mails[1].to).toBe('contact@signal-digital.fr');
    await expect(sendTestEmail(ctx, { to: 'pas une adresse' })).rejects.toThrow(/invalide/);
    // Un email envoyé par SMTP, un marqué « envoyé » à la main.
    const first = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    await sendDraftBySmtp(ctx, first.id);
    const { markDraftSent } = await import('@/domain/prospecting/candidates');
    const f = (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).find((d) => d.step === 1)!;
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE id = ?", [f.id]);
    await markDraftSent(ctx, f.id);
    expect(await sendingStats(ctx)).toEqual({ smtp: 1, manual: 1 });
  });
});
