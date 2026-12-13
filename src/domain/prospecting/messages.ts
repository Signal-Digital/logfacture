/**
 * Rédaction des messages de prospection à partir des faits de l'audit
 * (modèles rédigés, sans IA en ligne) : email, relances, LinkedIn, script
 * d'appel. Chaque message contient le lien de rendez-vous et, pour l'email,
 * la mention d'information et d'opposition (RGPD).
 */
import type { CompanySettings, ProspectingSettings } from '../settings';
import { SEVERITY_ORDER, FINDINGS, type Finding } from './audit';
import { optoutMention } from './compliance';
import { displayName } from './sirene';

export interface MessageContext {
  /** Note et nombre d'avis Google (s'ils sont connus). */
  google?: { rating: number | null; reviews: number | null } | null;
  candidate: {
    id: number;
    name: string;
    enseigne: string | null;
    city: string | null;
    naf_label: string | null;
    website: string | null;
    website_status: string;
    executives: { first_name: string; last_name: string; role: string }[];
  };
  findings: Finding[];
  company: CompanySettings;
  prospecting: ProspectingSettings;
  signature: string;
  slots: string[];
}

export interface DraftText {
  channel: 'email' | 'linkedin' | 'appel';
  step: number;
  subject: string | null;
  body: string;
}

function pick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(seed) % arr.length];
}

/** Les constats les plus parlants pour le prospect (2 au maximum, sans détail technique). */
export function topPitches(findings: Finding[], n = 2): string[] {
  const sorted = [...findings].sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity]);
  const out: string[] = [];
  const seenServices = new Set<string>();
  for (const f of sorted) {
    if (f.severity === 'info' && out.length) break;
    const def = FINDINGS[f.code];
    if (!def) continue;
    if (seenServices.has(def.service) && sorted.length > n) continue;
    seenServices.add(def.service);
    out.push(def.pitch);
    if (out.length >= n) break;
  }
  return out;
}

function greeting(c: MessageContext['candidate']): string {
  const e = c.executives[0];
  return e && e.last_name ? `Bonjour ${[e.first_name, e.last_name].filter(Boolean).join(' ')},` : 'Bonjour,';
}

function senderLine(m: MessageContext): string {
  const who = m.company.manager || m.company.trade_name;
  return `Je suis ${who}, ${m.prospecting.sender_title}${m.company.trade_name && m.company.trade_name !== who ? ` (${m.company.trade_name})` : ''}.`;
}

/**
 * Constats formulés pour un premier contact : une observation présentée comme
 * une piste, jamais comme un reproche. Les sujets anxiogènes (sécurité,
 * obligations légales, CNIL, note Google) sont réservés à l'échange ou à l'audit.
 */
const SOFT: Record<string, (city: string) => string> = {
  site_down: () => "il ne s'ouvrait pas quand j'ai voulu le consulter",
  noindex: () => "un réglage empêche sa page d'accueil d'apparaître dans Google",
  no_viewport: () => "il s'affiche mal sur téléphone, alors que c'est souvent là que vos clients vous cherchent",
  slow_server: () => 'il met un peu de temps à s’ouvrir sur téléphone',
  psi_perf_low: () => 'il met un peu de temps à s’ouvrir sur téléphone',
  heavy_page: () => 'il met un peu de temps à s’ouvrir sur téléphone',
  no_contact: () => 'on ne trouve pas facilement comment vous contacter depuis ses pages',
  old_copyright: () => 'il mériterait sans doute un petit coup de jeune',
  outdated_cms: () => 'il mériterait sans doute un petit coup de jeune',
  site_builder: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
  thin_content: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
  no_title: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
  bad_title: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
  no_local_signal: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
  no_meta_description: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
  no_h1: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
  psi_seo_low: (city) => `quelques réglages simples l'aideraient à mieux ressortir sur Google${city ? ` pour les recherches à ${city}` : ''}`,
}

