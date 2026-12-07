/**
 * Trame de contrat de prestation de services (Signal Digital).
 *
 * Le texte des articles reprend MOT POUR MOT le contrat relu par l'avocat
 * de l'utilisateur (« Contrat d'accompagnement », version du 21/11/2026) ;
 * seules les informations propres à chaque contrat sont des paramètres.
 * Les passages ajoutés pour les variantes qui n'existaient pas dans ce
 * contrat (paiement unique, contrat sans reconduction tacite) sont
 * signalés par NOUVEAU_TEXTE : ils sont à faire relire.
 */
import type { CompanySettings, VatSettings } from './settings';
import type { Periodicity } from './contracts';

export type ContractKind = 'recurrent' | 'unique';

export interface ContractClient {
  name: string;
  address: string;
  siret: string;
  representative: string;
  email: string;
}

export interface ContractParams {
  offerName: string;
  /** Objet : « améliorer sa visibilité en ligne », « créer son site internet »… */
  purpose: string;
  kind: ContractKind;
  periodicity: Periodicity;
  engagementMonths: number;
  tacitRenewal: boolean;
  noticeMonths: number;
  /** Prix par période (récurrent) ou prix total (paiement unique), en centimes. */
  priceCents: number;
  depositPercent: number;
  /** Paiement unique : délai de réalisation (« 4 semaines après réception des contenus »). */
  deliveryText: string;
  paymentDays: number;
  startDate: string;
  issueDate: string;
  services: string[];
  adsBudgetClause: boolean;
  monthlyReportClause: boolean;
  excluded: string;
  clientDuties: string[];
  validationDays: number;
  particular: string;
  client: ContractClient;
}

/** Offre enregistrée (préréglage) : tout sauf le client et les dates. */
export type ContractOffer = Omit<ContractParams, 'client' | 'startDate' | 'issueDate'> & { id: string };

export const MISSING = '[à compléter]';

/** Passages qui n'existent pas dans le contrat relu par l'avocat (à faire relire). */
export const NOUVEAU_TEXTE = {
  dureeFixe: "Contrat récurrent sans reconduction tacite (article « Durée et engagement »).",
  uniqueDuree: 'Paiement unique : article « Durée et délais ».',
  uniquePrix: 'Paiement unique : acompte et solde (article « Prix et paiement »).',
  uniqueResiliation: 'Paiement unique : résiliation anticipée.',
  uniqueResponsabilite: 'Paiement unique : plafond de responsabilité.',
  tvaReel: 'Prix hors taxes avec TVA (si vous quittez la franchise en base).',
  periodicite: "Facturation trimestrielle, semestrielle ou annuelle (le contrat relu prévoit une facture mensuelle).",
};

export const DEFAULT_SERVICES = [
  'Optimisation puis suivi de la fiche Google Business Profile : services, description, informations, photos, réponses aux avis et publications régulières',
  "Optimisation du référencement du site internet du Client (structure, contenus, vitesse, données structurées), s'il en dispose",
  'Rédaction de 3 articles de blog par mois, publiés sur le site du Client',
  'Référencement sur les moteurs IA (ChatGPT, Gemini…) : cohérence des informations du Client sur le web',
  'Création, paramétrage puis pilotage mensuel des campagnes Google Ads et Meta Ads',
  'Gestion des réseaux sociaux du Client : [nombre] publications par mois sur [réseaux]',
  'Un point chaque mois sur les résultats',
];

export const DEFAULT_EXCLUDED =
  "la création ou la refonte d'un site internet, les séances photo sur place, le budget publicitaire versé à des tiers (Google, Meta…), l'achat de nom de domaine et l'hébergement, ainsi que toute prestation non listée à l'article 2";

export const DEFAULT_DUTIES = [
  'Donner au Prestataire un accès **gestionnaire** à sa fiche Google Business Profile et, le cas échéant, à son site, sans jamais communiquer ses mots de passe.',
  'Fournir des informations exactes et à jour (horaires, services, tarifs) ainsi que les photos et contenus nécessaires.',
  'Valider ou commenter les contenus proposés dans un délai de {validation} jours ; à défaut, le Prestataire peut les publier.',
];

