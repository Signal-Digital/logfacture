/**
 * Fiabilité des envois de prospection : dates de réception, analyse des avis de
 * non-distribution (codes SMTP), preuve de l'adresse exacte, liste d'exclusion,
 * suspension automatique, recalcul de l'historique. Données fictives (.invalid).
 * Aucun envoi réel : services simulés.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx, completeSetup, allowTestSending } from './helpers';
import { fakeServices, mail } from './fakeServices';
import { getSetting, patchSetting } from '@/domain/settings';
import { analyzeDsn, countedBounceSql, emailsIn, headerDateToIso, matchBounce, parseDsnFields } from '@/domain/prospecting/dsn';
import {
  activeSuppression, addressEvidence, assertRecipientAllowed, confirmAddress, enforceAutoSuspension, failureWindow, lastAutoSuspension,
  recordSendingResumed, releaseQuarantine, suppressAddress, SUSPENSION_RULES,
} from '@/domain/prospecting/addressSafety';
import { deliverabilityBackfill } from '@/domain/prospecting/deliverabilityBackfill';
import { deliveryStats } from '@/domain/prospecting/deliveryStats';
import { syncInbox, technicalBounces } from '@/domain/prospecting/inbox';
import { confirmCandidateEmail, generateDrafts, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp, sendFollowUpBatch, sendTestEmail } from '@/domain/prospecting/smtp';
import { assertCanSend } from '@/domain/prospecting/sendGuard';
import { checkEmail } from '@/domain/prospecting/deliverability';
import { checkMessage } from '@/domain/prospecting/messageGuard';
import { initDatabase } from '@/domain/seed';

afterEach(() => { vi.useRealTimers(); });

// ---------------------------------------------------------------- avis fictifs

const IONOS_GENERIC = `This message was created automatically by mail delivery software.

A message that you sent could not be delivered to one or more of
its recipients. This is a permanent error. The following address(es)
failed:

contact@anne-exemple.invalid
could not be reached.

Possible reasons:
- The recipient's mailbox is full.
- The recipient's mail server is temporarily unavailable.
What you can do:
- Check the address.`;

const GMAIL_NOSUCHUSER_TEXT = `Address not found
Your message wasn't delivered to jean@inconnu-exemple.invalid because the address couldn't be found, or is unable to receive mail.
The response from the remote server was:
550 5.1.1 The email account that you tried to reach does not exist. NoSuchUser`;

const DSN_PART = (rcpt: string, status: string, diag: string, action = 'failed') => `Reporting-MTA: dns; mx.exemple.invalid
Arrival-Date: Mon, 21 Dec 2026 10:00:00 +0100

Final-Recipient: rfc822; ${rcpt}
Action: ${action}
Status: ${status}
Diagnostic-Code: smtp; ${diag}

Message-ID: <prospect-1@signal.invalid>`;

describe('dates de réception', () => {
  it('en-tête RFC 5322 (décalage numérique ou zone nommée) et ISO → ISO UTC ; illisible → null', () => {
    expect(headerDateToIso('Wed, 30 Dec 2026 13:18:50 +0100')).toBe('2026-12-30T12:18:50.000Z');
    expect(headerDateToIso('30 Dec 2026 13:18:50 -0500 (EST)')).toBe('2026-12-30T18:18:50.000Z');
    expect(headerDateToIso('Tue, 1 Dec 2026 08:05 PST')).toBe('2026-12-01T16:05:00.000Z');
    expect(headerDateToIso('2026-12-07T09:00:00.000Z')).toBe('2026-12-07T09:00:00.000Z');
    expect(headerDateToIso('')).toBeNull();
    expect(headerDateToIso('pas une date')).toBeNull();
    // Comparaison chronologique correcte (le tri sur le texte RFC « Wed, … » était faux).
    expect(headerDateToIso('Mon, 7 Dec 2026 09:00:00 +0000')! < headerDateToIso('Sat, 26 Dec 2026 09:00:00 +0000')!).toBe(true);
  });
});

describe('analyse des avis de non-distribution', () => {
  it('partie technique (message/delivery-status) : Status, Diagnostic-Code, Final-Recipient, Message-ID', () => {
    const f = parseDsnFields(DSN_PART('anne@exemple.invalid', '5.1.1', '550 5.1.1 <anne@exemple.invalid>: Recipient address rejected: User unknown'));
    expect(f).toMatchObject({ action: 'failed', status: '5.1.1', recipients: ['anne@exemple.invalid'] });
    expect(f.diagnostic).toMatch(/User unknown/);
    expect(f.messageIds).toContain('<prospect-1@signal.invalid>');
  });

  it('classement : définitif, incertain, temporaire, blocage, retard, accusé de lecture, avis de remise', () => {
    const t = (m: Partial<Parameters<typeof analyzeDsn>[0]>) => analyzeDsn({ subject: 'Mail delivery failed', text: '', content_type: 'multipart/report', ...m }).type;
    expect(t({ dsn: DSN_PART('a@x.invalid', '5.1.1', '550 5.1.1 user unknown') })).toBe('definitif');
    expect(t({ subject: 'Delivery Status Notification (Failure)', text: GMAIL_NOSUCHUSER_TEXT })).toBe('definitif');
    // IONOS générique : « could not be reached », aucun code ; la liste « Possible reasons » est ignorée.
    expect(t({ text: IONOS_GENERIC })).toBe('incertain');
    expect(t({ dsn: DSN_PART('a@x.invalid', '4.2.2', '452 4.2.2 mailbox full') })).toBe('temporaire');
    expect(t({ dsn: DSN_PART('a@x.invalid', '5.2.2', '552 5.2.2 mailbox full') })).toBe('temporaire');
    expect(t({ dsn: DSN_PART('a@x.invalid', '5.7.1', '550 5.7.1 Message rejected due to policy') })).toBe('blocage');
    expect(t({ text: '550-5.7.1 Messages missing a valid Message-ID header are not accepted.' })).toBe('blocage');
    expect(t({ subject: 'Delivery Status Notification (Delay)', dsn: DSN_PART('a@x.invalid', '4.4.7', 'timeout', 'delayed') })).toBe('retard');
    expect(t({ subject: 'Warning: message delayed', text: 'This is a warning only. The server will continue to retry.' })).toBe('retard');
    expect(t({ subject: 'Lu : Votre message', content_type: 'multipart/report; report-type=disposition-notification' })).toBe('lecture');
    expect(t({ dsn: DSN_PART('a@x.invalid', '2.0.0', 'delivered', 'delivered') })).toBe('non_rebond');
    // Code générique 5.0.0 sans explication : incertain (jamais « inexistante » sans preuve).
    expect(t({ dsn: DSN_PART('a@x.invalid', '5.0.0', '550 5.0.0 rejected') })).toBe('incertain');
  });

  it('rapprochement exact : Message-ID, puis destinataire final, puis adresse citée (plus de correspondance partielle)', () => {
    const targets = [
      { candidate_id: 1, recipient: 'jeanne@exemple.invalid', message_id: '<a@signal.invalid>' },
      { candidate_id: 2, recipient: 'anne@exemple.invalid', message_id: '<b@signal.invalid>' },
    ];
    // « anne@… » est contenu dans « jeanne@… » : l'ancienne recherche par sous-chaîne se trompait.
    expect(emailsIn('Échec pour jeanne@exemple.invalid')).toEqual(['jeanne@exemple.invalid']);
    const a = analyzeDsn({ subject: 'Undeliverable', text: 'Échec pour jeanne@exemple.invalid : 550 5.1.1 user unknown', content_type: '' });
    expect(matchBounce(a, 'Échec pour jeanne@exemple.invalid', [...targets].reverse())).toEqual({ candidate_id: 1, recipient: 'jeanne@exemple.invalid' });
    const byId = analyzeDsn({ subject: 'Undeliverable', text: '', content_type: '', dsn: DSN_PART('autre@exemple.invalid', '5.1.1', 'unknown').replace('prospect-1', 'x') });
    expect(matchBounce({ ...byId, messageIds: ['<b@signal.invalid>'] }, '', targets)).toEqual({ candidate_id: 2, recipient: 'anne@exemple.invalid' });
  });
});

// ---------------------------------------------------------------- base de test

async function sendingSetup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const svc = fakeServices();
  ctx.services = svc;
  await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.exemple.invalid', smtp_user: 'moi@signal.invalid', smtp_from: 'moi@signal.invalid', imap_enabled: true });
  svc.secrets.set('smtp_password', 'x');
  await allowTestSending(ctx.db);
  let n = 0;
  const add = async (email: string, over: Record<string, unknown> = {}) => {
    n += 1;
    svc.dns.set(`MX ${email.split('@')[1]}`, { records: ['10 mx.'], status: 'ok' });
    const base: Record<string, unknown> = {
      name: `Entreprise Exemple ${n}`, siren: `9${String(n).padStart(8, '0')}`, city: 'Dijon', source: 'sirene', status: 'qualifie', score: 70, email,
      naf_code: '43.22A', website_status: 'absent', site_state: 'non_trouve', no_site_confirmed_at: '2026-12-01T10:00:00Z', email_status: 'manuelle', ...over,
    };
    const keys = Object.keys(base);
    const id = (await ctx.db.run(`INSERT INTO prospect_candidates (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => base[k] as any))).lastInsertId as number;
    await generateDrafts(ctx.db, id);
    await promoteCandidate(ctx, id, { force: true });
    const first = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    return { id, first };
  };
  return { ctx, svc, add };
}

/** Prospect fictif sans confirmation d'adresse (aucune ligne de confirmation). */
async function unconfirmed(ctx: Awaited<ReturnType<typeof sendingSetup>>["ctx"], email: string, over: Record<string, string> = {}) {
  const id = (await ctx.db.run(
    "INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, email_status, website, website_status, site_state) VALUES ('Prospect Non Vérifié', NULL, 'Dijon', 'sirene', 'qualifie', 70, ?, ?, ?, ?, ?)",
    [email, over.email_status ?? null, over.website ?? null, over.website_status ?? 'absent', over.site_state ?? 'non_trouve'],
  )).lastInsertId as number;
  await ctx.db.run('DELETE FROM email_confirmations WHERE candidate_id = ?', [id]); // données de test uniquement
  return id;
}