/** Observations « douces » sur le site (sujet sous-entendu : « il » = le site), la plus parlante d'abord, sans doublon. */
export function softObservations(findings: Finding[], city: string | null, n = 1): string[] {
  const sorted = [...findings].filter((f) => SOFT[f.code]).sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity]);
  const out: string[] = [];
  for (const f of sorted) {
    const t = SOFT[f.code](city ?? '');
    if (!out.includes(t)) out.push(t);
    if (out.length >= n) break;
  }
  return out;
}

/** Point positif vérifiable pour ouvrir le message (avis Google), sinon rien. */
export function positiveOpener(google: MessageContext['google']): string | null {
  if (!google || google.rating == null || (google.reviews ?? 0) < 10 || google.rating < 4.4) return null;
  return `Vos avis Google sont excellents (${String(google.rating).replace('.', ',')}/5)`;
}

/**
 * Premier email : court, une seule observation formulée comme une piste,
 * et une question à laquelle on répond par « oui » (pas de lien ni de rendez-vous imposé).
 */
export function buildEmail(m: MessageContext): DraftText {
  const c = m.candidate;
  const name = displayName(c);
  const city = c.city ?? '';
  const seed = c.id;
  const noSite = c.website_status === 'absent' || !c.website;
  const obs = noSite ? null : softObservations(m.findings, c.city)[0];
  const good = positiveOpener(m.google);
  const subject = noSite
    ? pick([`Question au sujet de ${name}`, `${name}${city ? ` à ${city}` : ''}`, `${name} sur Google`], seed)
    : pick([`Question sur le site de ${name}`, `${name}${city ? ` à ${city}` : ''}`, `Le site de ${name}`], seed);
  const lines: string[] = [greeting(c), '', senderLine(m), ''];
  if (noSite) {
    lines.push(
      `${good ? `${good}, mais je n'ai pas trouvé de site Internet pour ${name}.` : `Je n'ai pas trouvé de site Internet pour ${name}.`} Beaucoup de clients regardent sur Internet avant d'appeler : un site simple pourrait vous apporter quelques demandes de plus.`,
      '',
      "Est-ce un sujet qui vous intéresse ? Si oui, je peux vous envoyer quelques idées concrètes, gratuitement et sans engagement.",
    );
  } else if (obs) {
    lines.push(
      `${good ? `${good}. ` : ''}J'ai regardé le site de ${name} : ${obs}.`,
      '',
      "J'ai noté deux ou trois pistes simples pour améliorer cela. Voulez-vous que je vous les envoie ? C'est gratuit et sans engagement.",
    );
  } else {
    lines.push(
      `${good ? `${good}. ` : ''}J'ai regardé le site de ${name} et j'ai noté quelques idées simples pour vous apporter davantage de demandes via Google.`,
      '',
      "Voulez-vous que je vous les envoie ? C'est gratuit et sans engagement.",
    );
  }
  lines.push('', 'Bien cordialement,', m.signature, '', '—', optoutMention(m.company.trade_name || m.company.manager, m.company.email));
  return { channel: 'email', step: 0, subject, body: lines.join('\n') };
}

