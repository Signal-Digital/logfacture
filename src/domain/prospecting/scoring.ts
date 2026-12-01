/**
 * Score de potentiel commercial sur 100, calculé par une grille fixe et
 * lisible (aucune boîte noire) :
 * - besoin web (35) : absence de site, problèmes techniques, mobile, sécurité ;
 * - référencement (25) : défauts SEO ;
 * - capacité de l'entreprise (20) : effectif et ancienneté ;
 * - possibilité de la contacter (10) : email, téléphone, dirigeant connu ;
 * - adéquation à vos cibles (10) : secteurs où un site rapporte des clients.
 */
import type { Finding, Severity } from './audit';
import { nafSection } from './naf';

export interface ScorePart {
  key: 'besoin' | 'seo' | 'capacite' | 'contact' | 'adequation';
  label: string;
  points: number;
  max: number;
  reasons: string[];
}

export interface ScoreResult {
  total: number;
  parts: ScorePart[];
  summary: string;
}

export interface ScoreInput {
  websiteStatus: 'verifie' | 'trouve' | 'absent' | string;
  findings: Finding[];
  headcount: string | null;
  createdOn: string | null;
  nafCode: string | null;
  hasEmail: boolean;
  hasPhone: boolean;
  hasExecutive: boolean;
  today: string;
}

const WEIGHT: Record<Severity, number> = { critique: 12, important: 7, mineur: 3, info: 1 };
const SEO_WEIGHT: Record<Severity, number> = { critique: 12, important: 6, mineur: 3, info: 1 };

const HEADCOUNT_POINTS: Record<string, number> = { '00': 3, NN: 3, '01': 7, '02': 9, '03': 11, '11': 13, '12': 15, '21': 16, '22': 16, '31': 16 };
const SECTION_FIT: Record<string, number> = { F: 10, I: 10, G: 9, S: 9, M: 8, Q: 8, R: 8, C: 7, N: 7, L: 6, P: 6, H: 6, A: 5, E: 5, J: 3, K: 4 };

export function computeScore(i: ScoreInput): ScoreResult {
  const parts: ScorePart[] = [];
  // Besoin web
  const need: ScorePart = { key: 'besoin', label: 'Besoin web', points: 0, max: 35, reasons: [] };
  if (i.websiteStatus === 'absent') {
    need.points = 35;
    need.reasons.push('Aucun site Internet trouvé');
  } else if (i.websiteStatus === 'a_verifier') {
    need.points = 10;
    need.reasons.push('Site à vérifier (protégé contre les robots)');
  } else {
    for (const f of i.findings.filter((x) => x.category !== 'seo')) {
      need.points += WEIGHT[f.severity];
      if (f.severity === 'critique' || f.severity === 'important') need.reasons.push(f.message);
    }
    need.points = Math.min(35, need.points);
    if (!need.reasons.length) need.reasons.push(need.points ? 'Améliorations mineures' : 'Site en bon état');
  }
  parts.push(need);
  // SEO
  const seo: ScorePart = { key: 'seo', label: 'Référencement', points: 0, max: 25, reasons: [] };
  if (i.websiteStatus === 'absent') {
    seo.points = 15;
    seo.reasons.push('Absent des résultats Google faute de site');
  } else if (i.websiteStatus === 'a_verifier') {
    seo.points = 5;
    seo.reasons.push('Non analysé');
  } else {
    for (const f of i.findings.filter((x) => x.category === 'seo')) {
      seo.points += SEO_WEIGHT[f.severity];
      if (f.severity !== 'info') seo.reasons.push(f.message);
    }
    seo.points = Math.min(25, seo.points);
    if (!seo.reasons.length) seo.reasons.push('Bases du référencement en place');
  }
  parts.push(seo);
  // Capacité
  const cap: ScorePart = { key: 'capacite', label: "Capacité de l'entreprise", points: 0, max: 20, reasons: [] };
  const hc = i.headcount ?? '';
  cap.points += HEADCOUNT_POINTS[hc] ?? 5;
  cap.reasons.push(hc && HEADCOUNT_POINTS[hc] != null ? `Effectif (tranche ${hc})` : 'Effectif non renseigné');
  if (i.createdOn) {
    const years = (new Date(i.today).getTime() - new Date(i.createdOn).getTime()) / (365.25 * 86400000);
    const pts = years >= 3 ? 4 : years >= 1 ? 2 : 0;
    cap.points += pts;
    cap.reasons.push(`Créée il y a ${Math.floor(years)} an(s)`);
  }
  cap.points = Math.min(20, cap.points);
  parts.push(cap);
  // Contact
  const ct: ScorePart = { key: 'contact', label: 'Possibilité de contact', points: 0, max: 10, reasons: [] };
  if (i.hasEmail) { ct.points += 5; ct.reasons.push('Email professionnel publié'); }
  if (i.hasPhone) { ct.points += 3; ct.reasons.push('Téléphone publié'); }
  if (i.hasExecutive) { ct.points += 2; ct.reasons.push('Dirigeant identifié'); }
  if (!ct.reasons.length) ct.reasons.push('Aucune coordonnée publique trouvée');
  parts.push(ct);
  // Adéquation
  const fit: ScorePart = { key: 'adequation', label: 'Adéquation à vos cibles', points: 0, max: 10, reasons: [] };
  const sec = nafSection(i.nafCode);
  fit.points = SECTION_FIT[sec] ?? 5;
  fit.reasons.push(fit.points >= 8 ? 'Secteur où un site apporte directement des clients' : fit.points >= 6 ? 'Secteur favorable' : 'Secteur moins prioritaire');
  parts.push(fit);
  const total = Math.max(0, Math.min(100, parts.reduce((a, p) => a + p.points, 0)));
  const top = parts.filter((p) => p.points / p.max >= 0.6).map((p) => p.label.toLowerCase());
  const summary = total >= 70 ? `Prospect prioritaire${top.length ? ` (${top.join(', ')})` : ''}` : total >= 50 ? 'Bon potentiel' : total >= 35 ? 'Potentiel moyen' : 'Potentiel faible';
  return { total, parts, summary };
}
