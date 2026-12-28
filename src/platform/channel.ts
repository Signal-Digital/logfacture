/**
 * Canal de compilation (lot 0 de la V2). La version de développement (« Signal Desk Dev »)
 * a son propre identifiant, son dossier de données, son trousseau et ses sauvegardes ;
 * le cœur natif y refuse tout envoi SMTP et toute lecture IMAP (src-tauri/src/channel.rs).
 */
import type { AppInfo } from './types';

/** Les tâches automatiques ne tournent jamais dans la version de développement. */
export function backgroundTasksDisabled(info: Pick<AppInfo, 'channel'>): boolean {
  return info.channel === 'developpement';
}

/** Libellé court affiché dans l'interface. */
export function channelLabel(info: Pick<AppInfo, 'channel' | 'version' | 'commit'>): string | null {
  if (info.channel !== 'developpement') return null;
  return `Développement · ${info.version} · ${info.commit ?? 'commit inconnu'}`;
}
