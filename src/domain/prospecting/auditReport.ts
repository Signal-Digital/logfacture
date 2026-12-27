/**
 * Audit offert en PDF : contenu du rapport (note globale, notes par thème,
 * points forts, points à améliorer avec recommandations, chiffres clés,
 * invitation à prendre rendez-vous). Construit uniquement à partir de
 * l'audit déjà réalisé et d'informations publiques.
 */
import type { Ctx } from '../context';
import { BusinessError, assert } from '../context';
import { getAllSettings } from '../settings';
import { FINDINGS, SEVERITY_ORDER, exploitableFindings, loadAudit, type AuditData, type Finding, type FindingCategory, type Severity } from './audit';
import { getCandidate } from './candidates';
import { displayName, titleCase } from './sirene';
import { bytesToBase64 } from '@/lib/crypto';

export const ADVICE: Record<string, string> = {
  no_website: 'Créer un site simple et rapide (accueil, prestations, réalisations, contact) et une fiche Google à jour : c\'est la base pour être trouvé localement.',
  site_down: 'Vérifier l\'hébergement et le nom de domaine : chaque jour d\'indisponibilité fait perdre des contacts et pénalise le référencement.',
  no_https: 'Installer un certificat SSL (souvent gratuit chez l\'hébergeur) pour afficher le cadenas et rassurer vos visiteurs.',
  no_https_redirect: 'Rediriger automatiquement toutes les adresses en http vers https.',
  mixed_content: 'Charger toutes les images et scripts en https pour supprimer les avertissements du navigateur.',
  no_viewport: 'Rendre le site « responsive » : texte lisible et boutons utilisables sur téléphone, sans zoomer.',
  slow_server: 'Activer la mise en cache et vérifier l\'hébergement : visez une réponse en moins d\'une demi-seconde.',
  heavy_page: 'Compresser les images (format WebP) et alléger les scripts : la page doit peser moins de 2 Mo.',
  psi_perf_low: 'Optimiser images, polices et scripts pour améliorer le score mobile de Google (objectif : au-dessus de 80).',
  psi_seo_low: 'Corriger les points de base relevés par Google (titres, descriptions, liens, balises).',
  noindex: 'Retirer la consigne « noindex » de la page d\'accueil pour qu\'elle réapparaisse dans Google.',
  no_title: 'Ajouter un titre de page clair : « Votre métier à Votre ville | Votre entreprise ».',
  bad_title: 'Réécrire le titre en 50 à 60 caractères avec votre métier et votre ville.',
  no_meta_description: 'Rédiger une description de 140 à 160 caractères qui donne envie de cliquer depuis Google.',
  no_h1: 'Ajouter un titre principal (H1) qui dit ce que vous faites et où.',
  many_h1: 'Garder un seul titre principal (H1) par page et structurer le reste en sous-titres.',
  thin_content: 'Étoffer la page d\'accueil (300 mots et plus) : prestations, zone d\'intervention, points forts, avis.',
  no_local_signal: 'Mentionner votre ville et votre zone d\'intervention dans le titre et le texte.',
  img_alt: 'Décrire chaque image en quelques mots (texte alternatif) : utile pour Google et l\'accessibilité.',
  no_sitemap: 'Générer un plan du site (sitemap.xml) et le déclarer dans la Google Search Console.',
  no_structured_data: 'Ajouter des données structurées « LocalBusiness » (adresse, horaires, téléphone).',
  no_canonical: 'Déclarer l\'adresse de référence de chaque page (balise canonical).',
  no_lang: 'Déclarer la langue de la page (lang="fr").',
  old_copyright: 'Mettre à jour le contenu (actualités, réalisations, mentions) : un site daté inspire moins confiance.',
  outdated_cms: 'Mettre à jour le CMS, le thème et les extensions, et prévoir une maintenance régulière.',
  site_builder: 'Envisager un site sur mesure si vous visez un meilleur référencement ou des fonctionnalités avancées.',
  no_contact: 'Ajouter un formulaire de contact et un bouton d\'appel visibles sur toutes les pages.',
  no_legal: 'Publier une page de mentions légales (obligation légale pour tout site professionnel).',
  no_cookie_consent: 'Installer un bandeau de consentement aux cookies conforme aux recommandations de la CNIL.',
  no_favicon: 'Ajouter une icône de site (favicon) à vos couleurs.',
  google_few_reviews: 'Demander un avis à chaque client satisfait (lien direct, QR code sur vos factures).',
  google_low_rating: 'Répondre à tous les avis et solliciter les clients satisfaits pour rééquilibrer la note.',
  no_og: 'Ajouter un aperçu (image et texte) pour les partages sur Facebook et LinkedIn.',
};