describe('preuve de l’adresse exacte', () => {
  it('publiée / confirmée par vous / boîte vérifiée / non vérifiée ; un contrôle MX ne prouve rien', async () => {
    const { ctx, svc } = await sendingSetup();
    // Adresse devinée sur le domaine (MX valide) : non vérifiée.
    svc.dns.set('MX devine-exemple.invalid', { records: ['10 mx.'], status: 'ok' });
    const guessed = await unconfirmed(ctx, 'prenom.nom@devine-exemple.invalid');
    expect((await addressEvidence(ctx.db, 'prenom.nom@devine-exemple.invalid', guessed)).level).toBe('non_verifiee');
    const mx = await checkEmail(ctx, 'prenom.nom@devine-exemple.invalid');
    expect(mx.reasons.join(' ')).toMatch(/ne prouve pas que la boîte existe/);
    // Ancien statut « manuelle » sans source : insuffisant.
    const legacy = await unconfirmed(ctx, 'legacy@exemple.invalid', { email_status: 'manuelle' });
    expect((await addressEvidence(ctx.db, 'legacy@exemple.invalid', legacy)).level).toBe('non_verifiee');
    // Publiée : trouvée sur le site officiel confirmé, même domaine.
    const pub = await unconfirmed(ctx, 'contact@site-exemple.invalid', { email_status: 'confirmee', website: 'https://www.site-exemple.invalid', website_status: 'verifie', site_state: 'confirme' });
    expect((await addressEvidence(ctx.db, 'contact@site-exemple.invalid', pub)).level).toBe('publiee');
    // Même statut, mais domaine différent du site : non vérifiée.
    const other = await unconfirmed(ctx, 'contact@autre-exemple.invalid', { email_status: 'confirmee', website: 'https://www.site2-exemple.invalid', website_status: 'verifie', site_state: 'confirme' });
    expect((await addressEvidence(ctx.db, 'contact@autre-exemple.invalid', other)).level).toBe('non_verifiee');
    // Confirmée par vous : la source est obligatoire.
    await expect(confirmCandidateEmail(ctx.db, legacy, '')).rejects.toThrow(/Indiquez où/);
    await confirmCandidateEmail(ctx.db, legacy, 'carte de visite remise au salon');
    expect((await addressEvidence(ctx.db, 'LEGACY@exemple.invalid ', legacy))).toMatchObject({ level: 'confirmee_manuellement' });
    // Boîte vérifiée : un message reçu de cette adresse exacte.
    await ctx.db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, kind) VALUES ('r1', ?, 'prenom.nom@devine-exemple.invalid', 'reponse')", [guessed]);
    expect((await addressEvidence(ctx.db, 'prenom.nom@devine-exemple.invalid', guessed)).level).toBe('verifiee');
  });

  it('provenance contrôlée quelle que soit l’origine : destinataire modifié à la main → bloqué jusqu’à confirmation', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { first } = await add('contact@origine-exemple.invalid');
    svc.dns.set('MX saisie-exemple.invalid', { records: ['10 mx.'], status: 'ok' });
    await ctx.db.run("UPDATE outreach_drafts SET recipient = 'devine@saisie-exemple.invalid' WHERE id = ?", [first.id]);
    await expect(sendDraftBySmtp(ctx, first.id)).rejects.toThrow(/Adresse non vérifiée/);
    await expect(assertCanSend(ctx, first.id)).rejects.toThrow(/Adresse non vérifiée/); // ouverture dans la messagerie du poste
    expect(svc.mails).toHaveLength(0);
    await confirmAddress(ctx.db, 'devine@saisie-exemple.invalid', 'donnée au téléphone par la gérante', first.candidate_id);
    await sendDraftBySmtp(ctx, first.id);
    expect(svc.mails.map((m) => m.to)).toEqual(['devine@saisie-exemple.invalid']);
  });

  it('nouveau contrôle de l’adresse exacte au moment de l’envoi : destinataire changé pendant la vérification → annulé', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { first } = await add('contact@course-exemple.invalid');
    const lookup = svc.dnsLookup.bind(svc);
    svc.dnsLookup = async (name, rtype) => {
      // Pendant le contrôle DNS, le brouillon est modifié (autre fenêtre, import…).
      await ctx.db.run("UPDATE outreach_drafts SET recipient = 'autre@course-exemple.invalid' WHERE id = ?", [first.id]);
      return lookup(name, rtype);
    };
    await expect(sendDraftBySmtp(ctx, first.id)).rejects.toThrow(/a changé pendant la vérification/);
    expect(svc.mails).toHaveLength(0);
  });
});

