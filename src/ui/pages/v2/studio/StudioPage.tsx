/**
 * Sales Studio (V2, lot 4) : préparation, découverte, offre, devis, conclusion,
 * historique des sessions. Adresses : /opportunites/:id/studio[/:etape].
 * Les étapes sont libres (aucune ne bloque les autres) ; la session est
 * enregistrée en continu et reprend à la dernière étape.
 */
import { useEffect } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { History, Presentation } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, ErrorState, Skeleton } from '../../../ds/components';
import { StudioPresentation } from '../present/DecksPage';
import { activeSession, cancelSession, isWorkStep, listSessions, sessionProgress, setStep, startSession, type SalesSession, type WorkStep } from '@/domain/v2/studio';
import { SaveProvider, StepBar, StudioHeader, studioPath, useStudioRefresh } from './shared';
import { PreparationStep } from './PreparationStep';
import { DiscoveryStep } from './DiscoveryStep';
import { OfferStep } from './OfferStep';
import { QuoteStep } from './QuoteStep';
import { ConclusionStep } from './ConclusionStep';
import { StudioHistory } from './StudioHistory';
import './studio.css';

export interface StudioOpp {
  id: number;
  title: string;
  company_id: number;
  company_name: string;
  company_city: string | null;
  stage_name: string | null;
  stage_kind?: string | null;
  stage_status_key?: string | null;
  contact_name: string | null;
  contact_id: number | null;
  status: string;
}

async function loadOpp(db: any, id: number): Promise<StudioOpp | null> {
  const o = await db.get(
    `SELECT o.id, o.title, o.company_id, o.contact_id, o.status, c.name AS company_name, c.city AS company_city, st.name AS stage_name, st.kind AS stage_kind, st.status_key AS stage_status_key,
            TRIM(COALESCE(ct.first_name, '') || ' ' || COALESCE(ct.last_name, '')) AS contact_name
       FROM opportunities o JOIN companies c ON c.id = o.company_id
       LEFT JOIN pipeline_stages st ON st.id = o.stage_id LEFT JOIN contacts ct ON ct.id = o.contact_id
      WHERE o.id = ?`, [id],
  );
  return o ? { ...o, contact_name: o.contact_name || null } : null;
}

export function StudioPage() {
  const { id, etape } = useParams();
  const oppId = Number(id);
  const opp = useQ('opportunites', ['studio', oppId, 'opp'], (c) => loadOpp(c.db, oppId), { enabled: Number.isFinite(oppId) });
  const session = useQ('opportunites', ['studio', oppId, 'session'], async (c) => (await activeSession(c.db, oppId)) ?? null, { enabled: Number.isFinite(oppId) });

  if (!Number.isFinite(oppId)) return <Navigate to="/opportunites" replace />;
  if (opp.error || session.error) return <ErrorState message={opp.error ?? session.error ?? ''} onRetry={() => { opp.reload(); session.reload(); }} />;
  if (opp.data === undefined || session.data === undefined) return <Skeleton rows={8} label="Chargement de Sales Studio…" />;
  if (!opp.data) return <EmptyState title="Opportunité introuvable" action={<Link className="v-btn v-btn-secondary" to="/opportunites">Retour aux opportunités</Link>} />;

  if (etape === 'historique') return <StudioHistory opp={opp.data} />;
  const s = session.data;
  if (!s) return <StartScreen opp={opp.data} />;
  if (!etape) return <Navigate to={studioPath(oppId, s.current_step ?? 'preparation')} replace />;
  if (etape === 'presentation') {
    return (
      <SaveProvider key={s.id} initial={s.updated_at}>
      <div className="ss-page">
        <StudioHeader session={s} opp={opp.data} actions={<Link className="v-btn v-btn-ghost" to={studioPath(oppId, 'historique')}><History size={16} aria-hidden="true" />Historique</Link>} />
        <StepBar oppId={oppId} current="presentation" progress={undefined} />
        <StudioPresentation sessionId={s.id} prospect={{ name: opp.data.company_name, city: opp.data.company_city }} back={studioPath(oppId, 'presentation')} />
      </div>
      </SaveProvider>
    );
  }
  if (!isWorkStep(etape)) return <Navigate to={studioPath(oppId, s.current_step ?? 'preparation')} replace />;
  return (
    <SaveProvider key={s.id} initial={s.updated_at}>
      <StudioSession opp={opp.data} session={s} step={etape} />
    </SaveProvider>
  );
}

