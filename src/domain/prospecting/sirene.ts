/**
 * Recherche des TPE et PME dans l'annuaire officiel des entreprises
 * (API publique « Recherche d'entreprises », base SIRENE / RNE, gratuite).
 *
 * La tournée parcourt les départements et les secteurs à tour de rôle
 * (curseur conservé), écarte les entreprises qui n'ont pas besoin de vos
 * services ou qui s'opposent à la prospection, et dépose les autres dans la
 * zone d'attente de l'agent (jamais directement dans le CRM).
 */
import type { Ctx } from '../context';
import type { ProspectingSettings } from '../settings';
import { findDuplicates } from '../companies';
import { today } from '@/lib/format';
import { agentFetch, SIRENE_API } from './net';
import { findOptout, purgeDateFrom } from './compliance';
import { hasExcludedKeyword, querySpecs, specMatches, zonesFor, type QuerySpec, type Zone } from './targeting';
import { ALL_DEPARTMENTS, COMPETITOR_NAF, SECTION_ROTATION, legalFormLabel, nafDivisionLabel } from './naf';

export interface SearchCursor {
  d: number;
  s: number;
  /** Tranche d'effectif (une à la fois : sinon l'annuaire renvoie d'abord les grands réseaux). */
  t: number;
  page: number;
  /** Empreinte du ciblage : si elle change, la rotation repart du début. */
  key?: string;
}

export interface CandidateDraft {
  siren: string;
  siret: string | null;
  name: string;
  enseigne: string | null;
  legal_form: string;
  naf_code: string | null;
  naf_label: string;
  headcount_range: string | null;
  created_on: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  department: string | null;
  latitude: number | null;
  longitude: number | null;
  executives: { first_name: string; last_name: string; role: string }[];
  is_individual: boolean;
  /** Derniers comptes publiés (annuaire), s'ils existent : jamais estimés. */
  finances?: { year: string; ca: number | null; resultat_net: number | null } | null;
  /** Qualification RGE (Reconnu garant de l'environnement). */
  rge?: boolean;
  /** Date de création de l'établissement le plus récent (siège compris). */
  etab_created_on?: string | null;
}

export interface MapOptions {
  /** Partenariats : agences web, logiciel et publicité ne sont pas écartées. */
  allowCompetitors?: boolean;
  /** Ancienneté minimale ignorée (le segment fixe sa propre période). */
  ignoreMinAge?: boolean;
}

export type SkipReason = 'hors_periode' | 'inactive' | 'diffusion' | 'naf_exclu' | 'concurrent' | 'trop_recent' | 'association' | 'reseau' | 'hors_zone' | 'mot_exclu' | 'hors_secteur' | 'deja_detecte' | 'deja_crm' | 'opposition';

export const SKIP_LABELS: Record<SkipReason, string> = {
  hors_periode: 'Hors de la période de création ciblée',
  inactive: 'Entreprise fermée',
  diffusion: 'Opposée à la prospection ou diffusion restreinte',
  naf_exclu: 'Activité exclue',
  concurrent: 'Concurrent (agence web, logiciel, publicité)',
  trop_recent: 'Entreprise trop récente',
  association: 'Association, fondation ou organisme public',
  reseau: 'Réseau ou franchise (plus de 3 établissements)',
  hors_zone: 'Siège hors de la zone ciblée',
  mot_exclu: 'Nom contenant un mot exclu',
  hors_secteur: 'Hors des secteurs ciblés',
  deja_detecte: 'Déjà détectée',
  deja_crm: 'Déjà dans votre CRM',
  opposition: "Sur votre liste d'opposition",
};

const SMALL = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'à', 'au', 'aux', 'en', 'sur', "d'", "l'"]);

