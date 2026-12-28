/**
 * Paramètres de l'application (table `settings`, valeurs JSON).
 *
 * Les informations fournies (nom commercial, statut, dirigeant, SIRET, email)
 * sont préremplies. Les autres (adresse, régime de TVA, IBAN…) restent vides :
 * elles ne sont jamais supposées, et leur absence bloque l'émission des
 * documents qui les exigent.
 */
import type { Db } from '@/lib/db';
import { DEFAULT_OFFER } from './contractTemplate';
import { DEFAULT_MESSAGE_TEMPLATES } from './v2/messageTemplateDefaults';

export interface CompanySettings {
  trade_name: string;
  legal_name: string;
  legal_status: string;
  manager: string;
  ei_mention: boolean;
  siret: string;
  siren: string;
  ape_code: string;
  rcs_rm: string;
  vat_number: string;
  address_line1: string;
  address_line2: string;
  postal_code: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  website: string;
  logo_path: string;
}

export type VatRegime = '' | 'franchise' | 'reel_simplifie' | 'reel_normal' | 'mini_reel';

export interface VatSettings {
  regime: VatRegime;
  rates_bp: number[];
  default_rate_bp: number;
  franchise_mention: string;
  vat_on_debits: boolean;
}

export interface PaymentSettings {
  iban: string;
  bic: string;
  bank_name: string;
  account_holder: string;
  default_terms_days: number;
  payment_terms_text: string;
  late_penalty_text: string;
  recovery_fee_text: string;
  early_payment_text: string;
  methods: { key: string; label: string; enabled: boolean }[];
}

export interface NumberingSettings {
  invoice_format: string;
  credit_format: string;
  quote_format: string;
  min_digits: number;
}

export interface QuoteSettings {
  validity_days: number;
  default_conditions: string;
  acceptance_mention: string;
  consent_text: string;
}

export interface LegalSettings {
  invoice_extra_mentions: string;
  quote_extra_mentions: string;
  b2c_mention: string;
}

export interface BackupSettings {
  directory: string;
  auto_enabled: boolean;
  frequency_hours: number;
  encrypt: boolean;
  last_auto_at: string;
  keep_last: number;
}

export interface SecuritySettings {
  password: null | { algo: 'PBKDF2-SHA256'; iterations: number; salt: string; hash: string };
  auto_lock_minutes: number;
}

export interface AppearanceSettings {
  theme: 'clair' | 'sombre' | 'systeme';
  sidebar_collapsed: boolean;
}

export interface EmailSettings {
  smtp_enabled: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_from: string;
  smtp_security: 'starttls' | 'tls';
  /** Copie cachée de chaque email envoyé à votre propre adresse. */
  smtp_bcc_self: boolean;
  /** Ranger une copie des emails envoyés dans le dossier « Envoyés » (par IMAP). */
  save_sent_copy: boolean;
  /** Lecture des réponses (IMAP, lecture seule, même mot de passe que l'envoi). */
  imap_enabled: boolean;
  imap_host: string;
  imap_port: number;
  signature: string;
}

export interface AutomationSettings {
  recurring_auto_issue: boolean;
  payment_reminders_auto: boolean;
  local_notifications: boolean;
}

/**
 * Agent de prospection. Le réseau reste coupé tant que `enabled` est faux :
 * aucune requête ne sort sans l'accord explicite de l'utilisateur.
 */
