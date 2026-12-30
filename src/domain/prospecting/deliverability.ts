/**
 * Délivrabilité :
 * - vérification d'une adresse avant l'envoi (syntaxe, domaine qui reçoit
 *   des emails, adresses jetables) pour éviter les rebonds ;
 * - diagnostic de votre domaine d'envoi (SPF, DKIM, DMARC), avec les
 *   corrections à apporter chez votre hébergeur (IONOS…).
 * Requêtes DNS par le résolveur du système : aucune donnée n'est envoyée à un tiers.
 */
import type { Ctx } from '../context';
import { BusinessError } from '../context';

export type CheckLevel = 'ok' | 'warn' | 'bad';

export interface EmailCheck {
  email: string;
  level: CheckLevel;
  reasons: string[];
  checked_at: string;
}

const DISPOSABLE = new Set(['yopmail.com', 'yopmail.fr', 'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'trashmail.com', 'jetable.org', 'temp-mail.org']);
const cache = new Map<string, { at: number; mx: boolean; a: boolean }>();

async function domainReceives(ctx: Ctx, domain: string): Promise<{ mx: boolean; a: boolean }> {
  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < 6 * 3600000) return hit;
  const mx = await ctx.services!.dnsLookup(domain, 'MX');
  let a = false;
  if (!mx.records.length) a = (await ctx.services!.dnsLookup(domain, 'A')).records.length > 0;
  const r = { at: Date.now(), mx: mx.records.length > 0 && !mx.records.every((x) => /\s\.?$/.test(x) || x.endsWith(' ')), a };
  cache.set(domain, r);
  return r;
}

export function syntaxOk(email: string): boolean {
  return /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(email.trim()) && !/\.\./.test(email);
}

export async function checkEmail(ctx: Ctx, raw: string): Promise<EmailCheck> {
  const email = raw.trim().toLowerCase();
  const out: EmailCheck = { email, level: 'ok', reasons: [], checked_at: new Date().toISOString() };
  if (!syntaxOk(email)) return { ...out, level: 'bad', reasons: ['Adresse mal formée'] };
  const domain = email.split('@')[1];
  if (DISPOSABLE.has(domain)) return { ...out, level: 'bad', reasons: ['Adresse jetable'] };
  if (!ctx.services) return { ...out, level: 'warn', reasons: ['Vérification du domaine indisponible (application de bureau uniquement)'] };
  try {
    const r = await domainReceives(ctx, domain);
    if (!r.mx && !r.a) return { ...out, level: 'bad', reasons: [`Le domaine ${domain} ne reçoit pas d'emails (aucun serveur de messagerie)`] };
    if (!r.mx) out.level = 'warn', out.reasons.push(`Aucun serveur de messagerie déclaré (MX) pour ${domain} : réception incertaine`);
  } catch (e) {
    out.level = 'warn';
    out.reasons.push(`Vérification impossible : ${e instanceof Error ? e.message : String(e)}`);
  }
  if (/^(noreply|no-reply|nepasrepondre|ne-pas-repondre)@/.test(email)) {
    out.level = 'bad';
    out.reasons.push("Adresse « ne pas répondre » : elle n'est pas lue");
  }
  if (!out.reasons.length) out.reasons.push('Le domaine accepte des emails (cela ne prouve pas que la boîte existe)');
  return out;
}

/** Bloque l'envoi vers une adresse invalide (rebond assuré). */
export async function assertDeliverable(ctx: Ctx, email: string): Promise<EmailCheck> {
  const c = await checkEmail(ctx, email);
  if (c.level === 'bad') throw new BusinessError(`Envoi bloqué : ${c.reasons[0]}.`, c.reasons);
  return c;
}

// ---------- Diagnostic du domaine d'envoi ----------

export interface DiagItem {
  key: 'spf' | 'dkim' | 'dmarc' | 'mx';
  label: string;
  level: CheckLevel;
  found: string | null;
  advice: string;
}

/** Sélecteurs DKIM courants (IONOS, Microsoft, Google, génériques). */
export const DKIM_SELECTORS = ['s1-ionos', 's2-ionos', 's42582890', 'default', 'dkim', 'mail', 'selector1', 'selector2', 'google', 'k1', 'ionos'];

export async function diagnoseDomain(ctx: Ctx, rawDomain: string, opts: { provider?: 'ionos' | 'autre' } = {}): Promise<DiagItem[]> {
  if (!ctx.services) throw new BusinessError("Le diagnostic fonctionne dans l'application de bureau.");
  const domain = rawDomain.trim().toLowerCase().replace(/^.*@/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new BusinessError('Domaine invalide.');
  const ionos = opts.provider === 'ionos';
  const items: DiagItem[] = [];
  // MX
  const mx = await ctx.services.dnsLookup(domain, 'MX');
  items.push({
    key: 'mx', label: 'Réception des emails (MX)', level: mx.records.length ? 'ok' : 'bad', found: mx.records.join(', ') || null,
    advice: mx.records.length ? 'Votre domaine reçoit les emails : les réponses des prospects vous parviendront.' : "Aucun serveur de réception : les réponses ne vous parviendront pas. Activez la messagerie du domaine chez votre hébergeur.",
  });
  // SPF
  const txt = await ctx.services.dnsLookup(domain, 'TXT');
  const spfs = txt.records.filter((r) => /^v=spf1\b/i.test(r.trim()));
  let spf: DiagItem;
  if (!spfs.length) {
    spf = { key: 'spf', label: 'SPF (serveurs autorisés à envoyer)', level: 'bad', found: null, advice: `Aucun enregistrement SPF : vos emails risquent d'arriver en spam. Ajoutez chez votre hébergeur un enregistrement TXT sur ${domain} commençant par « v=spf1 »${ionos ? ' et incluant les serveurs IONOS (IONOS propose de le créer automatiquement dans « Domaines & SSL → DNS »)' : ''}.` };
  } else if (spfs.length > 1) {
    spf = { key: 'spf', label: 'SPF (serveurs autorisés à envoyer)', level: 'bad', found: spfs.join(' | '), advice: 'Plusieurs enregistrements SPF : c\'est invalide. Fusionnez-les en un seul enregistrement « v=spf1 … ».' };
  } else {
    const v = spfs[0];
    const problems: string[] = [];
    if (/\+all\b/.test(v)) problems.push('« +all » autorise n\'importe qui à envoyer en votre nom : remplacez-le par « ~all » ou « -all »');
    if (ionos && !/ionos|1and1|perfora/i.test(v)) problems.push("les serveurs d'IONOS ne semblent pas inclus : vérifiez avec l'assistant DNS d'IONOS");
    spf = { key: 'spf', label: 'SPF (serveurs autorisés à envoyer)', level: problems.length ? 'warn' : 'ok', found: v, advice: problems.length ? `À corriger : ${problems.join(' ; ')}.` : 'SPF présent et cohérent.' };
  }
  items.push(spf);
  // DKIM
  let dkim: { sel: string; rec: string } | null = null;
  for (const sel of DKIM_SELECTORS) {
    const r = await ctx.services.dnsLookup(`${sel}._domainkey.${domain}`, 'TXT');
    const rec = r.records.find((x) => /v=DKIM1|p=/i.test(x));
    if (rec) { dkim = { sel, rec }; break; }
  }
  items.push({
    key: 'dkim', label: 'DKIM (signature des emails)', level: dkim ? 'ok' : 'warn', found: dkim ? `sélecteur « ${dkim.sel} »` : null,
    advice: dkim ? 'Signature DKIM trouvée.' : `Aucune signature DKIM trouvée parmi les sélecteurs courants. ${ionos ? "Chez IONOS : Email → paramètres du domaine → activez DKIM (ou « Configuration automatique » des DNS)." : 'Activez DKIM chez votre hébergeur de messagerie.'} Si vous l'avez déjà activé avec un sélecteur particulier, ce résultat peut être un faux négatif.`,
  });
  // DMARC
  const dm = await ctx.services.dnsLookup(`_dmarc.${domain}`, 'TXT');
  const rec = dm.records.find((r) => /^v=DMARC1/i.test(r.trim()));
  const policy = rec?.match(/;\s*p=(\w+)/i)?.[1]?.toLowerCase();
  items.push({
    key: 'dmarc', label: 'DMARC (politique anti-usurpation)', level: rec ? 'ok' : 'warn', found: rec ?? null,
    advice: rec
      ? policy === 'none' ? 'DMARC présent en mode observation (p=none) : suffisant pour commencer ; passez à « quarantine » quand SPF et DKIM sont corrects.' : `DMARC présent (politique : ${policy ?? 'non précisée'}).`
      : `Aucun DMARC. Ajoutez un enregistrement TXT nommé « _dmarc » sur ${domain} avec la valeur « v=DMARC1; p=none; » (mode observation), puis renforcez plus tard.`,
  });
  return items;
}
