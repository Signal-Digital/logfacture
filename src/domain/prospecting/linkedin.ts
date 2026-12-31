/**
 * Suivi manuel de la prospection LinkedIn : vous saisissez chaque action (aucune
 * connexion à LinkedIn, aucune automatisation, aucune IA). Chaque action est datée,
 * enregistrée dans `linkedin_events` et dans l'historique de la piste ; le statut
 * commercial de l'entreprise (et donc le pipeline) avance comme pour les autres canaux.
 */
import type { Db } from '@/lib/db';
import { BusinessError } from '../context';
import { logEvent } from '../audit';
import { autoStatus } from '../prospectStatus';
import { segmentDef } from './segments';
import { displayName } from './sirene';

export type LinkedInKind = 'invitation' | 'acceptation' | 'message_envoye' | 'message_recu' | 'relance' | 'rdv' | 'client';
export type Sentiment = 'positive' | 'negative' | 'neutre';

export const LINKEDIN_KIND_LABELS: Record<LinkedInKind, string> = {
  invitation: 'Invitation envoyée',
  acceptation: 'Invitation acceptée',
  message_envoye: 'Message envoyé',
  message_recu: 'Message reçu',
  relance: 'Relance programmée',
  rdv: 'Rendez-vous obtenu',
  client: 'Client signé',
};

export const SENTIMENT_LABELS: Record<Sentiment, string> = { positive: 'positive', negative: 'négative', neutre: 'neutre' };

/** Limite indicative : 20 invitations par jour, à ajuster selon les limites de votre compte LinkedIn. */
export const DEFAULT_DAILY_INVITATIONS = 20;

export interface LinkedInEvent {
  id: number;
  candidate_id: number;
  kind: LinkedInKind;
  at: string;
  sentiment: Sentiment | null;
  due_at: string | null;
  done_at: string | null;
  amount_cents: number | null;
  note: string | null;
}

/** URL de profil normalisée (https://www.linkedin.com/in/xxx), pour éviter les doublons. */
export function normalizeLinkedInUrl(raw: string): string {
  let u = raw.trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw new BusinessError('Adresse LinkedIn invalide.');
  }
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) throw new BusinessError("L'adresse doit être un profil LinkedIn (linkedin.com).");
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, '').toLowerCase();
  if (!/^\/(in|company)\/[^/]+/.test(path)) throw new BusinessError('Indiquez l’adresse d’un profil (linkedin.com/in/…) ou d’une page entreprise (linkedin.com/company/…).');
  return `https://www.linkedin.com${path.match(/^\/(in|company)\/[^/]+/)![0]}`;
}

async function findByUrl(db: Db, url: string, exceptId?: number): Promise<{ id: number; name: string; enseigne: string | null } | undefined> {
  const rows = await db.all<{ id: number; name: string; enseigne: string | null; linkedin_url: string }>(
    "SELECT id, name, enseigne, linkedin_url FROM prospect_candidates WHERE linkedin_url IS NOT NULL AND linkedin_url <> '' AND id <> ?",
    [exceptId ?? 0],
  );
  return rows.find((r) => {
    try {
      return normalizeLinkedInUrl(r.linkedin_url) === url;
    } catch {
      return false;
    }
  });
}

/** Renseigne l'URL du profil LinkedIn d'un prospect (refusée si un autre prospect l'a déjà). */
export async function setLinkedInUrl(db: Db, candidateId: number, raw: string): Promise<string> {
  const url = normalizeLinkedInUrl(raw);
  if (!url) throw new BusinessError('Indiquez l’adresse du profil LinkedIn.');
  const dup = await findByUrl(db, url, candidateId);
  if (dup) throw new BusinessError(`Ce profil est déjà rattaché à la piste « ${displayName(dup)} ».`);
  await db.run("UPDATE prospect_candidates SET linkedin_url = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [url, candidateId]);
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'linkedin_profil', summary: `LinkedIn : profil renseigné (${url})` });
  return url;
}

