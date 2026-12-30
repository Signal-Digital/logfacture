/**
 * Migration sélective 0.13.1 → 2.0 (docs/v2/migration-selective) : les scripts
 * SQL sont exécutés tels quels sur une base fictive au schéma 14 (0.13.1 phase 3,
 * celle réellement installée),
 * puis la base est migrée par Signal Desk 2.0. Vérifie : garde-fous, aucune
 * suppression, empreintes des données financières, de la numérotation, du
 * registre d'opposition et du client conservé identiques, état attendu des
 * vues 2.0, agent désactivé et envois suspendus.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrations } from '@/lib/db/migrations';
import { createDb } from '@/lib/db';
import { nodeDriver } from '@/lib/db/nodeDriver';
import { initDatabase } from '@/domain/seed';
import { getSetting } from '@/domain/settings';
import { listRelations } from '@/domain/v2/relations';
import { listDeals } from '@/domain/v2/opportunities';

const DIR = join(__dirname, '../docs/v2/migration-selective');
const { DatabaseSync } = (process as any).getBuiltinModule('node:sqlite');
const tmp = mkdtempSync(join(tmpdir(), 'selection-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** Script tel que livré, sans les commandes propres à l'outil sqlite3 (lignes « . »). */
const script = (name: string, clientId?: number) => {
  let s = readFileSync(join(DIR, name), 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => !l.startsWith('.')).join('\n');
  if (clientId != null) s = s.replace('__ID_CLIENT_A_CONSERVER__', String(clientId));
  return s;
};
/** Exécute un script sur une connexion neuve, comme « sqlite3 -bail base < script ». */
const run = (path: string, sql: string) => {
  const c = new DatabaseSync(path);
  try { c.exec(sql); } catch (e) { if (c.isTransaction) c.exec('ROLLBACK'); throw e; } finally { c.close(); }
};

function fingerprints(db: any, client: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(join(DIR, 'empreintes.txt'), 'utf8').replace(/\r\n/g, '\n').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [table, cols, cond] = line.split('|');
    const where = cond ? `WHERE ${cond.replaceAll(':client', String(client))}` : '';
    const rows = db.prepare(`SELECT ${cols} FROM ${table} ${where} ORDER BY 1, 2`).all();
    out[table] = `${rows.length}:${createHash('sha256').update(JSON.stringify(rows)).digest('hex')}`;
  }
  return out;
}
const counts = (db: any) => Object.fromEntries(['campaigns', 'companies', 'contacts', 'opportunities', 'activities', 'outreach_drafts', 'prospect_candidates', 'inbox_messages', 'quotes', 'invoices', 'payments', 'prospecting_optout', 'prospect_searches']
  .map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as any).n]));
const n = (db: any, sql: string) => (db.prepare(sql).get() as any).n;

