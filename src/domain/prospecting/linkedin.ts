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
import { SEGMENTS, segmentDef } from './segments';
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
export async function addLinkedInProspect(db: Db, p: {
  name: string; url: string; city?: string | null; sector?: string | null;
  /** Étapes déjà réalisées, avec leur date réelle (AAAA-MM-JJ). */
  steps?: { invitation?: string | null; acceptation?: string | null; message?: string | null };
  /** Relance à programmer dès l'ajout (AAAA-MM-JJ). */
  followUp?: string | null;
}): Promise<number> {
  const st = { invitation: p.steps?.invitation || null, acceptation: p.steps?.acceptation || null, message: p.steps?.message || null };
  const today = localStamp().slice(0, 10);
  for (const d of [st.invitation, st.acceptation, st.message, p.followUp || null]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BusinessError('Date invalide.');
  if ([st.invitation, st.acceptation, st.message].some((d) => d && d > today)) throw new BusinessError('Une étape réalisée ne peut pas être datée dans le futur.');
  if (st.acceptation && !st.invitation) throw new BusinessError('Indiquez la date de l’invitation avant celle de l’acceptation.');
  if (st.acceptation && st.acceptation < st.invitation!) throw new BusinessError('L’acceptation ne peut pas précéder l’invitation.');
  if (st.message && st.invitation && st.message < (st.acceptation ?? st.invitation)) throw new BusinessError('Le premier message ne peut pas précéder l’invitation ou son acceptation.');
  const last = st.message ?? st.acceptation ?? st.invitation;
  if (p.followUp && last && p.followUp < last) throw new BusinessError('La relance ne peut pas précéder la dernière étape réalisée.');
  const id = await insertLinkedInProspect(db, p);
  if (st.invitation) await recordLinkedIn(db, id, { kind: 'invitation', at: st.invitation });
  if (st.acceptation) await recordLinkedIn(db, id, { kind: 'acceptation', at: st.acceptation });
  if (st.message) await recordLinkedIn(db, id, { kind: 'message_envoye', at: st.message });
  if (p.followUp) await recordLinkedIn(db, id, { kind: 'relance', due_at: p.followUp });
  return id;
}

async function insertLinkedInProspect(db: Db, p: { name: string; url: string; city?: string | null; sector?: string | null }): Promise<number> {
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
  if (p.kind === 'relance' && (await db.get<{ s: string | null }>('SELECT followups_stopped_at AS s FROM linkedin_prospects WHERE candidate_id = ?', [candidateId]))?.s) {
    throw new BusinessError('Relances interrompues après une réponse négative. Reprenez le suivi pour programmer une relance.');
  }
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
    // Réponse négative explicite : les relances sont interrompues jusqu'à votre décision.
    if (p.kind === 'message_recu' && p.sentiment === 'negative') {
      await t.run(
        `INSERT INTO linkedin_prospects (candidate_id, followups_stopped_at, stop_event_id) VALUES (?, ?, ?)
           ON CONFLICT(candidate_id) DO UPDATE SET followups_stopped_at = excluded.followups_stopped_at, stop_event_id = excluded.stop_event_id, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [candidateId, at, newId],
      );
      await logEvent(t, { entity: 'prospection', id: candidateId, action: 'linkedin_relances_stop', summary: 'LinkedIn : relances interrompues (réponse négative)' });
    }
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
  // Annuler la réponse négative qui avait interrompu les relances lève l'interruption.
  await db.run('UPDATE linkedin_prospects SET followups_stopped_at = NULL, stop_event_id = NULL WHERE candidate_id = ? AND stop_event_id = ?', [e.candidate_id, eventId]);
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
    await t.run('DELETE FROM linkedin_prospects WHERE candidate_id = ?', [candidateId]);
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

// ---------------------------------------------------------------- Étape, qualification, file du jour

/** Étape commerciale actuelle (distincte de la nature d'une réponse et de l'historique). */
export type LinkedInStage = 'profil' | 'invitation' | 'acceptation' | 'message_envoye' | 'reponse' | 'besoin' | 'rdv' | 'client' | 'non_interesse';

export const STAGE_LABELS: Record<LinkedInStage, string> = {
  profil: 'Profil renseigné',
  invitation: 'Invitation envoyée',
  acceptation: 'Connexion acceptée',
  message_envoye: 'Message envoyé',
  reponse: 'Réponse obtenue',
  besoin: 'Besoin identifié',
  rdv: 'Rendez-vous obtenu',
  client: 'Client signé',
  non_interesse: 'Non intéressé',
};

export interface Qualification {
  need_at: string | null;
  problem: string | null;
  channel: string | null;
  objection: string | null;
  next_action: string | null;
  notes: string | null;
  followups_stopped_at: string | null;
}

const EMPTY_Q: Qualification = { need_at: null, problem: null, channel: null, objection: null, next_action: null, notes: null, followups_stopped_at: null };

export function stageOf(ev: LinkedInEvent[], q: Qualification | null, opposed = false): LinkedInStage {
  const has = (k: LinkedInKind) => ev.some((e) => e.kind === k);
  if (has('client')) return 'client';
  if (has('rdv')) return 'rdv';
  if (opposed || q?.followups_stopped_at) return 'non_interesse';
  if (q?.need_at) return 'besoin';
  if (has('message_recu')) return 'reponse';
  if (has('message_envoye')) return 'message_envoye';
  if (has('acceptation')) return 'acceptation';
  if (has('invitation')) return 'invitation';
  return 'profil';
}

export type NextStep = LinkedInKind | 'besoin' | null;

/** Prochaine action pertinente selon l'étape (mise en avant, jamais exécutée automatiquement). */
export function nextStepOf(stage: LinkedInStage, ev: LinkedInEvent[]): NextStep {
  const pending = ev.some((e) => e.kind === 'relance' && !e.done_at);
  switch (stage) {
    case 'profil': return 'invitation';
    case 'invitation': return 'acceptation';
    case 'acceptation': return 'message_envoye';
    case 'message_envoye': return pending ? 'message_recu' : 'relance';
    case 'reponse': {
      const last = ev.filter((e) => e.kind === 'message_recu').at(-1);
      return last?.sentiment === 'positive' ? 'besoin' : 'message_envoye';
    }
    case 'besoin': return 'rdv';
    case 'rdv': return 'client';
    default: return null;
  }
}

export type TodoKind = 'relance_retard' | 'reponse' | 'acceptee' | 'relance_jour';
export const TODO_LABELS: Record<TodoKind, string> = {
  acceptee: 'Connexions acceptées sans premier message',
  reponse: 'Réponses restant à traiter',
  relance_jour: 'Relances du jour',
  relance_retard: 'Relances en retard',
};
const TODO_RANK: Record<TodoKind, number> = { relance_retard: 0, reponse: 1, acceptee: 2, relance_jour: 3 };

const CONV: LinkedInKind[] = ['message_envoye', 'message_recu', 'relance', 'rdv', 'client'];

function todoOf(stage: LinkedInStage, ev: LinkedInEvent[], today: string): TodoKind | null {
  if (stage === 'non_interesse' || stage === 'client') return null;
  const fu = ev.filter((e) => e.kind === 'relance' && !e.done_at).map((e) => e.due_at!).sort()[0];
  if (fu && fu < today) return 'relance_retard';
  const lastConv = ev.filter((e) => CONV.includes(e.kind)).at(-1);
  if (stage === 'reponse' && lastConv?.kind === 'message_recu' && lastConv.sentiment !== 'negative') return 'reponse';
  if (stage === 'acceptation') return 'acceptee';
  if (fu && fu === today) return 'relance_jour';
  return null;
}

export async function getQualification(db: Db, candidateId: number): Promise<Qualification> {
  return (await db.get<Qualification>('SELECT need_at, problem, channel, objection, next_action, notes, followups_stopped_at FROM linkedin_prospects WHERE candidate_id = ?', [candidateId])) ?? { ...EMPTY_Q };
}

/** Qualification commerciale facultative (texte libre, saisi par vous). */
export async function saveQualification(db: Db, candidateId: number, q: { problem?: string | null; channel?: string | null; objection?: string | null; next_action?: string | null; notes?: string | null }): Promise<void> {
  const clean = (v: string | null | undefined) => v?.trim().slice(0, 2000) || null;
  await db.run(
    `INSERT INTO linkedin_prospects (candidate_id, problem, channel, objection, next_action, notes) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(candidate_id) DO UPDATE SET problem = excluded.problem, channel = excluded.channel, objection = excluded.objection,
         next_action = excluded.next_action, notes = excluded.notes, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    [candidateId, clean(q.problem), clean(q.channel), clean(q.objection), clean(q.next_action), clean(q.notes)],
  );
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'linkedin_qualification', summary: 'LinkedIn : qualification commerciale mise à jour' });
}