/**
 * Nouveau prospect LinkedIn (personne ou entreprise absente des pistes). Doublons :
 * même profil LinkedIn, ou même nom dans la même ville → refusé, la piste existante est indiquée.
 */
export async function addLinkedInProspect(db: Db, p: { name: string; url: string; city?: string | null; sector?: string | null }): Promise<number> {
  const name = p.name.trim();
  if (name.length < 2) throw new BusinessError('Indiquez le nom de l’entreprise ou de la personne.');
  const url = normalizeLinkedInUrl(p.url);
  if (!url) throw new BusinessError('Indiquez l’adresse du profil LinkedIn.');
  const dup = await findByUrl(db, url);
  if (dup) throw new BusinessError(`Ce profil est déjà rattaché à la piste « ${displayName(dup)} ».`);
  const city = p.city?.trim() || null;
  const same = await db.get<{ id: number; name: string; enseigne: string | null }>(
    'SELECT id, name, enseigne FROM prospect_candidates WHERE lower(trim(name)) = lower(?) AND COALESCE(lower(trim(city)), \'\') = COALESCE(lower(?), \'\') LIMIT 1',
    [name, city],
  );
  if (same) throw new BusinessError(`Une piste porte déjà ce nom : « ${displayName(same)} ». Renseignez le profil LinkedIn dans cette piste.`);
  const id = (await db.run(
    "INSERT INTO prospect_candidates (name, city, source, status, linkedin_url, naf_label) VALUES (?, ?, 'linkedin', 'nouveau', ?, ?)",
    [name, city, url, p.sector?.trim() || null],
  )).lastInsertId as number;
  await logEvent(db, { entity: 'prospection', id, action: 'linkedin_ajout', summary: `LinkedIn : piste ajoutée à la main (${url})` });
  return id;
}

/** Date et heure locales « AAAA-MM-JJTHH:MM » (les statistiques comptent par jour local). */
export function localStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function isoDay(v: string | null | undefined): string {
  const s = (v ?? '').trim();
  if (!s) return localStamp();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw new BusinessError('Date invalide.');
  if (s.slice(0, 10) > localStamp().slice(0, 10)) throw new BusinessError('La date ne peut pas être dans le futur.');
  return s.length === 10 ? `${s}T12:00` : s.slice(0, 16);
}