export interface ProspectingSettings {
  enabled: boolean;
  /** Entreprises analysées par jour (quota). */
  daily_candidates: number;
  /** Messages proposés à la validation par jour. */
  daily_drafts: number;
  /** Tranches d'effectif INSEE retenues (TPE et PME : 01 à 31). */
  headcount_ranges: string[];
  /** Départements ciblés ; vide = toute la France. */
  departments: string[];
  /** Codes ou préfixes NAF exclus (holdings, SCI, administrations…). */
  excluded_naf: string[];
  min_company_age_months: number;
  /** Score minimal pour proposer un prospect. */
  min_score: number;
  /** Coordonnées exigées pour proposer un prospect (sinon il reste dans « Analysés »). */
  required_contacts: 'aucune' | 'email' | 'telephone' | 'email_et_telephone';
  /** Lien public de prise de rendez-vous (Google Agenda, Cal.com…). */
  booking_url: string;
  /** Adresse iCal privée de l'agenda, lue pour détecter les rendez-vous pris. */
  calendar_ics_url: string;
  /** Relances après le premier message, en jours. */
  followup_days: number[];
  /** Relances téléphoniques après le premier email, en jours (séquence mixte) ; vide = aucune. */
  call_followup_days: number[];
  /** Préparer la confirmation écrite et le rappel de la veille pour chaque rendez-vous. */
  rdv_reminders: boolean;
  /** Conservation des prospects non convertis, en mois (référence CNIL : 3 ans). */
  retention_months: number;
  /** Secteurs ciblés (préréglages, voir targeting.ts) ; vide = tous les secteurs. */
  sectors: string[];
  /** « standard » : toute la France ou départements ; « rayon » : autour d'une ville. */
  zone_mode: 'standard' | 'rayon';
  zone_city: import('./prospecting/targeting').CityRef | null;
  zone_radius_km: number;
  /** Codes postaux du rayon (calculés une fois à l'enregistrement). */
  zone_postal_codes: string[];
  /** Entreprises dont le nom contient l'un de ces mots : ignorées. */
  excluded_keywords: string[];
  /** Délai entre deux pages d'un même site (politesse), en millisecondes. */
  crawl_delay_ms: number;
  max_pages_per_site: number;
  pagespeed_enabled: boolean;
  /** Clé gratuite Google (facultative) pour relever le quota de PageSpeed Insights. */
  pagespeed_api_key: string;
  /** Durée de conservation du journal réseau, en jours. */
  http_log_days: number;
  /** Lance automatiquement la tournée quotidienne à l'ouverture de Signal Desk. */
  auto_daily_run: boolean;
  /** Présentation dans les messages (après votre nom). */
  sender_title: string;
  /** Votre offre en une phrase, reprise dans les messages. */
  pitch: string;
  /** Envois de prospection et relances suspendus (aucun envoi possible tant que c'est le cas). */
  sending_paused: boolean;
  /**
   * V2 (AC-PRO-02) : recherche générale dans l'annuaire, en plus des campagnes.
   * Vrai par défaut (comportement de la 0.13 inchangé) ; faux : dès qu'une
   * campagne existe, seule la recherche des campagnes actives est exécutée.
   */
  legacy_discovery: boolean;
  /** Plafond de nouveaux contacts (premiers emails) par jour. */
  daily_new_contacts_cap: number;
  /** Plafond global d'emails de prospection par jour, relances comprises. */
  daily_send_cap: number;
  /** Délai minimal entre deux envois, en secondes (étalement). */
  send_spacing_seconds: number;
  /** Nom de la campagne en cours (repris dans le suivi des envois). */
  campaign: string;
}

/** Tranches d'effectif INSEE (codes de la base SIRENE). */
export const HEADCOUNT_RANGES: { code: string; label: string; size: 'TPE' | 'PME' | 'sans salarié' }[] = [
  { code: '00', label: '0 salarié', size: 'sans salarié' },
  { code: '01', label: '1 ou 2 salariés', size: 'TPE' },
  { code: '02', label: '3 à 5 salariés', size: 'TPE' },
  { code: '03', label: '6 à 9 salariés', size: 'TPE' },
  { code: '11', label: '10 à 19 salariés', size: 'PME' },
  { code: '12', label: '20 à 49 salariés', size: 'PME' },
  { code: '21', label: '50 à 99 salariés', size: 'PME' },
  { code: '22', label: '100 à 199 salariés', size: 'PME' },
  { code: '31', label: '200 à 249 salariés', size: 'PME' },
];

/** Activités exclues par défaut : structures sans besoin de site commercial. */
export const DEFAULT_EXCLUDED_NAF = [
  '64.20Z', // holdings
  '64.30Z', // fonds de placement
  '66.30Z', // gestion de fonds
  '68.20A', // location de logements
  '68.20B', // location de terrains et autres biens (SCI)
  '70.10Z', // sièges sociaux
  '84.', // administration publique
  '94.', // organisations associatives, syndicats, cultes
  '97.', // particuliers employeurs
  '98.', // ménages
  '99.', // organisations extraterritoriales
];

