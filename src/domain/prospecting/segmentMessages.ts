/**
 * Modèles de messages des campagnes (phase 3), deux variantes par famille :
 * - A : contexte vérifié du prospect, présentation, une question commerciale simple ;
 * - B : contexte vérifié, présentation, proposition concrète (offre validée), demande d'un court échange.
 *
 * Règles : 45 à 90 mots hors signature et mentions ; une seule question ; aucune
 * généralité sur le métier du prospect ; aucune promesse de résultat ; aucune
 * référence, prestation ni technologie non validée dans les réglages ; aucun
 * jugement sur le site d'un partenaire ; un recrutement ancien n'est pas cité.
 */
import type { CommercialOffer, CommercialReference } from '../settings';
import type { PartnerSignal } from './partners';
import { optoutMention } from './compliance';
import { displayName } from './sirene';
import { cleanPersonName, salutationFor, siteSituation, softObservations, usableFindings, type DraftText, type MessageContext } from './messages';
import { monthsSince, segmentDef, type Family } from './segments';

export const SEGMENT_TEMPLATE_VERSION = 'segments-2027-01-p3';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function familyOf(m: MessageContext): Family {
  return m.candidate.family === 'partenaire' ? 'partenaire' : 'direct';
}

/** Offre validée à citer (celle de la campagne si elle est validée, sinon la première validée de la famille). */
export function offerFor(m: MessageContext, offerKey?: string | null): CommercialOffer | null {
  const fam = familyOf(m);
  const offers = (m.commercial?.offers ?? []).filter((o) => o.validated && o.family === fam && o.summary.trim());
  return offers.find((o) => o.key === offerKey) ?? offers[0] ?? null;
}

/** Référence réelle validée (jamais inventée). */
export function referenceFor(m: MessageContext): CommercialReference | null {
  const fam = familyOf(m);
  return (m.commercial?.references ?? []).find((r) => r.validated && r.label.trim() && r.summary.trim() && (r.family === fam || r.family === 'tous')) ?? null;
}

function who(m: MessageContext): string {
  return m.company.manager || m.company.trade_name;
}

/** Présentation (identité seulement, sans prestation) ; l'expérience du bâtiment pour les clients directs du bâtiment. */
function identityLine(m: MessageContext, withBackground: boolean): string {
  const trade = m.company.trade_name && m.company.trade_name !== who(m) ? ` (${m.company.trade_name})` : '';
  const bg = (m.commercial?.sender_background ?? '').trim().replace(/[.\s]+$/, '');
  if (withBackground && bg) {
    // « j'ai une expérience … » → « Je suis X, développeur web indépendant (Y), et j'ai une expérience … »
    return `Je suis ${who(m)}, développeur web indépendant${trade}, et ${bg.replace(/^J/, 'j')}.`;
  }
  return `Je suis ${who(m)}, développeur web indépendant${trade}.`;
}

