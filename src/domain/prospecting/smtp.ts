/**
 * Envoi direct d'un email de prospection par votre serveur SMTP (IONOS…),
 * uniquement sur votre clic, après relecture : la validation humaine reste
 * obligatoire. Le prospect doit être ajouté au CRM avant tout envoi.
 */
import { BusinessError, assert, type Ctx } from '../context';
import { getAllSettings } from '../settings';
import { findOptout } from './compliance';
import { getCandidate, markDraftSent, type Draft } from './candidates';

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

async function message(ctx: Ctx, to: string, subject: string, body: string) {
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
  };
}

/** Email d'essai envoyé à votre propre adresse. */
export async function sendTestEmail(ctx: Ctx): Promise<string> {
  const st = await smtpStatus(ctx);
  if (!st.ready) throw new BusinessError(st.reason!);
  const s = await getAllSettings(ctx.db);
  const to = (s.email.smtp_from || s.email.smtp_user).trim();
  await ctx.services!.smtpSend(await message(ctx, to, 'Signal Desk — test d’envoi', "Ceci est un email d'essai envoyé par Signal Desk. L'envoi direct de vos emails de prospection fonctionne."));
  return to;
}

/** Envoie un email préparé (après votre relecture), puis l'enregistre comme envoyé (relances planifiées). */
export async function sendDraftBySmtp(ctx: Ctx, draftId: number): Promise<void> {
  const d = await ctx.db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d && d.candidate_id, 'Message introuvable.');
  if (d.channel !== 'email') throw new BusinessError('Seuls les emails peuvent être envoyés directement.');
  if (d.status === 'envoye') return;
  if (!['brouillon', 'approuve'].includes(d.status)) throw new BusinessError('Ce message a été annulé ou écarté.');
  const c = await getCandidate(ctx.db, d.candidate_id);
  assert(c, 'Prospect introuvable.');
  if (!c.company_id) throw new BusinessError("Ajoutez d'abord ce prospect à votre CRM (validation), puis envoyez le message.");
  if (!d.recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.recipient)) throw new BusinessError("Adresse du destinataire invalide.");
  if (await findOptout(ctx.db, { siren: c.siren, email: d.recipient })) throw new BusinessError("Ce destinataire est sur la liste d'opposition : envoi impossible.");
  const st = await smtpStatus(ctx);
  if (!st.ready) throw new BusinessError(st.reason!);
  await ctx.services!.smtpSend(await message(ctx, d.recipient, d.subject ?? '', d.body));
  await markDraftSent(ctx, draftId, { note: 'Envoyé directement par Signal Desk (SMTP).' });
}
