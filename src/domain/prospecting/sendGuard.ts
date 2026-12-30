/**
 * Garde-fous avant tout envoi d'un email de prospection (par Signal Desk ou
 * via votre messagerie) :
 * - envois suspendus : aucun premier email ni relance (les messages de rendez-vous restent possibles) ;
 * - jours ouvrés seulement ; plafonds quotidiens (nouveaux contacts, total) et
 *   intervalle minimal entre deux envois ;
 * - message validé par le validateur ; adresse confirmée ; pas de contact du
 *   même destinataire (ou du même domaine professionnel) dans les 90 jours ;
 * - avant une relance : lecture de la boîte de réception juste avant ; si elle
 *   échoue ou n'est pas configurée, la relance est bloquée ; aucune relance
 *   après une réponse, un rebond ou une opposition.
 *
 * - adresse exacte : ni exclue ni en quarantaine, et prouvée (publiée sur le site officiel,
 *   confirmée par vous avec sa source, ou boîte vérifiée) ; seuil d'échecs contrôlé.
 *
 * Ces limites s'ajoutent à celles de votre fournisseur de messagerie et ne
 * les contournent jamais.
 */
import { BusinessError, assert, type Ctx } from '../context';
import { getSetting } from '../settings';
import { findOptout } from './compliance';
import { checkDraft, getCandidate, guardInfo, type Draft } from './candidates';
import { CALL_STEP_BASE } from './messages';
import { emailUsable, recentContactConflict } from './contacts';
import { inboxStatus, syncInbox } from './inbox';
import { pilotReviewBlock } from './conversion';
import { countedBounceSql } from './dsn';
import { assertRecipientAllowed, enforceAutoSuspension } from './addressSafety';

/** Étapes de la séquence de prospection (premier email et relances). */
export function isProspectingStep(step: number): boolean {
  return step >= 0 && step < CALL_STEP_BASE;
}

/** Début de la journée locale, en ISO (les dates d'envoi sont enregistrées en UTC). */
export function localDayStart(now = new Date()): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

export function isWeekend(now = new Date()): boolean {
  return now.getDay() === 0 || now.getDay() === 6;
}

export interface SendingBudget {
  paused: boolean;
  weekend: boolean;
  newToday: number;
  newCap: number;
  totalToday: number;
  totalCap: number;
  /** Secondes à attendre avant le prochain envoi (intervalle minimal). */
  waitSeconds: number;
  /** Relances dues (prêtes, pas encore envoyées) : prioritaires sur les nouveaux contacts. */
  dueFollowUps: number;
}

/** Envois de prospection du jour et limites. */
export async function sendingBudget(ctx: Ctx, now = new Date()): Promise<SendingBudget> {
  const s = await getSetting(ctx.db, 'prospecting');
  const since = localDayStart(now);
  const r = await ctx.db.get<{ first: number; total: number; last: string | null }>(
    `SELECT SUM(CASE WHEN step = 0 THEN 1 ELSE 0 END) AS first, COUNT(*) AS total, MAX(sent_at) AS last FROM outreach_drafts
     WHERE channel = 'email' AND status = 'envoye' AND step < ${CALL_STEP_BASE} AND sent_at >= ?`,
    [since],
  );
  const last = r?.last ? new Date(r.last).getTime() : 0;
  const due = await ctx.db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
     WHERE d.channel = 'email' AND d.step BETWEEN 1 AND ${CALL_STEP_BASE - 1} AND d.status IN ('brouillon','approuve') AND c.outcome IS NULL AND c.status <> 'oppose'`,
  );
  const wait = last ? Math.max(0, Math.ceil((last + s.send_spacing_seconds * 1000 - now.getTime()) / 1000)) : 0;
  return {
    paused: s.sending_paused,
    weekend: isWeekend(now),
    newToday: r?.first ?? 0,
    newCap: s.daily_new_contacts_cap,
    totalToday: r?.total ?? 0,
    totalCap: s.daily_send_cap,
    waitSeconds: wait,
    dueFollowUps: due?.n ?? 0,
  };
}

/** Premiers emails envoyés aujourd'hui pour une campagne. */
export async function campaignNewToday(ctx: Ctx, campaignId: number, now = new Date()): Promise<number> {
  return (await ctx.db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM outreach_drafts WHERE campaign_id = ? AND channel = 'email' AND status = 'envoye' AND step = 0 AND sent_at >= ?",
    [campaignId, localDayStart(now)],
  ))?.n ?? 0;
}

/** Dernière lecture réussie de la boîte de réception, réutilisée pendant quelques minutes (envoi en lot). */
const INBOX_FRESH_MS = 5 * 60 * 1000;

async function lastInboxSync(ctx: Ctx): Promise<number> {
  const v = (await ctx.db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_inbox_sync'"))?.value?.replace(/"/g, '');
  return v ? new Date(v).getTime() : 0;
}

/** Lit la boîte de réception avant une relance ; toute impossibilité bloque la relance. */
export async function ensureFreshInbox(ctx: Ctx, now = new Date()): Promise<void> {
  if (now.getTime() - (await lastInboxSync(ctx)) < INBOX_FRESH_MS) return;
  const st = await inboxStatus(ctx);
  if (!st.ready) throw new BusinessError(`Relance bloquée : les réponses doivent être vérifiées avant chaque relance, et la lecture de la boîte mail n'est pas possible (${st.reason}).`);
  try {
    await syncInbox(ctx);
  } catch (e) {
    throw new BusinessError(`Relance bloquée : la vérification des réponses a échoué (${e instanceof Error ? e.message : String(e)}). Réessayez quand la boîte mail est accessible.`);
  }
}

