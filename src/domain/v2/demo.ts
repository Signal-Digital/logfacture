/**
 * Chargement des données de démonstration (version de développement et
 * démonstration navigateur uniquement). Refusé sur une base qui contient déjà
 * des données : rien n'est jamais mélangé ni écrasé. Toutes les adresses email
 * et tous les sites sont réécrits dans le domaine réservé .invalid (RFC 2606) :
 * aucun envoi ni aucune requête ne peut aboutir.
 */
import type { Db } from '@/lib/db';
import { BusinessError } from '@/domain/context';
import { seedDemoCrm } from './demoDataset';
import { seedPilot } from './demoPilot';

const COUNTED = ['companies', 'quotes', 'invoices', 'prospect_candidates', 'projects', 'opportunities'];

export async function isDatabaseEmpty(db: Db): Promise<boolean> {
  for (const t of COUNTED) {
    if (((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))?.n ?? 0) > 0) return false;
  }
  return true;
}

/** Domaine d'une adresse réécrit en .invalid (ex. contact@exemple-digital.fr → contact@exemple-digital.invalid). */
export function toInvalidEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 0) return email;
  const host = email.slice(at + 1).toLowerCase();
  if (host.endsWith('.invalid')) return email;
  return `${email.slice(0, at)}@${host.replace(/\.[a-z]+$/, '')}.invalid`;
}

export function toInvalidUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith('.invalid')) return url;
    u.hostname = u.hostname.replace(/\.[a-z]+$/, '') + '.invalid';
    return u.toString();
  } catch {
    return url;
  }
}

export async function loadDemoData(db: Db, opts: { allowed: boolean }): Promise<{ companies: number; candidates: number }> {
  if (!opts.allowed) throw new BusinessError('Les données de démonstration ne peuvent être chargées que dans la version de développement ou la démonstration navigateur.');
  if (!(await isDatabaseEmpty(db))) throw new BusinessError('La base contient déjà des données : le chargement de démonstration est refusé pour ne rien mélanger ni écraser.');
  await seedDemoCrm(db);
  await seedPilot(db);
  await db.tx(async (t) => {
    for (const c of await t.all<{ id: number; email: string | null; website: string | null }>('SELECT id, email, website FROM prospect_candidates')) {
      await t.run('UPDATE prospect_candidates SET email = ?, website = ? WHERE id = ?', [c.email && toInvalidEmail(c.email), c.website && toInvalidUrl(c.website), c.id]);
    }
    for (const d of await t.all<{ id: number; recipient: string | null }>('SELECT id, recipient FROM outreach_drafts WHERE recipient IS NOT NULL')) {
      await t.run('UPDATE outreach_drafts SET recipient = ? WHERE id = ?', [toInvalidEmail(d.recipient!), d.id]);
    }
    for (const c of await t.all<{ id: number; email: string | null; website: string | null }>('SELECT id, email, website FROM companies')) {
      await t.run('UPDATE companies SET email = ?, website = ? WHERE id = ?', [c.email && toInvalidEmail(c.email), c.website && toInvalidUrl(c.website), c.id]);
    }
    for (const k of await t.all<{ id: number; email: string | null }>('SELECT id, email FROM contacts WHERE email IS NOT NULL')) {
      await t.run('UPDATE contacts SET email = ? WHERE id = ?', [toInvalidEmail(k.email!), k.id]);
    }
    for (const o of await t.all<{ id: number; value: string }>("SELECT id, value FROM prospecting_optout WHERE kind = 'email'")) {
      await t.run('UPDATE prospecting_optout SET value = ? WHERE id = ?', [toInvalidEmail(o.value), o.id]);
    }
    for (const o of await t.all<{ id: number; value: string }>("SELECT id, value FROM prospecting_optout WHERE kind = 'domaine' AND value NOT LIKE '%.invalid'")) {
      await t.run('UPDATE prospecting_optout SET value = ? WHERE id = ?', [o.value.replace(/\.[a-z]+$/, '') + '.invalid', o.id]);
    }
    for (const a of await t.all<{ id: number; url: string }>('SELECT id, url FROM site_audits')) {
      await t.run('UPDATE site_audits SET url = ? WHERE id = ?', [toInvalidUrl(a.url), a.id]);
    }
  });
  const n = async (sql: string) => (await db.get<{ n: number }>(sql))?.n ?? 0;
  return { companies: await n('SELECT COUNT(*) AS n FROM companies'), candidates: await n('SELECT COUNT(*) AS n FROM prospect_candidates') };
}
