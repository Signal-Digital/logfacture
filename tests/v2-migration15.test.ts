/** Lot 1 V2 — migration 15 : ajouts seulement, rien de perdu, modèle unifié lisible. */
import { describe, expect, it } from 'vitest';
import { createDb } from '@/lib/db';
import { nodeDriver } from '@/lib/db/nodeDriver';
import { migrate, migrations } from '@/lib/db/migrations';
import { newCtx } from './helpers';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import { amountKnown, listInteractions, relationshipOf } from '@/domain/v2/model';
import { createActivity } from '@/domain/activities';

const NEW_TABLES = ['objectives', 'time_entries', 'expenses', 'cash_snapshots', 'sales_sessions', 'sales_discovery_answers', 'sales_offer_configs', 'sales_notes', 'sales_decks', 'sales_slides', 'references_verified'];

async function tableCounts(db: ReturnType<typeof createDb>) {
  const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const out: Record<string, number> = {};
  for (const t of tables) out[t.name] = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t.name}"`))!.n;
  return out;
}

describe('migration 15 (V2 socle)', () => {
  it('base en version 14 avec données : mêmes lignes, mêmes montants et numéros ; nouvelles tables vides', async () => {
    // Base au schéma 14 (0.13.1) remplie, puis migration.
    const v14 = createDb(nodeDriver(':memory:'));
    await v14.batch(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    for (const m of migrations.filter((x) => x.version <= 14)) {
      await v14.tx(async (t) => { await t.batch(m.sql); await t.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [m.version, m.name]); });
    }
    // Données représentatives insérées sous le schéma 14.
    await v14.run("INSERT INTO companies (name, kind, email) VALUES ('Exemple A', 'client', 'a@exemple-a.invalid'), ('Exemple B', 'prospect', NULL)");
    await v14.run("INSERT INTO pipeline_stages (name, position) VALUES ('Contact', 1)");
    await v14.run("INSERT INTO opportunities (company_id, title, stage_id, amount_cents) VALUES (1, 'Site', 1, 150000), (2, 'Audit', 1, 0)");
    await v14.run("INSERT INTO activities (type, title, company_id, due_at) VALUES ('rdv', 'RDV découverte', 1, '2026-12-30T10:00:00')");
    const before = await tableCounts(v14);
    const oppBefore = await v14.all('SELECT * FROM opportunities ORDER BY id');
    const compBefore = await v14.all('SELECT * FROM companies ORDER BY id');
    await migrate(v14);
    const after = await tableCounts(v14);
    for (const [t, n] of Object.entries(before)) if (t !== 'schema_migrations') expect(after[t], t).toBe(n);
    // Une ligne par migration postérieure à la 14 (15, puis les migrations additives des lots suivants).
    expect(after.schema_migrations).toBe(before.schema_migrations + migrations.filter((x) => x.version > 14).length);
    for (const t of NEW_TABLES) expect(after[t], t).toBe(0);
    // Colonnes existantes identiques (les nouvelles valent NULL).
    const oppAfter = await v14.all<any>('SELECT * FROM opportunities ORDER BY id');
    oppAfter.forEach((o, i) => {
      for (const [k, v] of Object.entries(oppBefore[i] as object)) expect(o[k], k).toEqual(v);
      expect(o.amount_known).toBeNull();
    });
    const compAfter = await v14.all<any>('SELECT * FROM companies ORDER BY id');
    compAfter.forEach((c, i) => { for (const [k, v] of Object.entries(compBefore[i] as object)) expect(c[k], k).toEqual(v); });
    expect(compAfter.map(relationshipOf)).toEqual(['client', 'prospect']);
    expect(oppAfter.map(amountKnown)).toEqual([true, false]);
    // Historique unifié lisible.
    const h = await listInteractions(v14, 1);
    expect(h.map((x) => [x.source, x.kind, x.title])).toEqual([['activite', 'rdv', 'RDV découverte']]);
  });

  it('historique unifié sur le jeu de référence : activités, journal, sans doublon de données', async () => {
    const ctx = await newCtx();
    const ref = await seedReferenceDataset(ctx.db);
    await createActivity(ctx.db, { type: 'appel', title: 'Appel de suivi (exemple)', company_id: ref.companies.cabinet });
    const h = await listInteractions(ctx.db, ref.companies.cabinet);
    expect(h.some((x) => x.source === 'activite' && x.title === 'Appel de suivi (exemple)')).toBe(true);
    expect(h.some((x) => x.source === 'journal')).toBe(true);
    // La vue n'écrit rien : impossible d'y insérer.
    await expect(ctx.db.run("INSERT INTO v_interactions (source) VALUES ('x')")).rejects.toThrow();
  });
});
