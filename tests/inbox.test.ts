import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx, completeSetup, allowTestSending } from './helpers';
import { patchSetting } from '@/domain/settings';
import { fakeServices, mail } from './fakeServices';
import { bounceReason, classify, freshText, inboxCount, listInbox, prepareResend, syncInbox, technicalBounces } from '@/domain/prospecting/inbox';
import { generateDrafts, getCandidate, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp } from '@/domain/prospecting/smtp';
import { findOptout } from '@/domain/prospecting/compliance';

async function setup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const svc = fakeServices();
  ctx.services = svc;
  await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr', imap_enabled: true });
  svc.secrets.set('smtp_password', 'x');
  await allowTestSending(ctx.db);
  const ids: Record<string, number> = {};
  for (const [siren, name, email] of [['811234567', 'Boulangerie Martin', 'contact@bm.fr'], ['822345678', 'Garage Durand', 'garage@durand.fr'], ['833456789', 'Fleuriste Rose', 'rose@fleur.fr'], ['844567890', 'Plombier Paul', 'paul@plomb.fr']] as const) {
    svc.dns.set(`MX ${email.split('@')[1]}`, { records: ['10 mx.'], status: 'ok' });
    const id = (await ctx.db.run(
      "INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, website_status, email_status) VALUES (?, ?, 'Lyon', 'sirene', 'qualifie', 70, ?, 'absent', 'manuelle')",
      [name, siren, email],
    )).lastInsertId;
    await generateDrafts(ctx.db, id);
    await promoteCandidate(ctx, id, { force: true });
    const e = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    await sendDraftBySmtp(ctx, e.id);
    ids[email] = id;
  }
  return { ctx, svc, ids };
}

afterEach(() => { vi.useRealTimers(); });