/** Base 0.13.1 fictive : 1 client signé (devis accepté, facture, paiement), 3 prospects CRM, 10 pistes, messages, relances, réponses. */
function base013(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  for (const m of migrations.filter((x) => x.version <= 14)) { db.exec(m.sql); db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(m.version, m.name); }
  db.exec(`
    INSERT INTO settings (key, value) VALUES ('_seeded', '1'), ('company', '{"trade_name":"Exemple (fictif)"}'),
      ('prospecting', '{"enabled":true,"auto_daily_run":true,"sending_paused":false,"daily_new_contacts_cap":20}'),
      ('automation', '{"recurring_auto_issue":true,"payment_reminders_auto":true,"local_notifications":true}');
    INSERT INTO campaigns (name, family, status) VALUES ('Artisans 21 (fictive)', 'direct', 'active'), ('Partenaires (fictive)', 'partenaire', 'suspendue'), ('Brouillon (fictive)', 'direct', 'brouillon');
    INSERT INTO pipeline_stages (name, position, kind) VALUES ('Contact établi', 1, 'open'), ('Client gagné', 2, 'won');
    INSERT INTO companies (id, name, kind, siren, email, city) VALUES (1, 'Client Signé Exemple', 'client', '999999981', 'contact@client.invalid', 'Beaune'),
      (2, 'Prospect A', 'prospect', '999990001', 'a@prospect.invalid', 'Dijon'), (3, 'Prospect B', 'prospect', '999990002', 'b@prospect.invalid', 'Dijon'),
      (4, 'Prospect avec devis', 'prospect', '999990003', 'c@prospect.invalid', 'Dijon');
    INSERT INTO contacts (company_id, first_name, last_name, email) VALUES (1, 'Claire', 'Exemple', 'claire@client.invalid'), (2, 'Jean', 'Exemple', 'jean@prospect.invalid');
    INSERT INTO opportunities (company_id, title, stage_id, status) VALUES (1, 'Site (gagnée)', 2, 'won'), (1, 'Maintenance', 1, 'open'), (2, 'Refonte', 1, 'open'), (3, 'Audit', 1, 'lost');
    INSERT INTO quotes (id, uuid, number, status, company_id, issue_date, total_ttc_cents, accepted_at) VALUES (1, 'u1', 'D-2026-0001', 'accepte', 1, '2026-10-01', 180000, '2026-10-02'),
      (2, 'u2', 'D-2026-0002', 'envoye', 4, '2026-11-01', 49000, NULL);
    INSERT INTO invoices (id, uuid, number, status, company_id, quote_id, issue_date, total_ttc_cents) VALUES (1, 'i1', 'F-2026-0001', 'payee', 1, 1, '2026-10-05', 180000);
    INSERT INTO payments (invoice_id, amount_cents, paid_at) VALUES (1, 180000, '2026-10-15');
    INSERT INTO number_sequences (series, year, last_number) VALUES ('D', 2026, 2), ('F', 2026, 1);
    INSERT INTO activities (type, title, company_id, status) VALUES ('relance', 'Relance client', 1, 'a_faire'), ('relance', 'Relance A', 2, 'a_faire'), ('appel', 'Appel B', 3, 'en_cours'),
      ('rdv', 'RDV B', 3, 'a_faire'), ('tache', 'URSSAF', NULL, 'a_faire'), ('relance', 'Ancienne', 2, 'fait');
    INSERT INTO prospect_searches (name, criteria, cursor, active) VALUES ('Artisans', '{}', '{"page":3}', 1);
    INSERT INTO email_templates (key, name, category, subject, body) VALUES ('perso', 'Modèle personnel', 'autre', 'Objet', 'Texte personnel');
    INSERT INTO prospecting_optout (kind, value, reason) VALUES ('siren', '998880005', 'STOP'), ('email', 'stop@piste.invalid', 'STOP');
  `);
  const st = ['nouveau', 'analyse', 'qualifie', 'ecarte', 'oppose'];
  for (let i = 1; i <= 10; i++) {
    db.prepare(`INSERT INTO prospect_candidates (id, siren, name, city, email, phone, executives, source, status) VALUES (?, ?, ?, 'Dijon', ?, '03 80 00 00 00', '[{"nom":"X"}]', 'sirene', ?)`)
      .run(i, String(998880000 + i), `Piste ${i}`, `p${i}@piste.invalid`, st[i % 5]);
    db.prepare(`INSERT INTO outreach_drafts (candidate_id, channel, recipient, body, status) VALUES (?, 'email', ?, 'Bonjour', ?)`).run(i, `p${i}@piste.invalid`, ['planifie', 'brouillon', 'approuve', 'envoye', 'annule'][i % 5]);
  }
  db.exec(`INSERT INTO inbox_messages (message_key, candidate_id, from_email, kind, status) VALUES ('k1', 1, 'p1@piste.invalid', 'reponse', 'a_traiter'), ('k2', 2, 'p2@piste.invalid', 'stop', 'traite');`);
  return db;
}

