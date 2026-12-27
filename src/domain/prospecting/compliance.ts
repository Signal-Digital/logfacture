/**
 * RGPD du module de prospection.
 *
 * - Liste d'opposition : une entreprise (SIREN), un domaine ou une adresse
 *   email qui a demandé à ne plus être sollicitée n'est plus jamais
 *   proposée, et les messages en attente qui la visent sont annulés.
 *   Les fiches du CRM correspondantes sont SIGNALÉES, jamais modifiées.
 * - Durée de conservation : un prospect non converti est proposé à la purge
 *   après la durée configurée (36 mois par défaut, référence CNIL) ; la
 *   suppression n'a lieu que sur action de l'utilisateur.
 */
import type { Db } from '@/lib/db';
import { addMonths } from '@/lib/format';
import { BusinessError } from '../context';
import { logEvent } from '../audit';
import { domainOf } from '../companies';

export type OptoutKind = 'siren' | 'domaine' | 'email';

export const OPTOUT_KINDS: { key: OptoutKind; label: string }[] = [
  { key: 'email', label: 'Adresse email' },
  { key: 'domaine', label: 'Domaine (site ou emails)' },
  { key: 'siren', label: 'Entreprise (SIREN)' },
];

export interface OptoutRow {
  id: number;
  kind: OptoutKind;
  value: string;
  reason: string | null;
  created_at: string;
}

export function normalizeOptout(kind: OptoutKind, raw: string): string {
  const v = raw.trim();
  if (kind === 'email') {
    const e = v.toLowerCase().replace(/^mailto:/, '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new BusinessError('Adresse email invalide.');
    return e;
  }
  if (kind === 'domaine') {
    const d = domainOf(v);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) throw new BusinessError('Domaine invalide (exemple : entreprise.fr).');
    return d;
  }
  const s = v.replace(/\s/g, '');
  const siren = /^\d{14}$/.test(s) ? s.slice(0, 9) : s;
  if (!/^\d{9}$/.test(siren)) throw new BusinessError('Le SIREN doit comporter 9 chiffres (ou indiquez le SIRET).');
  return siren;
}

export interface OptoutResult {
  id: number;
  candidatesFlagged: number;
  draftsCancelled: number;
  /** Fiches du CRM qui correspondent : signalées à l'utilisateur, non modifiées. */
  crmMatches: { id: number; name: string }[];
}

/** Clauses SQL qui reconnaissent un candidat visé par une opposition. */
function candidateMatch(kind: OptoutKind): string {
  if (kind === 'siren') return 'siren = ?';
  if (kind === 'email') return 'lower(email) = ?';
  // domaine : site ou email du domaine
  return "(lower(email) LIKE '%@' || ? OR replace(replace(replace(lower(website), 'https://', ''), 'http://', ''), 'www.', '') LIKE ? || '%')";
}

function candidateParams(kind: OptoutKind, value: string): string[] {
  return kind === 'domaine' ? [value, value] : [value];
}

export async function addOptout(db: Db, kind: OptoutKind, rawValue: string, reason = ''): Promise<OptoutResult> {
  const value = normalizeOptout(kind, rawValue);
  return db.tx(async (t) => {
    const existing = await t.get<{ id: number }>('SELECT id FROM prospecting_optout WHERE kind = ? AND value = ?', [kind, value]);
    if (existing) throw new BusinessError('Cette opposition est déjà enregistrée.');
    const r = await t.run('INSERT INTO prospecting_optout (kind, value, reason) VALUES (?, ?, ?)', [kind, value, reason.trim() || null]);
    const ids = (await t.all<{ id: number }>(`SELECT id FROM prospect_candidates WHERE ${candidateMatch(kind)}`, candidateParams(kind, value))).map((x) => x.id);
    let drafts = 0;
    for (const id of ids) {
      await t.run("UPDATE prospect_candidates SET status = 'oppose', decided_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status <> 'ajoute_crm'", [id]);
      drafts += (await t.run("UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE candidate_id = ? AND status IN ('brouillon','approuve')", [id])).changes;
    }
    if (kind === 'email') {
      drafts += (await t.run("UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE lower(recipient) = ? AND status IN ('brouillon','approuve')", [value])).changes;
    } else if (kind === 'domaine') {
      drafts += (await t.run("UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE lower(recipient) LIKE '%@' || ? AND status IN ('brouillon','approuve')", [value])).changes;
    }
    const crmMatches = await findCrmMatches(t, kind, value);
    await logEvent(t, {
      entity: 'prospection',
      id: r.lastInsertId,
      action: 'opposition',
      summary: `Opposition enregistrée (${OPTOUT_KINDS.find((k) => k.key === kind)?.label} : ${value})`,
      details: { candidates: ids.length, drafts, crm: crmMatches.map((c) => c.id) },
    });
    return { id: r.lastInsertId, candidatesFlagged: ids.length, draftsCancelled: drafts, crmMatches };
  });
}

