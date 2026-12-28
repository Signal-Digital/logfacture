/**
 * Tableau de bord micro-entrepreneur : chiffre d'affaires encaissé (base
 * de la déclaration URSSAF), échéances de déclaration, cotisations
 * estimées et suivi des plafonds (micro-entreprise, franchise de TVA).
 *
 * Les taux et seuils sont des valeurs de référence modifiables : ils
 * évoluent chaque année, à vérifier sur autoentrepreneur.urssaf.fr et
 * impots.gouv.fr. Aucun calcul n'est transmis à un tiers.
 */
import type { Db } from '@/lib/db';
import { getAllSettings } from './settings';
import { today } from '@/lib/format';

export type MicroActivity = '' | 'bnc' | 'bic_services' | 'bic_vente';

export interface MicroSettings {
  activity: MicroActivity;
  periodicity: 'mensuelle' | 'trimestrielle';
  /** Taux global de cotisations sociales (%), modifiable. */
  contribution_rate: number;
  /** Contribution à la formation professionnelle (%). */
  cfp_rate: number;
  versement_liberatoire: boolean;
  vl_rate: number;
  /** Réduction ACRE en cours (fin de période, AAAA-MM-JJ) : taux réduit de moitié jusqu'à cette date. */
  acre_until: string;
  micro_ceiling_cents: number;
  vat_threshold_cents: number;
  vat_threshold_major_cents: number;
  /** Année des valeurs de référence (pour rappeler de les vérifier). */
  rates_year: number;
}

/**
 * Valeurs de référence (à vérifier chaque année, voir docs/v2/REGLEMENTAIRE.md) :
 * - plafonds de la micro-entreprise 2026-2028 : 83 600 € (services, BIC et BNC),
 *   203 100 € (vente, hébergement) ;
 * - franchise en base de TVA : 37 500 € / 41 250 € (services), 85 000 € / 93 500 € (vente) ;
 * - cotisations 2026 : 26,1 % (BNC, SSI), 21,2 % (BIC services), 12,3 % (vente).
 * Le classement BNC ou BIC n'est jamais supposé : il est choisi par l'utilisateur.
 */
export const MICRO_PRESETS: Record<Exclude<MicroActivity, ''>, { label: string; rate: number; cfp: number; vl: number; ceiling: number; vat: number; vatMajor: number }> = {
  bnc: { label: 'Prestations de services libérales (BNC)', rate: 26.1, cfp: 0.2, vl: 2.2, ceiling: 8_360_000, vat: 3_750_000, vatMajor: 4_125_000 },
  bic_services: { label: 'Prestations de services commerciales ou artisanales (BIC)', rate: 21.2, cfp: 0.3, vl: 1.7, ceiling: 8_360_000, vat: 3_750_000, vatMajor: 4_125_000 },
  bic_vente: { label: 'Vente de marchandises, hébergement (BIC)', rate: 12.3, cfp: 0.1, vl: 1.0, ceiling: 20_310_000, vat: 8_500_000, vatMajor: 9_350_000 },
};


