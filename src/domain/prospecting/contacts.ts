/**
 * Fiabilité des adresses email de prospection :
 * - l'adresse doit appartenir au prospect (même domaine que son site confirmé) ;
 * - une adresse d'un autre domaine professionnel (agence web, hébergeur, comptable…) est écartée ;
 * - une adresse de messagerie grand public ou trouvée sans site confirmé reste « à vérifier » ;
 * - une même adresse (ou un même domaine professionnel) n'est pas recontactée pour un autre
 *   prospect dans les 90 jours.
 */
import type { Db } from '@/lib/db';

/** Messageries grand public : le domaine ne désigne pas une entreprise. */
export const CONSUMER_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.fr', 'yahoo.com', 'hotmail.fr', 'hotmail.com', 'outlook.fr', 'outlook.com', 'live.fr', 'live.com', 'msn.com',
  'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'neuf.fr', 'laposte.net', 'icloud.com', 'me.com', 'bbox.fr', 'aol.com', 'aol.fr', 'gmx.fr', 'gmx.com',
  'protonmail.com', 'proton.me', 'numericable.fr', 'club-internet.fr',
]);

/**
 * - confirmee : domaine du site confirmé du prospect ;
 * - manuelle : saisie ou confirmée par vous ;
 * - incertaine : à vérifier avant tout envoi (messagerie grand public, site seulement probable, source cartographique) ;
 * - tiers : domaine d'une autre entreprise, jamais utilisée.
 */
export type EmailStatus = 'confirmee' | 'manuelle' | 'incertaine' | 'tiers';

export const EMAIL_STATUS_LABELS: Record<EmailStatus, string> = {
  confirmee: 'Adresse du domaine du site',
  manuelle: 'Adresse confirmée par vous',
  incertaine: 'Adresse à vérifier',
  tiers: "Adresse d'un tiers (écartée)",
};

export function emailDomain(email: string): string {
  return (email.split('@')[1] ?? '').trim().toLowerCase();
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(/^https?:\/\//.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

/** Le domaine de l'adresse est-il celui du site (ou l'un de ses sous-domaines, ou l'inverse) ? */
export function sameOrganisation(emailDom: string, siteHost: string): boolean {
  if (!emailDom || !siteHost) return false;
  return emailDom === siteHost || emailDom.endsWith(`.${siteHost}`) || siteHost.endsWith(`.${emailDom}`);
}

/** Classe une adresse selon son lien avec le site du prospect. */
export function classifyEmail(email: string, site: { url: string | null; state: string | null | undefined }, source: 'site' | 'openstreetmap'): EmailStatus {
  const dom = emailDomain(email);
  if (!dom) return 'tiers';
  const host = site.state === 'confirme' || site.state === 'probable' ? hostOf(site.url) : '';
  if (host && sameOrganisation(dom, host)) return site.state === 'confirme' ? 'confirmee' : 'incertaine';
  if (CONSUMER_DOMAINS.has(dom)) return 'incertaine';
  // Domaine professionnel différent de celui du site : agence, hébergeur, prestataire…
  if (host) return 'tiers';
  // Pas de site retrouvé : adresse publiée dans OpenStreetMap pour ce commerce → à vérifier.
  return source === 'openstreetmap' ? 'incertaine' : 'tiers';
}

/**
 * Meilleure adresse du prospect parmi celles trouvées sur son site.
 * Les adresses de tiers sont renvoyées à part (pour information), jamais retenues.
 */
export function pickEmail(emails: string[], site: { url: string | null; state: string | null | undefined }): { email: string | null; status: EmailStatus | null; rejected: string[] } {
  const rejected: string[] = [];
  const ranked: { email: string; status: EmailStatus }[] = [];
  for (const e of emails) {
    const st = classifyEmail(e, site, 'site');
    if (st === 'tiers') rejected.push(e);
    else ranked.push({ email: e, status: st });
  }
  const order = (x: { email: string; status: EmailStatus }) => (x.status === 'confirmee' ? 0 : 1) * 10 + (/^(contact|info|bonjour|hello|accueil|commercial|direction)@/.test(x.email) ? 0 : 1);
  ranked.sort((a, b) => order(a) - order(b));
  return { email: ranked[0]?.email ?? null, status: ranked[0]?.status ?? null, rejected };
}

/** Une adresse peut-elle recevoir un email de prospection sans validation supplémentaire ? */
export function emailUsable(status: string | null | undefined): boolean {
  return status === 'confirmee' || status === 'manuelle';
}

export interface ContactConflict {
  kind: 'adresse' | 'domaine';
  candidate_id: number;
  name: string;
  sent_at: string;
}

/**
 * Prospect déjà contacté à cette adresse (ou, hors messageries grand public, à ce domaine)
 * pour une autre entreprise au cours des `days` derniers jours.
 */
export async function recentContactConflict(db: Db, email: string, candidateId: number, days = 90, now = new Date()): Promise<ContactConflict | null> {
  const addr = email.trim().toLowerCase();
  const dom = emailDomain(addr);
  if (!dom) return null;
  const since = new Date(now.getTime() - days * 86400000).toISOString();
  const rows = await db.all<{ candidate_id: number; recipient: string; sent_at: string; name: string; enseigne: string | null }>(
    `SELECT d.candidate_id, lower(d.recipient) AS recipient, d.sent_at, c.name, c.enseigne FROM outreach_drafts d JOIN prospect_candidates c ON c.id = d.candidate_id
     WHERE d.channel = 'email' AND d.status = 'envoye' AND d.sent_at >= ? AND d.candidate_id <> ? AND d.recipient IS NOT NULL
     ORDER BY d.sent_at DESC`,
    [since, candidateId],
  );
  for (const r of rows) {
    const label = r.enseigne && r.enseigne.length >= 3 ? r.enseigne : r.name;
    if (r.recipient.trim() === addr) return { kind: 'adresse', candidate_id: r.candidate_id, name: label, sent_at: r.sent_at };
    if (!CONSUMER_DOMAINS.has(dom) && emailDomain(r.recipient) === dom) return { kind: 'domaine', candidate_id: r.candidate_id, name: label, sent_at: r.sent_at };
  }
  return null;
}
