/**
 * Lot 8 — retour arrière : toutes les migrations V2 (version > 14) sont additives,
 * pour que Signal Desk 0.13.1 continue d'ouvrir une base migrée (ses requêtes ne
 * voient que des tables et colonnes qu'il connaît, inchangées).
 */
import { describe, expect, it } from 'vitest';
import { migrations } from '@/lib/db/migrations';
import { newCtx } from './helpers';

/** Découpe le SQL en instructions, en gardant entiers les corps de déclencheurs (BEGIN … END;). */
function statements(sql: string): string[] {
  const clean = sql.replace(/--[^\n]*/g, '');
  const out: string[] = [];
  let buf = '';
  let inTrigger = false;
  for (const part of clean.split(';')) {
    buf += part + ';';
    if (/\bBEGIN\b/i.test(part) && !/\bEND\b/i.test(part)) inTrigger = true;
    if (inTrigger && !/\bEND\s*$/i.test(part.trim())) continue;
    inTrigger = false;
    if (buf.replace(/;/g, '').trim()) out.push(buf.trim());
    buf = '';
  }
  return out;
}

const ALLOWED = [
  /^CREATE TABLE IF NOT EXISTS\b/i,
  /^CREATE (UNIQUE )?INDEX IF NOT EXISTS\b/i,
  /^CREATE TRIGGER IF NOT EXISTS\b/i,
  /^CREATE VIEW IF NOT EXISTS\b/i,
  /^ALTER TABLE \w+ ADD COLUMN\b/i,
  /^INSERT OR IGNORE INTO\b/i,
];

describe('Lot 8 — migrations V2 additives (retour arrière vers 0.13.1)', () => {
  const v2 = migrations.filter((m) => m.version > 14);

  it('liste des migrations V2 : numéros croissants, sans doublon', () => {
    const versions = migrations.map((m) => m.version);
    expect([...versions].sort((a, b) => a - b)).toEqual(versions);
    expect(new Set(versions).size).toBe(versions.length);
    expect(v2.map((m) => m.version)).toEqual([15, 17, 19, 20, 22, 23, 24, 25, 26]);
  });

  for (const m of migrations.filter((x) => x.version > 14)) {
    it(`migration ${m.version} : uniquement des ajouts (aucun DROP, RENAME, DELETE ni UPDATE de données existantes)`, () => {
      const bad = statements(m.sql).filter((s) => !ALLOWED.some((re) => re.test(s)));
      expect(bad).toEqual([]);
    });
  }

  it('les tables et colonnes de la version 14 sont toutes présentes et inchangées après migration', async () => {
    const before = await newCtx();
    const cols = async (ctx: Awaited<ReturnType<typeof newCtx>>) => {
      const tables = await ctx.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
      const res: Record<string, string[]> = {};
      for (const t of tables) res[t.name] = (await ctx.db.all<{ name: string; type: string; notnull: number; dflt_value: string | null }>(`PRAGMA table_info(${t.name})`)).map((c) => `${c.name}:${c.type}:${c.notnull}:${c.dflt_value}`);
      return res;
    };
    const full = await cols(before);
    // Reconstitue le schéma 14 en rejouant les migrations 1 à 14 sur une base vierge.
    const { DatabaseSync } = (globalThis as any).process.getBuiltinModule('node:sqlite');
    const mem = new DatabaseSync(':memory:');
    for (const m of migrations.filter((x) => x.version <= 14)) mem.exec(m.sql);
    const t14 = (mem.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name);
    for (const t of t14) {
      const c14 = (mem.prepare(`PRAGMA table_info(${t})`).all() as any[]).map((c) => `${c.name}:${c.type}:${c.notnull}:${c.dflt_value}`);
      expect(full[t], `table ${t} absente après migration`).toBeDefined();
      // Chaque colonne connue de 0.13 garde le même nom, le même type, la même contrainte NOT NULL et la même valeur par défaut.
      expect(full[t].slice(0, c14.length)).toEqual(c14);
      // Toute colonne ajoutée par la V2 accepte NULL ou a une valeur par défaut (les INSERT de 0.13 restent valides).
      for (const extra of full[t].slice(c14.length)) {
        const [, , notnull, dflt] = extra.split(':');
        expect(notnull === '0' || dflt !== 'null', `${t}.${extra}`).toBe(true);
      }
    }
    mem.close(); before.close();
  });
});
