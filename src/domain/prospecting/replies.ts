/**
 * Gestion des réponses des prospects (phase 3).
 *
 * - Classement en 12 catégories, par règles explicables (aucune IA, aucun envoi) ;
 * - toute réponse, y compris une réponse automatique, interrompt les relances
 *   commerciales automatiques du prospect (voir inbox.ts) ;
 * - brouillon de réponse contextualisé (historique complet de la conversation,
 *   offres et références validées) : rédigé par l'IA si elle est activée, sinon
 *   par un modèle intégré ; toujours vérifié par le validateur et JAMAIS envoyé
 *   sans votre validation (il rejoint « Messages → À envoyer »).
 */
import { receivedAtSql } from './dsn';
import type { Ctx } from '../context';
import { BusinessError, assert } from '../context';
import type { InboxMessage } from '@/lib/services';
import { getSetting } from '../settings';
import { checkMessage } from './messageGuard';
import { getCandidate, guardFactsFor, messageContext } from './candidates';
import { cleanPersonName, type MessageContext } from './messages';
import { displayName } from './sirene';
import { classify, emailOf, freshText, type InboxKind } from './inbox';
import { budgetBlock, recordUsage } from './usage';

/** Étape des brouillons de réponse (hors prospection : ni plafond ni relance). */
export const REPLY_STEP = 30;
export const REPLY_TEMPLATE_VERSION = 'reponses-2027-01-p3';
export const REPLY_AI_VERSION = 'ia-reponses-2027-01-p3';

export type ReplyCategory =
  | 'interet' | 'renseignements' | 'tarif' | 'references' | 'objection' | 'projet_futur'
  | 'deja_accompagne' | 'refus' | 'opposition' | 'auto' | 'rebond' | 'ambigue';

export const REPLY_CATEGORIES: Record<ReplyCategory, { label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral'; interesting: boolean; draft: boolean }> = {
  interet: { label: 'Intérêt confirmé', tone: 'success', interesting: true, draft: true },
  renseignements: { label: 'Demande de renseignements', tone: 'success', interesting: true, draft: true },
  tarif: { label: 'Demande de tarif', tone: 'success', interesting: true, draft: true },
  references: { label: 'Demande de références', tone: 'success', interesting: true, draft: true },
  objection: { label: 'Objection commerciale', tone: 'warning', interesting: true, draft: true },
  projet_futur: { label: 'Projet futur', tone: 'info', interesting: true, draft: true },
  deja_accompagne: { label: 'Déjà accompagné', tone: 'neutral', interesting: false, draft: true },
  refus: { label: 'Refus', tone: 'neutral', interesting: false, draft: true },
  opposition: { label: 'Opposition', tone: 'danger', interesting: false, draft: false },
  auto: { label: 'Réponse automatique', tone: 'neutral', interesting: false, draft: false },
  rebond: { label: 'Rebond', tone: 'warning', interesting: false, draft: false },
  ambigue: { label: 'Réponse ambiguë à qualifier', tone: 'info', interesting: true, draft: true },
};

/** Ancienne colonne « kind » (contrainte de la base) : correspondance conservée. */
export function kindOf(c: ReplyCategory): InboxKind {
  if (c === 'opposition') return 'stop';
  if (c === 'auto') return 'absence';
  if (c === 'rebond') return 'rebond';
  if (c === 'refus' || c === 'deja_accompagne') return 'pas_interesse';
  return 'reponse';
}

