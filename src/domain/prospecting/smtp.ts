/**
 * Envoi direct d'un email de prospection par votre serveur SMTP (IONOS…),
 * uniquement sur votre clic, après relecture : la validation humaine reste
 * obligatoire. Le prospect doit être ajouté au CRM avant tout envoi.
 */
import { activeSuppression, assertRecipientAllowed, normalizeEmail } from './addressSafety';
import { BusinessError, assert, type Ctx } from '../context';
import { getAllSettings } from '../settings';
import { findOptout } from './compliance';
import { getCandidate, markDraftSent, type Draft, type DraftRow } from './candidates';
import { assertDeliverable } from './deliverability';
import { buildEmail, defaultSignature, type MessageContext } from './messages';
import { assertCanSend, ensureFreshInbox, isProspectingStep, sendingBudget } from './sendGuard';

/** Bilan des emails de prospection marqués envoyés : partis par Signal Desk (SMTP) ou via votre messagerie. */
export async function sendingStats(ctx: Ctx, days = 30): Promise<{ smtp: number; manual: number }> {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const r = await ctx.db.get<{ smtp: number; manual: number }>(
    `SELECT SUM(CASE WHEN notes LIKE '%Envoyé directement par Signal Desk (SMTP)%' THEN 1 ELSE 0 END) AS smtp,
            SUM(CASE WHEN notes LIKE '%Envoyé directement par Signal Desk (SMTP)%' THEN 0 ELSE 1 END) AS manual
     FROM activities WHERE type = 'email' AND (title = 'Email de prospection envoyé' OR title LIKE 'Relance n° %') AND created_at >= ?`,
    [since],
  );
  return { smtp: r?.smtp ?? 0, manual: r?.manual ?? 0 };
}

export interface SmtpStatus {
  ready: boolean;
  reason?: string;
}

export async function smtpStatus(ctx: Ctx): Promise<SmtpStatus> {
  const s = await getAllSettings(ctx.db);
  const e = s.email;
  if (!ctx.services) return { ready: false, reason: "Disponible dans l'application de bureau." };
  if (!e.smtp_enabled) return { ready: false, reason: 'Envoi direct désactivé (Paramètres de l’agent → Services connectés).' };
  if (!e.smtp_host || !e.smtp_user) return { ready: false, reason: 'Serveur ou identifiant SMTP manquant.' };
  if (!(await ctx.services.secretHas('smtp_password'))) return { ready: false, reason: 'Mot de passe SMTP non enregistré.' };
  return { ready: true };
}

export interface SmtpAttachment {
  filename: string;
  content_b64: string;
  mime: string;
}

/** Identifiant unique d'email au nom du domaine d'expédition. */
export function newMessageId(fromEmail: string): string {
  const domain = (fromEmail.split('@')[1] || 'signal-desk.local').trim().toLowerCase().replace(/[^a-z0-9.-]/g, '') || 'signal-desk.local';
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `<${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.${rnd}@${domain}>`;
}

async function message(ctx: Ctx, to: string, subject: string, body: string, attachments: SmtpAttachment[] = []) {
  const s = await getAllSettings(ctx.db);
  const e = s.email;
  return {
    host: e.smtp_host.trim(),
    port: Number(e.smtp_port) || (e.smtp_security === 'tls' ? 465 : 587),
    security: e.smtp_security,
    username: e.smtp_user.trim(),
    from_name: s.company.manager ? `${s.company.manager} — ${s.company.trade_name}` : s.company.trade_name,
    from_email: (e.smtp_from || e.smtp_user).trim(),
    to: to.trim(),
    subject,
    body,
    bcc_self: e.smtp_bcc_self,
    attachments,
    sent_copy: e.save_sent_copy !== false && e.imap_host.trim() ? { host: e.imap_host.trim(), port: Number(e.imap_port) || 993 } : null,
  };
}

/**
 * Email d'essai, à votre adresse d'expédition ou à l'adresse de votre choix
 * (adresse perso…). Avec `sample`, c'est un exemple d'email de prospection
 * (entreprise fictive) : vous voyez exactement ce que reçoivent vos prospects.
 */