/** Rédaction des messages par l'IA (API Claude, facturée à l'usage par Anthropic). */
export interface AiSettings {
  enabled: boolean;
  model: 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';
  /** Plafond mensuel estimé, en dollars (prix publics de l'API). */
  monthly_budget_usd: number;
}

/** Google Places : téléphone, site, note et avis Google des entreprises. */
export interface PlacesSettings {
  enabled: boolean;
  /** Nombre maximal de recherches par mois (plafond de dépense). */
  monthly_requests: number;
}

/** Objectifs commerciaux (page « Aujourd'hui »). */
export interface GoalSettings {
  /** Prises de contact par jour (emails, appels, messages LinkedIn). */
  daily_contacts: number;
  /** Rendez-vous obtenus par semaine. */
  weekly_rdv: number;
  /** Devis envoyés par mois. */
  monthly_quotes: number;
  /** Chiffre d'affaires signé par mois (HT, centimes). */
  monthly_signed_cents: number;
  /** Afficher les célébrations (objectif atteint, rendez-vous, devis signé). */
  celebrations: boolean;
}

/**
 * Offres et références commerciales (phase 2). Les messages ne citent QUE les
 * entrées marquées « validée » : aucune référence, aucun prix ni résultat inventé.
 */
export interface CommercialOffer {
  key: string;
  label: string;
  family: 'direct' | 'partenaire';
  /** Description en une phrase, reprise telle quelle dans les messages (« un site vitrine… »). */
  summary: string;
  /** Prix « à partir de », en euros (facultatif). */
  price_from_eur: number | null;
  validated: boolean;
}

export interface CommercialReference {
  key: string;
  /** Nom du projet ou du client (avec son accord). */
  label: string;
  /** Ce qui a été réalisé, en une phrase. */
  summary: string;
  url: string;
  family: 'direct' | 'partenaire' | 'tous';
  validated: boolean;
}

export interface CommercialSettings {
  offers: CommercialOffer[];
  references: CommercialReference[];
  /** Votre expérience, reprise dans les messages aux entreprises du bâtiment (vide : non citée). */
  sender_background: string;
  /** Score V2 : seuil « prioritaire ». */
  v2_priority_min: number;
  /** Score V2 : seuil « à approfondir » (en dessous : non retenu pour la prospection). */
  v2_explore_min: number;
  /** Score qui qualifie les prospects de la tournée générale : v1 (actuel) ou v2. Les campagnes utilisent toujours le V2. */
  round_scoring: 'v1' | 'v2';
  /** Score commercial (barèmes distincts directs / partenaires) : seuil « prioritaire » (70 par défaut). */
  score_priority_min: number;
  /** Seuil « éligible après validation humaine » (50 par défaut) ; en dessous : non retenu ou à approfondir. */
  score_eligible_min: number;
  /** Technologies citables dans les messages : seules celles que vous avez validées. */
  technologies: { name: string; validated: boolean }[];
}

/** Technologies reconnues par le validateur (toute mention non validée est refusée). */
export const KNOWN_TECHNOLOGIES = ['WordPress', 'WooCommerce', 'Shopify', 'PrestaShop', 'Wix', 'Webflow', 'Joomla', 'Drupal', 'React', 'Next.js', 'Vue.js', 'Angular', 'Laravel', 'Symfony', 'Node.js'];

export interface AllSettings {
  commercial: CommercialSettings;
  /** Offres préenregistrées pour la trame de contrat (voir contractTemplate.ts). */
  contract_offers: import('./contractTemplate').ContractOffer[];
  company: CompanySettings;
  vat: VatSettings;
  micro: import('./micro').MicroSettings;
  payment: PaymentSettings;
  numbering: NumberingSettings;
  quotes: QuoteSettings;
  legal: LegalSettings;
  backup: BackupSettings;
  security: SecuritySettings;
  appearance: AppearanceSettings;
  email: EmailSettings;
  automation: AutomationSettings;
  prospecting: ProspectingSettings;
  goals: GoalSettings;
  ai: AiSettings;
  places: PlacesSettings;
  /** Modèles de réponse de la Messagerie (V2) ; ne passent jamais par l'IA. */
  message_templates: import('./v2/messageTemplates').MessageTemplate[];
}