const FUTURE = /(plus tard|l'an prochain|l'ann[ée]e prochaine|dans (quelques|\d+|deux|trois|six) (mois|semaines)|au printemps|à la rentr[ée]e|en (janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre|20\d\d)|d'ici (la fin|quelques)|recontactez[- ]moi|revenez vers (moi|nous)|pas (encore|tout de suite|maintenant|pour (le moment|l'instant)).{0,60}(mais|peut-[êe]tre|plus tard|prochain))/i;
const ALREADY = /(d[ée]j[àa]|nous avons|on a|j'ai)\s+(un|une|notre|mon|des)?\s*(prestataire|agence|webmaster|freelance|d[ée]veloppeur|quelqu'un|personne qui)|d[ée]j[àa] (accompagn|suivi|[ée]quip)|travaill\w+ d[ée]j[àa] avec|on s'en occupe en interne|en interne/i;
const REFUSE = /pas int[ée]ress|aucun besoin|pas besoin|non merci|pas d'actualit|ne sommes pas int|pas concern|ne donnerons pas suite|ce n'est pas (un sujet|n[ée]cessaire)/i;
const PRICE = /(tarif|prix|co[uû]t|combien|budget|devis|grille|honoraires|taux journalier|\btjm\b)/i;
const REFS = /(r[ée]f[ée]rences?|exemples? de (sites?|r[ée]alisations?|travaux)|portfolio|r[ée]alisations|d[ée]j[àa] (fait|r[ée]alis[ée])|des sites que vous avez|clients? (pour qui|que vous))/i;
const INFO = /(plus d'informations?|plus d'infos|en savoir plus|comment (vous )?(fonctionnez|proc[ée]dez|[çc]a se passe)|qu'est-ce que vous proposez|que proposez[- ]vous|quels? (d[ée]lais?|services?|prestations?)|pouvez-vous (m'|nous )?(expliquer|pr[ée]ciser|d[ée]tailler|envoyer))/i;
const INTEREST = /(int[ée]ress[ée]e?s?\b(?!.{0,5}pas)|[çc]a m'int[ée]resse|volontiers|avec plaisir|pourquoi pas|bonne id[ée]e|on peut en (parler|discuter)|appelez[- ]moi|rappelez[- ]moi|disponible (pour|le|mardi|lundi|mercredi|jeudi|vendredi)|rendez-vous|prenons rendez|un [ée]change|un appel|oui[ ,.!])/i;
const OBJECTION = /(trop cher|pas le temps|pas de budget|pas les moyens|pas convaincu|pas s[ûu]r|pas certain|[àa] quoi bon|aucun int[ée]r[êe]t d'avoir|le bouche[- ][àa][- ]oreille suffit|nos clients nous trouvent|on n'en a jamais eu besoin|je ne vois pas l'int[ée]r[êe]t|m[ée]fian|arnaque)/i;
const NEG_INTEREST = /pas int[ée]ress/i;

export interface ReplyClassification {
  category: ReplyCategory;
  reason: string;
}

/**
 * Classe un message reçu. Règles appliquées dans l'ordre : rebond, réponse
 * automatique, opposition, projet futur, déjà accompagné, refus, demande de tarif,
 * de références, de renseignements, objection, intérêt ; sinon « ambiguë ».
 * Le classement est une aide : vous pouvez le corriger.
 */
export function classifyReply(m: InboxMessage): ReplyClassification {
  const base = classify(m);
  if (base === 'rebond') return { category: 'rebond', reason: 'Message de non-remise (serveur de messagerie).' };
  if (base === 'absence') return { category: 'auto', reason: "Réponse automatique (absence, congés ou accusé de réception)." };
  if (base === 'stop') return { category: 'opposition', reason: 'Demande de ne plus être contacté.' };
  const text = `${m.subject.replace(/^(re|tr|fwd?)\s*:\s*/gi, '')}\n${freshText(m.text).slice(0, 1500)}`;
  const hit = (re: RegExp) => text.match(re)?.[0]?.trim();
  let h: string | undefined;
  if ((h = hit(FUTURE))) return { category: 'projet_futur', reason: `Projet évoqué pour plus tard : « ${h} ».` };
  if ((h = hit(ALREADY))) return { category: 'deja_accompagne', reason: `Déjà accompagné : « ${h} ».` };
  if ((h = hit(REFUSE))) return { category: 'refus', reason: `Refus : « ${h} ».` };
  if ((h = hit(PRICE))) return { category: 'tarif', reason: `Question sur le prix : « ${h} ».` };
  if ((h = hit(REFS))) return { category: 'references', reason: `Demande d'exemples ou de références : « ${h} ».` };
  if ((h = hit(INFO))) return { category: 'renseignements', reason: `Demande de précisions : « ${h} ».` };
  if ((h = hit(OBJECTION))) return { category: 'objection', reason: `Objection : « ${h} ».` };
  if (!NEG_INTEREST.test(text) && (h = hit(INTEREST))) return { category: 'interet', reason: `Intérêt exprimé : « ${h} ».` };
  return { category: 'ambigue', reason: 'Aucune intention claire détectée : à lire et qualifier.' };
}

// ---------- Historique de la conversation ----------

export interface ConversationItem {
  at: string | null;
  direction: 'envoye' | 'recu';
  subject: string | null;
  text: string;
  category?: ReplyCategory | null;
}

export async function conversationOf(ctx: Ctx, candidateId: number): Promise<ConversationItem[]> {
  const sent = await ctx.db.all<{ sent_at: string | null; subject: string | null; body: string }>(
    "SELECT sent_at, subject, body FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND status = 'envoye' ORDER BY sent_at, id",
    [candidateId],
  );
  const recv = await ctx.db.all<{ received_at: string | null; created_at: string; subject: string; snippet: string; category: ReplyCategory | null }>(
    `SELECT ${receivedAtSql()} AS received_at, created_at, subject, snippet, category FROM inbox_messages WHERE candidate_id = ? ORDER BY ${receivedAtSql()}, id`,
    [candidateId],
  );
  const items: ConversationItem[] = [
    ...sent.map((s) => ({ at: s.sent_at, direction: 'envoye' as const, subject: s.subject, text: s.body.split('\n—\n')[0].trim() })),
    ...recv.map((r) => ({ at: r.received_at ?? r.created_at, direction: 'recu' as const, subject: r.subject, text: r.snippet, category: r.category })),
  ];
  return items.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
}

// ---------- Brouillon de réponse ----------

function greet(m: MessageContext): string {
  const e = m.candidate.executives[0];
  const n = e ? cleanPersonName(e.first_name, e.last_name) : null;
  return n ? `Bonjour ${n},` : 'Bonjour,';
}

function availability(m: MessageContext): string {
  if (m.prospecting.booking_url) return `Vous pouvez choisir un créneau ici : ${m.prospecting.booking_url}`;
  if (m.slots.length >= 2) return `Seriez-vous disponible ${m.slots[0]} ou ${m.slots[1]} ?`;
  return 'Quel moment vous conviendrait le mieux ?';
}

/** Modèle intégré par catégorie : uniquement des faits validés ; une zone « [À compléter…] » bloque l'envoi tant qu'elle n'est pas remplacée. */
export function replyTemplate(m: MessageContext, category: ReplyCategory, offerKey?: string | null): { subject: string; body: string } | null {
  if (!REPLY_CATEGORIES[category].draft) return null;
  const fam = m.candidate.family === 'partenaire' ? 'partenaire' : 'direct';
  const offers = (m.commercial?.offers ?? []).filter((o) => o.validated && o.family === fam && o.summary.trim());
  const o = offers.find((x) => x.key === offerKey) ?? offers[0] ?? null;
  const refs = (m.commercial?.references ?? []).filter((r) => r.validated && r.label.trim() && (r.family === 'tous' || r.family === fam));
  const name = displayName(m.candidate);
  const lines: string[] = [greet(m), ''];
  switch (category) {
    case 'interet':
      lines.push('Merci pour votre réponse.', `Je vous propose un échange d'une vingtaine de minutes pour comprendre votre besoin${fam === 'partenaire' ? ' et votre façon de travailler avec des prestataires' : ''}.`, availability(m));
      break;
    case 'renseignements':
      lines.push('Merci pour votre retour.', o ? `En bref : je propose ${o.summary.replace(/[.\s]+$/, '')}.` : '[À compléter avant envoi : votre réponse à sa question, à partir de vos offres validées.]', "Le plus simple serait d'en parler quelques minutes pour vous répondre précisément.", availability(m));
      break;
    case 'tarif':
      lines.push(
        'Merci pour votre question.',
        o?.price_from_eur
          ? `Pour ${o.label.toLowerCase()}, mes tarifs commencent à ${o.price_from_eur} € ; le prix exact dépend du contenu et des fonctionnalités dont vous avez besoin.`
          : '[À compléter avant envoi : votre fourchette de prix validée, ou une explication de ce qui fait varier le prix.]',
        'Je peux vous préparer un devis précis après un court échange.',
        availability(m),
      );
      break;
    case 'references':
      lines.push(
        'Merci pour votre intérêt.',
        refs.length
          ? `Voici ${refs.length > 1 ? 'quelques réalisations' : 'une réalisation'} : ${refs.slice(0, 3).map((r) => `${r.label}${r.url ? ` (${r.url})` : ''}`).join(' ; ')}.`
          : '[À compléter avant envoi : uniquement des références réelles, avec l’accord des clients concernés.]',
        'Je peux vous en présenter le détail lors d’un échange.',
        availability(m),
      );
      break;
    case 'objection':
      lines.push('Merci pour votre réponse franche, je comprends.', '[À compléter avant envoi : votre réponse à son objection, sans promesse de résultat.]', 'Seriez-vous d’accord pour que nous en parlions quelques minutes, sans engagement ?');
      break;
    case 'projet_futur':
      lines.push('Merci pour votre réponse.', `C'est noté : je ne vous relancerai pas d'ici là.`, `À quel moment puis-je revenir vers vous au sujet de ${name} ?`);
      break;
    case 'deja_accompagne':
      lines.push('Merci pour votre réponse, c’est très bien que vous soyez déjà accompagné.', fam === 'partenaire' ? 'Si un jour vous avez besoin de renfort ponctuel, n’hésitez pas à me recontacter.' : "Si un jour vous cherchez un second avis ou un renfort, n'hésitez pas à me recontacter.", 'Je ne vous relancerai pas.');
      break;
    case 'refus':
      lines.push('Merci d’avoir pris le temps de me répondre.', 'C’est bien noté : je ne vous relancerai pas.', 'Belle continuation.');
      break;
    case 'ambigue':
      lines.push('Merci pour votre message.', 'Pour être sûr de bien vous comprendre : souhaitez-vous que nous en parlions, ou préférez-vous que je ne revienne pas vers vous ?');
      break;
    default:
      return null;
  }
  lines.push('', 'Bien cordialement,', m.signature);
  return { subject: '', body: lines.join('\n') };
}

const REPLY_SCHEMA = {
  type: 'object',
  properties: { body: { type: 'string', description: 'Corps de la réponse, salutation et formule de politesse comprises, sans signature.' } },
  required: ['body'],
  additionalProperties: false,
};

const REPLY_SYSTEM = `Tu prépares, en français, la réponse d'un développeur web indépendant à un prospect qui a répondu à son email.
Règles strictes :
- La réponse sera relue et validée par l'indépendant avant tout envoi.
- Appuie-toi uniquement sur l'historique fourni, les offres validées et les références validées. N'invente aucun prix, délai, référence, client, réalisation, chiffre ni résultat.
- Ne promets aucun résultat (classement Google, nombre de clients, chiffre d'affaires).
- Ne cite aucune technologie absente des technologies validées.
- Si une information nécessaire manque (prix, référence…), écris à la place un passage entre crochets commençant par « [À compléter avant envoi : » que l'indépendant remplacera.
- Réponds à ce que le prospect a écrit, ton humain et simple, 40 à 120 mots, une seule question à la fin au maximum.
- Commence par la salutation indiquée, termine par « Bien cordialement, » sans signature.`;

async function aiReply(ctx: Ctx, m: MessageContext, history: ConversationItem[], category: ReplyCategory): Promise<{ body: string | null; skipped?: string }> {
  const s = await getSetting(ctx.db, 'ai');
  if (!s.enabled || !ctx.services) return { body: null, skipped: 'IA désactivée' };
  if (!(await ctx.services.secretHas('anthropic_api_key'))) return { body: null, skipped: 'clé API Claude non configurée' };
  const block = await budgetBlock(ctx.db, 'anthropic');
  if (block) return { body: null, skipped: block };
  const fam = m.candidate.family === 'partenaire' ? 'partenaire' : 'direct';
  const data = {
    salutation: greet(m),
    prospect: { nom: displayName(m.candidate), ville: m.candidate.city, famille: fam },
    categorie_detectee: REPLY_CATEGORIES[category].label,
    historique: history.map((h) => ({ date: h.at?.slice(0, 10), sens: h.direction === 'envoye' ? 'vous → prospect' : 'prospect → vous', objet: h.subject, texte: h.text.slice(0, 1500) })),
    offres_validees: (m.commercial?.offers ?? []).filter((o) => o.validated && o.family === fam).map((o) => ({ offre: o.label, description: o.summary, prix_a_partir_de_eur: o.price_from_eur })),
    references_validees: (m.commercial?.references ?? []).filter((r) => r.validated).map((r) => ({ nom: r.label, description: r.summary, lien: r.url })),
    technologies_validees: (m.commercial?.technologies ?? []).filter((t) => t.validated).map((t) => t.name),
    lien_agenda: m.prospecting.booking_url || null,
    creneaux_libres: m.slots.slice(0, 3),
  };
  const body: Record<string, unknown> = {
    model: s.model,
    max_tokens: 4000,
    system: [{ type: 'text', text: REPLY_SYSTEM }],
    messages: [{ role: 'user', content: `Prépare la réponse. Données :\n${JSON.stringify(data, null, 2)}` }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA } },
  };
  try {
    const r = await ctx.services.api({ service: 'anthropic', body });
    const usage = r.body?.usage ?? {};
    if (r.status !== 200) {
      const msg = r.body?.error?.message ?? `code ${r.status}`;
      await recordUsage(ctx.db, { service: 'anthropic', purpose: 'Réponse à un prospect', model: s.model, ok: false, error: msg });
      return { body: null, skipped: `API Claude : ${msg}` };
    }
    await recordUsage(ctx.db, { service: 'anthropic', purpose: 'Réponse à un prospect', model: r.body?.model ?? s.model, input: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), output: usage.output_tokens ?? 0, ok: r.body?.stop_reason === 'end_turn' });
    if (r.body?.stop_reason !== 'end_turn') return { body: null, skipped: `réponse de l'IA incomplète (${r.body?.stop_reason})` };
    const text = (r.body?.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    const parsed = JSON.parse(text);
    if (typeof parsed?.body !== 'string' || !parsed.body.trim()) return { body: null, skipped: "réponse de l'IA vide" };
    return { body: `${parsed.body.replace(/\r\n/g, '\n').trim()}\n${m.signature}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordUsage(ctx.db, { service: 'anthropic', purpose: 'Réponse à un prospect', model: s.model, ok: false, error: msg });
    return { body: null, skipped: msg };
  }
}

/**
 * Prépare (sans l'envoyer) une réponse au message reçu. Renvoie l'identifiant du
 * brouillon (Messages → À envoyer), ou null si la catégorie n'appelle pas de réponse.
 */
export async function prepareReplyDraft(ctx: Ctx, inboxId: number, opts: { onAiSkip?: (why: string) => void } = {}): Promise<number | null> {
  const msg = await ctx.db.get<{ id: number; candidate_id: number | null; from_email: string; subject: string; category: ReplyCategory | null; kind: InboxKind; reply_draft_id: number | null }>('SELECT * FROM inbox_messages WHERE id = ?', [inboxId]);
  assert(msg, 'Message introuvable.');
  if (!msg.candidate_id) throw new BusinessError('Ce message ne correspond à aucun prospect.');
  const category = msg.category ?? 'ambigue';
  if (!REPLY_CATEGORIES[category].draft) return null;
  if (msg.reply_draft_id) {
    const d = await ctx.db.get<{ status: string }>('SELECT status FROM outreach_drafts WHERE id = ?', [msg.reply_draft_id]);
    if (d && d.status !== 'rejete' && d.status !== 'annule') return msg.reply_draft_id;
  }
  const c = await getCandidate(ctx.db, msg.candidate_id);
  assert(c, 'Prospect introuvable.');
  if (c.status === 'oppose') throw new BusinessError('Opposition enregistrée : aucune réponse commerciale possible.');
  const m = await messageContext(ctx.db, c);
  const history = await conversationOf(ctx, c.id);
  const camp = c.campaign_id ? await ctx.db.get<{ offer_key: string | null }>('SELECT offer_key FROM campaigns WHERE id = ?', [c.campaign_id]) : null;
  const subject = `Re: ${msg.subject.replace(/^(re|tr|fwd?)\s*:\s*/gi, '').slice(0, 200)}`;
  const facts = guardFactsFor(m, c, 'email', REPLY_STEP);
  let body: string | null = null;
  let generator = 'modele';
  let rejected: string[] = [];
  const ai = await aiReply(ctx, m, history, category);
  if (ai.body) {
    const g = checkMessage({ subject, body: ai.body }, facts);
    if (g.ok) { body = ai.body; generator = 'ia'; } else { rejected = g.errors; opts.onAiSkip?.(`réponse de l'IA refusée par le validateur : ${g.errors.join(' ')}`); }
  } else if (ai.skipped && ai.skipped !== 'IA désactivée') opts.onAiSkip?.(ai.skipped);
  if (!body) {
    body = replyTemplate(m, category, camp?.offer_key)!.body;
    if (generator !== 'ia' && rejected.length) generator = 'modele_secours';
  }
  const g = checkMessage({ subject, body }, facts);
  const id = (await ctx.db.run(
    `INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, status, campaign_id, variant, generator, prompt_version, guard_errors, guard_checked_at, inbox_message_id)
     VALUES (?, ?, 'email', ?, ?, ?, ?, 'brouillon', ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?)`,
    [c.id, c.company_id, REPLY_STEP, emailOf(msg.from_email), subject, body, c.campaign_id ?? null, `reponse-${category}`, generator, generator === 'ia' ? REPLY_AI_VERSION : REPLY_TEMPLATE_VERSION, JSON.stringify({ errors: g.errors, fallback: rejected }), msg.id],
  )).lastInsertId;
  await ctx.db.run('UPDATE inbox_messages SET reply_draft_id = ? WHERE id = ?', [id, msg.id]);
  return id;
}

/** Corrige la catégorie d'un message (votre lecture prime sur le classement automatique). */
export async function setReplyCategory(ctx: Ctx, inboxId: number, category: ReplyCategory): Promise<void> {
  assert(REPLY_CATEGORIES[category], 'Catégorie inconnue.');
  // Réponse préparée pour l'ancienne catégorie et pas encore envoyée : écartée, une nouvelle sera préparée à la demande.
  const m = await ctx.db.get<{ reply_draft_id: number | null }>('SELECT reply_draft_id FROM inbox_messages WHERE id = ?', [inboxId]);
  if (m?.reply_draft_id) await ctx.db.run("UPDATE outreach_drafts SET status = 'rejete', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status IN ('brouillon','approuve')", [m.reply_draft_id]);
  await ctx.db.run('UPDATE inbox_messages SET category = ?, category_reason = ?, reply_draft_id = NULL WHERE id = ?', [category, 'Catégorie choisie par vous.', inboxId]);
}

/** Réponses intéressantes non traitées (notification visible dans le CRM). */
export async function interestingReplies(ctx: Pick<Ctx, 'db'>): Promise<number> {
  const cats = (Object.keys(REPLY_CATEGORIES) as ReplyCategory[]).filter((k) => REPLY_CATEGORIES[k].interesting).map((k) => `'${k}'`).join(',');
  return (await ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM inbox_messages WHERE status = 'a_traiter' AND category IN (${cats})`))?.n ?? 0;
}