describe('liste d’exclusion centralisée', () => {
  it('échec définitif → exclue sans retour ; incertain → quarantaine levée par vous avec motif ; nouvel échec → rétablie', async () => {
    const { ctx } = await sendingSetup();
    await suppressAddress(ctx.db, { email: 'Def@Exemple.invalid', status: 'exclue', reason: 'Adresse inexistante (5.1.1)', smtpStatus: '5.1.1' });
    const def = (await activeSuppression(ctx.db, 'def@exemple.invalid'))!;
    expect(def.status).toBe('exclue');
    await expect(releaseQuarantine(ctx.db, def.id, 'je pense que ça marche')).rejects.toThrow(/reste bloquée/);
    // Une quarantaine ne peut pas assouplir une exclusion.
    await suppressAddress(ctx.db, { email: 'def@exemple.invalid', status: 'quarantaine', reason: 'incertain' });
    expect((await activeSuppression(ctx.db, 'def@exemple.invalid'))!.status).toBe('exclue');
    await suppressAddress(ctx.db, { email: 'q@exemple.invalid', status: 'quarantaine', reason: 'Motif incertain' });
    const q = (await activeSuppression(ctx.db, 'q@exemple.invalid'))!;
    await expect(releaseQuarantine(ctx.db, q.id, '')).rejects.toThrow(/Indiquez pourquoi/);
    await releaseQuarantine(ctx.db, q.id, 'confirmée par téléphone avec le gérant');
    expect(await activeSuppression(ctx.db, 'q@exemple.invalid')).toBeNull();
    await suppressAddress(ctx.db, { email: 'q@exemple.invalid', status: 'quarantaine', reason: 'Nouvel échec' });
    expect((await activeSuppression(ctx.db, 'q@exemple.invalid'))!.status).toBe('quarantaine');
    // Rien n'est supprimé : l'historique reste.
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM email_suppressions'))!.n).toBe(2);
    // Toutes les étapes sont bloquées, rendez-vous compris ; une adresse exclue ne peut pas être confirmée.
    await expect(assertRecipientAllowed(ctx.db, { email: 'def@exemple.invalid', step: 20 })).rejects.toThrow(/Adresse exclue/);
    await expect(confirmAddress(ctx.db, 'def@exemple.invalid', 'page contact')).rejects.toThrow(/ne peut pas être confirmée/);
  });

  it('relances : adresse en échec bloquée dans l’envoi en lot ; email d’essai jamais vers un prospect', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { id, first } = await add('relance@exemple-lot.invalid');
    await sendDraftBySmtp(ctx, first.id);
    await suppressAddress(ctx.db, { email: 'relance@exemple-lot.invalid', status: 'quarantaine', reason: 'Motif incertain', candidateId: id });
    const relance = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 1)!;
    await ctx.db.run("UPDATE outreach_drafts SET scheduled_for = '2026-12-01' WHERE id = ?", [relance.id]);
    const before = svc.mails.length;
    const r = await sendFollowUpBatch(ctx, [relance.id], { pauseMs: 0 });
    expect(r.sent).toBe(0);
    expect(svc.mails.length).toBe(before);
    await expect(sendTestEmail(ctx, { to: 'relance@exemple-lot.invalid' })).rejects.toThrow(/exclue ou en quarantaine|prospect/);
  });
});