/** « BOULANGERIE DU PORT » → « Boulangerie du Port » (les sigles courts restent en majuscules). */
export function titleCase(s: string): string {
  if (!s) return s;
  if (s !== s.toUpperCase()) return s.trim();
  return s
    .toLowerCase()
    .split(/(\s+|-|')/)
    .map((w, i) => {
      if (!w.trim() || w === '-' || w === "'") return w;
      if (i > 0 && SMALL.has(w)) return w;
      if (/^(sarl|sas|sasu|eurl|sa|sci|snc|selarl|sca|scop|gie)$/.test(w)) return w.toUpperCase();
      return w[0].toUpperCase() + w.slice(1);
    })
    .join('')
    .trim();
}

export function buildSearchUrl(s: ProspectingSettings, zoneArg: string | Zone, specArg: string | QuerySpec, page: number, tranche?: string): string {
  const zone: Zone = typeof zoneArg === 'string' ? { label: zoneArg, departement: zoneArg } : zoneArg;
  const spec: QuerySpec = typeof specArg === 'string' ? { section: specArg } : specArg;
  const p = new URLSearchParams({
    section_activite_principale: spec.section,
    etat_administratif: 'A',
    est_association: 'false',
    est_administration: 'false',
    est_collectivite_territoriale: 'false',
    per_page: '25',
    page: String(page),
  });
  if (zone.codesPostaux?.length) p.set('code_postal', zone.codesPostaux.join(','));
  else if (zone.departement) p.set('departement', zone.departement);
  if (spec.codes?.length) p.set('activite_principale', spec.codes.join(','));
  if (spec.q) p.set('q', spec.q);
  // Réponse complète (pas de mode « minimal ») : les indicateurs d'opposition à la prospection doivent toujours être présents.
  if (tranche) p.set('tranche_effectif_salarie', tranche);
  else if (s.headcount_ranges.length) p.set('tranche_effectif_salarie', s.headcount_ranges.join(','));
  return `${SIRENE_API}/search?${p.toString()}`;
}

function nafExcluded(code: string | null, excluded: string[]): boolean {
  if (!code) return false;
  return excluded.some((e) => (e.endsWith('.') || e.length < 6 ? code.startsWith(e) : code === e));
}

function monthsBetween(fromIso: string, toIso: string): number {
  const a = new Date(fromIso);
  const b = new Date(toIso);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}

/** Convertit un résultat de l'API ; renvoie le motif si l'entreprise doit être écartée. */
export function mapSireneResult(r: any, s: ProspectingSettings, todayIso: string, opts: MapOptions = {}): CandidateDraft | SkipReason {
  if (r.etat_administratif && r.etat_administratif !== 'A') return 'inactive';
  // Prudence : sans indicateur de diffusion explicite, l'entreprise est écartée.
  if (r.opposition_diffusion_commerciale === true || r.statut_diffusion !== 'O') return 'diffusion';
  const siege = r.siege ?? {};
  if (siege.statut_diffusion_etablissement && siege.statut_diffusion_etablissement !== 'O') return 'diffusion';
  if (siege.etat_administratif && siege.etat_administratif !== 'A') return 'inactive';
  const c = r.complements ?? {};
  const nj = String(r.nature_juridique ?? '');
  // 7 : personnes morales de droit public ; 8 : sécurité sociale, mutuelles ; 9 : associations, fondations.
  if (c.est_association || c.est_administration || c.est_service_public || c.collectivite_territoriale || /^[789]/.test(nj)) return 'association';
  if (Number(r.nombre_etablissements_ouverts ?? 1) > 3) return 'reseau';
  if (s.zone_mode === 'rayon' && s.zone_postal_codes.length) {
    if (siege.code_postal && !s.zone_postal_codes.includes(String(siege.code_postal))) return 'hors_zone';
  } else if (s.departments.length && siege.departement && !s.departments.includes(String(siege.departement))) return 'hors_zone';
  const nameForKw = `${r.nom_complet ?? r.nom_raison_sociale ?? ''} ${siege.nom_commercial ?? ''} ${(siege.liste_enseignes ?? []).join(' ')}`;
  if (s.excluded_keywords?.length && hasExcludedKeyword(nameForKw, s.excluded_keywords)) return 'mot_exclu';
  const naf: string | null = r.activite_principale ?? siege.activite_principale ?? null;
  if (naf && COMPETITOR_NAF.includes(naf) && !opts.allowCompetitors) return 'concurrent';
  if (nafExcluded(naf, s.excluded_naf)) return 'naf_exclu';
  const created: string | null = r.date_creation ?? siege.date_creation ?? null;
  if (created && !opts.ignoreMinAge && s.min_company_age_months > 0 && monthsBetween(created, todayIso) < s.min_company_age_months) return 'trop_recent';
  const enseigne: string | null = (siege.liste_enseignes?.[0] ?? siege.nom_commercial ?? null) || null;
  const legal = nj;
  const executives = (Array.isArray(r.dirigeants) ? r.dirigeants : [])
    .filter((d: any) => d.type_dirigeant === 'personne physique' && d.nom && !/PROT[ÉE]G[ÉE]/i.test(`${d.nom} ${d.prenoms ?? ''}`))
    .slice(0, 3)
    .map((d: any) => ({ first_name: titleCase(String(d.prenoms ?? '').split(/[\s,]+/)[0] ?? ''), last_name: titleCase(String(d.nom)), role: String(d.qualite ?? '') }));
  const lat = Number(siege.latitude);
  const lon = Number(siege.longitude);
  return {
    siren: String(r.siren),
    siret: siege.siret ?? null,
    name: titleCase(String(r.nom_complet ?? r.nom_raison_sociale ?? r.siren).replace(/\s*\(.*\)\s*$/, '')),
    enseigne: enseigne ? titleCase(enseigne) : null,
    legal_form: legalFormLabel(legal),
    naf_code: naf,
    naf_label: nafDivisionLabel(naf),
    headcount_range: r.tranche_effectif_salarie ?? siege.tranche_effectif_salarie ?? null,
    created_on: created,
    address: siege.adresse ?? null,
    postal_code: siege.code_postal ?? null,
    city: siege.libelle_commune ? titleCase(siege.libelle_commune) : null,
    department: siege.departement ?? null,
    latitude: Number.isFinite(lat) && siege.latitude ? lat : null,
    longitude: Number.isFinite(lon) && siege.longitude ? lon : null,
    executives,
    is_individual: legal === '1000' || c.est_entrepreneur_individuel === true,
    finances: latestFinances(r.finances),
    rge: c.est_rge === true,
    etab_created_on: latestEstablishment(r),
  };
}

/** Derniers comptes publiés (chiffre d'affaires, résultat net). */
export function latestFinances(f: any): CandidateDraft['finances'] {
  if (!f || typeof f !== 'object') return null;
  const years = Object.keys(f).filter((y) => /^\d{4}$/.test(y)).sort();
  const y = years[years.length - 1];
  if (!y) return null;
  const ca = Number(f[y]?.ca);
  const rn = Number(f[y]?.resultat_net);
  return { year: y, ca: Number.isFinite(ca) && f[y]?.ca != null ? ca : null, resultat_net: Number.isFinite(rn) && f[y]?.resultat_net != null ? rn : null };
}

/** Date de création la plus récente parmi les établissements ouverts connus (siège et établissements trouvés). */
function latestEstablishment(r: any): string | null {
  const dates: string[] = [];
  const push = (e: any) => { if (e?.date_creation && (!e.etat_administratif || e.etat_administratif === 'A')) dates.push(String(e.date_creation)); };
  push(r.siege);
  for (const e of Array.isArray(r.matching_etablissements) ? r.matching_etablissements : []) push(e);
  return dates.sort().pop() ?? null;
}

/** Nom affiché (enseigne si elle existe). */
export function displayName(c: { name: string; enseigne?: string | null }): string {
  return c.enseigne && c.enseigne.length >= 3 ? c.enseigne : c.name;
}

export interface DiscoveryStats {
  requests: number;
  seen: number;
  added: number;
  skipped: Partial<Record<SkipReason, number>>;
  exhausted: boolean;
}

async function getCursor(ctx: Ctx): Promise<{ id: number; cursor: SearchCursor }> {
  let row = await ctx.db.get<{ id: number; cursor: string }>("SELECT id, cursor FROM prospect_searches WHERE name = 'Tournée automatique' ORDER BY id LIMIT 1");
  if (!row) {
    const r = await ctx.db.run("INSERT INTO prospect_searches (name, criteria) VALUES ('Tournée automatique', '{}')");
    row = { id: r.lastInsertId, cursor: '{}' };
  }
  let c: Partial<SearchCursor> = {};
  try {
    c = JSON.parse(row.cursor);
  } catch {
    c = {};
  }
  return { id: row.id, cursor: { d: c.d ?? 0, s: c.s ?? 0, t: c.t ?? 0, page: c.page ?? 1, key: c.key } };
}

/** Insère une entreprise dans la zone d'attente si elle n'y est pas déjà, ni dans le CRM, ni en opposition. */
export async function addCandidate(ctx: Ctx, d: CandidateDraft, source: string, s: ProspectingSettings, searchId: number | null = null, camp?: { id: number; family: string; segment: string }): Promise<number | SkipReason> {
  const db = ctx.db;
  if (await db.get('SELECT id FROM prospect_candidates WHERE siren = ?', [d.siren])) return 'deja_detecte';
  if (await findOptout(db, { siren: d.siren })) return 'opposition';
  const dups = await findDuplicates(db, { name: displayName(d), siret: d.siret ?? undefined });
  const sameCity = (c: { city: string | null; postal_code: string | null }) => (d.postal_code && c.postal_code === d.postal_code) || (d.city && c.city && c.city.toLowerCase() === d.city.toLowerCase());
  const dup = dups.find((m) => m.reasons.some((r) => r.startsWith('Même SIRE')) || (m.reasons.includes('Même nom') && sameCity(m.company)));
  if (!dup && d.enseigne) {
    const byLegal = await findDuplicates(db, { name: d.name });
    if (byLegal.some((m) => m.reasons.includes('Même nom') && sameCity(m.company))) return 'deja_crm';
  }
  if (dup) return 'deja_crm';
  const extra: Record<string, unknown> = { is_individual: d.is_individual };
  if (d.finances) extra.finances = d.finances;
  if (d.rge) extra.rge = true;
  if (d.etab_created_on) extra.etab_created_on = d.etab_created_on;
  const r = await db.run(
    `INSERT INTO prospect_candidates (siren, siret, name, enseigne, legal_form, naf_code, naf_label, headcount_range, created_on, address, postal_code, city, department,
       latitude, longitude, executives, source, source_ref, search_id, purge_after, extra, campaign_id, family, segment)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      d.siren, d.siret, d.name, d.enseigne, d.legal_form, d.naf_code, d.naf_label, d.headcount_range, d.created_on, d.address, d.postal_code, d.city, d.department,
      d.latitude, d.longitude, JSON.stringify(d.executives), source, `https://annuaire-entreprises.data.gouv.fr/entreprise/${d.siren}`, searchId,
      purgeDateFrom(today(), s.retention_months), JSON.stringify(extra), camp?.id ?? null, camp?.family ?? null, camp?.segment ?? null,
    ],
  );
  return r.lastInsertId;
}

export function targetingKey(s: ProspectingSettings): string {
  return JSON.stringify([s.zone_mode, s.zone_mode === 'rayon' ? s.zone_postal_codes.length + (s.zone_city?.code ?? '') + s.zone_radius_km : s.departments, s.sectors ?? [], s.headcount_ranges]);
}

/**
 * Cherche de nouvelles entreprises jusqu'à en avoir ajouté `target`.
 * Le curseur avance de page en page, puis de secteur en secteur et de département en département.
 */
export async function discoverCompanies(
  ctx: Ctx,
  s: ProspectingSettings,
  target: number,
  opts: { maxRequests?: number; onProgress?: (msg: string) => void; shouldStop?: () => boolean } = {},
): Promise<DiscoveryStats> {
  if (target <= 0) return { requests: 0, seen: 0, added: 0, skipped: {}, exhausted: false };
  const { id: searchId, cursor } = await getCursor(ctx);
  const stats = await runDiscovery(ctx, {
    zones: zonesFor(s, ALL_DEPARTMENTS),
    specs: querySpecs(s.sectors ?? [], SECTION_ROTATION),
    tranches: s.headcount_ranges.length ? s.headcount_ranges : [''],
    cursor,
    key: targetingKey(s),
    s,
    handle: async (r, spec) => {
      const naf = r.activite_principale ?? r.siege?.activite_principale ?? null;
      const mapped = specMatches(spec, naf) ? mapSireneResult(r, s, today()) : 'hors_secteur';
      return typeof mapped === 'string' ? mapped : addCandidate(ctx, mapped, 'Annuaire des entreprises', s, searchId);
    },
  }, target, opts);
  await ctx.db.run("UPDATE prospect_searches SET cursor = ?, last_run_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [JSON.stringify(cursor), searchId]);
  return stats;
}

export interface DiscoveryPlan {
  zones: Zone[];
  specs: QuerySpec[];
  /** Tranches d'effectif interrogées une à une ('' : sans filtre). */
  tranches: string[];
  /** Curseur (modifié sur place, à enregistrer par l'appelant). */
  cursor: SearchCursor;
  /** Empreinte du ciblage : si elle change, la rotation repart du début. */
  key: string;
  s: ProspectingSettings;
  /** Traite une entreprise renvoyée par l'annuaire : identifiant ajouté, ou motif d'exclusion. */
  handle: (r: any, spec: QuerySpec) => Promise<number | SkipReason>;
}

/** Parcours de l'annuaire (zones × secteurs × tranches × pages) jusqu'à `target` entreprises ajoutées. */
export async function runDiscovery(
  ctx: Ctx,
  plan: DiscoveryPlan,
  target: number,
  opts: { maxRequests?: number; onProgress?: (msg: string) => void; shouldStop?: () => boolean } = {},
): Promise<DiscoveryStats> {
  const stats: DiscoveryStats = { requests: 0, seen: 0, added: 0, skipped: {}, exhausted: false };
  if (target <= 0) return stats;
  const { zones: depts, specs: sections, tranches, cursor, s } = plan;
  if (!depts.length || !sections.length) { stats.exhausted = true; return stats; }
  if (cursor.key !== plan.key) Object.assign(cursor, { d: 0, s: 0, t: 0, page: 1, key: plan.key });
  const maxRequests = opts.maxRequests ?? 40;
  const MAX_PAGE = 20; // 500 entreprises par département et secteur, puis on passe au suivant
  const totalCombos = depts.length * sections.length * tranches.length;
  let combosTried = 0;
  const advance = () => {
    cursor.page = 1;
    cursor.t += 1;
    if (cursor.t >= tranches.length) {
      cursor.t = 0;
      cursor.s += 1;
      if (cursor.s >= sections.length) {
        cursor.s = 0;
        cursor.d = (cursor.d + 1) % depts.length;
      }
    }
    combosTried += 1;
  };
  if (cursor.d >= depts.length) cursor.d = 0;
  if (cursor.s >= sections.length) cursor.s = 0;
  if (cursor.t >= tranches.length) cursor.t = 0;
  while (stats.added < target && stats.requests < maxRequests && !opts.shouldStop?.()) {
    if (combosTried >= totalCombos) {
      stats.exhausted = true;
      break;
    }
    const zone = depts[cursor.d];
    const spec = sections[cursor.s];
    const tranche = tranches[cursor.t] || undefined;
    opts.onProgress?.(`Annuaire : ${zone.label}, secteur ${spec.section}${spec.codes ? ` (${spec.codes.length} activités)` : ''}${spec.q ? ` « ${spec.q} »` : ''}${tranche ? `, effectif ${tranche}` : ''}, page ${cursor.page}`);
    const url = buildSearchUrl(s, zone, spec, cursor.page, tranche);
    let res = await agentFetch(ctx, { url, headers: { accept: 'application/json' }, min_interval_ms: 400, timeout_ms: 20000 }, 'Recherche d\'entreprises');
    stats.requests += 1;
    if (res.status === 429) {
      // L'annuaire demande de ralentir : on attend (Retry-After, 10 s au plus) puis on réessaie une fois.
      const wait = Math.min(10, Math.max(1, Number(res.headers['retry-after']) || 3));
      opts.onProgress?.(`L'annuaire demande de ralentir : nouvelle tentative dans ${wait} s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      res = await agentFetch(ctx, { url, headers: { accept: 'application/json' }, min_interval_ms: 400, timeout_ms: 20000 }, 'Recherche d\'entreprises');
      stats.requests += 1;
    }
    if (res.status === 429) {
      opts.onProgress?.("L'annuaire limite le nombre de requêtes : reprise lors de la prochaine tournée.");
      break;
    }
    if (res.status === 400 || res.status === 404) {
      advance();
      continue;
    }
    if (res.status !== 200) throw new Error(`L'annuaire des entreprises a répondu avec le code ${res.status}.`);
    let json: any;
    try {
      json = JSON.parse(res.body);
    } catch {
      throw new Error("Réponse illisible de l'annuaire des entreprises.");
    }
    const results: any[] = Array.isArray(json.results) ? json.results : [];
    let consumed = 0;
    for (const r of results) {
      if (stats.added >= target) break;
      consumed += 1;
      stats.seen += 1;
      const out = await plan.handle(r, spec);
      if (typeof out === 'string') stats.skipped[out] = (stats.skipped[out] ?? 0) + 1;
      else stats.added += 1;
    }
    const totalPages = Number(json.total_pages ?? 0);
    if (consumed < results.length) break; // objectif atteint en cours de page : on reprendra cette page
    if (!results.length || cursor.page >= totalPages || cursor.page >= MAX_PAGE) advance();
    else cursor.page += 1;
  }
  return stats;
}