async function findCrmMatches(db: Db, kind: OptoutKind, value: string): Promise<{ id: number; name: string }[]> {
  if (kind === 'siren') {
    return db.all('SELECT id, name FROM companies WHERE siren = ? OR substr(siret, 1, 9) = ?', [value, value]);
  }
  if (kind === 'email') {
    return db.all(
      `SELECT DISTINCT c.id, c.name FROM companies c LEFT JOIN contacts k ON k.company_id = c.id
       WHERE lower(c.email) = ? OR lower(k.email) = ?`,
      [value, value],
    );
  }
  const rows = await db.all<{ id: number; name: string; email: string | null; website: string | null; kemail: string | null }>(
    'SELECT c.id, c.name, c.email, c.website, k.email AS kemail FROM companies c LEFT JOIN contacts k ON k.company_id = c.id',
  );
  const out = new Map<number, string>();
  for (const r of rows) {
    if ([r.email, r.website, r.kemail].some((x) => x && domainOf(x) === value)) out.set(r.id, r.name);
  }
  return [...out].map(([id, name]) => ({ id, name }));
}

export async function listOptouts(db: Db): Promise<OptoutRow[]> {
  return db.all<OptoutRow>('SELECT * FROM prospecting_optout ORDER BY created_at DESC, id DESC');
}

/** Retire une opposition (sur demande explicite de l'utilisateur, journalisé). */
export async function removeOptout(db: Db, id: number): Promise<void> {
  const row = await db.get<OptoutRow>('SELECT * FROM prospecting_optout WHERE id = ?', [id]);
  if (!row) throw new BusinessError('Opposition introuvable.');
  await db.run('DELETE FROM prospecting_optout WHERE id = ?', [id]);
  await logEvent(db, { entity: 'prospection', id, action: 'opposition_retiree', summary: `Opposition retirée (${row.kind} : ${row.value})` });
}

/** Indique si une entreprise ou une adresse est visée par une opposition. */
export async function findOptout(db: Db, target: { siren?: string | null; email?: string | null; website?: string | null }): Promise<OptoutRow | null> {
  const checks: [OptoutKind, string][] = [];
  if (target.siren) checks.push(['siren', target.siren.replace(/\s/g, '').slice(0, 9)]);
  if (target.email) {
    checks.push(['email', target.email.trim().toLowerCase()]);
    checks.push(['domaine', domainOf(target.email)]);
  }
  if (target.website) checks.push(['domaine', domainOf(target.website)]);
  for (const [kind, value] of checks) {
    if (!value) continue;
    const row = await db.get<OptoutRow>('SELECT * FROM prospecting_optout WHERE kind = ? AND value = ?', [kind, value]);
    if (row) return row;
  }
  return null;
}

/** Date au-delà de laquelle un prospect non converti est proposé à la purge. */
export function purgeDateFrom(isoDate: string, retentionMonths: number): string {
  return addMonths(isoDate.slice(0, 10), Math.max(1, retentionMonths));
}

export interface ExpiredCandidate {
  id: number;
  name: string;
  status: string;
  found_at: string;
  last_contact_at: string | null;
  purge_after: string;
}