export async function sendTestEmail(ctx: Ctx, opts: { to?: string; sample?: boolean } = {}): Promise<{ to: string; sentCopy: string | null; warning: string | null }> {
  const st = await smtpStatus(ctx);
  if (!st.ready) throw new BusinessError(st.reason!);
  const s = await getAllSettings(ctx.db);
  const to = (opts.to?.trim() || s.email.smtp_from || s.email.smtp_user).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new BusinessError("Adresse de test invalide.");
  // L'email d'essai va à vos propres adresses : jamais à un prospect ni à une adresse exclue.
  const n = normalizeEmail(to);
  if (await activeSuppression(ctx.db, n)) throw new BusinessError('Adresse exclue ou en quarantaine : choisissez une de vos propres adresses pour l’essai.');
  if (await ctx.db.get("SELECT 1 FROM prospect_candidates WHERE lower(trim(email)) = ? UNION SELECT 1 FROM outreach_drafts WHERE lower(trim(recipient)) = ? LIMIT 1", [n, n])) {
    throw new BusinessError('Cette adresse est celle d’un prospect : l’email d’essai ne sert qu’à vos propres adresses.');
  }
  let subject = 'Signal Desk — test d’envoi';
  let body = `Ceci est un email d'essai envoyé par Signal Desk depuis ${(s.email.smtp_from || s.email.smtp_user).trim()} (serveur ${s.email.smtp_host}).\n\nSi vous le lisez, l'envoi direct de vos emails de prospection fonctionne. Vérifiez aussi qu'il n'est pas arrivé dans les indésirables (spam).`;
  if (opts.sample) {
    const m: MessageContext = {
      candidate: { id: 1, name: 'BOULANGERIE EXEMPLE', enseigne: 'Boulangerie Exemple', city: 'Lyon', naf_label: null, website: null, website_status: 'absent', site_state: 'non_trouve', executives: [{ first_name: 'Paul', last_name: 'Exemple', role: 'Gérant' }] },
      findings: [],
      company: s.company,
      prospecting: s.prospecting,
      signature: defaultSignature(s.company, s.email.signature, s.prospecting),
      slots: [],
    };
    const e = buildEmail(m);
    subject = `[EXEMPLE] ${e.subject}`;
    body = e.body;
  }
  const report = await ctx.services!.smtpSend({ ...(await message(ctx, to, subject, body)), message_id: newMessageId((s.email.smtp_from || s.email.smtp_user).trim()) });
  return { to, sentCopy: report ? report.sent_copy : null, warning: report && report.sent_copy_error ? `Email d'essai envoyé, mais copie non rangée dans « Envoyés » : ${report.sent_copy_error}` : null };
}

export interface SendResult {
  /** Dossier où la copie a été rangée (« Envoyés »…). */
  sentCopy: string | null;
  /** Email parti, mais copie non rangée : raison. */
  warning: string | null;
}

/** Envoie un email préparé (après votre relecture), puis l'enregistre comme envoyé (relances planifiées). */
export async function sendDraftBySmtp(ctx: Ctx, draftId: number, opts: { attachments?: SmtpAttachment[]; skipSpacing?: boolean } = {}): Promise<SendResult> {
  const d = await ctx.db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d && d.candidate_id, 'Message introuvable.');
  if (d.channel !== 'email') throw new BusinessError('Seuls les emails peuvent être envoyés directement.');
  if (d.status === 'envoye') return { sentCopy: null, warning: null };
  if (!['brouillon', 'approuve'].includes(d.status)) throw new BusinessError('Ce message a été annulé ou écarté.');
  const c = await getCandidate(ctx.db, d.candidate_id);
  assert(c, 'Prospect introuvable.');
  if (!c.company_id) throw new BusinessError("Ajoutez d'abord ce prospect à votre CRM (validation), puis envoyez le message.");
  if (!d.recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.recipient)) throw new BusinessError("Adresse du destinataire invalide.");
  if (await findOptout(ctx.db, { siren: c.siren, email: d.recipient })) throw new BusinessError("Ce destinataire est sur la liste d'opposition : envoi impossible.");
  const st = await smtpStatus(ctx);
  if (!st.ready) throw new BusinessError(st.reason!);
  // Suspension, plafonds, jours ouvrés, validateur, adresse, doublons, réponses avant relance.
  await assertCanSend(ctx, draftId, { skipSpacing: opts.skipSpacing });
  await assertDeliverable(ctx, d.recipient);
  // Dernier contrôle juste avant l'envoi : le destinataire et l'état n'ont pas changé, et
  // l'adresse exacte est toujours autorisée (exclusion, quarantaine, preuve).
  const fresh = await ctx.db.get<{ recipient: string | null; status: string }>('SELECT recipient, status FROM outreach_drafts WHERE id = ?', [draftId]);
  if (!fresh || normalizeEmail(fresh.recipient) !== normalizeEmail(d.recipient) || !['brouillon', 'approuve'].includes(fresh.status)) {
    throw new BusinessError("Le destinataire ou l'état du message a changé pendant la vérification : envoi annulé. Recommencez.");
  }
  await assertRecipientAllowed(ctx.db, { email: d.recipient, candidateId: d.candidate_id, step: d.step });
  // Jamais de pièce jointe dans un premier email.
  const attachments = d.step === 0 ? [] : opts.attachments;
  const msg = await message(ctx, d.recipient, d.subject ?? '', d.body, attachments);
  // Relance : rattachée au premier email (même conversation). Sans premier email identifié, pas de faux « Re: ».
  let subject = msg.subject;
  let inReplyTo: string | null = null;
  if (d.step > 0) {
    const first = await ctx.db.get<{ message_id: string | null }>(
      "SELECT message_id FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND step = 0 AND status = 'envoye' AND message_id IS NOT NULL ORDER BY sent_at DESC LIMIT 1",
      [d.candidate_id],
    );
    inReplyTo = first?.message_id ?? null;
    if (!inReplyTo) subject = subject.replace(/^re\s*:\s*/i, '');
  }
  const messageId = newMessageId(msg.from_email);
  let report;
  try {
    report = await ctx.services!.smtpSend({ ...msg, subject, message_id: messageId, in_reply_to: inReplyTo });
  } catch (e) {
    // Échec SMTP enregistré pour le suivi ; le message reste à envoyer.
    await ctx.db.run("UPDATE outreach_drafts SET smtp_status = 'echec', smtp_error = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [(e instanceof Error ? e.message : String(e)).slice(0, 500), draftId]);
    throw e;
  }
  await ctx.db.run('UPDATE outreach_drafts SET message_id = ? WHERE id = ?', [messageId, draftId]);
  const sentCopy = report ? report.sent_copy : null;
  const warning = report && report.sent_copy_error ? `Email bien envoyé, mais copie non rangée dans « Envoyés » : ${report.sent_copy_error}` : null;
  await markDraftSent(ctx, draftId, { via: 'smtp', note: `Envoyé directement par Signal Desk (SMTP)${sentCopy ? ` — copie dans « ${sentCopy} »` : ''}.` });
  return { sentCopy, warning };
}

