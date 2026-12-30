/**
 * Prospects détectés par l'agent : analyse, validation (ajout au CRM),
 * messages, envois, réponses et relances.
 *
 * Règles : rien n'entre dans le CRM sans validation ; une fiche existante
 * n'est jamais modifiée (on y ajoute seulement des notes et activités) ;
 * aucun message n'est envoyé par Signal Desk lui-même : vous l'envoyez,
 * puis vous confirmez l'envoi.
 */
import type { Db } from '@/lib/db';
import { addDays, today } from '@/lib/format';
import { BusinessError, assert, type Ctx } from '../context';
import { logEvent } from '../audit';
import { createActivity } from '../activities';
import { createCompany, createContact, findDuplicates, getCompany, type DuplicateMatch } from '../companies';
import { autoStatus, setCommercialStatus } from '../prospectStatus';
import { getAllSettings, getSetting, type ProspectingSettings } from '../settings';
import { addOptout, findOptout, optoutMention, purgeDateFrom } from './compliance';
import { addFindings, auditSite, finding, loadAudit, saveAudit, type Finding } from './audit';
import { placesLookup } from './places';
import { AI_PROMPT_VERSION, aiDraftTexts, factNumbers, factsFor } from './ai';
import { checkMessage, type GuardChannel, type GuardFacts, type GuardResult } from './messageGuard';
import { findWebsite, legacyWebsiteStatus, type SiteSource } from './website';
import { countedBounceSql, receivedAtSql } from './dsn';
import { activeSuppression, addressEvidence, confirmAddress, type AddressCheck, type Suppression } from './addressSafety';
import { classifyEmail, pickEmail, recentContactConflict, type EmailStatus } from './contacts';
import { computeScoreV2, type V2Result } from './scoringV2';
import { partnerSignals, readPartnerPages, type PartnerSignals } from './partners';
import { cleanPersonName } from './messages';
import type { Family } from './segments';
import { type AbVariant, SEGMENT_TEMPLATE_VERSION, buildPartnerCallScript, buildPartnerLinkedIn, buildSegmentEmail, buildSegmentFollowUp } from './segmentMessages';
import { segmentFor } from './targeting';
import { computeScore, type ScoreResult } from './scoring';
import {
  CALL_STEP_BASE, RDV_CONFIRM_STEP, RDV_REMINDER_STEP, buildCallFollowUp, buildCallScript, buildEmail, buildFollowUp, buildLinkedIn, buildRdvConfirmation, buildRdvReminder,
  TEMPLATE_VERSION, defaultSignature, proposeSlots, salutationFor, siteSituation, usableFindings, workday, type DraftText, type MessageContext,
} from './messages';
import type { AiTexts } from './ai';
import { displayName } from './sirene';

export type CandidateStatus = 'nouveau' | 'analyse' | 'qualifie' | 'ecarte' | 'ajoute_crm' | 'oppose';

export const CANDIDATE_STATUS: Record<CandidateStatus, { label: string; tone: string }> = {
  nouveau: { label: 'À analyser', tone: 'neutral' },
  analyse: { label: 'Analysé', tone: 'info' },
  qualifie: { label: 'Qualifié', tone: 'success' },
  ecarte: { label: 'Écarté', tone: 'neutral' },
  ajoute_crm: { label: 'Dans le CRM', tone: 'accent' },
  oppose: { label: 'Opposition', tone: 'danger' },
};

export const WEBSITE_STATUS: Record<string, string> = {
  inconnu: 'Non recherché',
  trouve: 'Site probable',
  verifie: 'Site vérifié',
  absent: 'Site non trouvé',
  a_verifier: 'À vérifier',
  hors_ligne: 'Site inaccessible',
};

export interface Candidate {
  id: number;
  siren: string | null;
  siret: string | null;
  name: string;
  enseigne: string | null;
  legal_form: string | null;
  naf_code: string | null;
  naf_label: string | null;
  headcount_range: string | null;
  created_on: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  department: string | null;
  website: string | null;
  website_status: string;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  executives: string;
  source: string;
  source_ref: string | null;
  status: CandidateStatus;
  score: number | null;
  score_detail: string | null;
  reject_reason: string | null;
  company_id: number | null;
  duplicate_company_id: number | null;
  found_at: string;
  analysed_at: string | null;
  decided_at: string | null;
  last_contact_at: string | null;
  purge_after: string | null;
  latitude: number | null;
  longitude: number | null;
  extra: string;
  outcome: string | null;
  outcome_at: string | null;
  /** Situation détaillée du site (NULL : analyse antérieure, inconnue). */
  site_state?: string | null;
  site_source?: string | null;
  site_confidence?: string | null;
  site_checked_at?: string | null;
  /** Site confirmé par vous (date). */
  site_confirmed_at?: string | null;
  /** Absence de site confirmée par vous (date) : seule condition pour l'écrire au prospect. */
  no_site_confirmed_at?: string | null;
  email_status?: string | null;
  email_source?: string | null;
  segment?: string | null;
  /** Campagne d'origine (phase 2) et famille commerciale (direct / partenaire). */
  campaign_id?: number | null;
  family?: string | null;
  /** Validation humaine du prospect pour une campagne pilote (phase 3). */
  reviewed_at?: string | null;
  /** Score V2 (sur 100), son détail et son palier. */
  score_v2?: number | null;
  score_v2_detail?: string | null;
  score_v2_tier?: string | null;
  score_v2_at?: string | null;
}

export interface Executive {
  first_name: string;
  last_name: string;
  role: string;
}

