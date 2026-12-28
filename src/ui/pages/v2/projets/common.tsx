/** Projets (V2) : éléments partagés entre le tableau, la liste, la fiche et les modèles. */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { formatEuro } from '@/lib/format';
import { elapsedMinutes } from '@/domain/v2/time';

/** Provenance d'une valeur (Réel, Saisi, Estimation) : jamais d'estimation sans son étiquette. */
export function Prov({ k }: { k: 'r' | 's' | 'e' }) {
  return <span className={`v-prov ${k}`}>{k === 'r' ? 'Réel' : k === 's' ? 'Saisi' : 'Estimation'}</span>;
}

/** Valeur inconnue, affichée comme telle (jamais comme zéro), avec son motif. */
export function Unknown({ why, children = 'inconnu' }: { why: string; children?: ReactNode }) {
  return <span className="v-unknown" title={why}>{children}<span className="v-sr"> ({why})</span></span>;
}

export function money(cents: number | null | undefined, why = 'montant non renseigné'): ReactNode {
  return cents == null ? <Unknown why={why} /> : formatEuro(cents);
}

export function rate(cents: number | null): string {
  return cents == null ? '' : `${formatEuro(cents)}/h`;
}

/** Date courte « 15/01 » (affichage dans les cartes et jalons). */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}`;
}

export function isLate(iso: string | null | undefined, todayIso: string): boolean {
  return !!iso && iso.slice(0, 10) < todayIso;
}

/** Durée écoulée « 01:12:05 » d'un minuteur en cours, mise à jour chaque seconde (calcul local). */
export function useElapsed(startedAt: string | null | undefined): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [startedAt]);
  if (!startedAt) return '00:00:00';
  const s = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export function elapsedNow(startedAt: string): number {
  return elapsedMinutes(startedAt, new Date());
}

/** Lien vers l'ancienne interface, joignable pendant la transition. */
export function LegacyLink({ to }: { to: string }) {
  return (
    <Link className="v-btn v-btn-ghost v-btn-sm" to={to} title="Écran de la version 0.13, conservé pendant la transition">
      <History size={14} aria-hidden="true" />Ancienne interface
    </Link>
  );
}
