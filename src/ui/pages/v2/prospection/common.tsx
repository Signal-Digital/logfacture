/** Prospection V2 : éléments communs aux écrans du module (en-tête, bandeau de suspension, catégories). */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, History } from 'lucide-react';
import { useApp } from '../../../core/app';
import { PageHeader, Pill } from '../../../ds/components';
import type { PisteCategory } from '@/domain/v2/prospection';
import type { EvidenceKind } from '@/domain/prospecting/scoringV2';
import './prospection.css';

export const PROS_SUB = 'Campagnes, pistes détectées et résultats. Chaque premier message est approuvé par vous, puis envoyé par vous.';

/** Bandeau persistant quand les envois de prospection sont suspendus (état réel des réglages). */
export function SuspensionBanner() {
  const { settings } = useApp();
  if (!settings.prospecting.sending_paused) return null;
  return (
    <div className="v-banner warn pro-banner" role="status" data-testid="suspension-banner">
      <AlertTriangle className="v-i" size={16} aria-hidden="true" />
      <div>
        <b>Envois de prospection suspendus.</b> Premiers emails et relances ne partent pas : vous pouvez valider des pistes et approuver des messages, ils attendent dans la file. Les réponses aux personnes qui vous ont écrit restent possibles.
      </div>
      <Link className="v-act v-sm" to="/parametres/prospection">Réglages</Link>
    </div>
  );
}

export function ProsHead({ actions }: { actions?: ReactNode }) {
  return (
    <>
      <PageHeader title="Prospection" sub={PROS_SUB} actions={actions} />
      <SuspensionBanner />
    </>
  );
}

export function CategoryPill({ category }: { category: PisteCategory }) {
  return <Pill tone={category.tone}>{category.label}</Pill>;
}

export const EVIDENCE_LABELS: Record<EvidenceKind, { label: string; cls: string }> = {
  fait: { label: 'Fait vérifié', cls: 'fact' },
  indice: { label: 'Indice', cls: 'hint' },
  inconnu: { label: 'Inconnu', cls: 'unk' },
};

/** Nombre ou « — » (non applicable ou inconnu, jamais zéro). */
export function orDash(n: number | null | undefined): string {
  return n == null ? '—' : String(n);
}

export function LegacyLink() {
  return (
    <p className="v-faint v-sm" style={{ marginTop: 24 }}>
      <History size={12} aria-hidden="true" style={{ verticalAlign: '-1px', marginRight: 4 }} />
      Toutes les fonctions de la version 0.13 restent disponibles : <Link to="/prospection/ancienne">Ancienne interface</Link>.
    </p>
  );
}