export interface SendCheckOptions {
  now?: Date;
  /** Ignorer l'intervalle minimal (l'envoi en lot attend lui-même entre deux emails). */
  skipSpacing?: boolean;
}

/**
 * Vérifie qu'un email peut partir maintenant ; lève une erreur explicite sinon.
 * À appeler avant l'envoi direct et avant d'ouvrir le message dans votre messagerie.
 */
export async function assertCanSend(ctx: Ctx, draftId: number, opts: SendCheckOptions = {}): Promise<void> {
  const now = opts.now ?? new Date();
  const d = await ctx.db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d && d.candidate_id, 'Message introuvable.');
  if (d.channel !== 'email') return;
  const c = await getCandidate(ctx.db, d.candidate_id);
  assert(c, 'Prospect introuvable.');
  if (c.status === 'oppose' || (await findOptout(ctx.db, { siren: c.siren, email: d.recipient }))) throw new BusinessError("Ce destinataire est sur la liste d'opposition : envoi impossible.");

  // Validateur : contrôlé de nouveau sur le texte actuel.
  const g = await checkDraft(ctx.db, draftId);
  if (!g.ok) throw new BusinessError(`Message refusé par le validateur : ${g.errors.join(' ')}`);

  if (!isProspectingStep(d.step)) {
    // Confirmation ou rappel de rendez-vous : seule l'exclusion / quarantaine de l'adresse s'applique.
    await assertRecipientAllowed(ctx.db, { email: d.recipient, candidateId: c.id, step: d.step });
    return;
  }

  // Seuil d'échecs : suspension automatique si dépassé (jamais de reprise automatique).
  await enforceAutoSuspension(ctx.db, now);
  const b = await sendingBudget(ctx, now);
  if (b.paused) throw new BusinessError('Envois de prospection suspendus (Paramètres de l’agent → Envois). Aucun premier email ni relance ne part tant que la suspension est active.');
  if (b.weekend) throw new BusinessError('Pas d’envoi de prospection le week-end : le message pourra partir lundi.');
  if (b.totalToday >= b.totalCap) throw new BusinessError(`Plafond quotidien atteint : ${b.totalToday} email(s) de prospection envoyé(s) aujourd'hui (limite ${b.totalCap}, relances comprises).`);
  if (d.step === 0 && b.newToday >= b.newCap) throw new BusinessError(`Plafond de nouveaux contacts atteint : ${b.newToday} premier(s) email(s) aujourd'hui (limite ${b.newCap}).`);
  // Relances dues prioritaires : la capacité restante du jour leur est réservée avant tout nouveau contact.
  if (d.step === 0 && b.dueFollowUps > 0 && b.totalCap - b.totalToday <= b.dueFollowUps) {
    throw new BusinessError(`Capacité du jour réservée aux relances dues : ${b.dueFollowUps} relance(s) prête(s) pour ${b.totalCap - b.totalToday} envoi(s) restant(s). Envoyez d'abord les relances.`);
  }
  // Plafond propre à la campagne (en plus du plafond global commun à toutes les campagnes).
  if (d.step === 0 && d.campaign_id) {
    const camp = await ctx.db.get<{ name: string; daily_new_cap: number; status: string }>('SELECT name, daily_new_cap, status FROM campaigns WHERE id = ?', [d.campaign_id]);
    if (camp && camp.status !== 'active') throw new BusinessError(`Campagne « ${camp.name} » non active : aucun premier email ne part tant qu'elle n'est pas activée.`);
    const n = await campaignNewToday(ctx, d.campaign_id, now);
    if (camp && n >= camp.daily_new_cap) throw new BusinessError(`Volume quotidien de la campagne « ${camp.name} » atteint : ${n} premier(s) email(s) aujourd'hui (limite ${camp.daily_new_cap}).`);
    // Pilote : validation manuelle du prospect et du premier email.
    const review = await pilotReviewBlock(ctx.db, d);
    if (review) throw new BusinessError(review);
  }
  if (!opts.skipSpacing && b.waitSeconds > 0) throw new BusinessError(`Envois espacés : patientez encore ${b.waitSeconds} s avant le prochain email.`);

  if (d.step === 0) {
    const recipient = (d.recipient ?? '').trim().toLowerCase();
    // Adresse proposée par l'agent : elle doit être confirmée (domaine du site, ou par vous).
    // Une adresse saisie à la main dans le message vaut confirmation.
    const proposed = !!c.email && c.email.trim().toLowerCase() === recipient;
    if (proposed && !emailUsable(c.email_status)) {
      throw new BusinessError("Adresse à vérifier : elle n'est pas sur le domaine du site confirmé du prospect. Vérifiez-la puis cliquez « Confirmer l'adresse » dans la fiche.");
    }
    // Identité contradictoire (homonyme, site sans rapport) : bloquant tant que vous n'avez pas confirmé le site.
    if (c.site_state === 'contradictoire' && !c.site_confirmed_at) throw new BusinessError("Identité contradictoire : le site trouvé ne correspond pas clairement à l'entreprise. Vérifiez-le (« Confirmer le site ») ou corrigez la fiche avant tout envoi.");
    const conflict = await recentContactConflict(ctx.db, recipient, c.id, 90, now);
    if (conflict) {
      throw new BusinessError(conflict.kind === 'adresse'
        ? `Doublon : cette adresse a déjà été contactée le ${conflict.sent_at.slice(0, 10).split('-').reverse().join('/')} pour « ${conflict.name} » (moins de 90 jours).`
        : `Doublon : le domaine ${recipient.split('@')[1]} a déjà été contacté le ${conflict.sent_at.slice(0, 10).split('-').reverse().join('/')} pour « ${conflict.name} » (moins de 90 jours).`);
    }
  } else {
    // Relance : réponses vérifiées juste avant.
    if (c.outcome) throw new BusinessError('Relance bloquée : le prospect a déjà répondu.');
    await ensureFreshInbox(ctx, now);
    const fresh = await getCandidate(ctx.db, c.id);
    if (fresh?.outcome || fresh?.status === 'oppose') throw new BusinessError('Relance bloquée : réponse ou opposition reçue.');
    const msg = await ctx.db.get<{ kind: string }>(`SELECT kind FROM inbox_messages WHERE candidate_id = ? AND (kind IN ('reponse','pas_interesse','stop') OR ${countedBounceSql()}) ORDER BY id DESC LIMIT 1`, [c.id]);
    if (msg) throw new BusinessError(msg.kind === 'rebond' ? 'Relance bloquée : le premier email est revenu (adresse à corriger).' : 'Relance bloquée : le prospect a répondu (voir l’onglet Réponses).');
    const cur = await ctx.db.get<Draft>('SELECT status FROM outreach_drafts WHERE id = ?', [draftId]);
    if (cur?.status === 'annule') throw new BusinessError('Relance annulée après lecture des réponses.');
  }
  // Adresse exacte (premier email et relances) : ni exclue ni en quarantaine, et prouvée
  // (publiée sur le site officiel, confirmée par vous avec sa source, ou boîte vérifiée),
  // quelle que soit son origine (agent, saisie, fiche CRM, import, modification).
  await assertRecipientAllowed(ctx.db, { email: d.recipient, candidateId: c.id, step: d.step });
}

/** Raisons de blocage connues sans contacter la boîte mail (affichage dans la file). */
export function draftBlockers(d: Pick<Draft, 'guard_errors'>, c: { email: string | null; email_status?: string | null; site_state?: string | null; site_confirmed_at?: string | null }, recipient: string | null, step: number): string[] {
  const out = [...guardInfo(d).errors];
  if (step === 0 && c.site_state === 'contradictoire' && !c.site_confirmed_at) out.push('Identité contradictoire : vérifiez le site avant envoi.');
  if (step === 0 && c.email && recipient && c.email.trim().toLowerCase() === recipient.trim().toLowerCase() && !emailUsable(c.email_status)) out.push('Adresse à vérifier avant envoi.');
  return out;
}