export const DEFAULT_SETTINGS: AllSettings = {
  message_templates: DEFAULT_MESSAGE_TEMPLATES,
  // Valeurs de référence 2026 (à vérifier chaque année) — cf. micro.ts.
  micro: { activity: '', periodicity: 'trimestrielle', contribution_rate: 26.1, cfp_rate: 0.2, versement_liberatoire: false, vl_rate: 2.2, acre_until: '', micro_ceiling_cents: 8_360_000, vat_threshold_cents: 3_750_000, vat_threshold_major_cents: 4_125_000, rates_year: 2026 },
  company: {
    trade_name: 'Signal Digital',
    legal_name: 'Giovani Zunino',
    legal_status: 'Micro-entreprise (entrepreneur individuel)',
    manager: 'Giovani Zunino',
    ei_mention: true,
    siret: '94478489100011',
    siren: '944784891',
    ape_code: '',
    rcs_rm: '',
    vat_number: '',
    address_line1: '',
    address_line2: '',
    postal_code: '',
    city: '',
    country: 'France',
    email: 'contact@qarvo-digital.fr',
    phone: '',
    website: '',
    logo_path: '',
  },
  vat: {
    regime: '',
    rates_bp: [2000, 1000, 550, 210, 0],
    default_rate_bp: 2000,
    franchise_mention: 'TVA non applicable, art. 293 B du CGI',
    vat_on_debits: false,
  },
  payment: {
    iban: '',
    bic: '',
    bank_name: '',
    account_holder: '',
    default_terms_days: 30,
    payment_terms_text: 'Paiement à 30 jours à compter de la date d\'émission de la facture.',
    late_penalty_text:
      "En cas de retard de paiement, des pénalités de retard sont exigibles au taux de trois fois le taux d'intérêt légal en vigueur.",
    recovery_fee_text:
      "Pour les clients professionnels : indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 et D441-5 du Code de commerce).",
    early_payment_text: 'Aucun escompte consenti pour paiement anticipé.',
    methods: [
      { key: 'virement', label: 'Virement bancaire', enabled: true },
      { key: 'carte', label: 'Carte bancaire', enabled: true },
      { key: 'cheque', label: 'Chèque', enabled: true },
      { key: 'especes', label: 'Espèces (dans les limites légales)', enabled: true },
      { key: 'prelevement', label: 'Prélèvement', enabled: false },
      { key: 'autre', label: 'Autre', enabled: true },
    ],
  },
  numbering: {
    invoice_format: 'F-{AAAA}-{N}',
    credit_format: 'AV-{AAAA}-{N}',
    quote_format: 'D-{AAAA}-{N}',
    min_digits: 4,
  },
  quotes: {
    validity_days: 30,
    default_conditions: '',
    acceptance_mention: 'Bon pour accord',
    consent_text:
      "Je reconnais avoir pris connaissance de l'intégralité du devis ci-dessus, et je l'accepte sans réserve. Je consens à le signer électroniquement et reconnais que cette signature manifeste mon accord.",
  },
  legal: {
    invoice_extra_mentions: '',
    quote_extra_mentions: '',
    b2c_mention: '',
  },
  backup: {
    directory: '',
    auto_enabled: false,
    frequency_hours: 24,
    encrypt: false,
    last_auto_at: '',
    keep_last: 30,
  },
  security: { password: null, auto_lock_minutes: 0 },
  appearance: { theme: 'systeme', sidebar_collapsed: false },
  email: {
    smtp_enabled: false,
    smtp_host: 'smtp.ionos.fr',
    smtp_port: 465,
    smtp_user: '',
    smtp_from: '',
    smtp_security: 'tls',
    smtp_bcc_self: false,
    save_sent_copy: true,
    imap_enabled: false,
    imap_host: 'imap.ionos.fr',
    imap_port: 993,
    signature: 'Giovani Zunino\nSignal Digital',
  },
  automation: { recurring_auto_issue: false, payment_reminders_auto: false, local_notifications: true },
  prospecting: {
    enabled: false,
    daily_candidates: 50,
    daily_drafts: 20,
    headcount_ranges: ['01', '02', '03', '11', '12', '21', '22', '31'],
    departments: [],
    excluded_naf: DEFAULT_EXCLUDED_NAF,
    min_company_age_months: 12,
    min_score: 50,
    required_contacts: 'email_et_telephone',
    booking_url: '',
    calendar_ics_url: '',
    followup_days: [4, 10],
    call_followup_days: [2, 7],
    rdv_reminders: true,
    retention_months: 36,
    sectors: [],
    zone_mode: 'standard',
    zone_city: null,
    zone_radius_km: 30,
    zone_postal_codes: [],
    excluded_keywords: [],
    crawl_delay_ms: 1500,
    max_pages_per_site: 6,
    pagespeed_enabled: true,
    pagespeed_api_key: '',
    http_log_days: 90,
    auto_daily_run: true,
    sender_title: 'développeur web indépendant et consultant SEO',
    pitch: "j'aide les TPE et PME à avoir un site rapide, bien référencé sur Google et qui leur amène des demandes de clients",
    sending_paused: true,
    legacy_discovery: true,
    daily_new_contacts_cap: 20,
    daily_send_cap: 40,
    send_spacing_seconds: 60,
    campaign: '',
  },
  contract_offers: [DEFAULT_OFFER],
  commercial: {
    // Offres proposées à titre d'exemple : NON validées, donc jamais citées tant que vous ne les avez pas relues.
    offers: [
      { key: 'site_artisan', label: 'Site vitrine artisan', family: 'direct', summary: 'un site vitrine simple, avec vos réalisations, un formulaire de demande de devis et le référencement local', price_from_eur: null, validated: false },
      { key: 'refonte', label: 'Refonte de site', family: 'direct', summary: 'la refonte de votre site (lisibilité sur téléphone, demandes de devis, référencement local)', price_from_eur: null, validated: false },
      { key: 'seo_local', label: 'SEO local', family: 'direct', summary: "l'optimisation de votre fiche Google et de votre référencement local", price_from_eur: null, validated: false },
      { key: 'marque_blanche', label: 'Développement en marque blanche', family: 'partenaire', summary: "du renfort ponctuel sur vos projets web : intégration, développement sur mesure, SEO technique et maintenance, en marque blanche", price_from_eur: null, validated: false },
    ],
    references: [],
    sender_background: "j'ai une expérience professionnelle dans les métiers du bâtiment",
    v2_priority_min: 75,
    v2_explore_min: 60,
    round_scoring: 'v1',
    score_priority_min: 70,
    score_eligible_min: 50,
    technologies: KNOWN_TECHNOLOGIES.map((name) => ({ name, validated: false })),
  },
  ai: { enabled: false, model: 'claude-opus-5-5', monthly_budget_usd: 20 },
  places: { enabled: false, monthly_requests: 600 },
  goals: { daily_contacts: 15, weekly_rdv: 3, monthly_quotes: 4, monthly_signed_cents: 300000, celebrations: true },
};