describe('suspension automatique', () => {
  async function window(ctx: Awaited<ReturnType<typeof sendingSetup>>['ctx'], sent: number, fails: { def?: number; unc?: number; block?: number }) {
    const now = new Date();
    let i = 0;
    const add = async (type: string | null) => {
      i += 1;
      const r = `p${i}@fenetre-exemple.invalid`;
      const c = (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status, email) VALUES (?, 'test', 'ajoute_crm', ?)", [`Fenêtre ${i}`, r])).lastInsertId;
      await ctx.db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, status, recipient, body, sent_at) VALUES (?, 'email', 0, 'envoye', ?, 'x', ?)", [c, r, now.toISOString()]);
      if (type) await ctx.db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, kind, bounce_type, bounce_recipient, received_iso) VALUES (?, ?, 'mailer-daemon@exemple.invalid', 'rebond', ?, ?, ?)", [`k${i}`, c, type, r, now.toISOString()]);
    };
    for (let k = 0; k < (fails.def ?? 0); k++) await add('definitif');
    for (let k = 0; k < (fails.unc ?? 0); k++) await add('incertain');
    for (let k = 0; k < (fails.block ?? 0); k++) await add('blocage');
    while (i < sent) await add(null);
  }

  it('règles : fenêtre 30 jours, dénominateur = destinataires distincts, échantillon minimal 30', () => {
    expect(SUSPENSION_RULES).toMatchObject({ windowDays: 30, minSample: 30, maxDefinitiveRate: 0.03, maxFailureRate: 0.05, smallSampleMaxDefinitive: 2, smallSampleMaxFailures: 3, maxBlockages: 1 });
  });

  it.each([
    ['40 destinataires, 1 définitif (2,5 %)', 40, { def: 1 }, false],
    ['30 destinataires, 1 définitif (3,3 %)', 30, { def: 1 }, true],
    ['40 destinataires, 2 incertains (5 %)', 40, { unc: 2 }, false],
    ['40 destinataires, 1 définitif + 2 incertains (7,5 %)', 40, { def: 1, unc: 2 }, true],
    ['petit volume : 10 destinataires, 1 définitif', 10, { def: 1 }, false],
    ['petit volume : 10 destinataires, 2 définitifs', 10, { def: 2 }, true],
    ['petit volume : 10 destinataires, 1 définitif + 2 incertains', 10, { def: 1, unc: 2 }, true],
    ['un blocage (5.7.x)', 50, { block: 1 }, true],
  ] as const)('%s → suspension : %s', async (_label, sent, fails, expected) => {
    const { ctx } = await sendingSetup();
    await window(ctx, sent, fails);
    const r = await enforceAutoSuspension(ctx.db);
    expect(r.window.sent).toBe(sent);
    expect(r.suspended).toBe(expected);
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(expected);
  });

  it('jamais de reprise automatique ; reprise manuelle : la fenêtre repart de zéro, exclusions conservées', async () => {
    const { ctx } = await sendingSetup();
    await window(ctx, 10, { def: 2 });
    await enforceAutoSuspension(ctx.db);
    expect((await lastAutoSuspension(ctx.db))!.reason).toMatch(/2 adresses en échec définitif sur 10/);
    // Le temps passe, les échecs sortent de la fenêtre : la suspension reste.
    vi.setSystemTime(new Date('2027-03-01T10:00:00'));
    expect((await enforceAutoSuspension(ctx.db)).suspended).toBe(false);
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(true);
    // Vous levez la suspension : la fenêtre commence maintenant.
    vi.setSystemTime(new Date('2026-12-23T11:00:00'));
    await patchSetting(ctx.db, 'prospecting', { sending_paused: false });
    await recordSendingResumed(ctx.db);
    expect((await failureWindow(ctx.db)).sent).toBe(0);
  });

  it('contrôle défensif avant tout premier email : seuil dépassé → envoi refusé', async () => {
    const { ctx, svc, add } = await sendingSetup();
    await window(ctx, 5, { def: 2 });
    const { first } = await add('nouveau@seuil-exemple.invalid');
    await expect(sendDraftBySmtp(ctx, first.id)).rejects.toThrow(/suspendus/);
    expect(svc.mails).toHaveLength(0);
  });
});