export const DEFAULT_OFFER: ContractOffer = {
  id: 'accompagnement-complet',
  offerName: 'Accompagnement complet',
  purpose: 'améliorer sa visibilité en ligne',
  kind: 'recurrent',
  periodicity: 'mensuel',
  engagementMonths: 12,
  tacitRenewal: true,
  noticeMonths: 1,
  priceCents: 24900,
  depositPercent: 30,
  deliveryText: '',
  paymentDays: 8,
  services: DEFAULT_SERVICES,
  adsBudgetClause: true,
  monthlyReportClause: true,
  excluded: DEFAULT_EXCLUDED,
  clientDuties: DEFAULT_DUTIES,
  validationDays: 7,
  particular: '',
};

// ---------- Modèle du document ----------

/** Texte enrichi : **gras**, et MISSING surligné. */
export type Block =
  | { type: 'p'; text: string; muted?: boolean }
  | { type: 'list'; items: string[] }
  | { type: 'box'; paragraphs: string[] }
  | { type: 'checkbox'; options: string[] };

export interface Article {
  title: string;
  blocks: Block[];
}

export interface ContractDoc {
  headerRight: string[];
  title: string;
  subtitle: string;
  seller: { title: string; lines: string[] };
  client: { title: string; lines: string[] };
  articles: Article[];
  closing: string;
  signature: { left: string[]; right: string[] };
  footer: string;
  /** Passages de la trame qui ne proviennent pas du contrat relu (à faire relire). */
  newTextNotes: string[];
  /** Informations manquantes (cases « à compléter »). */
  missing: string[];
}

const PERIOD_WORD: Record<Periodicity, { unit: string; each: string; adj: string }> = {
  mensuel: { unit: 'mois', each: 'chaque mois', adj: 'mensuel' },
  trimestriel: { unit: 'trimestre', each: 'chaque trimestre', adj: 'trimestriel' },
  semestriel: { unit: 'semestre', each: 'chaque semestre', adj: 'semestriel' },
  annuel: { unit: 'an', each: 'chaque année', adj: 'annuel' },
};

export function euros(cents: number): string {
  const v = cents / 100;
  return `${v.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })} €`.replace(/ | /g, ' ');
}

export function dateFr(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return MISSING;
  const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d === 1 ? '1er' : d} ${months[m - 1]} ${y}`;
}

function formatSiret(s: string): string {
  const d = s.replace(/\s/g, '');
  return /^\d{14}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}` : /^\d{9}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : s;
}

const orMissing = (v: string | null | undefined) => (v && v.trim() ? v.trim() : MISSING);

export function sellerLines(company: CompanySettings, vat: VatSettings): string[] {
  const individual = company.ei_mention || /entrepreneur individuel|micro/i.test(company.legal_status);
  const first = individual
    ? `**${company.manager || company.legal_name}**, entrepreneur individuel (EI), exerçant sous le nom commercial **${company.trade_name}**`
    : `**${company.legal_name || company.trade_name}**${company.legal_status ? `, ${company.legal_status}` : ''}${company.manager ? `, représentée par ${company.manager}` : ''}`;
  const addr = [company.address_line1, company.address_line2, [company.postal_code, company.city].filter(Boolean).join(' ')].filter((x) => x && x.trim()).join(', ');
  return [
    first,
    orMissing(addr),
    `SIRET : ${company.siret ? formatSiret(company.siret) : MISSING}`,
    [company.email, company.phone].filter(Boolean).join(' · ') || MISSING,
    ...(vat.regime === 'franchise' ? [vat.franchise_mention || 'TVA non applicable, art. 293 B du CGI'] : company.vat_number ? [`TVA intracommunautaire : ${company.vat_number}`] : []),
  ];
}