export type SettingsKey = keyof AllSettings;

export async function getSetting<K extends SettingsKey>(db: Db, key: K): Promise<AllSettings[K]> {
  const row = await db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  const def = DEFAULT_SETTINGS[key];
  if (!row) return structuredClone(def);
  try {
    const parsed = JSON.parse(row.value);
    if (Array.isArray(def) || typeof def !== 'object' || def === null) return parsed;
    return { ...structuredClone(def), ...parsed };
  } catch {
    return structuredClone(def);
  }
}

export async function getAllSettings(db: Db): Promise<AllSettings> {
  const out: any = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as SettingsKey[]) out[key] = await getSetting(db, key);
  return out;
}

export async function setSetting<K extends SettingsKey>(db: Db, key: K, value: AllSettings[K]): Promise<void> {
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value)],
  );
}

export async function patchSetting<K extends SettingsKey>(db: Db, key: K, patch: Partial<AllSettings[K]>): Promise<AllSettings[K]> {
  const current = await getSetting(db, key);
  const next = { ...current, ...patch } as AllSettings[K];
  await setSetting(db, key, next);
  return next;
}

// ---------- Contrôles administratifs ----------

/** Contrôle de la clé de Luhn (SIREN / SIRET). La Poste (SIREN 356000000) a une règle spéciale. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  if (digits.startsWith('356000000') && digits.length === 14) {
    return digits.split('').reduce((a, c) => a + Number(c), 0) % 5 === 0;
  }
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export function validateSiret(siret: string): string | null {
  const s = siret.replace(/\s/g, '');
  if (!/^\d{14}$/.test(s)) return 'Le SIRET doit comporter 14 chiffres.';
  if (!luhnValid(s)) return 'Le SIRET ne respecte pas la clé de contrôle (Luhn).';
  return null;
}

export function validateSiren(siren: string): string | null {
  const s = siren.replace(/\s/g, '');
  if (!/^\d{9}$/.test(s)) return 'Le SIREN doit comporter 9 chiffres.';
  if (!luhnValid(s)) return 'Le SIREN ne respecte pas la clé de contrôle (Luhn).';
  return null;
}

/** Validation IBAN (ISO 13616, modulo 97). */
export function validateIban(iban: string): string | null {
  const s = iban.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return 'Format d\'IBAN invalide.';
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1 ? null : 'IBAN invalide (clé de contrôle incorrecte).';
}