describe('lecture des réponses', () => {
  it('classement des messages', () => {
    expect(classify(mail({ from: 'MAILER-DAEMON@ionos.fr', subject: 'Mail delivery failed' }))).toBe('rebond');
    expect(classify(mail({ from: 'a@b.fr', subject: 'Réponse automatique : absence', auto_submitted: 'auto-replied' }))).toBe('absence');
    expect(classify(mail({ from: 'a@b.fr', subject: 'Re: votre site', text: 'STOP\n\nLe 3 déc. 2026, Giovani a écrit :\n> Bonjour' }))).toBe('stop');
    expect(classify(mail({ from: 'a@b.fr', subject: 'Re: votre site', text: 'Merci de ne plus me contacter.' }))).toBe('stop');
    expect(classify(mail({ from: 'a@b.fr', subject: 'Re: votre site', text: 'Bonjour, pas intéressé pour le moment.' }))).toBe('pas_interesse');
    // « stop » cité dans votre propre message (partie citée) : ignoré
    expect(classify(mail({ from: 'a@b.fr', subject: 'Re: votre site', text: 'Oui, appelez-moi jeudi.\n\nLe 3 déc., Giovani a écrit :\n> Répondez STOP pour ne plus recevoir' }))).toBe('reponse');
    expect(freshText('Oui volontiers\n\n-----Message d\'origine-----\nDe : x')).toBe('Oui volontiers');
  });

  it('synchronisation : STOP appliqué, relances suspendues (absence comprise), rebond signalé, messages sans rapport non conservés', async () => {
    const { ctx, svc, ids } = await setup();
    const planned = async (id: number) => (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).length;
    expect(await planned(ids['contact@bm.fr'])).toBe(2);
    svc.inbox.push(
      mail({ uid: 1, message_id: '<1@x>', from: 'Paul Martin <contact@bm.fr>', subject: 'Re: Boulangerie Martin', date: '2026-12-07T09:00:00', text: 'Bonjour, oui ça m\'intéresse, rappelez-moi.\n\nLe 6 déc., Giovani a écrit :\n> ...' }),
      mail({ uid: 2, message_id: '<2@x>', from: 'Garage Durand <garage@durand.fr>', subject: 'Re: votre site', text: 'STOP' }),
      mail({ uid: 3, message_id: '<3@x>', from: 'MAILER-DAEMON@ionos.fr', subject: 'Mail delivery failed: returning message to sender', text: 'This message was created automatically.\nrose@fleur.fr\n  host mx.fleur.fr: 550 user unknown' }),
      mail({ uid: 4, message_id: '<4@x>', from: 'paul@plomb.fr', subject: 'Absence du bureau', auto_submitted: 'auto-replied', text: 'Je suis absent jusqu\'au 15.' }),
      mail({ uid: 5, message_id: '<5@x>', from: 'maman@gmail.com', subject: 'Dimanche', text: 'Bisous' }),
      mail({ uid: 6, message_id: '<6@x>', from: 'contact@signal-digital.fr', subject: 'Copie', text: '' }),
    );
    const r = await syncInbox(ctx);
    expect(r).toMatchObject({ checked: 6, matched: 4, replies: 1, stops: 1, bounces: 1, absences: 1 });
    expect(svc.inboxQueries[0]).toMatchObject({ host: 'imap.ionos.fr', port: 993, username: 'contact@signal-digital.fr' });
    expect(await planned(ids['contact@bm.fr'])).toBe(0);
    expect(await planned(ids['rose@fleur.fr'])).toBe(0);
    // Phase 3 : toute réponse, y compris automatique, interrompt les relances.
    expect(await planned(ids['paul@plomb.fr'])).toBe(0);
    expect(await findOptout(ctx.db, { email: 'garage@durand.fr' })).toBeTruthy();
    expect((await getCandidate(ctx.db, ids['garage@durand.fr']))!.outcome).toBe('stop');
    const rows = await listInbox(ctx);
    expect(rows.map((x) => x.kind).sort()).toEqual(['rebond', 'reponse']);
    expect(rows.find((x) => x.kind === 'reponse')!.snippet).toBe("Bonjour, oui ça m'intéresse, rappelez-moi.");
    expect(await inboxCount(ctx)).toBe(2);
    const all = await ctx.db.all<{ from_email: string }>('SELECT from_email FROM inbox_messages');
    expect(all.some((x) => x.from_email === 'maman@gmail.com')).toBe(false);
    // Nouvelle synchronisation : pas de doublon
    const r2 = await syncInbox(ctx);
    expect(r2.matched).toBe(0);
  });

  it('rebond technique (Message-ID manquant, filtrage) : renvoi préparé pour relecture, rien n’est envoyé', async () => {
    expect(bounceReason('550 5.1.1 user unknown')).toBe('adresse');
    expect(bounceReason("550-5.7.1 Messages missing a valid Message-ID header are not accepted.")).toBe('technique');
    const { ctx, svc, ids } = await setup();
    const sent = svc.mails.length;
    svc.inbox.push(
      mail({ uid: 7, message_id: '<7@x>', from: 'MAILER-DAEMON@ionos.fr', subject: 'Mail delivery failed', text: 'contact@bm.fr\n  host gmail-smtp-in.l.google.com: 550-5.7.1 Messages missing a valid Message-ID header are not accepted.' }),
      mail({ uid: 8, message_id: '<8@x>', from: 'MAILER-DAEMON@ionos.fr', subject: 'Mail delivery failed', text: 'rose@fleur.fr\n  550 5.1.1 user unknown' }),
    );
    await syncInbox(ctx);
    const tech = await technicalBounces(ctx);
    expect(tech).toHaveLength(1);
    const rows = await listInbox(ctx);
    expect(rows.find((x) => x.id === tech[0])!.action).toMatch(/raison technique/);
    const draftId = await prepareResend(ctx, tech[0]);
    expect(draftId).toBeTruthy();
    const d = (await listDrafts(ctx.db, { candidateId: ids['contact@bm.fr'] })).find((x) => x.id === draftId)!;
    expect(d).toMatchObject({ status: 'brouillon', step: 0, recipient: 'contact@bm.fr' });
    expect(svc.mails.length).toBe(sent);
    expect(await technicalBounces(ctx)).toHaveLength(0);
  });

  it('désactivée par défaut', async () => {
    const ctx = await newCtx();
    ctx.services = fakeServices();
    await expect(syncInbox(ctx)).rejects.toThrow(/désactivée/);
  });
});