/** Enregistre une action LinkedIn datée (par défaut maintenant). */
export async function recordLinkedIn(db: Db, candidateId: number, p: {
  kind: LinkedInKind; at?: string | null; sentiment?: Sentiment | null; due_at?: string | null; amount_cents?: number | null; note?: string | null;
}): Promise<number> {
  if (!LINKEDIN_KIND_LABELS[p.kind]) throw new BusinessError('Action inconnue.');
  const c = await db.get<{ id: number; name: string; enseigne: string | null; company_id: number | null; status: string; linkedin_url: string | null }>(
    'SELECT id, name, enseigne, company_id, status, linkedin_url FROM prospect_candidates WHERE id = ?', [candidateId],
  );
  if (!c) throw new BusinessError('Piste introuvable.');
  if (c.status === 'oppose' && ['invitation', 'message_envoye', 'relance'].includes(p.kind)) throw new BusinessError('Ce prospect a demandé à ne plus être contacté.');
  if (p.kind !== 'client' && p.kind !== 'rdv' && !c.linkedin_url) throw new BusinessError('Renseignez d’abord l’adresse du profil LinkedIn.');
  const at = isoDay(p.at);
  const has = async (k: LinkedInKind) => !!(await db.get('SELECT 1 FROM linkedin_events WHERE candidate_id = ? AND kind = ?', [candidateId, k]));
  if (['invitation', 'acceptation', 'client'].includes(p.kind) && (await has(p.kind))) throw new BusinessError(`Déjà enregistré : ${LINKEDIN_KIND_LABELS[p.kind].toLowerCase()}.`);
  if (p.kind === 'acceptation' && !(await has('invitation'))) throw new BusinessError('Enregistrez d’abord l’invitation envoyée.');
  if (p.kind === 'message_recu' && !p.sentiment) throw new BusinessError('Qualifiez la réponse : positive, négative ou neutre.');
  let due: string | null = null;
  if (p.kind === 'relance') {
    due = (p.due_at ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new BusinessError('Choisissez la date de la relance.');
  }
  if (p.amount_cents != null && (!Number.isInteger(p.amount_cents) || p.amount_cents < 0)) throw new BusinessError('Montant invalide.');
  const note = p.note?.trim().slice(0, 2000) || null;
  const id = await db.tx(async (t) => {
    // Une nouvelle action clôt la relance programmée en attente.
    if (p.kind !== 'relance') await t.run("UPDATE linkedin_events SET done_at = ? WHERE candidate_id = ? AND kind = 'relance' AND done_at IS NULL", [at, candidateId]);
    const newId = (await t.run(
      'INSERT INTO linkedin_events (candidate_id, kind, at, sentiment, due_at, amount_cents, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [candidateId, p.kind, at, p.kind === 'message_recu' ? p.sentiment : null, due, p.kind === 'client' ? p.amount_cents ?? null : null, note],
    )).lastInsertId as number;
    const extra = p.kind === 'message_recu' ? ` (réponse ${SENTIMENT_LABELS[p.sentiment!]})`
      : p.kind === 'relance' ? ` pour le ${due!.split('-').reverse().join('/')}`
      : p.kind === 'client' && p.amount_cents ? ` (${(p.amount_cents / 100).toLocaleString('fr-FR')} € HT)` : '';
    await logEvent(t, { entity: 'prospection', id: candidateId, action: `linkedin_${p.kind}`, summary: `LinkedIn : ${LINKEDIN_KIND_LABELS[p.kind].toLowerCase()}${extra}${note ? ` — ${note.slice(0, 200)}` : ''}` });
    // Pipeline existant : le statut commercial avance (jamais en arrière).
    if (c.company_id) {
      const target = p.kind === 'client' ? 'client' : p.kind === 'rdv' ? 'rdv' : ['invitation', 'message_envoye'].includes(p.kind) ? 'contacte' : null;
      if (target) await autoStatus(t, c.company_id, target, `LinkedIn : ${LINKEDIN_KIND_LABELS[p.kind].toLowerCase()}`);
    }
    return newId;
  });
  return id;
}

/** Relance faite ou abandonnée sans autre action. */
export async function closeFollowUp(db: Db, eventId: number): Promise<void> {
  const e = await db.get<LinkedInEvent>("SELECT * FROM linkedin_events WHERE id = ? AND kind = 'relance'", [eventId]);
  if (!e || e.done_at) return;
  await db.run('UPDATE linkedin_events SET done_at = ? WHERE id = ?', [localStamp(), eventId]);
  await logEvent(db, { entity: 'prospection', id: e.candidate_id, action: 'linkedin_relance_close', summary: 'LinkedIn : relance marquée comme faite' });
}

/** Annule une action saisie par erreur (supprime cette saisie, l'historique garde la trace). */
export async function undoLinkedIn(db: Db, eventId: number): Promise<void> {
  const e = await db.get<LinkedInEvent>('SELECT * FROM linkedin_events WHERE id = ?', [eventId]);
  if (!e) return;
  await db.run('DELETE FROM linkedin_events WHERE id = ?', [eventId]);
  await logEvent(db, { entity: 'prospection', id: e.candidate_id, action: 'linkedin_annulation', summary: `LinkedIn : saisie annulée (${LINKEDIN_KIND_LABELS[e.kind].toLowerCase()} du ${e.at.slice(0, 10).split('-').reverse().join('/')})` });
}

/**
 * Supprime un prospect de la liste LinkedIn (après confirmation).
 * - Piste créée depuis LinkedIn, sans entreprise, message ni opposition : supprimée entièrement.
 * - Autre piste (campagne, CRM, opposition) : seul le suivi LinkedIn est retiré, la piste est conservée.
 */
export async function removeFromLinkedIn(db: Db, candidateId: number): Promise<'supprime' | 'retire'> {
  const c = await db.get<{ id: number; name: string; enseigne: string | null; source: string; status: string; company_id: number | null }>(
    'SELECT id, name, enseigne, source, status, company_id FROM prospect_candidates WHERE id = ?', [candidateId],
  );
  if (!c) throw new BusinessError('Piste introuvable.');
  const drafts = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outreach_drafts WHERE candidate_id = ?', [candidateId]))?.n ?? 0;
  const standalone = c.source === 'linkedin' && !c.company_id && drafts === 0 && !['oppose', 'ajoute_crm'].includes(c.status);
  return db.tx(async (t) => {
    await t.run('DELETE FROM linkedin_events WHERE candidate_id = ?', [candidateId]);
    if (standalone) {
      await t.run('DELETE FROM prospect_candidates WHERE id = ?', [candidateId]);
      await logEvent(t, { entity: 'prospection', action: 'linkedin_suppression', summary: `LinkedIn : prospect « ${displayName(c)} » supprimé` });
      return 'supprime' as const;
    }
    await t.run("UPDATE prospect_candidates SET linkedin_url = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [candidateId]);
    await logEvent(t, { entity: 'prospection', id: candidateId, action: 'linkedin_retrait', summary: 'LinkedIn : prospect retiré du suivi LinkedIn (piste conservée)' });
    return 'retire' as const;
  });
}

export async function linkedInEvents(db: Db, candidateId: number): Promise<LinkedInEvent[]> {
  return db.all<LinkedInEvent>('SELECT * FROM linkedin_events WHERE candidate_id = ? ORDER BY at DESC, id DESC', [candidateId]);
}

// ---------------------------------------------------------------- Liste de suivi

export interface LinkedInRow {
  id: number;
  name: string;
  city: string | null;
  sector: string;
  url: string | null;
  stage: LinkedInKind | null;
  lastAt: string | null;
  nextFollowUp: { id: number; due: string } | null;
  lastSentiment: Sentiment | null;
}

export function sectorOf(c: { segment: string | null; naf_label: string | null }): string {
  return segmentDef(c.segment)?.label ?? (c.naf_label?.trim() || 'Non renseigné');
}

const STAGE_ORDER: LinkedInKind[] = ['invitation', 'acceptation', 'message_envoye', 'message_recu', 'rdv', 'client'];

/** Pistes suivies sur LinkedIn (profil renseigné ou action saisie), relances dues en premier. */
export async function linkedInBoard(db: Db, opts: { sector?: string | null } = {}): Promise<LinkedInRow[]> {
  const cands = await db.all<{ id: number; name: string; enseigne: string | null; city: string | null; segment: string | null; naf_label: string | null; linkedin_url: string | null }>(
    `SELECT id, name, enseigne, city, segment, naf_label, linkedin_url FROM prospect_candidates
      WHERE (linkedin_url IS NOT NULL AND linkedin_url <> '') OR id IN (SELECT candidate_id FROM linkedin_events)`,
  );
  const events = await db.all<LinkedInEvent>('SELECT * FROM linkedin_events ORDER BY at, id');
  const by = new Map<number, LinkedInEvent[]>();
  for (const e of events) by.set(e.candidate_id, [...(by.get(e.candidate_id) ?? []), e]);
  const rows: LinkedInRow[] = [];
  for (const c of cands) {
    const sector = sectorOf(c);
    if (opts.sector && sector !== opts.sector) continue;
    const ev = by.get(c.id) ?? [];
    const stage = STAGE_ORDER.filter((k) => ev.some((e) => e.kind === k)).at(-1) ?? null;
    const fu = ev.filter((e) => e.kind === 'relance' && !e.done_at).sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1))[0];
    const recu = ev.filter((e) => e.kind === 'message_recu').at(-1);
    rows.push({ id: c.id, name: displayName(c), city: c.city, sector, url: c.linkedin_url, stage, lastAt: ev.at(-1)?.at ?? null, nextFollowUp: fu ? { id: fu.id, due: fu.due_at! } : null, lastSentiment: recu?.sentiment ?? null });
  }
  return rows.sort((a, b) => {
    const fa = a.nextFollowUp?.due ?? '9999', fb = b.nextFollowUp?.due ?? '9999';
    if (fa !== fb) return fa < fb ? -1 : 1;
    return (b.lastAt ?? '') < (a.lastAt ?? '') ? -1 : 1;
  });
}

