/**
 * Envoi direct d'un email de prospection par votre serveur SMTP (IONOS…),
 * uniquement sur votre clic, après relecture : la validation humaine reste
 * obligatoire. Le prospect doit être ajouté au CRM avant tout envoi.
 */
import { BusinessError, assert, type Ctx } from '../context';
import { getAllSettings } from '../settings';
import { findOptout } from './compliance';
import { getCandidate, markDraftSent, type Draft, type DraftRow } from './candidates';
import { assertDeliverable } from './deliverability';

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

/** Email d'essai envoyé à votre propre adresse. */
export async function sendTestEmail(ctx: Ctx): Promise<{ to: string; sentCopy: string | null; warning: string | null }> {
  const st = await smtpStatus(ctx);
  if (!st.ready) throw new BusinessError(st.reason!);
  const s = await getAllSettings(ctx.db);
  const to = (s.email.smtp_from || s.email.smtp_user).trim();
  const report = await ctx.services!.smtpSend(await message(ctx, to, 'Signal Desk — test d’envoi', "Ceci est un email d'essai envoyé par Signal Desk. L'envoi direct de vos emails de prospection fonctionne."));
  return { to, sentCopy: report ? report.sent_copy : null, warning: report && report.sent_copy_error ? `Email d'essai envoyé, mais copie non rangée dans « Envoyés » : ${report.sent_copy_error}` : null };
}

export interface SendResult {
  /** Dossier où la copie a été rangée (« Envoyés »…). */
  sentCopy: string | null;
  /** Email parti, mais copie non rangée : raison. */
  warning: string | null;
}

/** Envoie un email préparé (après votre relecture), puis l'enregistre comme envoyé (relances planifiées). */
export async function sendDraftBySmtp(ctx: Ctx, draftId: number, opts: { attachments?: SmtpAttachment[] } = {}): Promise<SendResult> {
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
  await assertDeliverable(ctx, d.recipient);
  const msg = await message(ctx, d.recipient, d.subject ?? '', d.body, opts.attachments);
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
  const report = await ctx.services!.smtpSend({ ...msg, subject, message_id: messageId, in_reply_to: inReplyTo });
  await ctx.db.run('UPDATE outreach_drafts SET message_id = ? WHERE id = ?', [messageId, draftId]);
  const sentCopy = report ? report.sent_copy : null;
  const warning = report && report.sent_copy_error ? `Email bien envoyé, mais copie non rangée dans « Envoyés » : ${report.sent_copy_error}` : null;
  await markDraftSent(ctx, draftId, { note: `Envoyé directement par Signal Desk (SMTP)${sentCopy ? ` — copie dans « ${sentCopy} »` : ''}.` });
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
  const res: BatchResult = { sent: 0, failed: [] };
  for (let i = 0; i < ids.length; i++) {
    opts.onProgress?.(i, ids.length);
    const d = await ctx.db.get<{ id: number; name: string }>('SELECT d.id, c.name FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id WHERE d.id = ?', [ids[i]]);
    try {
      const r = await sendDraftBySmtp(ctx, ids[i]);
      res.sent += 1;
      if (r.warning && !res.copyWarning) res.copyWarning = r.warning;
    } catch (e) {
      res.failed.push({ id: ids[i], name: d?.name ?? `#${ids[i]}`, error: e instanceof Error ? e.message : String(e) });
    }
    if (i < ids.length - 1 && (opts.pauseMs ?? 3000) > 0) await new Promise((r) => setTimeout(r, opts.pauseMs ?? 3000));
  }
  opts.onProgress?.(ids.length, ids.length);
  return res;
}
