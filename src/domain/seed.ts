/** Données initiales (au premier lancement uniquement). */
import type { Db } from '@/lib/db';
import { migrate, pendingMigrations } from '@/lib/db/migrations';
import { DEFAULT_STAGES } from './pipeline';
import { DEFAULT_PROJECT_STATUSES, DEFAULT_PROJECT_TEMPLATES, saveProjectTemplate } from './projects';
import { DEFAULT_SERVICES, createService } from './catalog';
import { DEFAULT_EMAIL_TEMPLATES } from './emails';
import { DEFAULT_SETTINGS, getSetting, patchSetting, setSetting, type SettingsKey } from './settings';
import { logEvent } from './audit';
import { BUILTIN_TEMPLATES } from '@/pdf/builtinTemplates';

export interface InitOptions {
  /**
   * Appelé avant toute migration d'une base existante (versions actuelle et cible).
   * S'il échoue, aucune migration n'est appliquée et l'erreur remonte : la base reste intacte.
   */
  beforeMigrate?: (from: number, to: number) => Promise<void>;
}

export async function initDatabase(db: Db, opts: InitOptions = {}): Promise<{ firstRun: boolean }> {
  const p = await pendingMigrations(db);
  if (p.pending > 0 && p.current > 0 && opts.beforeMigrate) await opts.beforeMigrate(p.current, p.target);
  const upgrading013 = p.pending > 0 && p.current > 0 && p.current < FIRST_V2_SCHEMA;
  // Réglages de l'agent tels qu'avant toute migration (certaines migrations 0.13 les modifient déjà).
  const before013 = upgrading013 ? await getSetting(db, 'prospecting') : null;
  await migrate(db);
  if (upgrading013) await suspendAgentAfterUpgrade(db, p.current, p.target, before013!);
  const seeded = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = '_seeded'");
  if (seeded) {
    await ensureEmailTemplates(db);
    await pipelineBackfillOnce(db);
    // Dates de réception, rebonds et exclusions historiques (rejouable, aucune donnée supprimée).
    const { deliverabilityBackfill } = await import('./prospecting/deliverabilityBackfill');
    await deliverabilityBackfill(db);
    return { firstRun: false };
  }
  await db.tx(async (t) => {
    for (const key of Object.keys(DEFAULT_SETTINGS) as SettingsKey[]) {
      const exists = await t.get('SELECT 1 FROM settings WHERE key = ?', [key]);
      if (!exists) await setSetting(t, key, DEFAULT_SETTINGS[key] as any);
    }
    if (!(await t.get('SELECT 1 FROM pipeline_stages'))) {
      for (const s of DEFAULT_STAGES) {
        await t.run('INSERT INTO pipeline_stages (name, position, kind, default_probability, color, status_key) VALUES (?, ?, ?, ?, ?, ?)', [s.name, s.position, s.kind, s.default_probability, s.color, s.status_key]);
      }
    }
    if (!(await t.get('SELECT 1 FROM project_statuses'))) {
      let pos = 1;
      for (const s of DEFAULT_PROJECT_STATUSES) {
        await t.run('INSERT INTO project_statuses (name, position, is_closed, color) VALUES (?, ?, ?, ?)', [s.name, pos++, s.is_closed, s.color]);
      }
    }
    if (!(await t.get('SELECT 1 FROM project_templates'))) {
      for (const tpl of DEFAULT_PROJECT_TEMPLATES) {
        await saveProjectTemplate(t, { name: tpl.name, description: null, service_type: tpl.service_type, tasks: tpl.tasks.map((k, i) => ({ ...k, position: i + 1 })) });
      }
    }
    if (!(await t.get('SELECT 1 FROM services'))) {
      for (const s of DEFAULT_SERVICES) await createService(t, s);
    }
    if (!(await t.get('SELECT 1 FROM doc_templates'))) {
      for (const tpl of BUILTIN_TEMPLATES) {
        await t.run(
          'INSERT INTO doc_templates (name, doc_type, engine, layout_json, is_default_quote, is_default_invoice, is_builtin) VALUES (?, ?, ?, ?, ?, ?, 1)',
          [tpl.name, 'tous', 'visuel', JSON.stringify(tpl.layout), tpl.defaultQuote ? 1 : 0, tpl.defaultInvoice ? 1 : 0],
        );
      }
    }
    await t.run("INSERT INTO settings (key, value) VALUES ('_seeded', ?)", [JSON.stringify(new Date().toISOString())]);
  });
  await ensureEmailTemplates(db);
  await db.run("INSERT INTO settings (key, value) VALUES ('_pipeline_sync_v1', '1') ON CONFLICT(key) DO NOTHING");
  return { firstRun: true };
}

/** Mise à jour 0.4 : les prospects existants sont placés une fois dans le pipeline. */
async function pipelineBackfillOnce(db: Db) {
  if (await db.get("SELECT 1 FROM settings WHERE key = '_pipeline_sync_v1'")) return;
  await db.tx(async (t) => {
    const { backfillPipeline } = await import('./prospectStatus');
    await backfillPipeline(t);
    await t.run("INSERT INTO settings (key, value) VALUES ('_pipeline_sync_v1', '1')");
  });
}

/** Ajoute les modèles d'email fournis manquants (sans écraser les personnalisations). */
async function ensureEmailTemplates(db: Db) {
  for (const t of DEFAULT_EMAIL_TEMPLATES) {
    await db.run('INSERT INTO email_templates (key, name, category, subject, body) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING', [t.key, t.name, t.category, t.subject, t.body]);
  }
}

/** Première version de schéma propre à Signal Desk 2.0 (la 0.13.1 est en version 11 ; 12 à 14 sont des versions intermédiaires de développement). */
export const FIRST_V2_SCHEMA = 15;

/**
 * Premier lancement après migration d'une base 0.13 vers 2.0 : l'agent de
 * prospection est désactivé, sa tournée automatique coupée et les envois de
 * prospection suspendus (garde-fou d'envoi). Rien d'autre n'est modifié.
 * Les valeurs précédentes sont conservées dans `_migration_v2` et le journal ;
 * la réactivation reste une décision manuelle dans les réglages de l'agent.
 */
export async function suspendAgentAfterUpgrade(db: Db, from: number, to: number, beforeMigration?: { enabled: boolean; auto_daily_run: boolean; sending_paused: boolean }): Promise<void> {
  const before = beforeMigration ?? await getSetting(db, 'prospecting');
  const previous = { enabled: before.enabled, auto_daily_run: before.auto_daily_run, sending_paused: before.sending_paused };
  await db.tx(async (t) => {
    await patchSetting(t, 'prospecting', { enabled: false, auto_daily_run: false, sending_paused: true });
    await t.run(
      `INSERT INTO settings (key, value, updated_at) VALUES ('_migration_v2', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [JSON.stringify({ from, to, at: new Date().toISOString(), previous })],
    );
    await logEvent(t, {
      entity: 'prospection', action: 'suspension_migration',
      summary: `Migration v${from} → v${to} : agent de prospection désactivé et envois suspendus jusqu'à réactivation manuelle`,
      details: previous,
    });
  });
}