function host(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function signOff(m: MessageContext, step: number): string[] {
  return ['', ...(step === 2 ? ['Bonne continuation,'] : ['Bien cordialement,']), m.signature, '', '—', optoutMention(m.company.trade_name || m.company.manager, m.company.email, m.candidate.email_source)];
}

/** « de Couverture X » / « d'Exemple Y » (élision devant une voyelle). */
function de(name: string): string {
  return /^[aeiouhéèêàâîôûy]/i.test(name) ? `d'${name}` : `de ${name}`;
}

function where(c: MessageContext['candidate']): string {
  return c.city ? ` à ${c.city}` : '';
}

const ACTIVITY: Record<string, string> = {
  couvreur: 'votre entreprise de couverture',
  pisciniste: 'votre entreprise de piscines',
  renovation: 'votre entreprise de rénovation',
};

/** Contexte vérifié du prospect direct (première phrase), ou null s'il n'y a rien de vérifié à dire. */
export function directObservation(m: MessageContext, todayIso: string): { text: string; angle: string; question: string } | null {
  const c = m.candidate;
  const name = displayName(c);
  const seg = segmentDef(c.segment);
  const who = ACTIVITY[seg?.key ?? ''] ?? name;
  const sit = siteSituation(c);
  const months = monthsSince(c.created_on, todayIso);
  if (sit === 'confirme') {
    const obs = softObservations(usableFindings(m), c.city)[0];
    if (obs) {
      return {
        text: `J'ai consulté le site ${de(name)} et j'ai remarqué ${/^[aeiouhéèêàâîôûy]/i.test(obs) ? `qu'${obs}` : `que ${obs}`}.`,
        angle: 'constat',
        question: 'Est-ce un point que vous aviez déjà prévu de revoir, ou le sujet est-il encore ouvert ?',
      };
    }
  }
  if (c.site_state === 'parking' && host(c.website)) {
    return {
      text: `J'ai découvert ${who}${where(c)} et remarqué que votre nom de domaine ${host(c.website)} affichait encore une page d'attente.`,
      angle: 'domaine-attente',
      question: 'Aviez-vous déjà prévu la création de votre site internet, ou le sujet est-il encore ouvert ?',
    };
  }
  if (sit === 'absence_confirmee') {
    return {
      text: `J'ai découvert ${who}${where(c)} et je n'ai pas trouvé de site internet à votre nom.`,
      angle: 'sans-site',
      question: "Un site internet fait-il partie de vos projets, ou n'est-ce pas un sujet pour vous en ce moment ?",
    };
  }
  if (months != null && months >= 1 && months <= 9 && c.created_on) {
    const d = new Date(c.created_on.slice(0, 10));
    return {
      text: `J'ai vu que ${name} avait été créée en ${MONTHS[d.getMonth()]} ${d.getFullYear()}${where(c)}.`,
      angle: 'creation',
      question: 'Votre présence sur internet est-elle déjà prévue, ou le sujet est-il encore ouvert ?',
    };
  }
  return null;
}

function offerSentence(o: CommercialOffer): string {
  return `Je propose ${o.summary.replace(/[.\s]+$/, '')}${o.price_from_eur ? `, à partir de ${o.price_from_eur} €` : ''}.`;
}

function referenceLine(m: MessageContext): string | null {
  const r = referenceFor(m);
  return r ? `J'ai par exemple réalisé ${r.label} : ${r.summary.replace(/[.\s]+$/, '')}.` : null;
}

function partnerSignalsOf(m: MessageContext): PartnerSignal[] {
  const extra = (m.candidate as { extra?: string }).extra;
  try {
    return JSON.parse(extra || '{}')?.partner?.signals ?? [];
  } catch {
    return [];
  }
}

const PARTNER_KIND: Record<string, string> = {
  agence_web: 'votre agence web',
  agence_com: 'votre agence de communication',
  studio: 'votre studio de création',
  consultant_seo: 'votre activité de conseil en référencement',
};

/** Contexte vérifié d'un partenaire, formulé sans jugement sur son site. Un recrutement ancien n'est pas cité. */
export function partnerObservation(m: MessageContext, todayIso: string): { text: string; angle: string } {
  const c = m.candidate;
  const signals = partnerSignalsOf(m);
  const rt = signals.find((x) => x.code === 'recrutement_tech');
  const fresh = rt && (!rt.date || (monthsSince(rt.date, todayIso) ?? 99) <= 6);
  const kind = PARTNER_KIND[segmentDef(c.segment)?.key ?? ''] ?? 'votre structure';
  if (rt && fresh) {
    return rt.date
      ? { text: `J'ai vu sur le site ${de(displayName(c))} que ${kind} recherchait un développeur (offre publiée le ${rt.date.split('-').reverse().join('/')}).`, angle: 'recrutement' }
      : { text: `J'ai vu sur le site ${de(displayName(c))} que ${kind} recherchait un développeur.`, angle: 'recrutement' };
  }
  if (signals.some((x) => x.code === 'freelances')) return { text: `J'ai vu sur le site ${de(displayName(c))} que vous travailliez avec des indépendants.`, angle: 'freelances' };
  if (signals.some((x) => x.code === 'marque_blanche')) return { text: `J'ai vu sur le site ${de(displayName(c))} que vous évoquiez la sous-traitance en marque blanche.`, angle: 'marque-blanche' };
  const seg = segmentDef(c.segment);
  return { text: `J'ai découvert ${PARTNER_KIND[seg?.key ?? ''] ?? displayName(c)}${where(c)}.`, angle: 'neutre' };
}

const SUBJECTS: Record<string, string[]> = {
  direct: ['Question pour {name}', '{name}{city}', 'Prise de contact – {name}'],
  partenaire: ['Question pour {name}', 'Renfort web pour {name}', 'Collaboration avec {name}'],
};

function subjectFor(m: MessageContext): { subject: string; n: number } {
  const c = m.candidate;
  const list = SUBJECTS[familyOf(m)];
  const n = Math.abs(c.id) % list.length;
  return { subject: list[n].replace('{name}', displayName(c)).replace('{city}', where(c)), n: n + 1 };
}

export type AbVariant = 'A' | 'B';

/**
 * Premier email d'un prospect de campagne (45 à 90 mots hors signature et mentions).
 * - A : contexte vérifié, présentation, une question commerciale simple ;
 * - B : contexte vérifié, présentation, proposition concrète (offre validée), demande d'un court échange.
 * Sans offre validée pour la famille, le validateur bloque l'envoi (aucune prestation non validée).
 */
export function buildSegmentEmail(m: MessageContext, todayIso: string, opts: { offerKey?: string | null; variant?: AbVariant } = {}): DraftText {
  const c = m.candidate;
  const v: AbVariant = opts.variant ?? 'A';
  const o = offerFor(m, opts.offerKey);
  const lines: string[] = [salutationFor(c.executives), ''];
  const { subject, n } = subjectFor(m);
  if (familyOf(m) === 'partenaire') {
    const obs = partnerObservation(m, todayIso);
    lines.push(obs.text, identityLine(m, false));
    if (v === 'A') {
      if (o) lines.push(offerSentence(o));
      lines.push('', obs.angle === 'freelances'
        ? 'Avez-vous en ce moment des projets pour lesquels un renfort technique serait utile ?'
        : 'Vous arrive-t-il de faire appel à des freelances pour absorber vos pics de charge ?');
    } else {
      if (o) lines.push(offerSentence(o));
      lines.push('Je travaille sous votre nom, avec un devis clair pour chaque projet.');
      const ref = referenceLine(m);
      if (ref) lines.push(ref);
      lines.push('', 'Seriez-vous ouvert à un échange de quinze minutes pour voir si une collaboration aurait du sens ?');
    }
    lines.push(...signOff(m, 0));
    return { channel: 'email', step: 0, subject, body: lines.join('\n'), variant: `${v}-partenaire-${obs.angle}-objet${n}` };
  }
  const seg = segmentDef(c.segment);
  const obs = directObservation(m, todayIso);
  const building = seg?.family === 'direct' && seg.key !== 'recente' ? true : nafSectionIsBuilding((c as { naf_code?: string | null }).naf_code);
  lines.push(obs?.text ?? `J'ai découvert ${displayName(c)}${where(c)}.`, identityLine(m, building));
  if (v === 'A') {
    lines.push('', obs?.question ?? "Je vous écris simplement pour savoir si la présence de votre entreprise sur internet (site, référencement local) est un sujet pour vous en ce moment, ou si ce n'est pas d'actualité ?");
  } else {
    if (o) lines.push('', offerSentence(o));
    const ref = referenceLine(m);
    if (ref) lines.push(ref);
    lines.push('', "Seriez-vous d'accord pour en parler un quart d'heure au téléphone, au moment qui vous arrange ?");
  }
  lines.push(...signOff(m, 0));
  return { channel: 'email', step: 0, subject, body: lines.join('\n'), variant: `${v}-${seg?.key ?? 'direct'}-${obs?.angle ?? 'neutre'}-objet${n}` };
}

function nafSectionIsBuilding(naf: string | null | undefined): boolean {
  return !!naf && /^4[1-3]\./.test(naf);
}

/** Relances (même conversation) : la première relance la question, la seconde clôt poliment. */
export function buildSegmentFollowUp(m: MessageContext, step: 1 | 2, firstSubject: string): DraftText {
  const c = m.candidate;
  const name = displayName(c);
  const partner = familyOf(m) === 'partenaire';
  const lines: string[] = [salutationFor(c.executives), ''];
  if (step === 1) {
    lines.push(
      partner
        ? `Je me permets de revenir vers vous au sujet de mon message sur un éventuel renfort technique pour ${name}.`
        : `Je me permets de revenir vers vous au sujet de mon message concernant la présence en ligne de ${name}.`,
      '',
      m.prospecting.booking_url
        ? `Si le sujet vous intéresse, un échange d'un quart d'heure vous conviendrait-il ? Vous pouvez choisir un moment ici : ${m.prospecting.booking_url}`
        : "Si le sujet vous intéresse, un échange d'un quart d'heure vous conviendrait-il ? Il suffit de me répondre avec le moment qui vous arrange.",
    );
  } else {
    lines.push(
      "Je ne veux pas vous encombrer : c'est mon dernier message à ce sujet.",
      partner
        ? `Si un jour ${name} a besoin d'un renfort technique sur un projet web, il vous suffit de répondre à cet email.`
        : `Si un jour le sujet devient d'actualité pour ${name}, il vous suffit de répondre à cet email.`,
    );
  }
  lines.push(...signOff(m, step));
  return { channel: 'email', step, subject: `Re: ${firstSubject.replace(/^(re|tr|fwd?)\s*:\s*/i, '')}`, body: lines.join('\n'), variant: `${partner ? 'partenaire' : (segmentDef(c.segment)?.key ?? 'direct')}-relance${step}` };
}

/** Prénom bien formé (pour LinkedIn), sinon rien. */
export function firstNameFor(m: MessageContext): string | null {
  const e = m.candidate.executives[0];
  return e && cleanPersonName(e.first_name, e.last_name) ? e.first_name : null;
}

/** LinkedIn pour un partenaire : présentation et proposition de collaboration, sans commentaire sur son site. */
export function buildPartnerLinkedIn(m: MessageContext): DraftText {
  const first = firstNameFor(m);
  const who = m.company.manager || m.company.trade_name;
  let note = `Bonjour${first ? ` ${first}` : ''}, je suis ${who}, développeur web indépendant. Je propose du renfort technique aux agences : ravi d'échanger si vous en avez parfois besoin.`;
  if (note.length > 300) note = note.slice(0, 297).replace(/\s+\S*$/, '') + '…';
  const after = [
    `Merci pour la connexion${first ? ` ${first}` : ''} !`,
    '',
    ...(offerFor(m) ? [offerSentence(offerFor(m)!)] : []),
    "Si vous avez un projet en attente ou un pic de charge, je serais ravi d'en parler lors d'un court échange.",
  ].join('\n');
  return { channel: 'linkedin', step: 0, subject: null, body: `INVITATION (à coller dans « Ajouter une note », 300 caractères max) :\n${note}\n\nMESSAGE APRÈS ACCEPTATION :\n${after}`, variant: 'partenaire' };
}

/** Script d'appel pour un partenaire. */
export function buildPartnerCallScript(m: MessageContext): DraftText {
  const c = m.candidate;
  const who = m.company.manager || m.company.trade_name;
  const e = c.executives[0];
  const person = e ? cleanPersonName(e.first_name, e.last_name) : null;
  const body = [
    '1. PRÉSENTATION',
    `« Bonjour, ${who}, développeur web indépendant. ${person ? `Pourrais-je parler à ${person} ?` : 'Pourrais-je parler au responsable des projets web ?'} »`,
    '',
    "2. RAISON DE L'APPEL (20 secondes)",
    `« Je propose du renfort technique à des structures comme ${displayName(c)}${offerFor(m) ? ` : ${offerFor(m)!.summary.replace(/[.\s]+$/, '')}` : ''}. Vous arrive-t-il d'avoir besoin de renfort sur la partie technique ? »`,
    '',
    '3. OBJECTIF : UN ÉCHANGE DE 15 MINUTES',
    `« Je vous propose un court échange pour voir comment vous travaillez et si je peux vous être utile. ${m.slots.length >= 2 ? `Seriez-vous disponible ${m.slots[0]} ou ${m.slots[1]} ?` : 'Quel moment vous conviendrait ?'} »`,
    '',
    '4. OBJECTIONS FRÉQUENTES',
    "– « Nous faisons tout en interne » → « Très bien ! Je peux simplement être une solution de secours lors des pics de charge. »",
    "– « Envoyez-moi un email » → « Avec plaisir : à quelle adresse ? » (puis envoyez le message préparé)",
    '',
    '5. EN CAS DE REFUS NET',
    'Remerciez, et si la personne ne souhaite plus être contactée, enregistrez « STOP » dans Signal Desk.',
  ].join('\n');
  return { channel: 'appel', step: 0, subject: null, body, variant: 'partenaire' };
}