export function buildContract(p: ContractParams, company: CompanySettings, vat: VatSettings): ContractDoc {
  const notes = new Set<string>();
  const missing: string[] = [];
  const recurrent = p.kind === 'recurrent';
  const per = PERIOD_WORD[p.periodicity] ?? PERIOD_WORD.mensuel;
  const franchise = vat.regime === 'franchise';
  if (!franchise) notes.add(NOUVEAU_TEXTE.tvaReel);
  const vatSentence = franchise ? `${vat.franchise_mention || 'TVA non applicable, art. 293 B du CGI'}.`.replace('..', '.') : 'Prix hors taxes, TVA en sus au taux en vigueur.';
  const start = dateFr(p.startDate);
  if (start === MISSING) missing.push("Date de prise d'effet");
  const c = p.client;
  for (const [k, label] of [['name', 'Nom du client'], ['address', 'Adresse du client'], ['siret', 'SIRET du client'], ['representative', 'Représentant du client'], ['email', 'E-mail du client']] as const) {
    if (!c[k]?.trim()) missing.push(label);
  }
  const offer = p.offerName.trim() || MISSING;
  const shortTitle = recurrent ? "Contrat d'accompagnement" : 'Contrat de prestation';
  const subtitle = recurrent
    ? p.tacitRenewal
      ? `Abonnement ${per.adj} avec une période d'engagement de ${p.engagementMonths} mois.`
      : `Abonnement ${per.adj} pour une durée de ${p.engagementMonths} mois.`
    : `Prestation à prix forfaitaire${p.depositPercent > 0 ? ', avec acompte à la signature' : ''}.`;

  const articles: Article[] = [];
  // 1. Objet
  articles.push({ title: 'Objet', blocks: [{ type: 'p', text: `Le présent contrat a pour objet de définir les conditions dans lesquelles le Prestataire accompagne le Client pour ${p.purpose.trim() || 'améliorer sa visibilité en ligne'}, dans le cadre de l'offre « ${offer} ».` }] });
  // 2. Prestations incluses
  const services = p.services.map((s) => s.trim()).filter(Boolean);
  const art2: Block[] = [{ type: 'list', items: services.length ? services : [MISSING] }];
  if (p.adsBudgetClause) {
    art2.push({ type: 'p', text: "Le budget publicitaire est réglé directement par le Client auprès de Google et de Meta, sur ses propres comptes publicitaires : il n'est pas inclus dans le prix. Les comptes (fiche Google, réseaux sociaux, comptes publicitaires) sont ouverts au nom du Client, qui y donne accès au Prestataire." });
  }
  if (recurrent && p.monthlyReportClause) art2.push({ type: 'p', text: 'Le détail des actions réalisées chaque mois est présenté au Client lors du point mensuel.' });
  articles.push({ title: 'Prestations incluses', blocks: art2 });
  // 3. Non incluses
  articles.push({ title: 'Prestations non incluses', blocks: [{ type: 'p', text: `Sauf accord écrit distinct ou devis séparé, ne sont pas inclus : ${p.excluded.trim().replace(/\.$/, '') || "toute prestation non listée à l'article 2"}.` }] });
  // 4. Engagements du Client
  const duties = p.clientDuties.map((d) => d.replace(/\{validation\}/g, String(p.validationDays)).trim()).filter(Boolean);
  articles.push({ title: 'Engagements du Client', blocks: [{ type: 'list', items: duties }] });
  // 5. Durée
  if (recurrent) {
    if (p.tacitRenewal) {
      const unit = p.noticeMonths > 1 ? 'mois' : 'mois';
      articles.push({
        title: 'Durée et engagement',
        blocks: [
          { type: 'box', paragraphs: [`Le contrat prend effet le ${start} pour une **période d'engagement ferme de ${p.engagementMonths} mois**. À son échéance, le contrat est **reconduit tacitement pour une nouvelle période de ${p.engagementMonths} mois**, et ainsi de suite, sauf résiliation par l'une ou l'autre des parties notifiée par écrit (lettre recommandée avec accusé de réception, ou e-mail avec accusé de réception) **au moins ${p.noticeMonths} ${unit} avant la date d'échéance**. Le Prestataire s'engage à rappeler par e-mail au Client la date d'échéance et la date limite de résiliation, au plus tard 2 mois avant l'échéance. Chaque période reconduite constitue une nouvelle période d'engagement ferme.`] },
          { type: 'p', text: 'Le prix peut être révisé à chaque échéance, à condition que le Prestataire en informe le Client par écrit au moins 2 mois avant celle-ci ; le Client reste alors libre de ne pas reconduire le contrat.' },
        ],
      });
    } else {
      notes.add(NOUVEAU_TEXTE.dureeFixe);
      articles.push({
        title: 'Durée et engagement',
        blocks: [{ type: 'box', paragraphs: [`Le contrat prend effet le ${start} pour une **durée ferme de ${p.engagementMonths} mois**. Il prend fin à son échéance, **sans reconduction tacite** ; les parties peuvent convenir par écrit de le renouveler.`] }],
      });
    }
  } else {
    notes.add(NOUVEAU_TEXTE.uniqueDuree);
    const delay = p.deliveryText.trim() || MISSING;
    if (delay === MISSING) missing.push('Délai de réalisation');
    articles.push({
      title: 'Durée et délais',
      blocks: [{ type: 'box', paragraphs: [`Le contrat prend effet le ${start}. Les prestations sont réalisées dans un délai de **${delay}**, sous réserve de la remise par le Client des éléments nécessaires (accès, contenus, validations). Le contrat prend fin à la livraison des prestations et à leur paiement complet.`] }],
    });
  }
  // 6. Prix et paiement
  const penalties: Block = { type: 'p', text: "Conformément à l'article L. 441-10 du Code de commerce, tout retard de paiement entraîne de plein droit des pénalités de retard égales à trois fois le taux d'intérêt légal, ainsi qu'une indemnité forfaitaire pour frais de recouvrement de 40 €. Après une relance restée sans effet pendant 15 jours, le Prestataire peut suspendre ses prestations jusqu'au paiement." };
  if (p.priceCents <= 0) missing.push('Prix');
  const price = p.priceCents > 0 ? euros(p.priceCents) : MISSING;
  if (recurrent) {
    if (p.periodicity !== 'mensuel') notes.add(NOUVEAU_TEXTE.periodicite);
    articles.push({
      title: 'Prix et paiement',
      blocks: [
        { type: 'box', paragraphs: [`Prix : **${price} par ${per.unit}**. ${vatSentence}`, `Une facture est émise au début de ${per.each}. Elle est payable **sous ${p.paymentDays} jours** par virement bancaire.`] },
        penalties,
      ],
    });
  } else {
    notes.add(NOUVEAU_TEXTE.uniquePrix);
    const dep = Math.round(p.priceCents * p.depositPercent / 100);
    const pay = p.depositPercent > 0
      ? `Un acompte de **${p.depositPercent} %** (${p.priceCents > 0 ? euros(dep) : MISSING}) est facturé à la signature du contrat ; le solde est facturé à la livraison. Chaque facture est payable **sous ${p.paymentDays} jours** par virement bancaire.`
      : `Une facture est émise à la livraison. Elle est payable **sous ${p.paymentDays} jours** par virement bancaire.`;
    articles.push({ title: 'Prix et paiement', blocks: [{ type: 'box', paragraphs: [`Prix : **${price}** pour l'ensemble des prestations décrites à l'article 2. ${vatSentence}`, pay] }, penalties] });
  }
  // 7. Obligation de moyens
  articles.push({ title: 'Obligation de moyens', blocks: [{ type: 'p', text: "Le Prestataire s'engage à mettre en œuvre tous les moyens nécessaires à la bonne exécution des prestations, selon les règles de l'art. Les résultats des moteurs de recherche dépendant de Google et de nombreux facteurs extérieurs, **aucune position, aucun volume de visites ni aucun nombre d'appels n'est garanti**." }] });
  // 8. Propriété
  articles.push({
    title: 'Propriété',
    blocks: [
      { type: 'p', text: 'La fiche Google Business Profile, le site internet et le nom de domaine du Client restent sa propriété exclusive. Les contenus rédigés dans le cadre du contrat (textes, articles, publications) appartiennent au Client dès leur paiement.' },
      { type: 'p', text: 'Le Client autorise le Prestataire à le citer comme référence commerciale (nom, logo, lien) :' },
      { type: 'checkbox', options: ['Oui', 'Non'] },
    ],
  });
  // 9. Résiliation anticipée
  if (recurrent) {
    articles.push({ title: 'Résiliation anticipée', blocks: [{ type: 'p', text: "En cas de manquement grave de l'une des parties à ses obligations, non corrigé 15 jours après une mise en demeure écrite, l'autre partie peut résilier le contrat sans préavis. En dehors de ce cas, une résiliation par le Client pendant la période d'engagement ne le dispense pas du paiement des mensualités restant dues jusqu'au terme de cette période." }] });
  } else {
    notes.add(NOUVEAU_TEXTE.uniqueResiliation);
    articles.push({ title: 'Résiliation anticipée', blocks: [{ type: 'p', text: "En cas de manquement grave de l'une des parties à ses obligations, non corrigé 15 jours après une mise en demeure écrite, l'autre partie peut résilier le contrat sans préavis. En dehors de ce cas, si le Client met fin au contrat avant la livraison, les prestations déjà réalisées restent dues et l'acompte versé reste acquis au Prestataire." }] });
  }
  // 10. Confidentialité
  articles.push({ title: 'Confidentialité et données personnelles', blocks: [{ type: 'p', text: "Chaque partie garde confidentielles les informations de l'autre dont elle a connaissance. Le Prestataire n'accède qu'aux données strictement nécessaires à sa mission et les traite conformément au RGPD. À la fin du contrat, le Client retire au Prestataire ses accès gestionnaire." }] });
  // 11. Responsabilité
  if (!recurrent) notes.add(NOUVEAU_TEXTE.uniqueResponsabilite);
  articles.push({
    title: 'Responsabilité',
    blocks: [{ type: 'p', text: `La responsabilité du Prestataire est limitée aux dommages directs et ne peut excéder ${recurrent ? 'le montant payé par le Client au titre des trois derniers mois' : 'le montant total payé par le Client au titre du contrat'}. Le Prestataire n'est pas responsable des décisions de plateformes tierces (modification des algorithmes, suspension ou restriction d'une fiche par Google, etc.).` }],
  });
  // Conditions particulières (facultatif)
  if (p.particular.trim()) {
    articles.push({ title: 'Conditions particulières', blocks: p.particular.trim().split(/\n{2,}/).map((t) => ({ type: 'p' as const, text: t.trim() })) });
  }
  // 12. Droit applicable
  articles.push({ title: 'Droit applicable et litiges', blocks: [{ type: 'p', text: 'Le présent contrat est soumis au droit français. Les parties recherchent d\'abord une solution amiable. À défaut, le litige est porté devant la juridiction compétente selon les règles de droit commun.' }] });

  return {
    headerRight: ['Contrat de prestation de services', `Établi le ${dateFr(p.issueDate)}`],
    title: `${shortTitle} : ${offer}`,
    subtitle,
    seller: { title: 'LE PRESTATAIRE', lines: sellerLines(company, vat) },
    client: {
      title: 'LE CLIENT',
      lines: [`**${orMissing(c.name)}**`, `Adresse : ${orMissing(c.address)}`, `SIRET : ${c.siret ? formatSiret(c.siret) : MISSING}`, `Représenté par : ${orMissing(c.representative)}`, `E-mail : ${orMissing(c.email)}`],
    },
    articles,
    closing: 'Contrat signé par voie électronique ; chaque partie en conserve un exemplaire.',
    signature: {
      left: ['Pour le Prestataire', `${company.manager || company.legal_name}, ${company.trade_name}`, 'Date :', 'Signature :'],
      right: ['Pour le Client', 'Nom :', 'Date :', 'Mention « Lu et approuvé » et signature :'],
    },
    footer: `${company.trade_name} · ${shortTitle}`,
    newTextNotes: [...notes],
    missing,
  };
}

export function validateParams(p: ContractParams): string[] {
  const errors: string[] = [];
  if (!p.offerName.trim()) errors.push("Indiquez le nom de l'offre.");
  if (p.kind === 'recurrent' && (!Number.isInteger(p.engagementMonths) || p.engagementMonths < 1 || p.engagementMonths > 120)) errors.push("Durée d'engagement invalide (1 à 120 mois).");
  if (p.kind === 'recurrent' && (!Number.isInteger(p.noticeMonths) || p.noticeMonths < 0 || p.noticeMonths > 12)) errors.push('Préavis invalide.');
  if (!Number.isInteger(p.priceCents) || p.priceCents < 0) errors.push('Prix invalide.');
  if (p.depositPercent < 0 || p.depositPercent > 100) errors.push("Pourcentage d'acompte invalide.");
  if (!Number.isInteger(p.paymentDays) || p.paymentDays < 0 || p.paymentDays > 60) errors.push('Délai de paiement invalide (60 jours au plus).');
  if (!p.services.some((s) => s.trim())) errors.push('Ajoutez au moins une prestation incluse.');
  return errors;
}
