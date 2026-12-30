/**
 * Validateur des messages de prospection, appliqué après la rédaction (IA ou
 * modèles intégrés), à chaque modification et juste avant l'envoi.
 *
 * Il refuse : longueur hors limites, affirmations non étayées (absence de site
 * non confirmée, lenteur sans mesure mobile, site « abandonné »…), chiffres
 * absents des faits fournis, promesses de résultat, formulations alarmistes,
 * faux objet de réponse (« Re: ») dans un premier email, lien dans un premier
 * email, salutation incohérente, mention d'opposition absente.
 *
 * Un message refusé ne peut pas être envoyé : la raison est affichée, et le
 * message peut être corrigé à la main (il est alors vérifié de nouveau).
 */

import { KNOWN_TECHNOLOGIES } from '../settings';

export type GuardChannel = 'email' | 'linkedin' | 'appel';

export interface GuardFacts {
  channel: GuardChannel;
  step: number;
  /** Salutation attendue (« Bonjour Prénom Nom, » ou « Bonjour, »). */
  expectedSalutation: string;
  /** confirme : site confirmé ; absence_confirmee : absence vérifiée par vous ; incertain : autre. */
  site: 'confirme' | 'absence_confirmee' | 'incertain';
  /** Codes des constats confirmés, utilisables commercialement. */
  confirmedCodes: string[];
  /** Nombres présents dans les faits fournis (note Google, nombre d'avis, nom, adresse…). */
  allowedNumbers: string[];
  /** Adresse d'opposition attendue dans la mention (votre email). */
  optoutEmail: string;
  /** Famille commerciale : un partenaire ne reçoit aucun commentaire sur son site. */
  family?: 'direct' | 'partenaire';
  /** Références réelles validées (seules références citables). */
  referenceLabels?: string[];
  /** Email de campagne (phase 3) : 45 à 90 mots, une seule question, offre validée obligatoire. */
  campaign?: boolean;
  /** Une offre de la famille du prospect est validée dans les réglages. */
  hasValidatedOffer?: boolean;
  /** Technologies validées (toute autre technologie connue est refusée). */
  validatedTech?: string[];
  /** Une page du partenaire indique explicitement qu'il travaille avec des indépendants. */
  freelanceEvidence?: boolean;
}

export interface GuardResult {
  ok: boolean;
  errors: string[];
}

/** Étapes d'un email de prospection (premier email et relances) : mention d'opposition obligatoire. */
const PROSPECTING_STEPS = new Set([0, 1, 2]);

const MIN_WORDS_FIRST = 35;
const MIN_WORDS_FOLLOWUP = 20;
const MAX_WORDS_FIRST = 140;
const MAX_WORDS_FOLLOWUP = 140;
/** Emails de campagne (phase 3) : corps du premier email hors salutation, signature et mentions. */
const CAMPAIGN_MIN_WORDS = 45;
const CAMPAIGN_MAX_WORDS = 90;

const ALARMIST: [RegExp, string][] = [
  [/concurrent/i, 'concurrents'],
  [/perd(ez|re|ent)?\s+(des|de|vos)\s+(clients|ventes|demandes)|perte\s+de\s+(clients|chiffre)/i, 'perte de clients'],
  [/\bcnil\b/i, 'CNIL'],
  [/amende|sanction|ill[ée]gal|hors[- ]la[- ]loi|non[- ]conforme|en infraction/i, 'risque juridique'],
  [/\bobligatoires?\b/i, 'obligation'],
  [/faille|pirat|hack|dangereu|vuln[ée]rab|non s[ée]curis/i, 'sécurité'],
  [/urgent|urgence|alerte|catastroph|inqui[ée]t|grave\b/i, 'urgence'],
  [/vous co[uû]te|fait fuir|fuir vos/i, 'coût caché'],
  [/mauvaise note|note (faible|basse|m[ée]diocre)|avis n[ée]gatifs/i, 'note Google'],
];

const GUARANTEES = /garanti|premi[èe]re page|premiers? r[ée]sultats|(1re|1ère|premi[èe]re) position|\btop ?\d|doubler|tripler|r[ée]sultats? assur[ée]s?|sans aucun risque|\d+\s?%\s+de\s+(clients|chiffre|ventes|visites|demandes|trafic)|\+\s?\d+\s?%/i;