/** Relances : courtes, dans la même conversation que le premier email. */
export function buildFollowUp(m: MessageContext, step: 1 | 2, firstSubject: string, firstSentOn: string): DraftText {
  void firstSentOn;
  const c = m.candidate;
  const name = displayName(c);
  const noSite = c.website_status === 'absent' || !c.website;
  const obs = noSite ? null : softObservations(m.findings, c.city)[0];
  const lines: string[] = [greeting(c), ''];
  if (step === 1) {
    lines.push(
      `Je me permets de revenir vers vous, au cas où mon message serait passé inaperçu.${obs ? ` Je vous écrivais au sujet du site de ${name} : ${obs}.` : noSite ? ` Il concernait la présence en ligne de ${name}.` : ''}`,
      '',
      m.prospecting.booking_url
        ? `Si le sujet vous intéresse, je peux vous envoyer mes idées par email, ou nous pouvons en parler un quart d'heure au téléphone : ${m.prospecting.booking_url}`
        : 'Si le sujet vous intéresse, je peux vous envoyer mes idées par email, ou vous appeler un quart d’heure au moment qui vous arrange.',
    );
  } else {
    lines.push(
      `Je ne veux pas vous encombrer : c'est mon dernier message à ce sujet.`,
      `Si un jour vous souhaitez ${noSite ? 'être plus visible sur Google' : 'améliorer votre site'}, il vous suffit de répondre à cet email.`,
      '',
      'Bonne continuation,',
    );
  }
  lines.push('', ...(step === 2 ? [] : ['Bien cordialement,']), m.signature, '', '—', optoutMention(m.company.trade_name || m.company.manager, m.company.email));
  return { channel: 'email', step, subject: `Re: ${firstSubject.replace(/^(re|tr|fwd?)\s*:\s*/i, '')}`, body: lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n') };
}

/** Note d'invitation LinkedIn (300 caractères au maximum) + message après acceptation. */
export function buildLinkedIn(m: MessageContext): DraftText {
  const c = m.candidate;
  const name = displayName(c);
  const first = c.executives[0]?.first_name;
  const who = m.company.manager || m.company.trade_name;
  let note = `Bonjour${first ? ` ${first}` : ''}, je suis ${who}, ${m.prospecting.sender_title}. ${c.website && c.website_status !== 'absent' ? `J'ai regardé le site de ${name} et noté quelques pistes simples pour attirer plus de clients via Google.` : `Je m'intéresse aux entreprises de ${c.city ?? 'votre région'} et j'aurais une idée pour la visibilité en ligne de ${name}.`} Au plaisir d'échanger !`;
  if (note.length > 300) note = note.slice(0, 297).replace(/\s+\S*$/, '') + '…';
  const obs = softObservations(m.findings, c.city)[0];
  const after = [
    `Merci pour la connexion${first ? ` ${first}` : ''} !`,
    '',
    c.website && c.website_status !== 'absent'
      ? `J'ai regardé le site de ${name} : ${obs ?? "quelques réglages simples l'aideraient à mieux ressortir sur Google"}.`
      : `Je n'ai pas trouvé de site Internet pour ${name} ; beaucoup de clients regardent sur Internet avant d'appeler.`,
    `J'ai quelques idées simples à ce sujet : voulez-vous que je vous les partage ? C'est sans engagement.`,
    ...(m.prospecting.booking_url ? [`Mon agenda : ${m.prospecting.booking_url}`] : []),
  ].join('\n');
  return { channel: 'linkedin', step: 0, subject: null, body: `INVITATION (à coller dans « Ajouter une note », 300 caractères max) :\n${note}\n\nMESSAGE APRÈS ACCEPTATION :\n${after}` };
}