export interface Period {
  key: string;
  label: string;
  start: string;
  end: string;
  deadline: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m : 1-12
const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Période de déclaration contenant la date. Échéance : dernier jour du mois suivant la période. */
export function periodOf(date: string, periodicity: MicroSettings['periodicity']): Period {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const [m0, m1] = periodicity === 'mensuelle' ? [m, m] : [Math.floor((m - 1) / 3) * 3 + 1, Math.floor((m - 1) / 3) * 3 + 3];
  const dy = m1 === 12 ? y + 1 : y;
  const dm = m1 === 12 ? 1 : m1 + 1;
  return {
    key: periodicity === 'mensuelle' ? `${y}-${pad(m)}` : `${y}-T${(m0 + 2) / 3}`,
    label: periodicity === 'mensuelle' ? `${MONTHS[m - 1]} ${y}` : `${(m0 + 2) / 3}${m0 === 1 ? 'er' : 'e'} trimestre ${y}`,
    start: `${y}-${pad(m0)}-01`,
    end: `${y}-${pad(m1)}-${pad(lastDay(y, m1))}`,
    deadline: `${dy}-${pad(dm)}-${pad(lastDay(dy, dm))}`,
  };
}

export function previousPeriod(p: Period, periodicity: MicroSettings['periodicity']): Period {
  const d = new Date(`${p.start}T12:00:00Z`);
  d.setUTCDate(0);
  return periodOf(d.toISOString().slice(0, 10), periodicity);
}

export function daysUntil(date: string, from = today()): number {
  return Math.round((new Date(`${date}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000);
}

/** Encaissements (hors TVA si vous la facturez) entre deux dates incluses. */
export async function cashIn(db: Db, start: string, end: string): Promise<number> {
  const r = await db.get<{ n: number }>(
    `SELECT COALESCE(SUM(CASE WHEN i.total_ttc_cents > 0 THEN CAST(ROUND(p.amount_cents * 1.0 * i.total_ht_cents / i.total_ttc_cents) AS INTEGER) ELSE p.amount_cents END), 0) AS n
     FROM payments p JOIN invoices i ON i.id = p.invoice_id
     WHERE substr(p.paid_at, 1, 10) BETWEEN ? AND ? AND i.status <> 'annulee'`,
    [start, end],
  );
  return r?.n ?? 0;
}

export function contributionRate(s: MicroSettings, at = today()): number {
  const social = s.acre_until && at <= s.acre_until ? s.contribution_rate / 2 : s.contribution_rate;
  return social + s.cfp_rate + (s.versement_liberatoire ? s.vl_rate : 0);
}

export function estimateContributions(revenueCents: number, s: MicroSettings, at = today()): number {
  return Math.round((revenueCents * contributionRate(s, at)) / 100);
}

export interface MicroAlert {
  level: 'info' | 'warning' | 'danger';
  text: string;
}

export interface MicroBoard {
  settings: MicroSettings;
  configured: boolean;
  franchise: boolean;
  current: Period & { revenue: number; contributions: number };
  toDeclare: (Period & { revenue: number; contributions: number; days: number; declared: boolean }) | null;
  month: number;
  year: number;
  yearContributions: number;
  yearNet: number;
  months: { key: string; label: string; revenue: number }[];
  ceilingPct: number;
  vatPct: number | null;
  alerts: MicroAlert[];
}

export async function declaredPeriods(db: Db): Promise<string[]> {
  const r = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_micro_declared'");
  try { return r ? JSON.parse(r.value) : []; } catch { return []; }
}

export async function setDeclared(db: Db, key: string, declared: boolean): Promise<void> {
  const list = new Set(await declaredPeriods(db));
  if (declared) list.add(key); else list.delete(key);
  await db.run("INSERT INTO settings (key, value) VALUES ('_micro_declared', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify([...list].sort())]);
}

/** Plafonds des années 2023-2025 encore enregistrés dans les réglages → valeurs applicables 2026-2028. */
const LEGACY_CEILINGS: Record<number, number> = { 7_770_000: 8_360_000, 18_870_000: 20_310_000 };

export async function microBoard(db: Db, at = today()): Promise<MicroBoard> {
  const all = await getAllSettings(db);
  let s = all.micro;
  const legacy = Number(at.slice(0, 4)) >= 2026 && Number(at.slice(0, 4)) <= 2028 ? LEGACY_CEILINGS[s.micro_ceiling_cents] : undefined;
  // Affichage seulement : les réglages enregistrés ne sont pas réécrits sans action de l'utilisateur.
  if (legacy) s = { ...s, micro_ceiling_cents: legacy };
  const franchise = all.vat.regime === 'franchise';
  const y = Number(at.slice(0, 4));
  const cur = periodOf(at, s.periodicity);
  const curRev = await cashIn(db, cur.start, cur.end);
  const prev = previousPeriod(cur, s.periodicity);
  const declared = await declaredPeriods(db);
  const prevRev = await cashIn(db, prev.start, prev.end);
  const days = daysUntil(prev.deadline, at);
  const toDeclare = days >= -60 ? { ...prev, revenue: prevRev, contributions: estimateContributions(prevRev, s, prev.end), days, declared: declared.includes(prev.key) } : null;
  const month = await cashIn(db, `${at.slice(0, 7)}-01`, at);
  const year = await cashIn(db, `${y}-01-01`, `${y}-12-31`);
  // Cotisations de l'année : période par période (ACRE éventuelle prise en compte à la fin de chaque période).
  let yearContributions = 0;
  for (let m = 1; m <= 12; m += s.periodicity === 'mensuelle' ? 1 : 3) {
    const p = periodOf(`${y}-${pad(m)}-01`, s.periodicity);
    if (p.start > at) break;
    yearContributions += estimateContributions(await cashIn(db, p.start, p.end), s, p.end);
  }
  const months: MicroBoard['months'] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, Number(at.slice(5, 7)) - 1 - i, 1));
    const yy = d.getUTCFullYear();
    const mm = d.getUTCMonth() + 1;
    months.push({ key: `${yy}-${pad(mm)}`, label: `${SHORT[mm - 1]}${mm === 1 || i === 11 ? ` ${String(yy).slice(2)}` : ''}`, revenue: await cashIn(db, `${yy}-${pad(mm)}-01`, `${yy}-${pad(mm)}-${pad(lastDay(yy, mm))}`) });
  }
  const ceilingPct = s.micro_ceiling_cents ? (year / s.micro_ceiling_cents) * 100 : 0;
  const vatPct = franchise && s.vat_threshold_cents ? (year / s.vat_threshold_cents) * 100 : null;
  const alerts: MicroAlert[] = [];
  if (!s.activity) alerts.push({ level: 'warning', text: "Indiquez votre type d'activité (BNC ou BIC) dans les réglages : le taux de cotisations en dépend." });
  if (legacy) alerts.push({ level: 'info', text: `Plafond 2026-2028 appliqué : ${(legacy / 100).toLocaleString('fr-FR')} € (vos réglages contiennent encore l'ancien plafond ${(all.micro.micro_ceiling_cents / 100).toLocaleString('fr-FR')} € ; enregistrez la nouvelle valeur dans les réglages).` });
  if (s.rates_year < y) alerts.push({ level: 'warning', text: `Taux et seuils saisis pour ${s.rates_year} : vérifiez les valeurs ${y} sur autoentrepreneur.urssaf.fr.` });
  if (toDeclare && !toDeclare.declared) {
    if (days < 0) alerts.push({ level: 'danger', text: `Déclaration du ${toDeclare.label} : échéance dépassée depuis ${-days} jour(s). Déclarez au plus vite sur autoentrepreneur.urssaf.fr (même à 0 €).` });
    else if (days <= 15) alerts.push({ level: 'warning', text: `Déclaration du ${toDeclare.label} à faire avant le ${toDeclare.deadline.split('-').reverse().join('/')} (dans ${days} jour(s)), même si le chiffre d'affaires est nul.` });
  }
  if (vatPct != null) {
    if (year > s.vat_threshold_major_cents) alerts.push({ level: 'danger', text: 'Seuil majoré de la franchise de TVA dépassé : la TVA est due dès le jour du dépassement. Contactez votre service des impôts.' });
    else if (year > s.vat_threshold_cents) alerts.push({ level: 'danger', text: 'Seuil de franchise de TVA dépassé : vous deviendrez redevable de la TVA (vérifiez les règles applicables à votre situation).' });
    else if (vatPct >= 80) alerts.push({ level: 'warning', text: `Vous atteignez ${Math.round(vatPct)} % du seuil de franchise de TVA.` });
  }
  if (ceilingPct >= 100) alerts.push({ level: 'danger', text: 'Plafond de chiffre d\'affaires de la micro-entreprise dépassé cette année : renseignez-vous sur les conséquences (deux années consécutives = sortie du régime).' });
  else if (ceilingPct >= 80) alerts.push({ level: 'warning', text: `Vous atteignez ${Math.round(ceilingPct)} % du plafond de la micro-entreprise.` });
  if (Number(at.slice(5, 7)) >= 11 && Number(at.slice(5, 7)) <= 12 && at.slice(5) <= '12-15') alerts.push({ level: 'info', text: 'Cotisation foncière des entreprises (CFE) : paiement avant le 15 décembre (sauf année de création). Avis sur impots.gouv.fr, espace professionnel.' });
  return {
    settings: s, configured: !!s.activity, franchise,
    current: { ...cur, revenue: curRev, contributions: estimateContributions(curRev, s, at) },
    toDeclare, month, year, yearContributions, yearNet: year - yearContributions, months, ceilingPct, vatPct, alerts,
  };
}
