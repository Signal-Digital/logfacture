/**
 * Célébrations : une bonne nouvelle (objectif atteint, rendez-vous décroché,
 * devis signé) s'affiche une seule fois, avec des confettis.
 */
import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { CalendarCheck, FileSignature, Trophy } from 'lucide-react';
import { useApp, useData } from '../core/app';
import { Button } from './ui';
import { acknowledgeCelebrations, pendingCelebrations } from '@/domain/performance';

const COLORS = ['#14b8a6', '#f59e0b', '#6366f1', '#ec4899', '#22c55e', '#0ea5e9'];

export function Celebrations() {
  const { ctx, run } = useApp();
  const { pathname } = useLocation();
  // Vérifiée à chaque action (rechargement des données) et à chaque changement de page.
  const { data } = useData((c) => pendingCelebrations(c.db), [pathname]);
  const confetti = useMemo(
    () => Array.from({ length: 70 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.6, dur: 2.2 + Math.random() * 1.6, color: COLORS[i % COLORS.length], rot: Math.random() * 360, size: 6 + Math.random() * 6 })),
    [data?.length],
  );
  if (!data?.length) return null;
  const main = data[0];
  const Icon = main.kind === 'signature' ? FileSignature : main.kind === 'rdv' ? CalendarCheck : Trophy;
  const close = () => run(() => acknowledgeCelebrations(ctx.db, data.map((c) => c.key)));
  return (
    <div className="celebration-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()} role="dialog" aria-modal="true" aria-label="Félicitations">
      <div className="confetti" aria-hidden="true">
        {confetti.map((c, i) => (
          <i key={i} style={{ left: `${c.left}%`, background: c.color, width: c.size, height: c.size * 0.45, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`, transform: `rotate(${c.rot}deg)` }} />
        ))}
      </div>
      <div className="celebration-card">
        <div className="celebration-icon"><Icon size={34} /></div>
        <h2>{main.title}</h2>
        <p>{main.detail}</p>
        {data.length > 1 && (
          <ul>
            {data.slice(1, 5).map((c) => <li key={c.key}>{c.title}</li>)}
            {data.length > 5 && <li>… et {data.length - 5} autre(s) bonne(s) nouvelle(s)</li>}
          </ul>
        )}
        <Button variant="accent" onClick={close} autoFocus>Merci, on continue !</Button>
      </div>
    </div>
  );
}