const NO_SITE_CLAIM = /(pas|aucun)\s+(de\s+)?site|n'avez\s+pas\s+de\s+site|pas\s+trouv[ée]\s+(de|votre)\s+site|sans\s+site/i;
const ABOUT_SITE = /(j'ai\s+(regard[ée]|consult[ée]|visit[ée]|analys[ée]|parcouru)\s+(le|votre)\s+site)|((en\s+)?(visitant|consultant|parcourant|regardant|analysant)\s+(le|votre)\s+site)|(sur|de)\s+votre\s+site\s+(il|on)|votre\s+site\s+(s'affiche|met|n'|ne\b|est|manque|charge|pourrait|m[ée]rite|a\s+besoin)|(remarqu|constat|relev|not)[ée]\s+(que|sur)\s+(le|votre)\s+site/i;
const SLOW = /\blent(e|s|ement)?\b|lenteur|met\s+(un\s+peu\s+)?(du|de)\s+temps|temps\s+de\s+chargement/i;
const ABANDONED = /abandonn|plus\s+(été\s+)?mis\s+à\s+jour|pas\s+(été\s+)?mis\s+à\s+jour|obsol[èe]te|vieillot|dat[ée]\s+de\s+(19|20)\d{2}/i;
const MOBILE_BAD = /(ne\s+s'affiche\s+pas\s+(bien|correctement)|s'affiche\s+mal|mal\s+affich\w*|pas\s+adapt\w*|illisible)[^.!?\n]{0,40}(t[ée]l[ée]phone|mobile|smartphone)/i;
const LINK = /https?:\/\/|\bwww\./i;
/** Promesse d'amélioration du classement Google (jamais démontrable avant intervention). */
const RANKING_PROMISE = /(aider\w*|permett\w*|am[ée]lior\w*|faire)[^.!?\n]{0,50}(mieux\s+(ressortir|appara[iî]tre|class|positionn|r[ée]f[ée]renc)|remonter|gagner\s+des\s+(places|positions)|appara[iî]tre\s+(plus\s+haut|en\s+t[êe]te))|am[ée]lior\w*\s+(votre|son|le|leur)\s+(classement|positionnement)/i;
/** Affirmer que le partenaire travaille avec des indépendants. */
const FREELANCE_CLAIM = /(travaill\w*|collabor\w*)\s+(d[ée]j[àa]\s+)?avec\s+(des\s+)?(ind[ée]pendants|freelances?)/i;
const PARTNER_SITE = /votre\s+site|refonte\s+de\s+votre|site\s+de\s+votre\s+agence/i;
// Pas de \b après une lettre accentuée (non reconnue comme lettre par \b) : limite explicite.
const REFERENCE_CLAIM = /(j['’]ai|nous avons)\s+(d[ée]j[àa]\s+)?(r[ée]alis[ée]|accompagn[ée]|travaill[ée]\s+(pour|avec)|aid[ée])(?![a-zà-ÿ])|(^|[^a-zà-ÿ])(mes|nos)\s+(clients|r[ée]f[ée]rences|r[ée]alisations)(?![a-zà-ÿ])|(^|[^a-zà-ÿ])(plusieurs|de\s+nombreux|nombreux)\s+clients(?![a-zà-ÿ])|clients?\s+satisfaits/i;
const FAKE_REPLY = /^\s*(re|tr|fwd?|fw)\s*:/i;

/** Partie rédigée du message (sans la politesse finale, la signature ni la mention d'opposition). */
export function messageCore(body: string): string {
  const stops = ['\nBien cordialement', '\nBonne continuation', '\nCordialement', '\nÀ demain', '\nÀ bientôt', '\n—\n'];
  let end = body.length;
  for (const s of stops) {
    const i = body.indexOf(s);
    if (i >= 0 && i < end) end = i;
  }
  return body.slice(0, end).trim();
}

function words(s: string): number {
  return s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
}

function normNum(n: string): string {
  return n.replace(/\s/g, '').replace('.', ',');
}

/** Nombres cités : pourcentages, décimaux et entiers de 4 ou plus (les quantités « 1 à 3 » sont admises). */
function citedNumbers(core: string): string[] {
  const out: string[] = [];
  for (const m of core.matchAll(/\d+(?:[.,]\d+)?\s?%?/g)) {
    const raw = m[0].trim();
    const isPct = raw.endsWith('%');
    const n = raw.replace('%', '').trim();
    if (!isPct && !/[.,]/.test(n) && Number(n) <= 3) continue;
    out.push(normNum(n));
  }
  return out;
}

export function checkMessage(text: { subject: string | null; body: string }, f: GuardFacts): GuardResult {
  const errors: string[] = [];
  // Apostrophes typographiques ramenées à l'apostrophe simple pour les contrôles.
  const body = (text.body ?? '').replace(/\r\n/g, '\n').replace(/[’‘]/g, "'");
  const isEmail = f.channel === 'email';
  const prospecting = isEmail && PROSPECTING_STEPS.has(f.step);
  const core = isEmail ? messageCore(body) : body;
  const lower = core;

  if (!core.trim()) errors.push('Message vide.');

  // Longueur (emails de prospection) ; campagnes : 45 à 90 mots hors salutation pour le premier email.
  if (prospecting && f.campaign && f.step === 0) {
    const n = words(core.split('\n').slice(1).join('\n'));
    if (n < CAMPAIGN_MIN_WORDS || n > CAMPAIGN_MAX_WORDS) errors.push(`Longueur hors limites : ${n} mots (attendu ${CAMPAIGN_MIN_WORDS} à ${CAMPAIGN_MAX_WORDS}, hors salutation, signature et mentions).`);
    const q = (core.match(/\?/g) ?? []).length;
    if (q > 1) errors.push(`Plusieurs questions (${q}) : une seule question par premier email.`);
  } else if (prospecting) {
    const n = words(core);
    const max = f.step === 0 ? MAX_WORDS_FIRST : MAX_WORDS_FOLLOWUP;
    const min = f.step === 0 ? MIN_WORDS_FIRST : MIN_WORDS_FOLLOWUP;
    if (n < min || n > max) errors.push(`Longueur hors limites : ${n} mots (attendu ${min} à ${max}).`);
  }

  // Objet
  if (isEmail) {
    const subj = (text.subject ?? '').replace(/[’‘]/g, "'").trim();
    if (!subj) errors.push('Objet manquant.');
    else {
      if (f.step === 0 && FAKE_REPLY.test(subj)) errors.push('Faux objet de réponse (« Re: ») dans un premier email.');
      if (subj.length > 80) errors.push(`Objet trop long (${subj.length} caractères, 80 au plus).`);
      for (const [re, label] of ALARMIST) if (re.test(subj)) errors.push(`Objet alarmiste (${label}).`);
    }
  }

  // Lien dans un premier email
  if (isEmail && f.step === 0 && LINK.test(core)) errors.push('Lien dans un premier email (à réserver aux relances ou à la réponse).');
  // Relances : un seul lien au plus (prise de rendez-vous), aucun lien promotionnel en plus.
  const links = core.match(/https?:\/\/\S+|\bwww\.\S+/gi) ?? [];
  if (prospecting && links.length > 1) errors.push(`Plusieurs liens (${links.length}) : un seul lien au plus, celui de prise de rendez-vous.`);
  // Objet qui parle du site du prospect sans site confirmé.
  if (prospecting && /votre\s+site/i.test(text.subject ?? '') && f.site !== 'confirme') errors.push("Objet qui parle du site du prospect alors qu'il n'est pas confirmé.");

  // Affirmations non étayées
  if (NO_SITE_CLAIM.test(lower) && f.site !== 'absence_confirmee') errors.push("Affirme l'absence de site sans confirmation humaine (« Confirmer l'absence de site » dans la fiche du prospect).");
  if (ABOUT_SITE.test(lower) && f.site !== 'confirme') errors.push("Parle du site du prospect alors qu'il n'est pas confirmé.");
  if (SLOW.test(lower) && !f.confirmedCodes.includes('psi_perf_low')) errors.push('Affirme une lenteur sans mesure mobile (PageSpeed) confirmée.');
  // L'absence de balise viewport ne prouve pas un mauvais affichage : l'affichage réel n'est jamais vérifié.
  if (MOBILE_BAD.test(lower)) errors.push("Affirme un défaut d'affichage sur téléphone : l'absence de balise viewport ne suffit pas (affichage réel non vérifié).");
  const rk = lower.match(RANKING_PROMISE);
  if (rk) errors.push(`Promesse d'amélioration du classement Google (non démontrable) : « ${rk[0].trim()} ».`);
  // Technologies : uniquement celles que vous avez validées.
  const okTech = new Set((f.validatedTech ?? []).map((t) => t.toLowerCase()));
  for (const t of KNOWN_TECHNOLOGIES) {
    if (okTech.has(t.toLowerCase())) continue;
    const re = new RegExp(`(^|[^a-z])${t.replace(/\./g, '\\.?')}(?![a-z])`, 'i');
    if (re.test(lower)) errors.push(`Technologie non validée dans vos réglages : ${t} (Réglages → Offres et références).`);
  }
  if (f.family === 'partenaire' && FREELANCE_CLAIM.test(lower) && !f.freelanceEvidence) errors.push("Affirme que le partenaire travaille avec des indépendants sans page qui l'indique explicitement (une mention de marque blanche ne suffit pas).");
  // Passage laissé à compléter (réponses préparées) : jamais envoyé tel quel.
  if (/\[[àa] compl[ée]ter/i.test(body)) errors.push('Passage « [À compléter…] » à remplacer par votre texte avant envoi.');
  // Campagnes : aucune prestation proposée sans offre validée.
  if (prospecting && f.campaign && f.hasValidatedOffer === false) errors.push("Aucune offre validée pour cette famille de prospects : validez une offre (Réglages → Offres et références) avant tout envoi.");
  if (ABANDONED.test(lower)) errors.push('Affirme que le site est abandonné ou obsolète (non démontrable).');

  // Partenaires : aucun commentaire ni jugement sur leur propre site.
  if (f.family === 'partenaire' && (PARTNER_SITE.test(lower) || ABOUT_SITE.test(lower) || NO_SITE_CLAIM.test(lower))) errors.push("Message à un partenaire : aucun commentaire ni jugement sur son site.");

  // Références et réalisations : seulement celles que vous avez validées.
  for (const sentence of lower.split(/(?<=[.!?])\s+|\n+/)) {
    if (REFERENCE_CLAIM.test(sentence) && !(f.referenceLabels ?? []).some((r) => r && sentence.toLowerCase().includes(r.toLowerCase()))) {
      errors.push(`Référence ou réalisation citée sans référence validée (Réglages → Offres et références) : « ${sentence.trim().slice(0, 80)} ».`);
    }
  }

  // Promesses de résultat
  const g = lower.match(GUARANTEES);
  if (g) errors.push(`Promesse de résultat : « ${g[0].trim()} ».`);

  // Ton alarmiste
  for (const [re, label] of ALARMIST) {
    const m = lower.match(re);
    if (m) errors.push(`Formulation alarmiste (${label}) : « ${m[0].trim()} ».`);
  }

  // Chiffres inventés
  if (prospecting || f.channel === 'linkedin') {
    const allowed = new Set(f.allowedNumbers.map(normNum));
    const firstLine = core.split('\n')[0] ?? '';
    const cited = citedNumbers(core.slice(firstLine.length).replace(/https?:\/\/\S+|\bwww\.\S+|\S+@\S+/g, ' '));
    const invented = [...new Set(cited.filter((n) => !allowed.has(n)))];
    if (invented.length) errors.push(`Chiffre(s) absent(s) des faits fournis : ${invented.join(', ')}.`);
  }

  // Salutation
  if (isEmail) {
    const first = body.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
    if (!/^Bonjour\b/.test(first)) errors.push('Le message doit commencer par « Bonjour ».');
    else if (first !== f.expectedSalutation && first !== 'Bonjour,') errors.push(`Salutation incohérente : « ${first} » (attendu « ${f.expectedSalutation} »).`);
  }

  // Mention d'opposition (RGPD)
  if (prospecting) {
    if (!/Pour ne plus être contacté/.test(body) || (f.optoutEmail && !body.includes(f.optoutEmail))) errors.push("Mention d'information et d'opposition absente ou incomplète.");
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)] };
}