function StudioSession({ opp, session, step }: { opp: StudioOpp; session: SalesSession; step: WorkStep }) {
  const { ctx, run, confirm } = useApp();
  const navigate = useNavigate();
  const progress = useQ('opportunites', ['studio', opp.id, 'progress', session.id], (c) => sessionProgress(c.db, session.id));
  const refresh = useStudioRefresh();
  useEffect(() => {
    // Étape courante enregistrée : la session reprend ici après une interruption.
    void setStep(ctx.db, session.id, step).then(() => { void refresh(opp.id, 'progress'); void refresh(opp.id, 'session'); });
  }, [ctx.db, session.id, step, opp.id, refresh]);

  const abandon = async () => {
    if (!(await confirm({ title: 'Abandonner cette session ?', message: 'Les saisies restent consultables dans l’historique ; aucun devis ni document n’est supprimé.', confirmLabel: 'Abandonner', danger: true }))) return;
    await run(() => cancelSession(ctx.db, session.id), 'Session abandonnée', { invalidate: ['opportunites'] });
    navigate(studioPath(opp.id, 'historique'));
  };

  return (
    <div className="ss-page">
      <StudioHeader
        session={session}
        opp={opp}
        actions={
          <>
            <Link className="v-btn v-btn-ghost" to={studioPath(opp.id, 'historique')}><History size={16} aria-hidden="true" />Historique</Link>
            <Button variant="ghost" onClick={abandon}>Abandonner la session</Button>
          </>
        }
      />
      <StepBar oppId={opp.id} current={step} progress={progress.data} />
      {step === 'preparation' && <PreparationStep opp={opp} session={session} />}
      {step === 'decouverte' && <DiscoveryStep opp={opp} session={session} />}
      {step === 'offre' && <OfferStep opp={opp} session={session} />}
      {step === 'devis' && <QuoteStep opp={opp} session={session} />}
      {step === 'conclusion' && <ConclusionStep opp={opp} session={session} />}
    </div>
  );
}

function StartScreen({ opp }: { opp: StudioOpp }) {
  const { ctx, run } = useApp();
  const navigate = useNavigate();
  const past = useQ('opportunites', ['studio', opp.id, 'sessions'], (c) => listSessions(c.db, { opportunityId: opp.id }));
  const start = async () => {
    const s = await run(() => startSession(ctx.db, opp.id), 'Session Sales Studio démarrée', { invalidate: ['opportunites'] });
    if (s) navigate(studioPath(opp.id, 'preparation'));
  };
  return (
    <div className="ss-page">
      <StudioHeader session={null} opp={opp} actions={past.data?.length ? <Link className="v-btn v-btn-ghost" to={studioPath(opp.id, 'historique')}><History size={16} aria-hidden="true" />Historique</Link> : undefined} />
      <EmptyState
        title="Aucune session en cours pour cette opportunité"
        icon={<Presentation className="v-i" aria-hidden="true" />}
        action={<Button variant="primary" onClick={start}>Préparer le rendez-vous</Button>}
      >
        La session rassemble le briefing, la découverte, l’offre, le brouillon de devis et la conclusion. Tout est enregistré en continu sur ce poste.
        {past.data?.length ? ` ${past.data.length} session(s) précédente(s) dans l’historique.` : ''}
      </EmptyState>
    </div>
  );
}