/** Prospects non convertis dont la durée de conservation est dépassée (jamais ceux ajoutés au CRM). */
export async function listExpiredCandidates(db: Db, todayIso: string): Promise<ExpiredCandidate[]> {
  return db.all<ExpiredCandidate>(
    `SELECT id, name, status, found_at, last_contact_at, purge_after FROM prospect_candidates
     WHERE purge_after IS NOT NULL AND purge_after < ? AND status <> 'ajoute_crm' ORDER BY purge_after`,
    [todayIso],
  );
}

/** Supprime les prospects expirés indiqués (après confirmation de l'utilisateur). Audits et brouillons suivent. */
export async function purgeExpiredCandidates(db: Db, ids: number[], todayIso: string): Promise<number> {
  if (!ids.length) return 0;
  return db.tx(async (t) => {
    let n = 0;
    for (const id of ids) {
      n += (await t.run(
        "DELETE FROM prospect_candidates WHERE id = ? AND purge_after IS NOT NULL AND purge_after < ? AND status <> 'ajoute_crm'",
        [id, todayIso],
      )).changes;
    }
    await logEvent(t, { entity: 'prospection', action: 'purge_rgpd', summary: `Purge RGPD : ${n} prospect(s) non converti(s) supprimé(s) après la durée de conservation` });
    return n;
  });
}

/** Mention ajoutée à chaque email de prospection (information et droit d'opposition). */
/** Source réelle de l'adresse email, citée dans la mention d'information. */
const EMAIL_SOURCE_TEXT: Record<string, string> = {
  site: 'annuaire des entreprises, votre site',
  openstreetmap: 'annuaire des entreprises, OpenStreetMap',
  google: 'annuaire des entreprises, votre fiche Google',
  manuel: 'annuaire des entreprises ; adresse relevée par mes soins sur une source publique',
};

export function optoutMention(senderName: string, senderEmail: string, emailSource?: string | null): string {
  const src = EMAIL_SOURCE_TEXT[emailSource ?? ''] ?? 'annuaire des entreprises, coordonnées professionnelles publiées';
  return (
    `Message envoyé par ${senderName} à votre adresse professionnelle (sources publiques : ${src}). ` +
    `Pour ne plus être contacté, répondez « STOP » ou écrivez à ${senderEmail}.`
  );
}

export interface AgentResetPreview {
  candidates: number;
  drafts: number;
  reports: number;
  keptInCrm: number;
  optouts: number;
}

/** Ce que « Repartir de zéro » supprimerait (et conserverait). */
export async function agentResetPreview(db: Db): Promise<AgentResetPreview> {
  const n = async (sql: string) => (await db.get<{ n: number }>(sql))?.n ?? 0;
  return {
    candidates: await n("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status <> 'ajoute_crm'"),
    drafts: await n("SELECT COUNT(*) AS n FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id WHERE c.status <> 'ajoute_crm'"),
    reports: await n('SELECT COUNT(*) AS n FROM agent_daily_reports'),
    keptInCrm: await n("SELECT COUNT(*) AS n FROM prospect_candidates WHERE status = 'ajoute_crm'"),
    optouts: await n('SELECT COUNT(*) AS n FROM prospecting_optout'),
  };
}

/**
 * Repartir de zéro (à la demande de l'utilisateur) : supprime les prospects détectés
 * non ajoutés au CRM (avec leurs audits, messages et réponses), les rapports et
 * l'historique des tournées, et remet la recherche au début.
 * Conservés : le CRM et les prospects qui y ont été ajoutés, la liste d'opposition,
 * le journal réseau, la consommation des services payants.
 */
export async function resetAgentData(db: Db): Promise<AgentResetPreview> {
  const before = await agentResetPreview(db);
  await db.tx(async (t) => {
    await t.run("DELETE FROM prospect_candidates WHERE status <> 'ajoute_crm'");
    await t.run('DELETE FROM agent_daily_reports');
    await t.run('DELETE FROM agent_runs');
    await t.run("UPDATE prospect_searches SET cursor = '{}', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')");
    await logEvent(t, { entity: 'prospection', action: 'reinitialisation', summary: `Agent remis à zéro : ${before.candidates} prospect(s) détecté(s), ${before.drafts} message(s) et ${before.reports} rapport(s) supprimés ; CRM et liste d'opposition conservés` });
  });
  return before;
}
