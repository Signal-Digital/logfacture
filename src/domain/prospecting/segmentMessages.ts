/**
 * Modèles de messages par segment (phase 2).
 *
 * Clients directs : salutation naturelle, une observation précise et
 * vérifiée (date de création, domaine en attente, constat confirmé, absence
 * de site confirmée), un bénéfice propre au métier, une solution concrète
 * (offre validée), un seul appel à l'action.
 *
 * Partenaires : présentation courte, compétences complémentaires, proposition
 * de collaboration en marque blanche, aucun jugement sur leur site, proposition
 * d'un échange court.
 *
 * Aucune référence, réalisation, chiffre ni résultat n'est inventé : seules les
 * offres et références marquées « validée » dans les réglages sont citées.
 */
import type { CommercialOffer, CommercialReference } from '../settings';
import { optoutMention } from './compliance';
import { displayName } from './sirene';
import { cleanPersonName, salutationFor, siteSituation, softObservations, usableFindings, type DraftText, type MessageContext } from './messages';
import { monthsSince, segmentDef, type Family } from './segments';

export const SEGMENT_TEMPLATE_VERSION = 'segments-2026-12-p2';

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

function senderLine(m: MessageContext, short = false): string {
  const who = m.company.manager || m.company.trade_name;
  const title = short ? 'développeur web indépendant' : m.prospecting.sender_title;
  return `Je suis ${who}, ${title}${m.company.trade_name && m.company.trade_name !== who ? ` (${m.company.trade_name})` : ''}.`;
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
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

/** Observation précise et vérifiée (ou rien) pour un client direct. */
export function directObservation(m: MessageContext, todayIso: string): { text: string; angle: string } | null {
  const c = m.candidate;
  const name = displayName(c);
  const sit = siteSituation(c);
  const months = monthsSince(c.created_on, todayIso);
  if (sit === 'confirme') {
    const obs = softObservations(usableFindings(m), c.city)[0];
    if (obs) return { text: `En consultant le site de ${name}, j'ai remarqué ${/^[aeiouhéèêàâîôûy]/i.test(obs) ? `qu'${obs}` : `que ${obs}`}.`, angle: 'constat' };
  }
  if (c.site_state === 'parking' && host(c.website)) return { text: `J'ai vu que le nom de domaine ${host(c.website)} affiche pour l'instant une page d'attente.`, angle: 'domaine-attente' };
  if (sit === 'absence_confirmee') return { text: `Je n'ai pas trouvé de site Internet pour ${name}.`, angle: 'sans-site' };
  if (months != null && months >= 1 && months <= 9 && c.created_on) {
    const d = new Date(c.created_on.slice(0, 10));
    return { text: `J'ai vu que ${name} a été créée en ${MONTHS[d.getMonth()]} ${d.getFullYear()}${c.city ? ` à ${c.city}` : ''} : félicitations pour ce lancement.`, angle: 'creation' };
  }
  return null;
}

/** Bénéfice propre au métier (sans chiffre ni promesse). */
const DIRECT_BENEFIT: Record<string, string> = {
  couvreur: "Pour un couvreur, beaucoup de demandes arrivent au moment d'un besoin précis (fuite, tempête, réfection de toiture) : être facile à trouver sur Google et à joindre depuis un téléphone aide à recevoir ces appels.",
  pisciniste: 'Dans votre métier, un projet de piscine se prépare souvent longtemps à l’avance : des photos de réalisations et une demande de devis simple aident les particuliers à vous choisir.',
  renovation: "Pour une entreprise de rénovation, les particuliers comparent souvent plusieurs entreprises avant de demander un devis : des réalisations visibles et un formulaire simple aident à être retenu.",
  recente: 'Au démarrage, être facile à trouver sur Google par vos premiers clients compte beaucoup.',
};
const DIRECT_BENEFIT_DEFAULT = 'Beaucoup de clients cherchent sur Google avant d’appeler : être facile à trouver et à contacter depuis un téléphone aide à recevoir ces demandes.';

const DIRECT_SOLUTION_DEFAULT = 'Je réalise des sites simples pour les entreprises du bâtiment, avec vos réalisations, un formulaire de demande de devis et le référencement local.';

function solutionLine(m: MessageContext, offerKey?: string | null): string {
  const o = offerFor(m, offerKey);
  if (!o) return familyOf(m) === 'direct' ? DIRECT_SOLUTION_DEFAULT : 'Je travaille en marque blanche : sous votre nom, avec un devis clair par projet.';
  return `Je propose ${o.summary.replace(/[.\s]+$/, '')}${o.price_from_eur ? `, à partir de ${o.price_from_eur} €` : ''}.`;
}

function referenceLine(m: MessageContext): string | null {
  const r = referenceFor(m);
  return r ? `J'ai par exemple réalisé ${r.label} : ${r.summary.replace(/[.\s]+$/, '')}.` : null;
}

/** Compétences complémentaires proposées à chaque type de partenaire. */
const PARTNER_PITCH: Record<string, string> = {
  agence_web: "Je propose aux agences web un renfort ponctuel lors des pics de charge : intégration, développement WordPress ou sur mesure, SEO technique, maintenance.",
  agence_com: "Je propose aux agences de communication de prendre en charge la partie technique de leurs projets web : intégration des maquettes, WordPress ou sur mesure, SEO technique, maintenance.",
  studio: 'Je propose aux studios de création de prendre en charge la partie technique : intégration de vos maquettes, développement, mise en ligne et maintenance.',
  consultant_seo: "Je propose aux consultants SEO d'appliquer leurs recommandations côté technique : corrections, performance, nouvelles pages, refontes.",
};

function partnerSignalLine(m: MessageContext): string | null {
  // Indices relevés sur leurs pages : formulés sans jugement, uniquement s'ils existent.
  const extra = (m.candidate as { extra?: string }).extra;
  let signals: { code: string }[] = [];
  try {
    signals = JSON.parse(extra || '{}')?.partner?.signals ?? [];
  } catch {
    signals = [];
  }
  if (signals.some((s) => s.code === 'recrutement_tech')) return "J'ai vu que vous recherchez un profil technique : en attendant, ou en complément, je peux intervenir projet par projet.";
  if (signals.some((s) => s.code === 'marque_blanche' || s.code === 'partenaires')) return "J'ai vu que vous travaillez avec des partenaires indépendants.";
  return null;
}

const SUBJECTS: Record<string, string[]> = {
  couvreur: ['{name} : vos demandes de devis toiture', 'Question pour {name}', '{name}{city}'],
  pisciniste: ['{name} : vos demandes de devis piscine', 'Question pour {name}', '{name}{city}'],
  renovation: ['{name} : vos demandes de devis rénovation', 'Question pour {name}', '{name}{city}'],
  recente: ['Lancement de {name}', 'Question pour {name}', '{name}{city}'],
  partenaire: ['Développeur en marque blanche pour {name}', 'Renfort web pour {name}', 'Collaboration avec {name}'],
};

function subjectFor(m: MessageContext, key: string): { subject: string; n: number } {
  const c = m.candidate;
  const list = SUBJECTS[key] ?? SUBJECTS[familyOf(m) === 'partenaire' ? 'partenaire' : 'recente'];
  const n = Math.abs(c.id) % list.length;
  return { subject: list[n].replace('{name}', displayName(c)).replace('{city}', c.city ? ` à ${c.city}` : ''), n: n + 1 };
}

/** Premier email d'un prospect de campagne. */
export function buildSegmentEmail(m: MessageContext, todayIso: string, opts: { offerKey?: string | null } = {}): DraftText {
  const c = m.candidate;
  const seg = segmentDef(c.segment);
  const lines: string[] = [salutationFor(c.executives), ''];
  if (familyOf(m) === 'partenaire') {
    const sig = partnerSignalLine(m);
    lines.push(senderLine(m, true), '', PARTNER_PITCH[seg?.key ?? ''] ?? PARTNER_PITCH.agence_web);
    if (sig) lines.push(sig);
    // Les compétences sont déjà dans la présentation : ici seulement les conditions (et le prix s'il est validé).
    const o = offerFor(m, opts.offerKey);
    lines.push('', `Je travaille en marque blanche : sous votre nom, avec un devis clair par projet${o?.price_from_eur ? ` (à partir de ${o.price_from_eur} €)` : ''}.`);
    const ref = referenceLine(m);
    if (ref) lines.push(ref);
    lines.push('', "Seriez-vous ouvert à un court échange téléphonique pour voir si une collaboration aurait du sens ?", ...signOff(m, 0));
    const { subject, n } = subjectFor(m, 'partenaire');
    return { channel: 'email', step: 0, subject, body: lines.join('\n'), variant: `${seg?.key ?? 'partenaire'}-${sig ? 'indice' : 'neutre'}-objet${n}` };
  }
  const obs = directObservation(m, todayIso);
  const bg = m.commercial?.sender_background?.trim();
  lines.push(`${senderLine(m)}${bg && seg?.family === 'direct' ? ` ${cap(bg.replace(/[.\s]+$/, ''))}.` : ''}`, '');
  if (obs) lines.push(obs.text);
  lines.push(DIRECT_BENEFIT[seg?.key ?? ''] ?? DIRECT_BENEFIT_DEFAULT, '', solutionLine(m, opts.offerKey));
  const ref = referenceLine(m);
  if (ref) lines.push(ref);
  lines.push('', "Seriez-vous d'accord pour en parler un quart d'heure au téléphone, au moment qui vous arrange ?", ...signOff(m, 0));
  const { subject, n } = subjectFor(m, seg?.key ?? 'recente');
  return { channel: 'email', step: 0, subject, body: lines.join('\n'), variant: `${seg?.key ?? 'direct'}-${obs?.angle ?? 'neutre'}-objet${n}` };
}

/** Relances (même conversation) : la première rappelle l'offre, la seconde clôt poliment. */
export function buildSegmentFollowUp(m: MessageContext, step: 1 | 2, firstSubject: string): DraftText {
  const c = m.candidate;
  const name = displayName(c);
  const seg = segmentDef(c.segment);
  const partner = familyOf(m) === 'partenaire';
  const lines: string[] = [salutationFor(c.executives), ''];
  if (step === 1) {
    lines.push(
      partner
        ? `Je me permets de revenir vers vous au sujet de mon message sur une collaboration en marque blanche avec ${name}.`
        : `Je me permets de revenir vers vous au sujet de mon message sur la présence en ligne de ${name}.`,
      partner
        ? 'Si vous avez un projet en attente ou un pic de charge, je peux vous envoyer une estimation rapide, sans engagement.'
        : `Si cela peut vous être utile, je peux vous montrer à quoi ressemblerait un site simple pour ${name}, avec un formulaire de demande de devis.`,
      '',
      m.prospecting.booking_url
        ? `Un échange d'un quart d'heure vous conviendrait-il ? Vous pouvez choisir un moment ici : ${m.prospecting.booking_url}`
        : "Un échange d'un quart d'heure vous conviendrait-il ? Il suffit de me répondre avec le moment qui vous arrange.",
    );
  } else {
    lines.push(
      "Je ne veux pas vous encombrer : c'est mon dernier message à ce sujet.",
      partner
        ? `Si un jour ${name} a besoin d'un renfort technique sur un projet web, il vous suffit de répondre à cet email.`
        : `Si un jour le sujet devient d'actualité pour ${name}${seg?.key === 'recente' ? ' (site, référencement local)' : ''}, il vous suffit de répondre à cet email.`,
    );
  }
  lines.push(...signOff(m, step));
  return { channel: 'email', step, subject: `Re: ${firstSubject.replace(/^(re|tr|fwd?)\s*:\s*/i, '')}`, body: lines.join('\n'), variant: `${seg?.key ?? (partner ? 'partenaire' : 'direct')}-relance${step}` };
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
  let note = `Bonjour${first ? ` ${first}` : ''}, je suis ${who}, développeur web indépendant. Je travaille en marque blanche (intégration, WordPress, sur mesure, SEO technique) : ravi d'échanger si vous avez parfois besoin de renfort.`;
  if (note.length > 300) note = note.slice(0, 297).replace(/\s+\S*$/, '') + '…';
  const after = [
    `Merci pour la connexion${first ? ` ${first}` : ''} !`,
    '',
    solutionLine(m),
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
    `« Je travaille en marque blanche pour des structures comme ${displayName(c)} : intégration, développement WordPress ou sur mesure, SEO technique, maintenance. Vous arrive-t-il d'avoir besoin de renfort sur la partie technique ? »`,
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
