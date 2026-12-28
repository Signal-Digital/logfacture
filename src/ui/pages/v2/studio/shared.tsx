/** Sales Studio : éléments communs (en-tête, barre d'étapes, sauvegarde automatique). */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, HardDrive } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { errorMessage } from '../../../core/app';
import { ErrorState, PageHeader, Skeleton } from '../../../ds/components';
import { STUDIO_STEPS, commercialState, type SalesSession, type StepState, type WorkStep } from '@/domain/v2/studio';
import { groupLabel, stageGroup } from '@/domain/v2/opportunities';

export const studioPath = (oppId: number, step?: string) => `/opportunites/${oppId}/studio${step ? `/${step}` : ''}`;

/** Recharge les requêtes du studio (domaine Opportunités). */
export function useStudioRefresh() {
  const { queryClient } = useApp();
  return useCallback((...parts: unknown[]) => queryClient.invalidateQueries({ queryKey: ['opportunites', 'studio', ...parts] }), [queryClient]);
}

interface SaveState { savedAt: string | null; saving: boolean; error: string | null }
const SaveCtx = createContext<{ state: SaveState; track: <T>(p: Promise<T>) => Promise<T | undefined> } | null>(null);

/** Indicateur « enregistré » partagé par les étapes (sauvegarde continue). */
export function SaveProvider({ initial, children }: { initial: string | null; children: ReactNode }) {
  const [state, setState] = useState<SaveState>({ savedAt: initial, saving: false, error: null });
  const { toast } = useApp();
  const pending = useRef(0);
  const track = useCallback(async <T,>(p: Promise<T>) => {
    pending.current++;
    setState((s) => ({ ...s, saving: true }));
    try {
      const r = await p;
      pending.current--;
      setState({ savedAt: new Date().toISOString(), saving: pending.current > 0, error: null });
      return r;
    } catch (e) {
      pending.current--;
      const m = errorMessage(e);
      setState((s) => ({ ...s, saving: pending.current > 0, error: m.text }));
      toast(m.text, 'error', m.details);
      return undefined;
    }
  }, [toast]);
  return <SaveCtx.Provider value={{ state, track }}>{children}</SaveCtx.Provider>;
}

export function useSave() {
  const v = useContext(SaveCtx);
  if (!v) throw new Error('SaveProvider manquant');
  return v;
}

/** Valeur enregistrée automatiquement après une courte pause de saisie. */
export function useAutosave<T>(value: T, save: (v: T) => Promise<unknown>, delay = 600) {
  const { track } = useSave();
  const first = useRef(true);
  const saveRef = useRef(save);
  saveRef.current = save;
  const latest = useRef(value);
  latest.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void track(saveRef.current(value)); }, delay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(value)]);
  // Enregistre immédiatement ce qui est en attente quand on quitte l'étape.
  useEffect(() => () => {
    if (timer.current) { clearTimeout(timer.current); void track(saveRef.current(latest.current)); }
  }, [track]);
}

const hhmm = (iso: string | null) => (iso ? new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null);

export function SaveIndicator() {
  const { state } = useSave();
  const t = hhmm(state.savedAt);
  return (
    <span className="v-ss-save" role="status" aria-live="polite">
      <HardDrive size={14} aria-hidden="true" />
      {state.saving ? 'Enregistrement…' : state.error ? 'Non enregistré : voir le message' : t ? `Enregistré localement · ${t}` : 'Enregistrement automatique'}
    </span>
  );
}

const STATE_LABEL: Record<StepState, string> = { vide: 'vide', partiel: 'partiel', complet: 'complet' };

export function StepBar({ oppId, current, progress }: { oppId: number; current: string; progress: Record<WorkStep, StepState> | undefined }) {
  return (
    <nav className="v-ss-bar" aria-label="Étapes Sales Studio (accès libre, dans n’importe quel ordre)">
      {STUDIO_STEPS.map((s, i) => {
        if (!s.available) {
          return (
            <span key={s.key} className="v-ss-step ss-off" title="La présentation (diapositives, fenêtre publique) arrive au lot suivant.">
              <span className="v-n" aria-hidden="true">{i + 1}</span>
              {s.label}
              <span className="v-sr"> : non disponible dans cette version</span>
            </span>
          );
        }
        const st = progress?.[s.key as WorkStep];
        const cls = st === 'complet' ? 'done' : st === 'partiel' ? 'part' : '';
        const cur = current === s.key;
        return (
          <Link key={s.key} to={studioPath(oppId, s.key)} className={`v-ss-step ${cls}`} aria-current={cur ? 'step' : undefined}>
            <span className="v-n" aria-hidden="true">{st === 'complet' && !cur ? <Check size={12} /> : i + 1}</span>
            {s.label}
            {st && <span className="v-sr"> ({STATE_LABEL[st]})</span>}
          </Link>
        );
      })}
      <SaveIndicator />
    </nav>
  );
}

export function StudioHeader({ session, opp, actions }: { session: SalesSession | null; opp: { id: number; title: string; company_id: number; company_name: string; stage_name: string | null; stage_kind?: string | null; stage_status_key?: string | null; contact_name: string | null }; actions?: ReactNode }) {
  // Même libellé d'étape que la fiche opportunité et le pipeline (7 étapes validées).
  const stage = opp.stage_name ? groupLabel(stageGroup({ name: opp.stage_name, kind: opp.stage_kind ?? 'open', status_key: opp.stage_status_key ?? null })) : null;
  const state = useQ('opportunites', ['studio', opp.id, 'etat', session?.id ?? 0], (c) => (session ? commercialState(c.db, session.id) : Promise.resolve(null)));
  return (
    <PageHeader
      title={opp.title}
      sub={
        <span className="v-row v-wrap">
          <Link className="v-acc" to={`/clients/${opp.company_id}`}>{opp.company_name}</Link>
          {opp.contact_name && <><span className="v-faint" aria-hidden="true">·</span>{opp.contact_name}</>}
          {stage && <><span className="v-faint" aria-hidden="true">·</span>étape : {stage}</>}
          {state.data && <><span className="v-faint" aria-hidden="true">·</span>état : {state.data.label}</>}
          <span className="v-faint" aria-hidden="true">·</span>
          Sales Studio{session ? (session.status === 'terminee' ? ' · session terminée' : ' · session en cours') : ''}
        </span>
      }
      actions={actions}
    />
  );
}

/** « 1 234,56 » → centimes (null si invalide). */
export function parseEurosSafe(v: string): number | null {
  const s = v.replace(/[\s  €]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [i, d = ''] = s.split('.');
  return Number(i) * 100 + Number((d + '00').slice(0, 2));
}

export function Unknown({ children = 'inconnu' }: { children?: ReactNode }) {
  return <span className="v-unknown" title="Donnée non disponible : elle n’est pas comptée comme zéro">{children}</span>;
}

/**
 * Comme QueryView, mais attend des données à jour avant le premier affichage
 * d'un formulaire à saisie locale (pas d'état initial périmé après une
 * sauvegarde faite en quittant l'étape).
 */
export function FreshView<T>({ q, children }: { q: { data: T | undefined; fetching: boolean; error: string | null; reload: () => void }; children: (d: T) => ReactNode }) {
  const shown = useRef(false);
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (q.data === undefined || (!shown.current && q.fetching)) return <Skeleton rows={6} />;
  shown.current = true;
  return <>{children(q.data)}</>;
}