export interface ComplianceIssue {
  field: string;
  label: string;
  severity: 'bloquant' | 'avertissement';
  section: SettingsKey;
}

/** Liste des informations administratives manquantes ou douteuses. */
export function checkAdministrativeSetup(s: AllSettings): ComplianceIssue[] {
  const issues: ComplianceIssue[] = [];
  const c = s.company;
  const req = (cond: boolean, field: string, label: string, section: SettingsKey = 'company', severity: ComplianceIssue['severity'] = 'bloquant') => {
    if (!cond) issues.push({ field, label, severity, section });
  };
  req(!!c.trade_name.trim() || !!c.legal_name.trim(), 'legal_name', 'Nom ou dénomination de l\'entreprise');
  req(!!c.legal_name.trim(), 'legal_name', 'Nom et prénom de l\'entrepreneur (dénomination légale)');
  req(!!c.address_line1.trim() && !!c.postal_code.trim() && !!c.city.trim(), 'address', 'Adresse professionnelle complète (adresse, code postal, ville)');
  if (!c.siret.trim()) req(false, 'siret', 'Numéro SIRET');
  else {
    const e = validateSiret(c.siret);
    if (e) issues.push({ field: 'siret', label: e, severity: 'bloquant', section: 'company' });
    else if (c.siren && c.siret.replace(/\s/g, '').slice(0, 9) !== c.siren.replace(/\s/g, '')) {
      issues.push({ field: 'siren', label: 'Le SIREN ne correspond pas aux 9 premiers chiffres du SIRET.', severity: 'bloquant', section: 'company' });
    }
  }
  req(!!s.vat.regime, 'regime', 'Régime de TVA (franchise en base ou assujetti) : à confirmer, il n\'est jamais supposé', 'vat');
  if (s.vat.regime && s.vat.regime !== 'franchise') {
    req(!!c.vat_number.trim(), 'vat_number', 'Numéro de TVA intracommunautaire (obligatoire si vous êtes assujetti)', 'company');
  }
  req(c.ei_mention, 'ei_mention', 'Mention « EI » ou « Entrepreneur individuel » (obligatoire pour un entrepreneur individuel)', 'company', 'avertissement');
  req(!!s.payment.late_penalty_text.trim(), 'late_penalty_text', 'Taux des pénalités de retard', 'payment');
  req(!!s.payment.recovery_fee_text.trim(), 'recovery_fee_text', 'Indemnité forfaitaire de recouvrement (clients professionnels)', 'payment', 'avertissement');
  if (s.payment.iban.trim()) {
    const e = validateIban(s.payment.iban);
    if (e) issues.push({ field: 'iban', label: e, severity: 'avertissement', section: 'payment' });
  } else {
    req(false, 'iban', 'IBAN (recommandé pour le paiement par virement)', 'payment', 'avertissement');
  }
  return issues;
}

/** Dénomination à afficher sur les documents (avec mention EI si activée). */
export function sellerDisplayName(c: CompanySettings): string {
  const base = c.legal_name.trim() || c.trade_name.trim();
  return c.ei_mention && !/\bEI\b|entrepreneur individuel/i.test(base) ? `${base} EI` : base;
}