export function executivesOf(c: Pick<Candidate, 'executives'>): Executive[] {
  try {
    const v = JSON.parse(c.executives);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function scoreOf(c: Pick<Candidate, 'score_detail'>): ScoreResult | null {
  try {
    return c.score_detail ? JSON.parse(c.score_detail) : null;
  } catch {
    return null;
  }
}

export async function getCandidate(db: Db, id: number): Promise<Candidate | undefined> {
  return db.get<Candidate>('SELECT * FROM prospect_candidates WHERE id = ?', [id]);
}

export interface CandidateFilter {
  status?: CandidateStatus | 'a_valider' | 'tous';
  search?: string;
  minScore?: number;
  limit?: number;
}

export async function listCandidates(db: Db, f: CandidateFilter = {}): Promise<Candidate[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (f.status === 'a_valider') where.push("status = 'qualifie'");
  else if (f.status && f.status !== 'tous') { where.push('status = ?'); params.push(f.status); }
  if (f.search) {
    where.push("(name LIKE ? OR IFNULL(enseigne,'') LIKE ? OR IFNULL(city,'') LIKE ? OR IFNULL(siren,'') LIKE ? OR IFNULL(website,'') LIKE ?)");
    const q = `%${f.search.trim()}%`;
    params.push(q, q, q, q, q);
  }
  if (f.minScore != null) { where.push('IFNULL(score, 0) >= ?'); params.push(f.minScore); }
  params.push(f.limit ?? 500);
  return db.all<Candidate>(
    `SELECT * FROM prospect_candidates ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY CASE status WHEN 'qualifie' THEN 0 WHEN 'analyse' THEN 1 WHEN 'nouveau' THEN 2 ELSE 3 END, IFNULL(score, -1) DESC, found_at DESC LIMIT ?`,
    params,
  );
}

/** « 0478000000 » / « +33478000000 » → « 04 78 00 00 00 ». */
export function formatPhoneFr(p: string | null): string | null {
  if (!p) return p;
  const d = p.replace(/[^\d+]/g, '').replace(/^\+33/, '0').replace(/^0033/, '0');
  return /^0\d{9}$/.test(d) ? d.replace(/(\d{2})(?=\d)/g, '$1 ').trim() : p;
}

/** Analyse complète d'un prospect : site, audit, score. Ne contacte personne. */
export async function analyseCandidate(ctx: Ctx, id: number, opts: { pagespeed?: boolean; onProgress?: (m: string) => void } = {}): Promise<{ score: number; status: CandidateStatus; google?: string }> {
  const c = await getCandidate(ctx.db, id);
  assert(c, 'Prospect introuvable.');
  if (c.status === 'oppose' || c.status === 'ecarte' || c.status === 'ajoute_crm') return { score: c.score ?? 0, status: c.status };
  const s = await getSetting(ctx.db, 'prospecting');
  const now = new Date().toISOString();
  // Google Places (facultatif) : téléphone, site, note et avis Google.
  const pl = await placesLookup(ctx, c);
  const g = pl.match;
  // Fiche retrouvée par l'adresse seule (immeuble, galerie…) : rien n'en est repris d'office.
  const gSure = !!g && g.matched_by === 'nom';
  const googleNote = pl.skipped === 'désactivé' ? undefined : g ? `Google : fiche trouvée${gSure ? '' : " par l'adresse seulement (à confirmer)"}${gSure && g.phone ? ', téléphone repris' : ''}${g.rating != null ? `, note ${g.rating.toFixed(1)} (${g.reviews ?? 0} avis)` : ''}` : pl.skipped ? (pl.skipped.startsWith('Google') ? pl.skipped : `Google : ${pl.skipped}`) : undefined;
  if (googleNote) await ctx.db.run("UPDATE prospect_candidates SET extra = json_set(extra, '$.google_check', json(?)) WHERE id = ?", [JSON.stringify({ at: now, ok: !!g, note: googleNote }), id]);
  opts.onProgress?.(`${displayName(c)} : recherche du site`);
  // Origine de l'adresse déjà connue : saisie par vous, fiche Google, ou analyse précédente.
  const knownSource: 'manuel' | 'google' | undefined = c.website ? (c.site_source === 'google' ? 'google' : 'manuel') : g?.website ? 'google' : undefined;
  const site = await findWebsite(ctx, { ...c, website: c.website ?? g?.website ?? null, websiteSource: knownSource }, { onProgress: opts.onProgress });
  // Confirmations humaines : site confirmé (même domaine retrouvé), absence confirmée (aucun site retrouvé depuis).
  let state = site.state;
  let source: SiteSource = site.source;
  let confidence = site.confidence;
  const sameHost = (a: string | null, b: string | null) => !!a && !!b && a.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] === b.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
  const humanSite = !!c.site_confirmed_at && sameHost(c.website, site.url) && (state === 'probable' || state === 'confirme');
  if (humanSite) { state = 'confirme'; source = 'manuel'; confidence = 'haute'; }
  const keepNoSite = !!c.no_site_confirmed_at && state === 'non_trouve';
  let findings: Finding[];
  let email = c.email;
  let emailStatus: EmailStatus | null = (c.email_status as EmailStatus | null) ?? null;
  let emailSource = c.email_source ?? null;
  let rejectedEmails: string[] = [];
  let phone = c.phone;
  let linkedin = c.linkedin_url;
  const family: Family = c.family === 'partenaire' ? 'partenaire' : 'direct';
  let partner: PartnerSignals | null = null;
  if (family === 'partenaire') {
    // Partenaire (agence, studio, consultant) : son site n'est jamais audité pour lui vendre une refonte.
    // On y lit seulement des indices de collaboration (recrutement, partenaires, prestations).
    findings = [];
    if ((state === 'confirme' || state === 'probable') && site.home) {
      opts.onProgress?.(`${displayName(c)} : lecture des pages (recrutement, services, partenaires)`);
      const pages = await readPartnerPages(ctx, site.home);
      partner = partnerSignals(pages, now);
      const allEmails = [...new Set([...pages.flatMap((p) => p.emails), ...(site.legal?.page.emails ?? [])])];
      const picked = pickEmail(allEmails, { url: site.url, state });
      rejectedEmails = picked.rejected;
      if (emailStatus !== 'manuelle') {
        if (!email) { email = picked.email; emailStatus = picked.status; if (email) emailSource = 'site'; }
        else {
          emailStatus = emailStatus ?? classifyEmail(email, { url: site.url, state }, 'site');
          if (emailStatus === 'tiers') { email = picked.email; emailStatus = picked.status; }
        }
      }
      phone = phone ?? formatPhoneFr(pages.flatMap((p) => p.phones)[0] ?? null);
    }
  } else if ((state === 'confirme' || state === 'probable') && site.home) {
    opts.onProgress?.(`${displayName(c)} : audit de ${site.url}`);
    const audit = await auditSite(ctx, site.home, site.legal, s, c.city, { pagespeed: opts.pagespeed, onProgress: opts.onProgress });
    await saveAudit(ctx.db, id, audit);
    findings = audit.findings;
    // Adresse email : seulement celle du domaine du site ; celles de tiers sont écartées.
    const picked = pickEmail(audit.data.emails, { url: site.url, state });
    rejectedEmails = picked.rejected;
    if (emailStatus !== 'manuelle') {
      if (email && audit.data.emails.includes(email)) {
        emailStatus = classifyEmail(email, { url: site.url, state }, 'site');
        if (emailStatus === 'tiers') { email = picked.email; emailStatus = picked.status; }
      } else if (!email) {
        email = picked.email;
        emailStatus = picked.status;
      } else {
        emailStatus = emailStatus ?? classifyEmail(email, { url: site.url, state }, 'site');
        if (emailStatus === 'tiers') { email = picked.email; emailStatus = picked.status; }
      }
      if (email && emailStatus && !emailSource) emailSource = 'site';
    }
    phone = phone ?? formatPhoneFr(audit.data.phones[0] ?? null);
    linkedin = linkedin ?? audit.data.social.linkedin ?? null;
  } else if (state === 'protege' || state === 'contradictoire') {
    await saveAudit(ctx.db, id, { findings: [], data: null as any }, site.url ?? undefined);
    findings = [];
  } else if (state === 'inaccessible') {
    const f: Finding = { ...finding('site_down', site.how), url: site.url, observed_at: now, confidence: 'probable' };
    await saveAudit(ctx.db, id, { findings: [f], data: null as any }, site.url ?? undefined);
    findings = [f];
  } else {
    // Site non trouvé ou domaine en attente : ce n'est pas une preuve d'absence.
    const f: Finding = { ...finding('no_website', site.how), url: site.url, observed_at: now, confidence: keepNoSite ? 'confirme' : 'non_confirme' };
    await saveAudit(ctx.db, id, { findings: [f], data: null as any }, site.url ?? undefined);
    findings = [f];
  }
  // Signaux Google : peu d'avis ou note faible (constats ajoutés à l'audit), seulement pour une fiche sûre.
  if (g && gSure) {
    const extraFindings: Finding[] = [];
    const gf = (code: string, ev: string): Finding => ({ ...finding(code, ev), url: g.maps_uri, observed_at: now, confidence: 'confirme' });
    if (g.reviews != null && g.reviews < 10) extraFindings.push(gf('google_few_reviews', `${g.reviews} avis Google`));
    if (g.rating != null && g.reviews != null && g.reviews >= 5 && g.rating < 4) extraFindings.push(gf('google_low_rating', `note ${g.rating.toFixed(1)} / 5`));
    if (extraFindings.length) {
      await addFindings(ctx.db, id, extraFindings);
      findings = [...findings, ...extraFindings];
    }
  }
  if (!phone && gSure && g?.phone) phone = formatPhoneFr(g.phone);
  // Coordonnées publiées dans OpenStreetMap (utile quand l'entreprise n'a pas de site retrouvé) : adresse à vérifier.
  if (!email && site.osm?.emails.length && emailStatus !== 'manuelle') {
    const st = classifyEmail(site.osm.emails[0], { url: site.url, state }, 'openstreetmap');
    if (st !== 'tiers') { email = site.osm.emails[0]; emailStatus = st; emailSource = 'openstreetmap'; }
  }
  if (!phone && site.osm?.phones.length) phone = formatPhoneFr(site.osm.phones[0]);
  if (await findOptout(ctx.db, { siren: c.siren, email, website: site.url })) {
    await ctx.db.run("UPDATE prospect_candidates SET status = 'oppose', website = ?, website_status = ?, site_state = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [site.url, legacyWebsiteStatus(state), state, id]);
    return { score: 0, status: 'oppose' };
  }
  const score = computeScore({
    websiteStatus: legacyWebsiteStatus(state),
    findings,
    headcount: c.headcount_range,
    createdOn: c.created_on,
    nafCode: c.naf_code,
    hasEmail: !!email,
    hasPhone: !!phone,
    hasExecutive: executivesOf(c).length > 0,
    today: today(),
  });
  let status: CandidateStatus = score.total >= s.min_score && hasRequiredContacts(s, { email, phone }) ? 'qualifie' : 'analyse';
  await ctx.db.run(
    `UPDATE prospect_candidates SET website = ?, website_status = ?, email = ?, phone = ?, linkedin_url = ?, score = ?, score_detail = ?, status = ?,
       site_state = ?, site_source = ?, site_confidence = ?, site_checked_at = ?, no_site_confirmed_at = ?, email_status = ?, email_source = ?, segment = ?,
       analysed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       extra = json_set(json_set(extra, '$.website_how', ?), '$.rejected_emails', json(?)) WHERE id = ?`,
    [site.url, legacyWebsiteStatus(state), email, phone, linkedin, score.total, JSON.stringify(score), status,
      state, source, confidence, now, keepNoSite ? c.no_site_confirmed_at : null, email ? emailStatus : null, email ? emailSource : null, c.campaign_id && c.segment ? c.segment : segmentFor(c.naf_code),
      humanSite ? `${site.how} — confirmé par vous` : site.how, JSON.stringify(rejectedEmails), id],
  );
  if (family === 'partenaire') await ctx.db.run("UPDATE prospect_candidates SET extra = json_set(extra, '$.partner', json(?)) WHERE id = ?", [JSON.stringify(partner), id]);
  if (g) {
    const google = {
      place_id: g.place_id, fetched_at: now, rating: gSure ? g.rating : null, reviews: gSure ? g.reviews : null, maps_uri: g.maps_uri, matched_by: g.matched_by,
      phone_from_google: gSure && !c.phone && !!g.phone && phone === formatPhoneFr(g.phone),
      website_from_google: !c.website && !!g.website && site.url != null && sameHost(g.website, site.url),
    };
    await ctx.db.run("UPDATE prospect_candidates SET extra = json_set(extra, '$.google', json(?)) WHERE id = ?", [JSON.stringify(google), id]);
  }
  // Score V2 (toujours calculé) ; il qualifie les prospects des campagnes, et ceux de la tournée si vous l'avez choisi.
  await refreshScoreV2(ctx.db, id);
  status = (await syncV2Status(ctx.db, id)) ?? status;
  return { score: score.total, status, google: googleNote };
}

function parseExtra(raw: string | null | undefined): any {
  try {
    return JSON.parse(raw || '{}') ?? {};
  } catch {
    return {};
  }
}

/** Calcule (sans réseau) et enregistre le score V2 d'un prospect, à partir des données déjà connues. */
export async function refreshScoreV2(db: Db, id: number): Promise<V2Result | null> {
  const c = await getCandidate(db, id);
  if (!c) return null;
  const extra = parseExtra(c.extra);
  const audit = await loadAudit(db, id);
  const com = await getSetting(db, 'commercial');
  const opted = c.status === 'oppose' || !!(await findOptout(db, { siren: c.siren, email: c.email, website: c.website }));
  let recent: string | null = null;
  const sent = await db.get<{ sent_at: string }>("SELECT sent_at FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND status = 'envoye' AND step = 0 ORDER BY sent_at DESC LIMIT 1", [id]);
  if (sent) recent = `Déjà contacté : premier email envoyé le ${sent.sent_at.slice(0, 10).split('-').reverse().join('/')}.`;
  else if (c.email) {
    const k = await recentContactConflict(db, c.email, id);
    if (k) recent = `${k.kind === 'adresse' ? 'Même adresse' : 'Même domaine'} déjà contacté(e) le ${k.sent_at.slice(0, 10).split('-').reverse().join('/')} (${k.name}) : délai de 90 jours.`;
  }
  const g = extra.google && extra.google.matched_by === 'nom' ? { rating: extra.google.rating ?? null, reviews: extra.google.reviews ?? null } : null;
  const ex = executivesOf(c)[0];
  const r = computeScoreV2({
    family: c.family === 'partenaire' ? 'partenaire' : 'direct',
    segment: c.segment ?? null,
    today: today(),
    nafCode: c.naf_code,
    createdOn: c.created_on,
    etabCreatedOn: extra.etab_created_on ?? null,
    siteState: c.site_state ?? null,
    siteConfirmedByHuman: !!c.site_confirmed_at,
    noSiteConfirmed: !!c.no_site_confirmed_at,
    findings: audit?.findings ?? [],
    auditPartial: !!audit?.audit?.partial,
    headcount: c.headcount_range,
    isIndividual: !!extra.is_individual,
    finances: extra.finances ?? null,
    rge: !!extra.rge,
    google: g,
    emailStatus: c.email_status ?? null,
    hasEmail: !!c.email,
    hasPhone: !!c.phone,
    hasExecutive: !!ex && !!cleanPersonName(ex.first_name, ex.last_name),
    partner: (extra.partner as PartnerSignals | undefined) ?? null,
    optedOut: opted,
    recentContact: recent,
    explicitIntent: await explicitIntentOf(db, id),
    thresholds: { priority: com.score_priority_min, explore: com.score_eligible_min },
  });
  await db.run('UPDATE prospect_candidates SET score_v2 = ?, score_v2_detail = ?, score_v2_tier = ?, score_v2_at = ? WHERE id = ?', [r.total, JSON.stringify(r), r.tier, r.computed_at, id]);
  return r;
}

/** Intention exprimée dans une réponse (intérêt, demande de tarif, de renseignements ou de références). */
async function explicitIntentOf(db: Db, id: number): Promise<string | null> {
  const r = await db.get<{ category: string; received_at: string | null }>(
    `SELECT category, ${receivedAtSql()} AS received_at FROM inbox_messages WHERE candidate_id = ? AND category IN ('interet','renseignements','tarif','references') ORDER BY ${receivedAtSql()} DESC LIMIT 1`,
    [id],
  ).catch(() => undefined);
  if (!r) return null;
  const label: Record<string, string> = { interet: 'intérêt confirmé', renseignements: 'demande de renseignements', tarif: 'demande de tarif', references: 'demande de références' };
  return `${label[r.category]}${r.received_at ? ` (réponse du ${r.received_at.slice(0, 10).split('-').reverse().join('/')})` : ''}`;
}

/**
 * Statut « Qualifié » / « Analysé » d'après le score V2 : prospects des campagnes,
 * ou tous les prospects si la tournée utilise le score V2. Les autres statuts ne changent pas.
 */
export async function syncV2Status(db: Db, id: number): Promise<CandidateStatus | null> {
  const c = await getCandidate(db, id);
  if (!c || (c.status !== 'analyse' && c.status !== 'qualifie')) return null;
  const com = await getSetting(db, 'commercial');
  if (!c.campaign_id && com.round_scoring !== 'v2') return null;
  const s = await getSetting(db, 'prospecting');
  const contactsOk = c.campaign_id ? !!(c.email || c.phone) : hasRequiredContacts(s, c);
  const next: CandidateStatus = c.score_v2_tier && c.score_v2_tier !== 'non_retenu' && contactsOk ? 'qualifie' : 'analyse';
  if (next !== c.status) await db.run("UPDATE prospect_candidates SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [next, id]);
  return next;
}

/** Vous confirmez que le site trouvé est bien celui du prospect (site probable ou contradictoire). */
export async function confirmCandidateSite(db: Db, id: number): Promise<void> {
  const c = await getCandidate(db, id);
  assert(c, 'Prospect introuvable.');
  if (!c.website) throw new BusinessError('Aucun site à confirmer : indiquez d’abord son adresse.');
  await db.tx(async (t) => {
    await t.run(
      `UPDATE prospect_candidates SET site_state = 'confirme', site_source = CASE WHEN site_source IS NULL OR site_source = 'aucune' THEN 'manuel' ELSE site_source END,
         site_confidence = 'haute', site_confirmed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), no_site_confirmed_at = NULL, website_status = 'verifie',
         email_status = CASE WHEN email_status = 'incertaine' AND email IS NOT NULL AND lower(email) LIKE '%@' || lower(replace(replace(replace(website, 'https://', ''), 'http://', ''), 'www.', '')) || '%' THEN 'confirmee' ELSE email_status END,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      [id],
    );
    await logEvent(t, { entity: 'prospection', id, action: 'site_confirme', summary: `Site confirmé à la main : ${c.website}` });
  });
  await rescore(db, id);
}

/** Score V2 recalculé (sans réseau) et statut mis à jour si le V2 s'applique. */
export async function rescore(db: Db, id: number): Promise<void> {
  await refreshScoreV2(db, id);
  await syncV2Status(db, id);
}

/** Vous confirmez, après vérification, que l'entreprise n'a pas de site (seule condition pour l'écrire au prospect). */
export async function confirmNoSite(db: Db, id: number): Promise<void> {
  const c = await getCandidate(db, id);
  assert(c, 'Prospect introuvable.');
  if (c.site_state === 'confirme' || c.site_state === 'probable') throw new BusinessError('Un site a été trouvé pour ce prospect : vérifiez-le ou corrigez son adresse.');
  await db.tx(async (t) => {
    await t.run("UPDATE prospect_candidates SET no_site_confirmed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [id]);
    await t.run("UPDATE audit_findings SET confidence = 'confirme' WHERE code = 'no_website' AND audit_id = (SELECT id FROM site_audits WHERE candidate_id = ? ORDER BY id DESC LIMIT 1)", [id]);
    await logEvent(t, { entity: 'prospection', id, action: 'absence_site_confirmee', summary: 'Absence de site confirmée à la main' });
  });
  await rescore(db, id);
}

/** Vous confirmez que l'adresse email appartient bien au prospect, en indiquant où vous l'avez trouvée. */
export async function confirmCandidateEmail(db: Db, id: number, source: string): Promise<void> {
  const c = await getCandidate(db, id);
  assert(c, 'Prospect introuvable.');
  if (!c.email) throw new BusinessError('Aucune adresse à confirmer.');
  await confirmAddress(db, c.email, source, id);
  await db.tx(async (t) => {
    await t.run("UPDATE prospect_candidates SET email_status = 'manuelle', email_source = COALESCE(email_source, 'manuel'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [id]);
    await logEvent(t, { entity: 'prospection', id, action: 'email_confirme', summary: `Adresse confirmée à la main : ${c.email}` });
  });
  await rescore(db, id);
}

/** Saisie manuelle du site (ou correction) ; relancer ensuite l'analyse. */
export async function setCandidateWebsite(db: Db, id: number, url: string): Promise<void> {
  const v = url.trim();
  if (v && !/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(v)) throw new BusinessError('Adresse de site invalide.');
  await db.run("UPDATE prospect_candidates SET website = ?, website_status = ?, site_state = NULL, site_source = ?, site_confidence = NULL, site_confirmed_at = NULL, no_site_confirmed_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [v ? (/^https?:\/\//.test(v) ? v : `https://${v}`) : null, v ? 'a_verifier' : 'inconnu', v ? 'manuel' : null, id]);
}

export async function updateCandidateContact(db: Db, id: number, p: { email?: string | null; phone?: string | null; linkedin_url?: string | null }): Promise<void> {
  if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) throw new BusinessError('Adresse email invalide.');
  if (p.linkedin_url && !/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(p.linkedin_url.trim())) throw new BusinessError("L'adresse LinkedIn doit commencer par https://www.linkedin.com/");
  const sets: string[] = [];
  const vals: (string | null)[] = [];
  for (const k of ['email', 'phone', 'linkedin_url'] as const) {
    if (k in p) { sets.push(`${k} = ?`); vals.push(p[k]?.trim() || null); }
  }
  // Adresse saisie par vous : confirmée.
  if ('email' in p) { sets.push('email_status = ?', 'email_source = ?'); vals.push(p.email?.trim() ? 'manuelle' : null, p.email?.trim() ? 'manuel' : null); }
  if (!sets.length) return;
  await db.run(`UPDATE prospect_candidates SET ${sets.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [...vals, id]);
  // Fiche complétée à la main : elle rejoint « À valider » si son score le permet.
  const s = await getSetting(db, 'prospecting');
  if ((await getSetting(db, 'commercial')).round_scoring === 'v1') {
    await db.run(
      `UPDATE prospect_candidates SET status = 'qualifie' WHERE id = ? AND campaign_id IS NULL AND status = 'analyse' AND score IS NOT NULL AND score >= ? AND ${contactsSql(s)}`,
      [id, s.min_score],
    );
  }
  await rescore(db, id);
}

export async function rejectCandidate(db: Db, id: number, reason: string): Promise<void> {
  await db.tx(async (t) => {
    await t.run("UPDATE prospect_candidates SET status = 'ecarte', reject_reason = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status <> 'ajoute_crm'", [reason.trim() || null, id]);
    await cancelPending(t, id);
  });
}

/** Remet un prospect écarté dans la liste (statut selon son score et ses coordonnées). */
export async function restoreCandidate(db: Db, id: number): Promise<void> {
  const s = await getSetting(db, 'prospecting');
  await db.run(
    `UPDATE prospect_candidates SET status = CASE WHEN score IS NULL THEN 'nouveau' WHEN score >= ? AND ${contactsSql(s)} THEN 'qualifie' ELSE 'analyse' END, reject_reason = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'ecarte'`,
    [s.min_score, id],
  );
  await rescore(db, id);
}

// ---------- Coordonnées exigées ----------

const filled = (v: string | null | undefined) => !!v && v.trim() !== '';

/** La fiche a-t-elle les coordonnées exigées par les réglages ? */
export function hasRequiredContacts(s: Pick<ProspectingSettings, 'required_contacts'>, c: { email: string | null; phone: string | null }): boolean {
  switch (s.required_contacts) {
    case 'aucune': return true;
    case 'email': return filled(c.email);
    case 'telephone': return filled(c.phone);
    default: return filled(c.email) && filled(c.phone);
  }
}

/** Coordonnées manquantes, pour l'affichage (vide si la fiche est complète). */
export function missingContacts(s: Pick<ProspectingSettings, 'required_contacts'>, c: { email: string | null; phone: string | null }): string[] {
  const out: string[] = [];
  const r = s.required_contacts;
  if ((r === 'email' || r === 'email_et_telephone') && !filled(c.email)) out.push('email');
  if ((r === 'telephone' || r === 'email_et_telephone') && !filled(c.phone)) out.push('téléphone');
  return out;
}

function contactsSql(s: Pick<ProspectingSettings, 'required_contacts'>): string {
  const e = "IFNULL(trim(email), '') <> ''";
  const p = "IFNULL(trim(phone), '') <> ''";
  switch (s.required_contacts) {
    case 'aucune': return '1';
    case 'email': return e;
    case 'telephone': return p;
    default: return `(${e} AND ${p})`;
  }
}

/**
 * Applique le réglage « coordonnées exigées » aux prospects déjà analysés :
 * une fiche incomplète quitte « À valider » (elle reste dans « Analysés », rien
 * n'est supprimé, ses messages non envoyés sont annulés) ; une fiche complète
 * au-dessus du seuil y entre. Les prospects déjà contactés ne bougent pas.
 */
export async function applyContactRequirement(db: Db): Promise<{ demoted: number; promoted: number }> {
  const s = await getSetting(db, 'prospecting');
  const contacted = "EXISTS (SELECT 1 FROM outreach_drafts d WHERE d.candidate_id = prospect_candidates.id AND d.status = 'envoye')";
  // Prospects des campagnes : coordonnées et palier gérés par le score V2 (syncV2Status).
  const out = await db.all<{ id: number }>(`SELECT id FROM prospect_candidates WHERE status = 'qualifie' AND campaign_id IS NULL AND NOT ${contactsSql(s)} AND NOT ${contacted}`);
  for (const r of out) {
    await db.run("UPDATE prospect_candidates SET status = 'analyse', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [r.id]);
    await cancelPending(db, r.id);
  }
  if ((await getSetting(db, 'commercial')).round_scoring === 'v2') return { demoted: out.length, promoted: 0 };
  const p = await db.run(
    `UPDATE prospect_candidates SET status = 'qualifie', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE status = 'analyse' AND campaign_id IS NULL AND score IS NOT NULL AND score >= ? AND ${contactsSql(s)}`,
    [s.min_score],
  );
  return { demoted: out.length, promoted: p.changes };
}

export async function cancelPending(db: Db, candidateId: number): Promise<number> {
  const r = await db.run("UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE candidate_id = ? AND status IN ('planifie','brouillon','approuve')", [candidateId]);
  const c = await db.get<{ company_id: number | null }>('SELECT company_id FROM prospect_candidates WHERE id = ?', [candidateId]);
  if (c?.company_id) {
    await db.run("UPDATE activities SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE company_id = ? AND type = 'relance' AND status = 'a_faire' AND title LIKE 'Relance prospection%'", [c.company_id]);
  }
  return r.changes;
}

// ---------- Messages ----------

export interface Draft {
  id: number;
  candidate_id: number | null;
  company_id: number | null;
  channel: 'email' | 'linkedin' | 'appel';
  step: number;
  recipient: string | null;
  subject: string | null;
  body: string;
  status: 'planifie' | 'brouillon' | 'approuve' | 'envoye' | 'rejete' | 'annule';
  scheduled_for: string | null;
  approved_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
  /** Identifiant de l'email envoyé (pour rattacher les relances à la même conversation). */
  message_id?: string | null;
  // Suivi commercial (NULL pour les messages antérieurs : inconnu).
  segment?: string | null;
  campaign?: string | null;
  /** Campagne (phase 2). */
  campaign_id?: number | null;
  variant?: string | null;
  /** ia, modele, ou modele_secours (texte de l'IA refusé par le validateur). */
  generator?: string | null;
  prompt_version?: string | null;
  sent_via?: string | null;
  smtp_status?: string | null;
  smtp_error?: string | null;
  /** Résultat du validateur (JSON : { errors, fallback }). */
  guard_errors?: string | null;
  guard_checked_at?: string | null;
  replied_at?: string | null;
  reply_sentiment?: string | null;
  bounced_at?: string | null;
  opted_out_at?: string | null;
  meeting_at?: string | null;
}

export interface GuardInfo {
  /** Raisons bloquantes : le message ne peut pas être envoyé. */
  errors: string[];
  /** Raisons du refus du texte rédigé par l'IA (remplacé par le modèle de secours). */
  fallback: string[];
}

export function guardInfo(d: Pick<Draft, 'guard_errors'>): GuardInfo {
  if (!d.guard_errors) return { errors: [], fallback: [] };
  try {
    const g = JSON.parse(d.guard_errors);
    return { errors: Array.isArray(g?.errors) ? g.errors : [], fallback: Array.isArray(g?.fallback) ? g.fallback : [] };
  } catch {
    return { errors: [], fallback: [] };
  }
}

function guardJson(g: GuardInfo): string | null {
  return g.errors.length || g.fallback.length ? JSON.stringify(g) : null;
}

/** Faits de référence du validateur pour ce prospect. */
function partnerSignalList(m: MessageContext): { code: string; date?: string | null }[] {
  try { return JSON.parse((m.candidate as { extra?: string }).extra || '{}')?.partner?.signals ?? []; } catch { return []; }
}
function partnerCodes(m: MessageContext): string[] {
  return partnerSignalList(m).map((x) => x.code);
}
function partnerDates(m: MessageContext): string[] {
  return partnerSignalList(m).filter((x) => x.date).map((x) => x.date!.split('-').reverse().join('/'));
}

export function guardFactsFor(m: MessageContext, c: Pick<Candidate, 'address' | 'postal_code'>, channel: GuardChannel, step: number): GuardFacts {
  return {
    channel,
    step,
    expectedSalutation: salutationFor(m.candidate.executives),
    site: siteSituation(m.candidate),
    confirmedCodes: usableFindings(m).map((f) => f.code),
    allowedNumbers: factNumbers({
      facts: factsFor(m, m.google), address: c.address, postal: c.postal_code, sender: [m.company.manager, m.company.trade_name, m.prospecting.sender_title, m.prospecting.pitch],
      // Phase 2 : date de création (annuaire), domaine, offres et références validées.
      created: m.candidate.created_on ?? null, website: m.candidate.website,
      // Date de publication d'une offre d'emploi citée (partenaires).
      posted: partnerDates(m),
      offers: (m.commercial?.offers ?? []).filter((o) => o.validated).map((o) => [o.summary, o.price_from_eur]),
      references: (m.commercial?.references ?? []).filter((r) => r.validated).map((r) => [r.label, r.summary]),
    }),
    optoutEmail: m.company.email,
    family: m.candidate.family === 'partenaire' ? 'partenaire' : 'direct',
    referenceLabels: (m.commercial?.references ?? []).filter((r) => r.validated && r.label.trim()).map((r) => r.label.trim()),
    campaign: !!m.candidate.campaign_id,
    hasValidatedOffer: (m.commercial?.offers ?? []).some((o) => o.validated && o.summary.trim() && o.family === (m.candidate.family === 'partenaire' ? 'partenaire' : 'direct')),
    validatedTech: (m.commercial?.technologies ?? []).filter((t) => t.validated).map((t) => t.name),
    freelanceEvidence: partnerCodes(m).includes('freelances'),
  };
}

/** Vérifie un message enregistré (après modification, et avant tout envoi) et mémorise le résultat. */
export async function checkDraft(db: Db, draftId: number): Promise<GuardResult> {
  const d = await db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d && d.candidate_id, 'Message introuvable.');
  const c = await getCandidate(db, d.candidate_id);
  assert(c, 'Prospect introuvable.');
  const m = await messageContext(db, c);
  const r = checkMessage({ subject: d.subject, body: d.body }, guardFactsFor(m, c, d.channel, d.step));
  const prev = guardInfo(d);
  await db.run("UPDATE outreach_drafts SET guard_errors = ?, guard_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [guardJson({ errors: r.errors, fallback: prev.fallback }), draftId]);
  return r;
}

/**
 * Suivi des résultats : réponse, rebond, opposition, rendez-vous, reportés sur le
 * dernier email de prospection envoyé au prospect. Rien n'est inventé pour le passé.
 */
export async function trackOutcome(db: Db, candidateId: number, p: { replied?: boolean; sentiment?: 'positif' | 'negatif' | 'a_qualifier'; humanSentiment?: boolean; bounced?: boolean; optedOut?: boolean; meetingAt?: string }): Promise<void> {
  const d = await db.get<{ id: number }>(
    `SELECT id FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND status = 'envoye' AND step < ${CALL_STEP_BASE} ORDER BY sent_at DESC, id DESC LIMIT 1`,
    [candidateId],
  );
  if (!d) return;
  const now = new Date().toISOString();
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  if (p.replied) { sets.push('replied_at = COALESCE(replied_at, ?)'); vals.push(now); }
  if (p.sentiment) {
    if (p.humanSentiment) { sets.push('reply_sentiment = ?'); vals.push(p.sentiment); }
    else { sets.push("reply_sentiment = CASE WHEN reply_sentiment IS NULL OR reply_sentiment = 'a_qualifier' THEN ? ELSE reply_sentiment END"); vals.push(p.sentiment); }
  }
  if (p.bounced) { sets.push('bounced_at = COALESCE(bounced_at, ?)'); vals.push(now); }
  if (p.optedOut) { sets.push('opted_out_at = COALESCE(opted_out_at, ?)'); vals.push(now); }
  if (p.meetingAt) { sets.push('meeting_at = ?'); vals.push(p.meetingAt); }
  if (!sets.length) return;
  await db.run(`UPDATE outreach_drafts SET ${sets.join(', ')} WHERE id = ?`, [...vals, d.id]);
}

export interface DraftRow extends Draft {
  candidate_name: string;
  candidate_enseigne: string | null;
  candidate_city: string | null;
  candidate_executives: string;
  candidate_linkedin: string | null;
  candidate_status: CandidateStatus;
  candidate_score: number | null;
}

/** Campagne d'un prospect (nom et offre), s'il en a une. */
async function campaignInfo(db: Db, c: Pick<Candidate, 'campaign_id'>): Promise<{ id: number; name: string; offer_key: string | null } | null> {
  if (!c.campaign_id) return null;
  return (await db.get<{ id: number; name: string; offer_key: string | null }>('SELECT id, name, offer_key FROM campaigns WHERE id = ?', [c.campaign_id])) ?? null;
}

/** Premier email : modèle du segment pour les prospects de campagne, modèle général sinon. */
function firstEmailText(m: MessageContext, c: Candidate, camp: { offer_key: string | null } | null, variant: AbVariant = 'A'): DraftText {
  return c.campaign_id ? buildSegmentEmail(m, today(), { offerKey: camp?.offer_key, variant }) : buildEmail(m);
}

/**
 * Variante A/B du premier email d'un prospect de campagne : répartition équilibrée
 * (la variante la moins utilisée dans la campagne ; A en cas d'égalité). Un prospect
 * garde la variante déjà attribuée.
 */
export async function abVariantFor(db: Db, campaignId: number, candidateId: number): Promise<AbVariant> {
  const own = await db.get<{ ab_variant: string }>("SELECT ab_variant FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND step = 0 AND ab_variant IS NOT NULL ORDER BY id DESC LIMIT 1", [candidateId]);
  if (own?.ab_variant === 'A' || own?.ab_variant === 'B') return own.ab_variant;
  const rows = await db.all<{ ab_variant: string; n: number }>(
    "SELECT ab_variant, COUNT(DISTINCT candidate_id) AS n FROM outreach_drafts WHERE campaign_id = ? AND channel = 'email' AND step = 0 AND ab_variant IN ('A','B') AND status NOT IN ('rejete') GROUP BY ab_variant",
    [campaignId],
  );
  const a = rows.find((r) => r.ab_variant === 'A')?.n ?? 0;
  const b = rows.find((r) => r.ab_variant === 'B')?.n ?? 0;
  return b < a ? 'B' : 'A';
}

function followUpText(m: MessageContext, c: Candidate, step: 1 | 2, firstSubject: string): DraftText {
  return c.campaign_id ? buildSegmentFollowUp(m, step, firstSubject) : buildFollowUp(m, step, firstSubject, today());
}

export async function messageContext(db: Db, c: Candidate): Promise<MessageContext> {
  const all = await getAllSettings(db);
  const busy = (await db.all<{ due_at: string }>("SELECT due_at FROM activities WHERE status IN ('a_faire','en_cours') AND due_at >= ? AND type IN ('rdv','reunion','appel','audit')", [today()])).map((x) => x.due_at);
  const audit = await loadAudit(db, c.id);
  return {
    candidate: { ...c, executives: executivesOf(c) },
    google: (() => { try { return JSON.parse(c.extra)?.google ?? null; } catch { return null; } })(),
    findings: audit?.findings ?? [],
    company: all.company,
    prospecting: all.prospecting,
    commercial: all.commercial,
    signature: defaultSignature(all.company, all.email.signature, all.prospecting),
    slots: proposeSlots(today(), busy),
  };
}

/** Prépare les premiers messages d'un prospect (email si une adresse est connue, LinkedIn, appel si un numéro est connu). */
export async function generateDrafts(db: Db, candidateId: number, opts: { replace?: boolean; ctx?: Ctx; onAiSkip?: (why: string) => void } = {}): Promise<number> {
  const c = await getCandidate(db, candidateId);
  assert(c, 'Prospect introuvable.');
  if (c.status === 'oppose') throw new BusinessError("Ce prospect est sur la liste d'opposition.");
  const existing = await db.all<Draft>('SELECT * FROM outreach_drafts WHERE candidate_id = ? AND step = 0', [candidateId]);
  if (existing.some((d) => d.status === 'envoye') && !opts.replace) return 0;
  if (opts.replace) await db.run("DELETE FROM outreach_drafts WHERE candidate_id = ? AND step = 0 AND status IN ('brouillon','approuve','rejete','annule')", [candidateId]);
  else if (existing.some((d) => ['brouillon', 'approuve'].includes(d.status))) return 0;
  const m = await messageContext(db, c);
  const s = await getSetting(db, 'prospecting');
  // Rédaction par l'IA si elle est activée ; sinon (ou en cas d'échec) modèles intégrés.
  let ai: AiTexts | null = null;
  const camp = await campaignInfo(db, c);
  const partner = c.family === 'partenaire';
  // Prospects de campagne : modèles par segment (relus et validés), sans rédaction par l'IA.
  if (opts.ctx && !c.campaign_id) {
    const google = (() => { try { return JSON.parse(c.extra)?.google ?? null; } catch { return null; } })();
    const r = await aiDraftTexts(opts.ctx, m, google);
    ai = r.texts;
    if (!ai && r.skipped && r.skipped !== 'IA désactivée') opts.onAiSkip?.(r.skipped);
  }
  type Prepared = DraftText & { recipient: string | null; generator: string; promptVersion: string; guard: GuardInfo };
  const drafts: Prepared[] = [];
  const facts = (channel: GuardChannel) => guardFactsFor(m, c, channel, 0);
  /** Texte de l'IA vérifié ; refusé → modèle intégré (vérifié lui aussi). */
  const pick = (channel: GuardChannel, aiText: DraftText | null, fallback: DraftText, recipient: string | null): Prepared => {
    let rejected: string[] = [];
    if (aiText) {
      const r = checkMessage(aiText, facts(channel));
      if (r.ok) return { ...aiText, recipient, generator: 'ia', promptVersion: AI_PROMPT_VERSION, guard: { errors: [], fallback: [] } };
      rejected = r.errors;
      opts.onAiSkip?.(`texte de l'IA refusé par le validateur (${channel}) : ${r.errors.join(' ')}`);
    }
    const r = checkMessage(fallback, facts(channel));
    return { ...fallback, recipient, generator: aiText ? 'modele_secours' : 'modele', promptVersion: c.campaign_id ? SEGMENT_TEMPLATE_VERSION : TEMPLATE_VERSION, guard: { errors: r.errors, fallback: rejected } };
  };
  const optout = optoutMention(m.company.trade_name || m.company.manager, m.company.email, c.email_source);
  let abVariant: AbVariant | null = null;
  if (c.email && !(await findOptout(db, { email: c.email }))) {
    const aiEmail: DraftText | null = ai ? { channel: 'email', step: 0, subject: ai.email_subject, body: `${ai.email_body}\n\nBien cordialement,\n${m.signature}\n\n—\n${optout}`, variant: 'ia' } : null;
    abVariant = c.campaign_id ? await abVariantFor(db, c.campaign_id, c.id) : null;
    drafts.push(pick('email', aiEmail, firstEmailText(m, c, camp, abVariant ?? 'A'), c.email));
  }
  const aiLinkedIn: DraftText | null = ai ? { channel: 'linkedin', step: 0, subject: null, body: `INVITATION (à coller dans « Ajouter une note », 300 caractères max) :\n${ai.linkedin_note}\n\nMESSAGE APRÈS ACCEPTATION :\n${ai.linkedin_message}`, variant: 'ia' } : null;
  drafts.push(pick('linkedin', aiLinkedIn, partner ? buildPartnerLinkedIn(m) : { ...buildLinkedIn(m), variant: 'modele' }, c.linkedin_url));
  if (c.phone) {
    const script = partner ? buildPartnerCallScript(m) : buildCallScript(m);
    const aiCall: DraftText | null = ai ? { ...script, body: `ACCROCHE PERSONNALISÉE\n« ${ai.call_opening} »\n\n${script.body}`, variant: 'ia' } : null;
    drafts.push(pick('appel', aiCall, { ...script, variant: 'modele' }, c.phone));
  }
  // Un canal déjà utilisé (message envoyé) n'est jamais rédigé à nouveau.
  const sentChannels = new Set(existing.filter((d) => d.status === 'envoye').map((d) => d.channel));
  // Relance téléphonique déjà planifiée (séquence mixte) : pas de second script d'appel.
  if (await db.get(`SELECT 1 FROM outreach_drafts WHERE candidate_id = ? AND channel = 'appel' AND step >= ${CALL_STEP_BASE} AND status IN ('planifie','brouillon','approuve','envoye')`, [candidateId])) sentChannels.add('appel');
  const todo = drafts.filter((d) => !sentChannels.has(d.channel));
  const segment = c.segment ?? segmentFor(c.naf_code);
  if (!c.segment) await db.run('UPDATE prospect_candidates SET segment = ? WHERE id = ?', [segment, candidateId]);
  for (const d of todo) {
    await db.run(
      `INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, segment, campaign, campaign_id, variant, ab_variant, generator, prompt_version, guard_errors, guard_checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      [candidateId, c.company_id, d.channel, d.step, d.recipient, d.subject, d.body, segment, camp?.name ?? (s.campaign.trim() || null), camp?.id ?? null, d.variant ?? null, d.channel === 'email' ? abVariant : null, d.generator, d.promptVersion, guardJson(d.guard)],
    );
  }
  return todo.length;
}

export async function listDrafts(db: Db, f: { status?: Draft['status'] | 'a_traiter'; candidateId?: number } = {}): Promise<DraftRow[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (f.status === 'a_traiter') where.push("d.status IN ('brouillon','approuve')");
  else if (f.status) { where.push('d.status = ?'); params.push(f.status); }
  if (f.candidateId) { where.push('d.candidate_id = ?'); params.push(f.candidateId); }
  return db.all<DraftRow>(
    `SELECT d.*, c.name AS candidate_name, c.enseigne AS candidate_enseigne, c.city AS candidate_city, c.executives AS candidate_executives, c.linkedin_url AS candidate_linkedin, c.status AS candidate_status, c.score AS candidate_score
     FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY CASE d.status WHEN 'approuve' THEN 0 WHEN 'brouillon' THEN 1 WHEN 'planifie' THEN 2 ELSE 3 END, IFNULL(d.scheduled_for, d.created_at), IFNULL(c.score, 0) DESC, d.step, d.channel
     LIMIT 500`,
    params,
  );
}

export async function updateDraft(db: Db, id: number, p: { subject?: string | null; body?: string; recipient?: string | null }): Promise<void> {
  const d = await db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [id]);
  assert(d, 'Message introuvable.');
  if (d.status === 'envoye') throw new BusinessError('Un message envoyé ne peut plus être modifié.');
  if (p.body !== undefined && !p.body.trim()) throw new BusinessError('Le message est vide.');
  if (d.channel === 'email' && p.recipient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.recipient.trim())) throw new BusinessError('Adresse email invalide.');
  await db.run(
    "UPDATE outreach_drafts SET subject = COALESCE(?, subject), body = COALESCE(?, body), recipient = CASE WHEN ? THEN ? ELSE recipient END, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
    [p.subject ?? null, p.body ?? null, p.recipient !== undefined ? 1 : 0, p.recipient?.trim() || null, id],
  );
  // Texte modifié à la main : nouvelle vérification (le résultat s'affiche dans la carte du message).
  if (d.candidate_id && (p.subject !== undefined || p.body !== undefined)) await checkDraft(db, id);
  // Pilote : un premier email modifié après approbation doit être approuvé de nouveau.
  const changed = (p.subject !== undefined && p.subject !== d.subject) || (p.body !== undefined && p.body !== d.body);
  if (changed && d.status === 'approuve' && d.step === 0 && d.campaign_id && (await db.get('SELECT 1 FROM campaigns WHERE id = ? AND manual_review = 1', [d.campaign_id]))) {
    await db.run("UPDATE outreach_drafts SET status = 'brouillon', approved_at = NULL WHERE id = ?", [id]);
  }
}

export async function discardDraft(db: Db, id: number): Promise<void> {
  await db.run("UPDATE outreach_drafts SET status = 'rejete', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status IN ('planifie','brouillon','approuve')", [id]);
}

// ---------- Validation : ajout au CRM ----------

/** Doublons potentiels dans le CRM, vérifiés au moment de la validation. */
export async function crmDuplicatesFor(db: Db, c: Candidate): Promise<DuplicateMatch[]> {
  return (await findDuplicates(db, { name: displayName(c), siret: c.siret ?? undefined, email: c.email ?? undefined, website: c.website ?? undefined, phone: c.phone ?? undefined })).filter((m) => m.score >= 60);
}

function streetOf(c: Candidate): string | null {
  if (!c.address) return null;
  let a = c.address;
  if (c.postal_code) a = a.split(c.postal_code)[0];
  return a.trim().replace(/,$/, '') || null;
}

function analysisNote(c: Candidate, findings: Finding[]): string {
  const sc = scoreOf(c);
  const lines = [
    `Prospect détecté par l'agent (${c.source}, SIREN ${c.siren ?? '—'}).`,
    `Score : ${c.score ?? '—'}/100${sc ? ` — ${sc.summary}` : ''}.`,
    `Site : ${c.website ?? 'aucun site trouvé'} (${WEBSITE_STATUS[c.website_status] ?? c.website_status}).`,
  ];
  if (findings.length) {
    lines.push('Constats :');
    for (const f of findings.filter((x) => x.severity !== 'info').slice(0, 8)) lines.push(`– ${f.message}${f.evidence ? ` (${f.evidence})` : ''} → ${f.service}`);
  }
  return lines.join('\n');
}

/**
 * Validation humaine : crée la fiche du CRM (prospect, contact dirigeant)
 * ou rattache le prospect à une fiche existante (sans la modifier).
 */
export async function promoteCandidate(ctx: Ctx, id: number, opts: { attachTo?: number; force?: boolean } = {}): Promise<number> {
  const c = await getCandidate(ctx.db, id);
  assert(c, 'Prospect introuvable.');
  if (c.company_id) return c.company_id;
  if (c.status === 'oppose' || (await findOptout(ctx.db, { siren: c.siren, email: c.email, website: c.website }))) throw new BusinessError("Ce prospect est sur la liste d'opposition : il ne peut pas être ajouté.");
  const audit = await loadAudit(ctx.db, id);
  const findings = audit?.findings ?? [];
  return ctx.db.tx(async (t) => {
    let companyId: number;
    if (opts.attachTo) {
      const existing = await getCompany(t, opts.attachTo);
      assert(existing, 'Fiche du CRM introuvable.');
      companyId = existing.id;
      await createActivity(t, { type: 'note', title: "Analyse de l'agent de prospection", notes: analysisNote(c, findings), company_id: companyId });
    } else {
      if (!opts.force) {
        const dups = await crmDuplicatesFor(t, c);
        if (dups.length) throw new BusinessError('Cette entreprise semble déjà présente dans votre CRM.', dups.slice(0, 3).map((d) => `${d.company.name} (${d.reasons.join(', ')})`));
      }
      const extra = (() => { try { return JSON.parse(c.extra); } catch { return {}; } })();
      companyId = await createCompany(t, {
        name: displayName(c),
        kind: 'prospect',
        is_individual: extra.is_individual ? 1 : 0,
        legal_form: c.legal_form || null,
        siren: c.siren,
        siret: c.siret,
        sector: c.naf_label ? c.naf_label[0].toUpperCase() + c.naf_label.slice(1) : null,
        address_line1: streetOf(c),
        postal_code: c.postal_code,
        city: c.city,
        country: 'France',
        phone: c.phone,
        email: c.email,
        website: c.website,
        source: 'Agent de prospection',
        commercial_status: 'a_contacter',
        notes: analysisNote(c, findings),
      });
      const e = executivesOf(c)[0];
      if (e?.last_name) await createContact(t, { company_id: companyId, first_name: e.first_name || null, last_name: e.last_name, job_title: e.role || null, is_primary: 1 });
    }
    await t.run("UPDATE prospect_candidates SET status = 'ajoute_crm', company_id = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [companyId, id]);
    await t.run('UPDATE outreach_drafts SET company_id = ? WHERE candidate_id = ?', [companyId, id]);
    await logEvent(t, { entity: 'prospection', id, action: 'validation', summary: `${displayName(c)} ${opts.attachTo ? 'rattaché à une fiche existante' : 'ajouté au CRM'} après validation`, companyId });
    return companyId;
  });
}

// ---------- Envoi (par vous) et suivi ----------

/** Vous avez envoyé le message (messagerie, LinkedIn ou téléphone) : on l'enregistre et on planifie les relances. */
export async function markDraftSent(ctx: Ctx, draftId: number, opts: { note?: string; via?: 'smtp' | 'manuel' } = {}): Promise<void> {
  const db = ctx.db;
  const d = await db.get<Draft>('SELECT * FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d && d.candidate_id, 'Message introuvable.');
  if (d.status === 'envoye') return;
  if (d.status === 'annule' || d.status === 'rejete') throw new BusinessError('Ce message a été annulé.');
  const c = await getCandidate(db, d.candidate_id);
  assert(c, 'Prospect introuvable.');
  if (!c.company_id) throw new BusinessError("Ajoutez d'abord ce prospect à votre CRM (validation), puis envoyez le message.");
  if (await findOptout(db, { siren: c.siren, email: d.channel === 'email' ? d.recipient : null })) throw new BusinessError("Ce destinataire est sur la liste d'opposition : envoi impossible.");
  if (d.channel === 'email' && !d.recipient) throw new BusinessError("Indiquez l'adresse email du destinataire.");
  const s = await getSetting(db, 'prospecting');
  const camp = await campaignInfo(db, c);
  const companyId = c.company_id;
  await db.tx(async (t) => {
    const via = opts.via ?? 'manuel';
    await t.run(
      `UPDATE outreach_drafts SET status = 'envoye', approved_at = COALESCE(approved_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')), sent_at = ?,
         sent_via = ?, smtp_status = ?, smtp_error = NULL, segment = COALESCE(segment, ?), campaign = COALESCE(campaign, ?), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      // Heure d'envoi prise sur l'horloge de l'application (plafonds du jour et espacement).
      [new Date().toISOString(), via, via === 'smtp' ? 'accepte' : null, c.segment ?? segmentFor(c.naf_code), camp?.name ?? (s.campaign.trim() || null), draftId],
    );
    const label = d.channel === 'email'
      ? (d.step === 0 ? 'Email de prospection envoyé' : d.step === RDV_CONFIRM_STEP ? 'Confirmation de rendez-vous envoyée' : d.step === RDV_REMINDER_STEP ? 'Rappel de rendez-vous envoyé' : `Relance n° ${d.step} envoyée`)
      : d.channel === 'linkedin' ? 'Message LinkedIn envoyé' : d.step >= CALL_STEP_BASE ? 'Appel de relance (après email)' : 'Appel de prospection';
    if (d.channel === 'linkedin') {
      await createActivity(t, { type: 'note', title: label, notes: [d.body, opts.note].filter(Boolean).join('\n\n'), company_id: companyId });
      await autoStatus(t, companyId, 'contacte', 'message LinkedIn envoyé');
    } else {
      await createActivity(t, { type: d.channel === 'email' ? 'email' : 'appel', title: label, notes: [d.subject, opts.note, d.channel === 'email' ? d.body : null].filter(Boolean).join('\n\n'), company_id: companyId, status: 'fait' });
    }
    const closeRelance = async (pattern: string) => t.run("UPDATE activities SET status = 'fait', done_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = (SELECT id FROM activities WHERE company_id = ? AND type = 'relance' AND status = 'a_faire' AND title LIKE ? ORDER BY due_at LIMIT 1)", [companyId, pattern]);
    if (d.channel === 'email' && d.step > 0 && d.step < CALL_STEP_BASE) await closeRelance('Relance prospection n°%');
    if (d.channel === 'appel') {
      if (d.step >= CALL_STEP_BASE) await closeRelance('Relance prospection : appel%');
      await autoStatus(t, companyId, 'contacte', 'appel de prospection');
    }
    if (d.channel === 'email' && d.step === 0) {
      // Relances : messages planifiés + activités dans l'agenda du CRM.
      const m = await messageContext(t, c);
      const steps = s.followup_days.slice(0, 2);
      for (let i = 0; i < steps.length; i++) {
        // Relances les jours ouvrés seulement.
        const due = workday(addDays(today(), steps[i]));
        const f = followUpText(m, c, (i + 1) as 1 | 2, d.subject ?? '');
        const g = checkMessage(f, guardFactsFor(m, c, 'email', i + 1));
        await t.run(
          `INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, status, scheduled_for, segment, campaign, campaign_id, variant, generator, prompt_version, guard_errors, guard_checked_at)
           VALUES (?, ?, 'email', ?, ?, ?, ?, 'planifie', ?, ?, ?, ?, ?, 'modele', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
          [c.id, companyId, i + 1, d.recipient, f.subject, f.body, due, c.segment ?? segmentFor(c.naf_code), camp?.name ?? (s.campaign.trim() || null), camp?.id ?? null, f.variant ?? `relance-${i + 1}`, c.campaign_id ? SEGMENT_TEMPLATE_VERSION : TEMPLATE_VERSION, guardJson({ errors: g.errors, fallback: [] })],
        );
        await createActivity(t, { type: 'relance', title: `Relance prospection n° ${i + 1} : ${displayName(c)}`, company_id: companyId, due_at: `${due}T09:00:00`, notes: "Le message de relance est prêt dans l'agent de prospection (onglet Messages)." });
      }
      // Séquence mixte : relances téléphoniques après l'email (si un numéro est connu).
      if (c.phone && s.call_followup_days.length) {
        const pending = await t.get<Draft>("SELECT * FROM outreach_drafts WHERE candidate_id = ? AND channel = 'appel' AND step = 0 AND status IN ('brouillon','approuve') ORDER BY id LIMIT 1", [c.id]);
        const days = s.call_followup_days.slice(0, 3);
        for (let i = 0; i < days.length; i++) {
          const due = workday(addDays(today(), days[i]));
          const f = buildCallFollowUp(m, i + 1, d.subject ?? '', today());
          if (i === 0 && pending) {
            // Le script d'appel déjà préparé devient la première relance téléphonique (pas de doublon).
            await t.run("UPDATE outreach_drafts SET step = ?, body = ?, recipient = COALESCE(recipient, ?), status = 'planifie', scheduled_for = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [f.step, f.body, c.phone, due, pending.id]);
          } else {
            await t.run("INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, status, scheduled_for) VALUES (?, ?, 'appel', ?, ?, NULL, ?, 'planifie', ?)", [c.id, companyId, f.step, c.phone, f.body, due]);
          }
          await createActivity(t, { type: 'relance', title: `Relance prospection : appel${i + 1 === days.length && days.length > 1 ? ' (dernier)' : ''} — ${displayName(c)}`, company_id: companyId, due_at: `${due}T10:00:00`, notes: `Appeler au ${c.phone}. Le script est prêt dans l'agent de prospection (onglet Appels).` });
        }
      }
    }
    await t.run("UPDATE prospect_candidates SET last_contact_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), purge_after = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [purgeDateFrom(today(), s.retention_months), c.id]);
  });
}

/**
 * Relances arrivées à échéance : elles passent dans la file de validation.
 * Envois suspendus : seuls les messages de rendez-vous passent. Jamais de relance
 * après une réponse, un rebond ou une opposition reçus dans la boîte mail.
 */
export async function releaseDueFollowUps(db: Db, todayIso = today()): Promise<number> {
  const s = await getSetting(db, 'prospecting');
  const stepFilter = s.sending_paused ? `AND outreach_drafts.step IN (${RDV_CONFIRM_STEP}, ${RDV_REMINDER_STEP})` : '';
  return (await db.run(
    `UPDATE outreach_drafts SET status = 'brouillon', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE status = 'planifie' AND scheduled_for <= ? ${stepFilter} AND EXISTS (
       SELECT 1 FROM prospect_candidates c WHERE c.id = outreach_drafts.candidate_id AND c.status = 'ajoute_crm'
         AND (c.outcome IS NULL OR (outreach_drafts.step IN (${RDV_CONFIRM_STEP}, ${RDV_REMINDER_STEP}) AND c.outcome IN ('rdv','interesse'))))
       AND (outreach_drafts.step IN (${RDV_CONFIRM_STEP}, ${RDV_REMINDER_STEP}) OR NOT EXISTS (
         SELECT 1 FROM inbox_messages im WHERE im.candidate_id = outreach_drafts.candidate_id AND (im.kind IN ('reponse','pas_interesse','stop') OR ${countedBounceSql('im')})))`,
    [todayIso],
  )).changes;
}

export type ReplyKind = 'interesse' | 'rdv' | 'pas_interesse' | 'stop';

export const REPLY_LABELS: Record<ReplyKind, string> = {
  interesse: 'Intéressé',
  rdv: 'Rendez-vous pris',
  pas_interesse: 'Pas intéressé',
  stop: 'Ne plus contacter (STOP)',
};

/** Réponse du prospect : les relances prévues sont annulées et le CRM est mis à jour. */
export async function recordReply(ctx: Ctx, candidateId: number, kind: ReplyKind, opts: { rdvAt?: string; note?: string } = {}): Promise<void> {
  const db = ctx.db;
  const c = await getCandidate(db, candidateId);
  assert(c, 'Prospect introuvable.');
  if (kind === 'rdv' && (!opts.rdvAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(opts.rdvAt))) throw new BusinessError('Indiquez la date et l\'heure du rendez-vous.');
  if (kind === 'stop') {
    const email = (await db.get<{ recipient: string | null }>("SELECT recipient FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND recipient IS NOT NULL ORDER BY id LIMIT 1", [candidateId]))?.recipient ?? c.email;
    if (email && !(await findOptout(db, { email }))) await addOptout(db, 'email', email, opts.note || 'Réponse STOP');
    else if (c.siren && !(await findOptout(db, { siren: c.siren }))) await addOptout(db, 'siren', c.siren, opts.note || 'Réponse STOP');
  }
  const companyId = c.company_id ?? (kind === 'stop' || kind === 'pas_interesse' ? null : await promoteCandidate(ctx, candidateId, { force: false }));
  await db.tx(async (t) => {
    await cancelPending(t, candidateId);
    await t.run("UPDATE prospect_candidates SET outcome = ?, outcome_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), last_contact_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [kind, candidateId]);
    await trackOutcome(t, candidateId, {
      replied: true,
      sentiment: kind === 'interesse' || kind === 'rdv' ? 'positif' : 'negatif',
      humanSentiment: true,
      optedOut: kind === 'stop',
      meetingAt: kind === 'rdv' ? opts.rdvAt : undefined,
    });
    if (!companyId) return;
    if (kind === 'interesse') {
      await createActivity(t, { type: 'note', title: 'Réponse positive à la prospection', notes: opts.note ?? null, company_id: companyId });
      await autoStatus(t, companyId, 'contacte', 'réponse positive');
    } else if (kind === 'rdv') {
      await createActivity(t, { type: 'rdv', title: `Rendez-vous découverte : ${displayName(c)}`, company_id: companyId, due_at: opts.rdvAt!.slice(0, 16) + ':00', duration_min: 30, notes: opts.note ?? null, priority: 'haute' });
      await autoStatus(t, companyId, 'rdv', 'rendez-vous pris');
    } else if (kind === 'pas_interesse') {
      await setCommercialStatus(t, companyId, 'perdu', { reason: 'Pas de besoin actuellement', source: 'agent' });
    } else {
      await setCommercialStatus(t, companyId, 'perdu', { reason: 'Opposition à la prospection (STOP)', source: 'agent' });
    }
  });
  if (kind === 'rdv' && companyId) await planRdvMessages(db, candidateId, opts.rdvAt!, { confirm: true });
}

/**
 * Rendez-vous pris : confirmation écrite (à valider tout de suite) et rappel
 * la veille (il passe dans « relances du jour » ce jour-là). Rien n'est envoyé
 * sans votre validation. Renvoie le nombre de messages préparés.
 */
export async function planRdvMessages(db: Db, candidateId: number, rdvAt: string, opts: { confirm: boolean; now?: Date } = { confirm: true }): Promise<number> {
  const s = await getSetting(db, 'prospecting');
  if (!s.rdv_reminders) return 0;
  const c = await getCandidate(db, candidateId);
  if (!c || !c.company_id) return 0;
  const to = (await db.get<{ recipient: string | null }>("SELECT recipient FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND status = 'envoye' AND recipient IS NOT NULL ORDER BY sent_at DESC LIMIT 1", [candidateId]))?.recipient ?? c.email;
  if (!to || (await findOptout(db, { siren: c.siren, email: to }))) return 0;
  // Un nouveau rendez-vous remplace les messages de rendez-vous non envoyés.
  await db.run(`UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE candidate_id = ? AND step IN (${RDV_CONFIRM_STEP}, ${RDV_REMINDER_STEP}) AND status IN ('planifie','brouillon','approuve')`, [candidateId]);
  const m = await messageContext(db, c);
  const now = opts.now ?? new Date();
  const rdvDay = rdvAt.slice(0, 10);
  let n = 0;
  if (new Date(rdvAt).getTime() <= now.getTime()) return 0;
  if (opts.confirm) {
    const f = buildRdvConfirmation(m, rdvAt);
    await db.run("INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, status) VALUES (?, ?, 'email', ?, ?, ?, ?, 'brouillon')", [c.id, c.company_id, f.step, to, f.subject, f.body]);
    n += 1;
  }
  const remindOn = workday(addDays(rdvDay, -1), -1);
  if (remindOn > today()) {
    const r = buildRdvReminder(m, rdvAt);
    // « demain » n'est exact que la veille : sinon, le jour est écrit en toutes lettres.
    const body = remindOn === addDays(rdvDay, -1) ? r.body : r.body.replace('nous avons rendez-vous demain, ', 'nous avons rendez-vous ').replace('À demain,', 'À bientôt,');
    const subject = remindOn === addDays(rdvDay, -1) ? r.subject : `Rappel : notre rendez-vous du ${rdvDay.split('-').reverse().join('/')}`;
    await db.run("INSERT INTO outreach_drafts (candidate_id, company_id, channel, step, recipient, subject, body, status, scheduled_for) VALUES (?, ?, 'email', ?, ?, ?, ?, 'planifie', ?)", [c.id, c.company_id, r.step, to, subject, body, remindOn]);
    n += 1;
  }
  return n;
}

export interface CandidateDetail {
  candidate: Candidate;
  executives: Executive[];
  score: ScoreResult | null;
  audit: Awaited<ReturnType<typeof loadAudit>>;
  drafts: Draft[];
  duplicates: DuplicateMatch[];
  settings: ProspectingSettings;
  /** Preuve et blocage de l'adresse email de la fiche. */
  address: (AddressCheck & { suppression: Suppression | null }) | null;
}

export async function candidateDetail(db: Db, id: number): Promise<CandidateDetail | null> {
  const c = await getCandidate(db, id);
  if (!c) return null;
  return {
    candidate: c,
    executives: executivesOf(c),
    score: scoreOf(c),
    audit: await loadAudit(db, id),
    drafts: await db.all<Draft>('SELECT * FROM outreach_drafts WHERE candidate_id = ? ORDER BY step, channel, id', [id]),
    duplicates: c.company_id ? [] : await crmDuplicatesFor(db, c),
    settings: await getSetting(db, 'prospecting'),
    address: c.email ? { ...(await addressEvidence(db, c.email, id)), suppression: await activeSuppression(db, c.email) } : null,
  };
}

/**
 * Conditions de Google Maps Platform : les données récupérées (téléphone,
 * site, note) ne sont pas conservées au-delà de 30 jours pour les prospects
 * que vous n'avez pas retenus ; seul l'identifiant Google est gardé.
 */
export async function clearStaleGoogleData(db: Db, now = new Date()): Promise<number> {
  const limit = new Date(now.getTime() - 30 * 86400000).toISOString();
  const rows = await db.all<{ id: number; phone: string | null; website: string | null; g: string }>(
    `SELECT id, phone, website, json_extract(extra, '$.google') AS g FROM prospect_candidates
     WHERE status <> 'ajoute_crm' AND json_extract(extra, '$.google.fetched_at') < ? AND json_extract(extra, '$.google.cleared') IS NULL`,
    [limit],
  );
  for (const r of rows) {
    const g = JSON.parse(r.g);
    await db.run(
      `UPDATE prospect_candidates SET phone = CASE WHEN ? THEN NULL ELSE phone END, website = CASE WHEN ? THEN NULL ELSE website END,
         website_status = CASE WHEN ? THEN 'inconnu' ELSE website_status END,
         extra = json_set(extra, '$.google', json(?)), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      [g.phone_from_google ? 1 : 0, g.website_from_google ? 1 : 0, g.website_from_google ? 1 : 0, JSON.stringify({ place_id: g.place_id, fetched_at: g.fetched_at, cleared: true }), r.id],
    );
  }
  return rows.length;
}

/** Emails pas encore envoyés qui peuvent être réécrits avec les modèles actuels. */
export async function pendingEmailRewrites(db: Db): Promise<{ first: number; followUps: number }> {
  const r = await db.get<{ first: number; follow: number }>(
    `SELECT SUM(CASE WHEN d.step = 0 THEN 1 ELSE 0 END) AS first, SUM(CASE WHEN d.step IN (1, 2) THEN 1 ELSE 0 END) AS follow
     FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
     WHERE d.channel = 'email' AND c.status != 'oppose' AND ((d.step = 0 AND d.status IN ('brouillon','approuve')) OR (d.step IN (1, 2) AND d.status IN ('planifie','brouillon','approuve')))`,
  );
  return { first: r?.first ?? 0, followUps: r?.follow ?? 0 };
}

/**
 * Réécrit, avec les modèles actuels, les emails pas encore envoyés : premiers
 * emails (brouillons ou validés, repassés en brouillon pour relecture) et
 * relances planifiées ou prêtes (dates inchangées). Rien n'est envoyé.
 * Les modifications faites à la main dans ces emails sont remplacées.
 */
export async function rewritePendingEmails(db: Db, opts: { ctx?: Ctx; onAiSkip?: (why: string) => void } = {}): Promise<{ first: number; followUps: number }> {
  const rows = await db.all<Draft>(
    `SELECT d.* FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
     WHERE d.channel = 'email' AND c.status != 'oppose' AND ((d.step = 0 AND d.status IN ('brouillon','approuve')) OR (d.step IN (1, 2) AND d.status IN ('planifie','brouillon','approuve')))
     ORDER BY d.candidate_id, d.step`,
  );
  const out = { first: 0, followUps: 0 };
  const ctxCache = new Map<number, MessageContext>();
  for (const d of rows) {
    const c = await getCandidate(db, d.candidate_id!);
    if (!c) continue;
    let m = ctxCache.get(c.id);
    if (!m) { m = await messageContext(db, c); ctxCache.set(c.id, m); }
    if (d.step === 0) {
      let subject: string;
      let body: string;
      const ai = opts.ctx && !c.campaign_id ? await aiDraftTexts(opts.ctx, m, m.google) : null;
      const camp = await campaignInfo(db, c);
      if (ai?.texts) {
        subject = ai.texts.email_subject;
        body = `${ai.texts.email_body}\n\nBien cordialement,\n${m.signature}\n\n—\n${optoutMention(m.company.trade_name || m.company.manager, m.company.email, c.email_source)}`;
      } else {
        if (ai?.skipped && ai.skipped !== 'IA désactivée') opts.onAiSkip?.(ai.skipped);
        const v = c.campaign_id ? ((d as { ab_variant?: string | null }).ab_variant === 'B' ? 'B' : (d as { ab_variant?: string | null }).ab_variant === 'A' ? 'A' : await abVariantFor(db, c.campaign_id, c.id)) : 'A';
        ({ subject, body } = firstEmailText(m, c, camp, v) as { subject: string; body: string });
        if (c.campaign_id) await db.run('UPDATE outreach_drafts SET ab_variant = ? WHERE id = ?', [v, d.id]);
      }
      await db.run("UPDATE outreach_drafts SET subject = ?, body = ?, status = 'brouillon', approved_at = NULL, generator = ?, prompt_version = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [subject, body, ai?.texts ? 'ia' : 'modele', ai?.texts ? AI_PROMPT_VERSION : c.campaign_id ? SEGMENT_TEMPLATE_VERSION : TEMPLATE_VERSION, d.id]);
      const g = await checkDraft(db, d.id);
      if (!g.ok && ai?.texts) {
        // Texte de l'IA refusé : modèle intégré à la place.
        const t = buildEmail(m);
        await db.run("UPDATE outreach_drafts SET subject = ?, body = ?, generator = 'modele_secours', prompt_version = ?, variant = ?, guard_errors = ? WHERE id = ?", [t.subject, t.body, TEMPLATE_VERSION, t.variant ?? null, JSON.stringify({ errors: [], fallback: g.errors }), d.id]);
        const g2 = await checkDraft(db, d.id);
        void g2;
      }
      out.first++;
    } else {
      const first = await db.get<{ subject: string | null }>("SELECT subject FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND step = 0 AND status = 'envoye' ORDER BY sent_at DESC LIMIT 1", [c.id]);
      const f = followUpText(m, c, d.step as 1 | 2, first?.subject ?? (d.subject ?? '').replace(/^re\s*:\s*/i, ''));
      await db.run("UPDATE outreach_drafts SET subject = ?, body = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [f.subject, f.body, d.id]);
      await checkDraft(db, d.id);
      out.followUps++;
    }
  }
  return out;
}