// ---------------------------------------------------------------- Statistiques

export type StatPeriod = 'jour' | 'semaine' | 'mois';

export function periodRange(kind: StatPeriod, now = new Date()): { from: string; to: string; label: string } {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  let from = d;
  if (kind === 'semaine') from = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000);
  if (kind === 'mois') from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const to = new Date(d.getTime() + 86400000);
  const label = kind === 'jour' ? 'aujourd’hui' : kind === 'semaine' ? 'cette semaine' : 'ce mois-ci';
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), label };
}

export interface LinkedInStats {
  label: string;
  invitations: number;
  accepted: number;
  /** Cohorte : invitations envoyées dans la période, dont acceptées (à ce jour). */
  cohort: { invited: number; accepted: number; rate: number | null };
  firstMessages: number;
  positive: number;
  negative: number;
  neutral: number;
  rdv: number;
  clients: number;
  revenueCents: number;
  sectors: string[];
}

export async function linkedInStats(db: Db, kind: StatPeriod, opts: { sector?: string | null; now?: Date } = {}): Promise<LinkedInStats> {
  const r = periodRange(kind, opts.now);
  const cands = await db.all<{ id: number; segment: string | null; naf_label: string | null }>('SELECT id, segment, naf_label FROM prospect_candidates WHERE id IN (SELECT candidate_id FROM linkedin_events)');
  const sectorById = new Map(cands.map((c) => [c.id, sectorOf(c)]));
  const sectors = [...new Set(sectorById.values())].sort((a, b) => a.localeCompare(b, 'fr'));
  const keep = (id: number) => !opts.sector || sectorById.get(id) === opts.sector;
  const events = (await db.all<LinkedInEvent>('SELECT * FROM linkedin_events ORDER BY at, id')).filter((e) => keep(e.candidate_id));
  const day = (e: LinkedInEvent) => e.at.slice(0, 10);
  const inP = (e: LinkedInEvent) => day(e) >= r.from && day(e) < r.to;
  const of = (k: LinkedInKind) => events.filter((e) => e.kind === k && inP(e));
  const acceptedIds = new Set(events.filter((e) => e.kind === 'acceptation').map((e) => e.candidate_id));
  const cohort = of('invitation');
  const cohortAccepted = cohort.filter((e) => acceptedIds.has(e.candidate_id)).length;
  const firstMsg = new Map<number, LinkedInEvent>();
  for (const e of events) if (e.kind === 'message_envoye' && !firstMsg.has(e.candidate_id)) firstMsg.set(e.candidate_id, e);
  const recu = of('message_recu');
  const clients = of('client');
  return {
    label: r.label,
    invitations: cohort.length,
    accepted: of('acceptation').length,
    cohort: { invited: cohort.length, accepted: cohortAccepted, rate: cohort.length ? Math.round((cohortAccepted / cohort.length) * 1000) / 10 : null },
    firstMessages: [...firstMsg.values()].filter(inP).length,
    positive: recu.filter((e) => e.sentiment === 'positive').length,
    negative: recu.filter((e) => e.sentiment === 'negative').length,
    neutral: recu.filter((e) => e.sentiment === 'neutre').length,
    rdv: of('rdv').length,
    clients: clients.length,
    revenueCents: clients.reduce((s, e) => s + (e.amount_cents ?? 0), 0),
    sectors,
  };
}

/** Invitations enregistrées sur une période [from, to[ (objectifs). */
export async function countLinkedIn(db: Db, kind: LinkedInKind, from: string, to: string): Promise<number> {
  return (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM linkedin_events WHERE kind = ? AND substr(at, 1, 10) >= ? AND substr(at, 1, 10) < ?', [kind, from, to]))?.n ?? 0;
}