/** Relances email arrivées à échéance (prospects validés), prêtes à être envoyées en lot. */
export async function dueFollowUps(ctx: Ctx): Promise<DraftRow[]> {
  return ctx.db.all<DraftRow>(
    `SELECT d.*, c.name AS candidate_name, c.enseigne AS candidate_enseigne, c.city AS candidate_city, c.executives AS candidate_executives,
            c.linkedin_url AS candidate_linkedin, c.status AS candidate_status, c.score AS candidate_score
     FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
     WHERE d.channel = 'email' AND d.step > 0 AND d.status IN ('brouillon','approuve') AND c.status = 'ajoute_crm' AND (c.outcome IS NULL OR d.step IN (20, 21))
     ORDER BY d.scheduled_for, d.id`,
  );
}

export interface BatchResult {
  sent: number;
  failed: { id: number; name: string; error: string }[];
  /** Emails partis dont la copie n'a pas pu être rangée dans « Envoyés ». */
  copyWarning?: string;
}

/**
 * Envoi en lot des relances que vous avez cochées après relecture
 * (une pause de quelques secondes entre deux envois, pour la réputation de votre adresse).
 */
export async function sendFollowUpBatch(ctx: Ctx, ids: number[], opts: { onProgress?: (done: number, total: number) => void; pauseMs?: number } = {}): Promise<BatchResult> {
  const st = await smtpStatus(ctx);
  if (!st.ready) throw new BusinessError(st.reason!);
  const b = await sendingBudget(ctx);
  if (b.paused) throw new BusinessError('Envois de prospection suspendus (Paramètres de l’agent → Envois).');
  // Réponses vérifiées une fois au début du lot (puis de nouveau si le lot dure).
  const steps = await Promise.all(ids.map((id) => ctx.db.get<{ step: number }>('SELECT step FROM outreach_drafts WHERE id = ?', [id])));
  if (steps.some((x) => x && x.step > 0 && isProspectingStep(x.step))) await ensureFreshInbox(ctx);
  // Intervalle entre deux envois : le réglage « espacement », jamais moins de 3 secondes.
  const pause = opts.pauseMs ?? Math.max(3000, (await getAllSettings(ctx.db)).prospecting.send_spacing_seconds * 1000);
  const res: BatchResult = { sent: 0, failed: [] };
  for (let i = 0; i < ids.length; i++) {
    opts.onProgress?.(i, ids.length);
    const d = await ctx.db.get<{ id: number; name: string }>('SELECT d.id, c.name FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id WHERE d.id = ?', [ids[i]]);
    try {
      const r = await sendDraftBySmtp(ctx, ids[i], { skipSpacing: true });
      res.sent += 1;
      if (r.warning && !res.copyWarning) res.copyWarning = r.warning;
    } catch (e) {
      res.failed.push({ id: ids[i], name: d?.name ?? `#${ids[i]}`, error: e instanceof Error ? e.message : String(e) });
    }
    if (i < ids.length - 1 && pause > 0) await new Promise((r) => setTimeout(r, pause));
  }
  opts.onProgress?.(ids.length, ids.length);
  return res;
}
