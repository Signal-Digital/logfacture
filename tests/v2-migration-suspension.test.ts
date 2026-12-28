/**
 * Bascule 0.13 → 2.0 : au premier lancement après migration, l'agent de
 * prospection est désactivé et les envois suspendus, sans autre modification.
 */
import { describe, expect, it } from 'vitest';
import { createDb } from '@/lib/db';
import { nodeDriver } from '@/lib/db/nodeDriver';
import { migrations } from '@/lib/db/migrations';
import { initDatabase } from '@/domain/seed';
import { getSetting, patchSetting } from '@/domain/settings';
import { newCtx } from './helpers';

/** Base au schéma 14 (0.13.1), initialisée comme par la 0.13.1, agent actif. */
async function base013() {
  const db = createDb(nodeDriver(':memory:'));
  await db.batch(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  for (const m of migrations.filter((x) => x.version <= 14)) {
    await db.batch(m.sql);
    await db.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [m.version, m.name]);
  }
  await db.run("INSERT INTO settings (key, value) VALUES ('_seeded', '1')");
  await db.run("INSERT INTO settings (key, value) VALUES ('prospecting', ?)", [JSON.stringify({ enabled: true, auto_daily_run: true, sending_paused: false, daily_new_contacts_cap: 20 })]);
  await db.run("INSERT INTO settings (key, value) VALUES ('company', ?)", [JSON.stringify({ trade_name: 'Exemple (fictif)' })]);
  return db;
}

describe('premier lancement après migration 0.13 → 2.0', () => {
  it('agent désactivé, tournée automatique coupée, envois suspendus ; valeurs précédentes conservées ; rien d’autre ne change', async () => {
    const db = await base013();
    const companyBefore = (await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'company'"))!.value;
    let backup: [number, number] | null = null;
    await initDatabase(db, { beforeMigrate: async (f, t) => { backup = [f, t]; } });
    expect(backup).toEqual([14, migrations[migrations.length - 1].version]);
    const p = await getSetting(db, 'prospecting');
    expect({ enabled: p.enabled, auto: p.auto_daily_run, paused: p.sending_paused }).toEqual({ enabled: false, auto: false, paused: true });
    expect(p.daily_new_contacts_cap).toBe(20);
    const mark = JSON.parse((await db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_migration_v2'"))!.value);
    expect(mark).toMatchObject({ from: 14, previous: { enabled: true, auto_daily_run: true, sending_paused: false } });
    expect((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'suspension_migration'"))!.n).toBe(1);
    expect((await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'company'"))!.value).toBe(companyBefore);

    // Réactivation manuelle : un lancement suivant ne re-suspend pas.
    await patchSetting(db, 'prospecting', { enabled: true, sending_paused: false });
    await initDatabase(db);
    expect((await getSetting(db, 'prospecting')).enabled).toBe(true);
  });

  it('nouvelle installation 2.0 : aucune suspension inscrite', async () => {
    const { db } = await newCtx();
    expect(await db.get("SELECT 1 FROM settings WHERE key = '_migration_v2'")).toBeUndefined();
  });
});
