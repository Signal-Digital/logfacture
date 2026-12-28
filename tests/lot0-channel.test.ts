/**
 * Lot 0 (AC-NR-06) — côté interface : aucune tâche automatique (tournée de
 * l'agent, lecture IMAP, factures récurrentes, sauvegardes, rappels) dans la
 * version de développement ; production et démonstration inchangées.
 */
import { describe, expect, it } from 'vitest';
import { backgroundTasksDisabled, channelLabel } from '@/platform/channel';

describe('canal de compilation (lot 0)', () => {
  it('aucune tâche automatique dans la version de développement', () => {
    expect(backgroundTasksDisabled({ channel: 'developpement' })).toBe(true);
    expect(backgroundTasksDisabled({ channel: 'production' })).toBe(false);
    // Mode démonstration navigateur (aucun canal) : comportement 0.13 inchangé.
    expect(backgroundTasksDisabled({})).toBe(false);
  });

  it('version et commit affichés en développement uniquement', () => {
    expect(channelLabel({ channel: 'developpement', version: '2.0.0-alpha.1', commit: 'abc1234' })).toBe('Développement · 2.0.0-alpha.1 · abc1234');
    expect(channelLabel({ channel: 'production', version: '0.13.2', commit: 'abc1234' })).toBeNull();
  });
});