/** Script d'appel téléphonique. */
export function buildCallScript(m: MessageContext): DraftText {
  const c = m.candidate;
  const name = displayName(c);
  const e = c.executives[0];
  const who = m.company.manager || m.company.trade_name;
  const pitches = topPitches(m.findings);
  const body = [
    `1. PRÉSENTATION`,
    `« Bonjour, ${who}, ${m.prospecting.sender_title}. ${e ? `Pourrais-je parler à ${[e.first_name, e.last_name].filter(Boolean).join(' ')} ?` : 'Pourrais-je parler au responsable ?'} »`,
    '',
    `2. RAISON DE L'APPEL (20 secondes)`,
    c.website && c.website_status !== 'absent'
      ? `« J'ai regardé le site de ${name} et j'ai relevé ${pitches.length ? pitches.join(', et ') : 'quelques points simples à améliorer pour Google'}. Je vous appelle pour savoir si c'est un sujet pour vous en ce moment. »`
      : `« Je n'ai pas trouvé de site Internet pour ${name}. Beaucoup de clients cherchent d'abord sur Google : est-ce un sujet auquel vous avez déjà pensé ? »`,
    '',
    `3. OBJECTIF : UN RENDEZ-VOUS DE 20 MINUTES`,
    `« Je vous propose un échange de 20 minutes, sans engagement, pour vous montrer concrètement ce qui peut être amélioré. ${m.slots.length >= 2 ? `Seriez-vous disponible ${m.slots[0]} ou ${m.slots[1]} ?` : 'Quel moment vous conviendrait ?'} »`,
    '',
    `4. OBJECTIONS FRÉQUENTES`,
    `– « Pas le temps » → « Justement, 20 minutes suffisent, et je vous envoie un résumé écrit. »`,
    `– « On a déjà quelqu'un » → « Très bien ! Mon regard extérieur peut compléter son travail : les points relevés sont gratuits. »`,
    `– « Pas de budget » → « Certaines corrections coûtent très peu et rapportent vite ; on peut commencer petit. »`,
    `– « Envoyez-moi un email » → « Avec plaisir : à quelle adresse ? » (puis notez-la et envoyez le message préparé)`,
    '',
    `5. EN CAS DE REFUS NET`,
    `Remerciez, et si la personne ne souhaite plus être contactée, enregistrez « STOP » dans Signal Desk.`,
  ].join('\n');
  return { channel: 'appel', step: 0, subject: null, body };
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/**
 * Deux créneaux libres à proposer : jours ouvrés à partir de J+2, 10 h ou
 * 14 h 30, en évitant les activités déjà planifiées dans le CRM.
 */
export function proposeSlots(todayIso: string, busy: string[], n = 2): string[] {
  const busySet = busy.map((b) => new Date(b).getTime());
  const out: string[] = [];
  let lastHour: number | null = null;
  const d = new Date(`${todayIso}T00:00:00`);
  d.setDate(d.getDate() + 2);
  for (let i = 0; i < 20 && out.length < n; i++, d.setDate(d.getDate() + 1)) {
    const wd = d.getDay();
    if (wd === 0 || wd === 6 || wd === 1) continue; // pas le week-end ni le lundi
    // Une proposition le matin et une l'après-midi quand c'est possible.
    for (const [h, mi] of lastHour === 10 ? [[14, 30], [10, 0]] : lastHour === 14 ? [[10, 0], [14, 30]] : [[10, 0], [14, 30]]) {
      const t = new Date(d);
      t.setHours(h, mi, 0, 0);
      if (busySet.some((b) => Math.abs(b - t.getTime()) < 90 * 60000)) continue;
      lastHour = h;
      out.push(`${DAYS[wd]} ${d.getDate()}${d.getDate() === 1 ? 'er' : ''} ${MONTHS[d.getMonth()]} à ${h} h${mi ? ' ' + mi : ''}`);
      break;
    }
    d.setDate(d.getDate() + 1); // un jour d'écart entre les deux propositions
  }
  return out;
}

export function defaultSignature(company: CompanySettings, emailSignature: string, prospecting: ProspectingSettings): string {
  const base = emailSignature.trim() || [company.manager, company.trade_name].filter(Boolean).join('\n');
  const extra = [company.phone, company.website].filter((x) => x && !base.includes(x));
  void prospecting;
  return [base, ...extra].filter(Boolean).join('\n');
}

// ---------- Séquence mixte et rendez-vous ----------

/** Étapes réservées : relances téléphoniques (10, 11…) et messages de rendez-vous. */
export const CALL_STEP_BASE = 10;
export const RDV_CONFIRM_STEP = 20;
export const RDV_REMINDER_STEP = 21;

function frDate(iso: string): string {
  return iso.slice(0, 10).split('-').reverse().join('/');
}

/** « jeudi 10 décembre à 14 h 30 » */
export function rdvLabel(at: string): string {
  const d = new Date(at.length === 10 ? `${at}T09:00:00` : at);
  const h = d.getHours();
  const mi = d.getMinutes();
  return `${DAYS[d.getDay()]} ${d.getDate()}${d.getDate() === 1 ? 'er' : ''} ${MONTHS[d.getMonth()]} à ${h} h${mi ? ' ' + String(mi).padStart(2, '0') : ''}`;
}

/** Script de relance téléphonique, après l'email (n = 1 : premier appel, 2 : dernier appel). */
export function buildCallFollowUp(m: MessageContext, n: number, emailSubject: string, emailSentOn: string): DraftText {
  const c = m.candidate;
  const name = displayName(c);
  const who = m.company.manager || m.company.trade_name;
  const e = c.executives[0];
  const about = c.website && c.website_status !== 'absent' ? `le site de ${name}` : `la présence en ligne de ${name}`;
  const base = buildCallScript(m).body;
  const intro = [
    `CONTEXTE`,
    `Email envoyé le ${frDate(emailSentOn)}${emailSubject ? ` (objet : « ${emailSubject} »)` : ''}${n >= 2 ? ' — dernier appel prévu dans la séquence' : ''}.`,
    '',
    `ACCROCHE`,
    `« Bonjour, ${who}. ${e ? `Je souhaiterais parler à ${[e.first_name, e.last_name].filter(Boolean).join(' ')}. ` : ''}Je vous ai envoyé un email le ${frDate(emailSentOn)} avec quelques observations sur ${about}. Avez-vous eu l'occasion d'y jeter un œil ? »`,
    n >= 2 ? `(Dernier appel : si ce n'est pas le moment, proposez simplement de garder contact.)` : '',
    '',
    `— Script complet —`,
  ].filter((x, i, a) => !(x === '' && a[i - 1] === ''));
  return { channel: 'appel', step: CALL_STEP_BASE + n - 1, subject: null, body: `${intro.join('\n')}\n${base}` };
}

/** Confirmation écrite d'un rendez-vous pris (au téléphone ou par réponse). */
export function buildRdvConfirmation(m: MessageContext, at: string): DraftText {
  const c = m.candidate;
  const lines = [
    greeting(c),
    '',
    `Merci pour votre retour. Je vous confirme notre rendez-vous le ${rdvLabel(at)} (environ 20 minutes).`,
    '',
    `Nous ferons le point ensemble sur ${c.website && c.website_status !== 'absent' ? `le site de ${displayName(c)}` : `la présence en ligne de ${displayName(c)}`} : ce qui fonctionne, ce qui vous fait perdre des clients, et les améliorations les plus simples.`,
    '',
    `Si l'horaire ne vous convient plus, il suffit de répondre à ce message${m.prospecting.booking_url ? ` ou de choisir un autre créneau ici : ${m.prospecting.booking_url}` : ''}.`,
    '',
    'Bien cordialement,',
    m.signature,
  ];
  return { channel: 'email', step: RDV_CONFIRM_STEP, subject: `Confirmation de notre rendez-vous du ${frDate(at)}`, body: lines.join('\n') };
}

/** Rappel envoyé la veille du rendez-vous (limite les oublis). */
export function buildRdvReminder(m: MessageContext, at: string): DraftText {
  const c = m.candidate;
  const lines = [
    greeting(c),
    '',
    `Petit rappel : nous avons rendez-vous demain, ${rdvLabel(at)}.`,
    '',
    `J'aurai avec moi l'audit de ${displayName(c)} pour que nous puissions le parcourir ensemble. Si vous avez des questions ou des points particuliers à aborder, n'hésitez pas à me les indiquer en réponse.`,
    '',
    `En cas d'empêchement, un simple message suffit${m.prospecting.booking_url ? ` (ou choisissez un autre créneau : ${m.prospecting.booking_url})` : ''}.`,
    '',
    'À demain,',
    m.signature,
  ];
  return { channel: 'email', step: RDV_REMINDER_STEP, subject: `Rappel : notre rendez-vous demain à ${rdvLabel(at).split(' à ')[1]}`, body: lines.join('\n') };
}

/** Jour ouvré (lundi à vendredi) : le jour même, ou le suivant / précédent. */
export function workday(iso: string, dir: 1 | -1 = 1): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + dir);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