export const THEMES: { key: string; label: string; categories: FindingCategory[] }[] = [
  { key: 'visibilite', label: 'Référencement Google', categories: ['seo'] },
  { key: 'mobile', label: 'Mobile et rapidité', categories: ['mobile', 'performance'] },
  { key: 'securite', label: 'Sécurité et conformité', categories: ['securite', 'legal'] },
  { key: 'contenu', label: 'Contenu et confiance', categories: ['contenu', 'technique'] },
];

const PENALTY: Record<Severity, number> = { critique: 30, important: 14, mineur: 6, info: 2 };

export function themeScore(findings: Finding[], categories: FindingCategory[]): number {
  const p = findings.filter((f) => categories.includes(f.category)).reduce((n, f) => n + PENALTY[f.severity], 0);
  return Math.max(5, Math.min(100, 100 - p));
}

export interface ReportModel {
  company: string;
  city: string | null;
  url: string | null;
  date: string;
  score: number;
  verdict: string;
  themes: { label: string; score: number }[];
  strengths: string[];
  issues: { severity: Severity; title: string; why: string; advice: string; evidence?: string }[];
  figures: { label: string; value: string }[];
  sender: { trade_name: string; manager: string; title: string; email: string; phone: string; website: string; siret: string; booking_url: string };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function strengthsOf(data: AuditData | null, findings: Finding[], google: { rating?: number | null; reviews?: number | null } | null): string[] {
  const has = (c: string) => findings.some((f) => f.code === c);
  const out: string[] = [];
  if (data) {
    if (data.https && !has('no_https')) out.push('Site sécurisé (HTTPS) : le cadenas rassure vos visiteurs.');
    if (data.mobile_viewport && !has('no_viewport')) out.push('Site prévu pour s\'afficher sur téléphone.');
    if (data.response_ms > 0 && data.response_ms < 800 && !has('slow_server')) out.push(`Serveur réactif (réponse en ${Math.round(data.response_ms)} ms).`);
    if (data.title && !has('no_title') && !has('bad_title')) out.push('Titre de page bien renseigné pour Google.');
    if (data.meta_description && !has('no_meta_description')) out.push('Description présente dans les résultats Google.');
    if (data.sitemap) out.push('Plan du site (sitemap) disponible pour Google.');
    if (!has('no_contact')) out.push('Contact facile depuis le site.');
    if (!has('no_legal')) out.push('Mentions légales présentes.');
    if (data.pagespeed?.performance != null && data.pagespeed.performance >= 80) out.push(`Bonne performance mobile selon Google (${data.pagespeed.performance}/100).`);
    if (data.pagespeed?.seo != null && data.pagespeed.seo >= 90) out.push(`Bases du référencement solides selon Google (${data.pagespeed.seo}/100).`);
  }
  if (google?.rating != null && google.reviews != null && google.rating >= 4.5 && google.reviews >= 10) out.push(`Excellente réputation Google : ${google.rating.toFixed(1)}/5 sur ${google.reviews} avis.`);
  return out.slice(0, 6);
}

export async function buildAuditReport(ctx: Ctx, candidateId: number): Promise<ReportModel> {
  const c = await getCandidate(ctx.db, candidateId);
  assert(c, 'Prospect introuvable.');
  const a = await loadAudit(ctx.db, candidateId);
  if (!a) throw new BusinessError("Aucun audit pour ce prospect : lancez d'abord l'analyse.");
  const s = await getAllSettings(ctx.db);
  let google: { rating?: number | null; reviews?: number | null } | null = null;
  try { google = JSON.parse(c.extra ?? '{}')?.google ?? null; } catch { google = null; }
  // Seuls les constats confirmés d'un site confirmé figurent dans un document remis au prospect.
  if (c.site_state !== 'confirme' && !(c.no_site_confirmed_at && a.findings.some((f) => f.code === 'no_website'))) {
    throw new BusinessError("Site non confirmé : confirmez d'abord le site (ou l'absence de site) dans la fiche du prospect avant de produire un audit à lui remettre.");
  }
  const findings = exploitableFindings(a.findings, c.site_state === 'confirme' ? 'confirme' : c.no_site_confirmed_at ? 'confirme' : null).sort((x, y) => SEVERITY_ORDER[y.severity] - SEVERITY_ORDER[x.severity]);
  const themes = THEMES.map((t) => ({ label: t.label, score: themeScore(findings, t.categories) }));
  const score = Math.round(themes.reduce((n, t) => n + t.score, 0) / themes.length);
  const verdict = score >= 80 ? 'Bonne base : quelques optimisations suffiront à gagner en visibilité.' : score >= 55 ? 'Des points importants freinent votre visibilité et vos demandes de contact.' : 'Plusieurs améliorations simples peuvent renforcer votre visibilité et faciliter les demandes de contact.';
  const d = a.data;
  const figures: { label: string; value: string }[] = [];
  if (d) {
    if (d.bytes) figures.push({ label: 'Poids de la page d\'accueil', value: `${(d.bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` });
    if (d.word_count && !d.partial) figures.push({ label: 'Texte sur la page d\'accueil', value: `${d.word_count} mots` });
    if (d.pagespeed?.performance != null) figures.push({ label: 'Performance mobile (Google)', value: `${d.pagespeed.performance}/100` });
    if (d.pagespeed?.seo != null) figures.push({ label: 'Référencement de base (Google)', value: `${d.pagespeed.seo}/100` });
    if (d.pagespeed?.lcp_ms != null) figures.push({ label: 'Affichage du contenu principal', value: `${(d.pagespeed.lcp_ms / 1000).toFixed(1).replace('.', ',')} s` });
    if (d.cms) figures.push({ label: 'Technologie du site', value: d.cms });
  }
  if (google?.rating != null) figures.push({ label: 'Note Google', value: `${google.rating.toFixed(1).replace('.', ',')}/5 (${google.reviews ?? 0} avis)` });
  return {
    company: (() => { const n = displayName(c); return n === n.toUpperCase() ? titleCase(n) : n; })(),
    city: c.city,
    url: d?.final_url || c.website || null,
    date: new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
    score,
    verdict,
    themes,
    // Points forts : seulement si rien (même non confirmé) ne les contredit, et jamais sur un audit partiel.
    strengths: d?.partial ? [] : strengthsOf(d, a.findings, google),
    issues: findings.filter((f) => FINDINGS[f.code]).slice(0, 8).map((f) => ({
      severity: f.severity, title: FINDINGS[f.code].label, why: `${cap(FINDINGS[f.code].pitch)}.`, advice: ADVICE[f.code] ?? '', evidence: f.evidence ?? undefined,
    })),
    figures,
    sender: {
      trade_name: s.company.trade_name, manager: s.company.manager, title: s.prospecting.sender_title, email: s.company.email, phone: s.company.phone,
      website: s.company.website, siret: s.company.siret, booking_url: s.prospecting.booking_url,
    },
  };
}

export function auditFileName(company: string): string {
  return `Audit offert - ${company.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`;
}

/** Génère le PDF (logo de l'entreprise s'il est défini). */
export async function renderAuditPdf(ctx: Ctx, candidateId: number): Promise<{ bytes: Uint8Array; filename: string; model: ReportModel }> {
  const model = await buildAuditReport(ctx, candidateId);
  const s = await getAllSettings(ctx.db);
  let logo: { bytes: Uint8Array; kind: 'png' | 'jpg' } | null = null;
  const path = s.company.logo_path;
  if (path && (await ctx.files.exists(path))) logo = { bytes: await ctx.files.read(path), kind: /\.jpe?g$/i.test(path) ? 'jpg' : 'png' };
  const { renderAuditReportPdf } = await import('@/pdf/auditReport');
  return { bytes: await renderAuditReportPdf(model, { logo }), filename: auditFileName(model.company), model };
}

/** Phrase ajoutée au premier email quand l'audit est joint. */
export const AUDIT_ATTACHED_LINE = "Je vous joins un court audit gratuit de votre présence en ligne (PDF) : vous y trouverez les points relevés et mes recommandations.";

export async function hasAudit(ctx: Ctx, candidateId: number): Promise<boolean> {
  return !!(await ctx.db.get('SELECT id FROM site_audits WHERE candidate_id = ? LIMIT 1', [candidateId]));
}

/** Envoie le premier email avec l'audit PDF en pièce jointe et le range dans les documents du client. */
export async function sendDraftWithAudit(ctx: Ctx, draftId: number): Promise<import('./smtp').SendResult> {
  const d = await ctx.db.get<{ candidate_id: number; step: number }>('SELECT candidate_id, step FROM outreach_drafts WHERE id = ?', [draftId]);
  assert(d, 'Message introuvable.');
  if (d.step === 0) throw new BusinessError("Pas de pièce jointe dans un premier email : l'audit peut être envoyé plus tard, à la demande du prospect.");
  const { bytes, filename, model } = await renderAuditPdf(ctx, d.candidate_id);
  const { sendDraftBySmtp } = await import('./smtp');
  const res = await sendDraftBySmtp(ctx, draftId, { attachments: [{ filename, content_b64: bytesToBase64(bytes), mime: 'application/pdf' }] });
  const c = await getCandidate(ctx.db, d.candidate_id);
  if (c?.company_id) {
    const { storeDocument } = await import('../documents');
    await storeDocument(ctx, { title: `Audit offert — ${model.company}`, docType: 'piece_jointe', fileName: filename, bytes, companyId: c.company_id });
  }
  return res;
}