describe('migration sélective (scripts livrés) sur une base 0.13.1 fictive', () => {
  const path = join(tmp, 'copie.sqlite');
  const db = base013(path);
  const fp0 = fingerprints(db, 1);
  const c0 = counts(db);

  it('garde-fous : sans identifiant, avec un identifiant inconnu, rien n’est modifié', () => {
    expect(() => run(path, script('02-selection.sql'))).toThrow(/__ID_CLIENT_A_CONSERVER__/);
    expect(() => run(path, script('02-selection.sql', 999))).toThrow(/CHECK constraint failed/);
    expect(() => run(path, script('03-minimisation.sql'))).toThrow(/CHECK constraint failed/); // étape 2 pas faite
    expect(counts(db)).toEqual(c0);
    expect(fingerprints(db, 1)).toEqual(fp0);
    expect(n(db, "SELECT COUNT(*) AS n FROM companies WHERE archived_at IS NOT NULL")).toBe(0);
  });

  it('étape 2 : aucune suppression, empreintes identiques, plus rien d’actif hors client conservé', () => {
    run(path, script('02-selection.sql', 1));
    expect(counts(db)).toEqual(c0);
    expect(fingerprints(db, 1)).toEqual(fp0);
    expect(n(db, 'SELECT COUNT(*) AS n FROM companies WHERE archived_at IS NULL')).toBe(1);
    expect(n(db, "SELECT COUNT(*) AS n FROM prospect_candidates WHERE status IN ('nouveau','analyse','qualifie')")).toBe(0);
    expect(n(db, "SELECT COUNT(*) AS n FROM outreach_drafts WHERE status IN ('planifie','brouillon','approuve')")).toBe(0);
    expect(n(db, 'SELECT COUNT(*) AS n FROM prospect_searches WHERE active = 1')).toBe(0);
    expect(n(db, "SELECT COUNT(*) AS n FROM inbox_messages WHERE status = 'a_traiter'")).toBe(0);
    // Relances et appels des prospects annulés ; ceux du client, le RDV et la tâche sans entreprise restent (à décider à l'inventaire).
    expect(db.prepare("SELECT title FROM activities WHERE status IN ('a_faire','en_cours') ORDER BY title").all().map((r: any) => r.title)).toEqual(['RDV B', 'Relance client', 'URSSAF']);
    expect(db.prepare("SELECT title FROM opportunities WHERE archived_at IS NULL ORDER BY title").all().map((r: any) => r.title)).toEqual(['Maintenance', 'Site (gagnée)']);
    const p = JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'prospecting'").get() as any).value);
    expect([p.enabled, p.auto_daily_run, p.sending_paused, p.daily_new_contacts_cap]).toEqual([false, false, true, 20]);
    expect(n(db, "SELECT COUNT(*) AS n FROM campaigns WHERE status <> 'archivee'")).toBe(0);
    expect(n(db, 'SELECT COUNT(*) AS n FROM campaigns')).toBe(3);
    const a = JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'automation'").get() as any).value);
    expect([a.recurring_auto_issue, a.payment_reminders_auto, a.local_notifications]).toEqual([false, false, true]);
    expect(() => run(path, script('02-selection.sql', 1))).toThrow(/CHECK constraint failed/); // une seule fois
  });

  it('étape 3 (facultative) : coordonnées effacées, anti-doublon et entreprise ayant un devis conservés', () => {
    run(path, script('03-minimisation.sql'));
    expect(counts(db)).toEqual(c0);
    expect(fingerprints(db, 1)).toEqual(fp0);
    expect(db.prepare('SELECT siren, name, city, email, phone FROM prospect_candidates WHERE id = 1').get()).toEqual({ siren: '998880001', name: 'Piste 1', city: 'Dijon', email: null, phone: null });
    expect((db.prepare('SELECT email FROM companies WHERE id = 2').get() as any).email).toBeNull();
    expect((db.prepare('SELECT email FROM companies WHERE id = 4').get() as any).email).toBe('c@prospect.invalid');
    expect(db.prepare('SELECT first_name, last_name, email FROM contacts WHERE company_id = 2').get()).toEqual({ first_name: null, last_name: 'Contact effacé', email: null });
    expect((db.prepare('SELECT email FROM contacts WHERE company_id = 1').get() as any).email).toBe('claire@client.invalid');
  });

  it('migration 2.0 ensuite : empreintes identiques, seul le client dans Clients, agent désactivé', async () => {
    db.close();
    const drv = nodeDriver(path);
    const v2 = createDb(drv);
    const backups: [number, number][] = [];
    await initDatabase(v2, { beforeMigrate: async (f, t) => { backups.push([f, t]); } });
    expect(backups).toEqual([[14, migrations[migrations.length - 1].version]]);
    const a = await getSetting(v2, 'automation');
    expect([a.recurring_auto_issue, a.payment_reminders_auto]).toEqual([false, false]);
    expect((await listRelations(v2, {})).map((r) => r.name)).toEqual(['Client Signé Exemple']);
    expect((await listDeals(v2, {})).map((d) => d.title)).toEqual(['Maintenance']);
    const p = await getSetting(v2, 'prospecting');
    expect([p.enabled, p.auto_daily_run, p.sending_paused]).toEqual([false, false, true]);
    drv.close();
    const after = new DatabaseSync(path);
    const fp1 = fingerprints(after, 1);
    // Seul ajout attendu : 2.0 complète les modèles d'email manquants (ON CONFLICT DO NOTHING) ; les existants restent identiques.
    expect(Object.keys(fp0).filter((k) => fp0[k] !== fp1[k])).toEqual(['email_templates']);
    expect(after.prepare("SELECT name, subject, body FROM email_templates WHERE key = 'perso'").get()).toEqual({ name: 'Modèle personnel', subject: 'Objet', body: 'Texte personnel' });
    expect(n(after, 'SELECT COUNT(*) AS n FROM prospecting_optout')).toBe(2);
    after.close();
  });
});
