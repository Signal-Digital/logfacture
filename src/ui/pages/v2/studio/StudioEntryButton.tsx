/**
 * Accès à Sales Studio depuis la fiche opportunité : « Préparer le rendez-vous »
 * (démarre une session) ou « Reprendre la session » (session en cours, reprise
 * à la dernière étape).
 */
import { Link, useNavigate } from 'react-router-dom';
import { Presentation } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button } from '../../../ds/components';
import { activeSession, startSession } from '@/domain/v2/studio';
import { studioPath } from './shared';

export function StudioEntryButton({ opportunityId, variant = 'primary' }: { opportunityId: number; variant?: 'primary' | 'secondary' }) {
  const { ctx, run } = useApp();
  const navigate = useNavigate();
  const q = useQ('opportunites', ['studio', opportunityId, 'session'], async (c) => (await activeSession(c.db, opportunityId)) ?? null);
  const icon = <Presentation size={16} aria-hidden="true" />;
  if (q.data) {
    return <Link className={`v-btn v-btn-${variant}`} to={studioPath(opportunityId, q.data.current_step ?? 'preparation')}>{icon}Reprendre la session</Link>;
  }
  return (
    <Button variant={variant} icon={icon} disabled={q.data === undefined} onClick={async () => {
      const s = await run(() => startSession(ctx.db, opportunityId), 'Session Sales Studio démarrée', { invalidate: ['opportunites'] });
      if (s) navigate(studioPath(opportunityId, 'preparation'));
    }}>Préparer le rendez-vous</Button>
  );
}