/** Besoin identifié (daté) ; `null` annule une saisie erronée. */
export async function setNeed(db: Db, candidateId: number, day: string | null): Promise<void> {
  const at = day == null ? null : isoDay(day);
  await db.run(
    `INSERT INTO linkedin_prospects (candidate_id, need_at) VALUES (?, ?)
       ON CONFLICT(candidate_id) DO UPDATE SET need_at = excluded.need_at, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    [candidateId, at],
  );
  await logEvent(db, { entity: 'prospection', id: candidateId, action: at ? 'linkedin_besoin' : 'linkedin_besoin_annule', summary: at ? 'LinkedIn : besoin identifié' : 'LinkedIn : besoin identifié annulé' });
}

/** Reprise manuelle des relances après une réponse négative (impossible en cas de refus de contact). */
export async function resumeFollowUps(db: Db, candidateId: number): Promise<void> {
  const c = await db.get<{ status: string }>('SELECT status FROM prospect_candidates WHERE id = ?', [candidateId]);
  if (c?.status === 'oppose') throw new BusinessError('Ce prospect a demandé à ne plus être contacté : les relances restent interrompues.');
  await db.run('UPDATE linkedin_prospects SET followups_stopped_at = NULL, stop_event_id = NULL WHERE candidate_id = ?', [candidateId]);
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'linkedin_relances_reprise', summary: 'LinkedIn : relances reprises (décision manuelle)' });
}

// ---------------------------------------------------------------- Fiche CRM

/** Fiche CRM associée, ou fiches de même nom à associer (jamais de création). */
export async function crmMatches(db: Db, candidateId: number): Promise<{ linked: { id: number; name: string } | null; matches: { id: number; name: string; city: string | null; kind: string }[] }> {
  const c = await db.get<{ name: string; enseigne: string | null; company_id: number | null }>('SELECT name, enseigne, company_id FROM prospect_candidates WHERE id = ?', [candidateId]);
  if (!c) throw new BusinessError('Piste introuvable.');
  if (c.company_id) {
    const co = await db.get<{ id: number; name: string }>('SELECT id, name FROM companies WHERE id = ?', [c.company_id]);
    if (co) return { linked: co, matches: [] };
  }
  const names = [c.name, c.enseigne].filter((x): x is string => !!x?.trim()).map((x) => x.trim().toLowerCase());
  const matches = await db.all<{ id: number; name: string; city: string | null; kind: string }>(
    `SELECT id, name, city, kind FROM companies WHERE archived_at IS NULL AND merged_into_id IS NULL AND lower(trim(name)) IN (${names.map(() => '?').join(',') || "''"}) ORDER BY name LIMIT 5`,
    names,
  );
  return { linked: null, matches };
}

export async function linkToCompany(db: Db, candidateId: number, companyId: number): Promise<void> {
  const co = await db.get<{ name: string }>('SELECT name FROM companies WHERE id = ? AND merged_into_id IS NULL', [companyId]);
  if (!co) throw new BusinessError('Fiche CRM introuvable.');
  await db.run("UPDATE prospect_candidates SET company_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [companyId, candidateId]);
  await logEvent(db, { entity: 'prospection', id: candidateId, action: 'linkedin_lien_crm', summary: `LinkedIn : associé à la fiche CRM « ${co.name} »` });
}

// ---------------------------------------------------------------- Liste de suivi

export interface LinkedInRow {
  id: number;
  name: string;
  city: string | null;
  sector: string;
  url: string | null;
  companyId: number | null;
  stage: LinkedInStage;
  /** Nature de la dernière réponse (distincte de l'étape). */
  lastSentiment: Sentiment | null;
  stopped: boolean;
  lastAt: string | null;
  nextFollowUp: { id: number; due: string } | null;
  todo: TodoKind | null;
  priority: number;
}

export function sectorOf(c: { segment: string | null; naf_label: string | null }): string {
  return segmentDef(c.segment)?.label ?? (c.naf_label?.trim() || 'Non renseigné');
}

/** Prospects suivis sur LinkedIn (profil renseigné ou action saisie), triés par priorité. */
export async function linkedInBoard(db: Db, opts: { sector?: string | null; today?: string } = {}): Promise<LinkedInRow[]> {
  const today = opts.today ?? localStamp().slice(0, 10);
  const cands = await db.all<{ id: number; name: string; enseigne: string | null; city: string | null; segment: string | null; naf_label: string | null; linkedin_url: string | null; company_id: number | null; status: string }>(
    `SELECT id, name, enseigne, city, segment, naf_label, linkedin_url, company_id, status FROM prospect_candidates
      WHERE (linkedin_url IS NOT NULL AND linkedin_url <> '') OR id IN (SELECT candidate_id FROM linkedin_events)`,
  );
  const events = await db.all<LinkedInEvent>('SELECT * FROM linkedin_events ORDER BY at, id');
  const quals = await db.all<Qualification & { candidate_id: number }>('SELECT * FROM linkedin_prospects');
  const qBy = new Map(quals.map((q) => [q.candidate_id, q]));
  const by = new Map<number, LinkedInEvent[]>();
  for (const e of events) by.set(e.candidate_id, [...(by.get(e.candidate_id) ?? []), e]);
  const rows: LinkedInRow[] = [];
  for (const c of cands) {
    const sector = sectorOf(c);
    if (opts.sector && sector !== opts.sector) continue;
    const ev = by.get(c.id) ?? [];
    const q = qBy.get(c.id) ?? null;
    const stage = stageOf(ev, q, c.status === 'oppose');
    const fu = ev.filter((e) => e.kind === 'relance' && !e.done_at).sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1))[0];
    const recu = ev.filter((e) => e.kind === 'message_recu').at(-1);
    const todo = todoOf(stage, ev, today);
    rows.push({
      id: c.id, name: displayName(c), city: c.city, sector, url: c.linkedin_url, companyId: c.company_id, stage,
      lastSentiment: recu?.sentiment ?? null, stopped: !!q?.followups_stopped_at || c.status === 'oppose',
      lastAt: ev.at(-1)?.at ?? null, nextFollowUp: fu ? { id: fu.id, due: fu.due_at! } : null, todo,
      priority: todo ? TODO_RANK[todo] : fu ? 4 : stage === 'client' || stage === 'non_interesse' ? 6 : 5,
    });
  }
  return sortRows(rows, 'priorite');
}

export function sortRows(rows: LinkedInRow[], by: 'priorite' | 'relance'): LinkedInRow[] {
  const fuKey = (r: LinkedInRow) => r.nextFollowUp?.due ?? '9999';
  return [...rows].sort((a, b) => {
    if (by === 'priorite' && a.priority !== b.priority) return a.priority - b.priority;
    if (fuKey(a) !== fuKey(b)) return fuKey(a) < fuKey(b) ? -1 : 1;
    return (b.lastAt ?? '') < (a.lastAt ?? '') ? -1 : (b.lastAt ?? '') > (a.lastAt ?? '') ? 1 : 0;
  });
}

/** Secteurs déjà utilisés (pistes LinkedIn et segments métiers), pour l'autocomplétion. */
export async function sectorSuggestions(db: Db): Promise<string[]> {
  const rows = await db.all<{ segment: string | null; naf_label: string | null }>(
    "SELECT DISTINCT segment, naf_label FROM prospect_candidates WHERE (linkedin_url IS NOT NULL AND linkedin_url <> '') OR source = 'linkedin'",
  );
  const set = new Set<string>([...rows.map(sectorOf).filter((x) => x !== 'Non renseigné'), ...SEGMENTS.map((x) => x.label)]);
  return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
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

const rate = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);

export interface LinkedInStats {
  label: string;
  // Actions réalisées pendant la période.
  invitations: number;
  accepted: number;
  firstMessages: number;
  positive: number;
  negative: number;
  neutral: number;
  replies: number;
  /** Prospects distincts ayant répondu pendant la période / depuis le début. */
  responders: number;
  respondersAllTime: number;
  needs: number;
  rdv: number;
  clients: number;
  revenueCents: number;
  // Cohortes (résultats, à ce jour, des actions de la période).
  /** Invitations envoyées dans la période, dont acceptées. */
  cohort: { invited: number; accepted: number; rate: number | null };
  /** Premiers messages envoyés dans la période, dont suivis d'une réponse. */
  responseCohort: { sent: number; replied: number; rate: number | null };
  /** Premiers messages envoyés dans la période, dont transformés en rendez-vous. */
  rdvCohort: { sent: number; rdv: number; rate: number | null };
  sectors: string[];
}

export async function linkedInStats(db: Db, kind: StatPeriod, opts: { sector?: string | null; now?: Date } = {}): Promise<LinkedInStats> {
  const r = periodRange(kind, opts.now);
  const cands = await db.all<{ id: number; segment: string | null; naf_label: string | null }>(
    'SELECT id, segment, naf_label FROM prospect_candidates WHERE id IN (SELECT candidate_id FROM linkedin_events) OR id IN (SELECT candidate_id FROM linkedin_prospects)',
  );
  const sectorById = new Map(cands.map((c) => [c.id, sectorOf(c)]));
  const sectors = [...new Set(sectorById.values())].sort((a, b) => a.localeCompare(b, 'fr'));
  const keep = (id: number) => !opts.sector || sectorById.get(id) === opts.sector;
  const events = (await db.all<LinkedInEvent>('SELECT * FROM linkedin_events ORDER BY at, id')).filter((e) => keep(e.candidate_id));
  const quals = (await db.all<{ candidate_id: number; need_at: string | null }>('SELECT candidate_id, need_at FROM linkedin_prospects WHERE need_at IS NOT NULL')).filter((q) => keep(q.candidate_id));
  const inDay = (at: string) => at.slice(0, 10) >= r.from && at.slice(0, 10) < r.to;
  const of = (k: LinkedInKind) => events.filter((e) => e.kind === k && inDay(e.at));
  const acceptedIds = new Set(events.filter((e) => e.kind === 'acceptation').map((e) => e.candidate_id));
  const rdvIds = new Set(events.filter((e) => e.kind === 'rdv').map((e) => e.candidate_id));
  const invited = of('invitation');
  const firstMsg = new Map<number, LinkedInEvent>();
  for (const e of events) if (e.kind === 'message_envoye' && !firstMsg.has(e.candidate_id)) firstMsg.set(e.candidate_id, e);
  const firstInP = [...firstMsg.values()].filter((e) => inDay(e.at));
  const repliedAfter = (e: LinkedInEvent) => events.some((x) => x.kind === 'message_recu' && x.candidate_id === e.candidate_id && x.at >= e.at);
  const recu = of('message_recu');
  const clients = of('client');
  const replied = firstInP.filter(repliedAfter).length;
  const rdvs = firstInP.filter((e) => rdvIds.has(e.candidate_id)).length;
  const accepted = invited.filter((e) => acceptedIds.has(e.candidate_id)).length;
  return {
    label: r.label,
    invitations: invited.length,
    accepted: of('acceptation').length,
    firstMessages: firstInP.length,
    positive: recu.filter((e) => e.sentiment === 'positive').length,
    negative: recu.filter((e) => e.sentiment === 'negative').length,
    neutral: recu.filter((e) => e.sentiment === 'neutre').length,
    replies: recu.length,
    responders: new Set(recu.map((e) => e.candidate_id)).size,
    respondersAllTime: new Set(events.filter((e) => e.kind === 'message_recu').map((e) => e.candidate_id)).size,
    needs: quals.filter((q) => inDay(q.need_at!)).length,
    rdv: of('rdv').length,
    clients: clients.length,
    revenueCents: clients.reduce((s, e) => s + (e.amount_cents ?? 0), 0),
    cohort: { invited: invited.length, accepted, rate: rate(accepted, invited.length) },
    responseCohort: { sent: firstInP.length, replied, rate: rate(replied, firstInP.length) },
    rdvCohort: { sent: firstInP.length, rdv: rdvs, rate: rate(rdvs, firstInP.length) },
    sectors,
  };
}

/** Invitations enregistrées sur une période [from, to[ (objectifs). */
export async function countLinkedIn(db: Db, kind: LinkedInKind, from: string, to: string): Promise<number> {
  return (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM linkedin_events WHERE kind = ? AND substr(at, 1, 10) >= ? AND substr(at, 1, 10) < ?', [kind, from, to]))?.n ?? 0;
}