describe('lecture des avis (intégration)', () => {
  it('définitif → exclue, relances annulées ; doublons comptés une fois ; retard sans effet ; incertain → quarantaine ; dates ISO', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const a = await add('anne@def-exemple.invalid');
    const b = await add('contact@anne-exemple.invalid');
    const c = await add('jeanne@retard-exemple.invalid');
    for (const x of [a, b, c]) await sendDraftBySmtp(ctx, x.first.id);
    const planned = async (id: number) => (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).length;
    expect(await planned(a.id)).toBe(2);
    svc.inbox.push(
      mail({ uid: 1, message_id: '<d1@mx>', from: 'MAILER-DAEMON@exemple.invalid', subject: 'Undelivered Mail Returned to Sender', date: 'Mon, 21 Dec 2026 10:00:00 +0100', content_type: 'multipart/report',
        text: 'Your message could not be delivered.', dsn: DSN_PART('anne@def-exemple.invalid', '5.1.1', '550 5.1.1 <anne@def-exemple.invalid>: Recipient address rejected: User unknown'), folder: 'INBOX' }),
      mail({ uid: 2, message_id: '<d2@mx>', from: 'MAILER-DAEMON@exemple.invalid', subject: 'Mail delivery failed: returning message to sender', date: 'Tue, 22 Dec 2026 09:00:00 +0100', text: IONOS_GENERIC }),
      mail({ uid: 3, message_id: '<d3@mx>', from: 'MAILER-DAEMON@exemple.invalid', subject: 'Mail delivery failed: returning message to sender', date: 'Tue, 22 Dec 2026 11:00:00 +0100', text: IONOS_GENERIC }),
      mail({ uid: 4, message_id: '<d4@mx>', from: 'postmaster@exemple.invalid', subject: 'Delivery Status Notification (Delay)', date: 'Tue, 22 Dec 2026 12:00:00 +0100', content_type: 'multipart/report',
        dsn: DSN_PART('jeanne@retard-exemple.invalid', '4.4.7', 'Connection timed out', 'delayed') }),
    );
    const r = await syncInbox(ctx);
    expect(r.bounces).toBe(2);
    const rows = await ctx.db.all<{ message_key: string; bounce_type: string; smtp_status: string | null; bounce_recipient: string | null; duplicate_of: number | null; received_iso: string; candidate_id: number }>('SELECT * FROM inbox_messages ORDER BY id');
    expect(rows.map((x) => [x.bounce_type, x.bounce_recipient])).toEqual([
      ['definitif', 'anne@def-exemple.invalid'],
      ['incertain', 'contact@anne-exemple.invalid'],
      ['incertain', 'contact@anne-exemple.invalid'],
      ['retard', 'jeanne@retard-exemple.invalid'],
    ]);
    expect(rows[0]).toMatchObject({ smtp_status: '5.1.1', received_iso: '2026-12-21T09:00:00.000Z', candidate_id: a.id });
    expect(rows[2].duplicate_of).toBe((await ctx.db.get<{ id: number }>("SELECT id FROM inbox_messages WHERE message_key = '<d2@mx>'"))!.id);
    expect((await activeSuppression(ctx.db, 'anne@def-exemple.invalid'))!.status).toBe('exclue');
    expect((await activeSuppression(ctx.db, 'contact@anne-exemple.invalid'))!.status).toBe('quarantaine');
    expect(await activeSuppression(ctx.db, 'jeanne@retard-exemple.invalid')).toBeNull();
    expect(await planned(a.id)).toBe(0);
    expect(await planned(c.id)).toBe(2); // retard : relances conservées
    // Compté une fois par adresse.
    expect((await ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM inbox_messages WHERE ${countedBounceSql()} AND duplicate_of IS NULL`))!.n).toBe(2);
    // 3 destinataires, 1 définitif + 1 incertain : petit volume, seuil non atteint (2 définitifs ou 3 échecs).
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(false);
    expect(await technicalBounces(ctx)).toHaveLength(0);
    // Plus aucun envoi possible vers l'adresse exclue.
    await expect(assertRecipientAllowed(ctx.db, { email: 'anne@def-exemple.invalid', candidateId: a.id, step: 1 })).rejects.toThrow(/Adresse exclue/);
  });

  it('blocage (5.7.1) : quarantaine et suspension immédiate', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const a = await add('bloc@bloc-exemple.invalid');
    await sendDraftBySmtp(ctx, a.first.id);
    svc.inbox.push(mail({ uid: 9, message_id: '<b9@mx>', from: 'MAILER-DAEMON@exemple.invalid', subject: 'Undeliverable', content_type: 'multipart/report',
      dsn: DSN_PART('bloc@bloc-exemple.invalid', '5.7.1', '550 5.7.1 Message rejected because of DMARC policy') }));
    await syncInbox(ctx);
    expect((await activeSuppression(ctx.db, 'bloc@bloc-exemple.invalid'))!.status).toBe('quarantaine');
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(true);
    expect((await lastAutoSuspension(ctx.db))!.reason).toMatch(/blocage/);
  });
});

describe('recalcul de l’historique (base fictive)', () => {
  async function historic() {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const cand = async (name: string, email: string) => (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status, email) VALUES (?, 'test', 'ajoute_crm', ?)", [name, email])).lastInsertId as number;
    const sent = async (c: number, r: string, at: string, step = 0, prompt: string | null = null) =>
      ctx.db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, status, recipient, body, sent_at, prompt_version) VALUES (?, 'email', ?, 'envoye', ?, 'x', ?, ?)", [c, step, r, at, prompt]);
    const g = await cand('Historique Gmail', 'jean@inconnu-exemple.invalid');
    const i = await cand('Historique Ionos', 'contact@anne-exemple.invalid');
    const t = await cand('Historique Tronqué', 'info@tronque-exemple.invalid');
    await sent(g, 'jean@inconnu-exemple.invalid', '2026-12-10T10:00:00.000Z');
    await sent(i, 'contact@anne-exemple.invalid', '2026-12-10T10:05:00.000Z');
    await sent(t, 'info@tronque-exemple.invalid', '2026-12-11T10:05:00.000Z', 0, 'ia-exemple');
    const bounce = (key: string, c: number, received: string, subject: string, snippet: string) =>
      ctx.db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, subject, received_at, snippet, kind, status, action) VALUES (?, ?, 'mailer-daemon@exemple.invalid', ?, ?, ?, 'rebond', 'a_traiter', 'Adresse refusée')", [key, c, subject, received, snippet]);
    await bounce('h1', g, 'Thu, 10 Dec 2026 11:00:00 +0100', 'Delivery Status Notification (Failure)', GMAIL_NOSUCHUSER_TEXT);
    await bounce('h2', i, 'Thu, 10 Dec 2026 11:10:00 +0100', 'Mail delivery failed: returning message to sender', IONOS_GENERIC);
    await bounce('h3', i, 'Fri, 11 Dec 2026 08:00:00 +0100', 'Mail delivery failed: returning message to sender', IONOS_GENERIC);
    await bounce('h4', t, 'Sat, 12 Dec 2026 08:00:00 +0100', 'Mail delivery failed: returning message to sender', 'This message was created automatically by mail delivery software.\nA message that you sent could not be delivered');
    await ctx.db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, subject, received_at, snippet, kind) VALUES ('r1', ?, 'contact@anne-exemple.invalid', 'Re: bonjour', 'Mon, 7 Dec 2026 09:00:00 +0000', 'Merci', 'reponse')", [i]);
    await patchSetting(ctx.db, 'prospecting', { sending_paused: true });
    return { ctx, g, i, t };
  }

  it('dates ISO, reclassement, doublons, exclusion (preuve) ou quarantaine (incertain), aucune donnée supprimée, rejouable', async () => {
    const { ctx, g, i, t } = await historic();
    const before = await ctx.db.all('SELECT id, message_key, candidate_id, from_email, subject, received_at, snippet, kind, status, action FROM inbox_messages ORDER BY id');
    const rep = await deliverabilityBackfill(ctx.db, new Date('2026-12-20T10:00:00Z'));
    expect(rep).toMatchObject({ dates: 5, reclassified: 4, duplicates: 1, excluded: 1, quarantined: 2, unmatched: 0 });
    const rows = await ctx.db.all<{ message_key: string; received_iso: string; bounce_type: string | null; bounce_recipient: string | null; duplicate_of: number | null }>('SELECT * FROM inbox_messages ORDER BY id');
    expect(rows.find((r) => r.message_key === 'h1')).toMatchObject({ received_iso: '2026-12-10T10:00:00.000Z', bounce_type: 'definitif', bounce_recipient: 'jean@inconnu-exemple.invalid' });
    expect(rows.find((r) => r.message_key === 'h3')!.duplicate_of).toBe((await ctx.db.get<{ id: number }>("SELECT id FROM inbox_messages WHERE message_key = 'h2'"))!.id);
    expect(rows.find((r) => r.message_key === 'h4')).toMatchObject({ bounce_type: 'incertain', bounce_recipient: 'info@tronque-exemple.invalid' });
    expect(rows.find((r) => r.message_key === 'r1')).toMatchObject({ received_iso: '2026-12-07T09:00:00.000Z', bounce_type: null });
    expect((await activeSuppression(ctx.db, 'jean@inconnu-exemple.invalid'))).toMatchObject({ status: 'exclue', source: 'historique', candidate_id: g });
    expect((await activeSuppression(ctx.db, 'contact@anne-exemple.invalid'))).toMatchObject({ status: 'quarantaine', candidate_id: i });
    expect((await activeSuppression(ctx.db, 'info@tronque-exemple.invalid'))).toMatchObject({ status: 'quarantaine', candidate_id: t });
    // Colonnes d'origine inchangées, aucune ligne supprimée.
    expect(await ctx.db.all('SELECT id, message_key, candidate_id, from_email, subject, received_at, snippet, kind, status, action FROM inbox_messages ORDER BY id')).toEqual(before);
    // Suspension conservée (jamais levée par le recalcul).
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(true);
    // Rejouable sans effet.
    expect(await deliverabilityBackfill(ctx.db)).toMatchObject({ dates: 0, reclassified: 0, excluded: 0, quarantined: 0 });
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM email_suppressions'))!.n).toBe(3);
    // Statistiques : ancien et nouveau moteurs séparés, par mois.
    const stats = await deliveryStats(ctx.db);
    expect(stats.find((s) => s.engine === 'ancien')).toMatchObject({ month: '2026-12', sent: 2, definitive: 1, uncertain: 1, replies: 1 });
    expect(stats.find((s) => s.engine === 'nouveau')).toMatchObject({ month: '2026-12', sent: 1, uncertain: 1 });
  });

  it('exécuté au démarrage, après la migration (base existante)', async () => {
    const { ctx } = await historic();
    await initDatabase(ctx.db);
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM email_suppressions'))!.n).toBe(3);
    expect((await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'recalcul_rebonds'"))!.n).toBe(1);
  });
});

describe('modèles commerciaux', () => {
  it('relance : un seul lien ; objet qui parle du site sans site confirmé refusé', () => {
    const base = { channel: 'email' as const, step: 1, expectedSalutation: 'Bonjour,', site: 'incertain' as const, confirmedCodes: [], allowedNumbers: [], optoutEmail: 'moi@signal.invalid' };
    const body = 'Bonjour,\n\nJe reviens vers vous au sujet de mon message de la semaine dernière. Un échange d’un quart d’heure vous conviendrait-il cette semaine ou la suivante ? Vous pouvez choisir un moment ici : https://agenda.exemple.invalid/rdv et voir mes offres sur https://www.signal.invalid/offres\n\nBonne journée';
    const r = checkMessage({ subject: 'Re: Question', body }, base);
    expect(r.errors.join(' ')).toMatch(/Plusieurs liens/);
    const s = checkMessage({ subject: 'Votre site internet', body: body.replace(/ et voir.*offres/, '') }, { ...base, step: 0 });
    expect(s.errors.join(' ')).toMatch(/Objet qui parle du site/);
  });
});
