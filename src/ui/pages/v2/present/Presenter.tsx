/**
 * Projection d'un support (lot 5).
 * - Deux écrans : fenêtre publique séparée (contenu public seulement) +
 *   vue présentateur (diapositive courante, suivante, notes, minuteur).
 * - Un écran sécurisé : la fenêtre principale n'affiche que la diapositive
 *   publique ; les notes ne sont jamais chargées (absentes du DOM).
 * Chaque changement de diapositive est journalisé (reprise après fermeture forcée).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Lock, Monitor, ShieldAlert, ShieldCheck, Unplug } from 'lucide-react';
import { useApp } from '../../../core/app';
import { Button, Kbd } from '../../../ds/components';
import {
  buildPublicDeck, endProjection, presenterNotes, recordEvent, recordSlide, resumableProjection, startProjection,
  type ProjectionMode, type PublicDeck,
} from '@/domain/v2/deck';
import { captureProtectionStatus, defaultMode, isTauri, LOST_AFTER_MS, onScreensChanged, openPublicWindow, screenCount, setCaptureProtection, setFullscreen, type PresenterLink, type ToPresenter } from './channel';
import { BlankSlide, SlideView } from './SlideView';

const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** Démarrage unique : un double montage (mode strict de React) ne crée jamais deux projections. */
const preparing = new Map<string, Promise<any>>();
function prepareOnce<T>(id: number, mode: string, fn: () => Promise<T>): Promise<T> {
  const k = `${id}:${mode}`;
  let p = preparing.get(k) as Promise<T> | undefined;
  if (!p) { p = fn().finally(() => setTimeout(() => preparing.delete(k), 0)); preparing.set(k, p); }
  return p;
}

export function PresenterPage() {
  const { deckId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { ctx } = useApp();
  const id = Number(deckId);
  const back = params.get('retour') || `/opportunites/presentations/${id}`;
  const sessionId = params.get('session') ? Number(params.get('session')) : null;
  const [mode, setMode] = useState<ProjectionMode | null>(null);
  const [deck, setDeck] = useState<PublicDeck | null>(null);
  const [slideIds, setSlideIds] = useState<number[]>([]);
  const [projectionId, setProjectionId] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<number>(Date.now());
  const [index, setIndex] = useState(0);
  const [black, setBlack] = useState(false);
  const [phase, setPhase] = useState<'run' | 'exit'>('run');
  const [error, setError] = useState<string | null>(null);

  // Démarrage ou reprise.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const asked = params.get('mode') as ProjectionMode | null;
        const m: ProjectionMode = asked === 'deux_ecrans' || asked === 'un_ecran' ? asked : defaultMode(await screenCount());
        const { pub, pid, start, t0 } = await prepareOnce(id, m, async () => {
          const pub = await buildPublicDeck(ctx, id);
          if (!pub.deck.slides.length) throw new Error('Le support ne contient aucune diapositive présentable.');
          const prev = await resumableProjection(ctx.db, id);
          let pid: number; let start = 0; let t0 = Date.now();
          if (prev && prev.mode === m) {
            pid = prev.id; start = Math.min(prev.current_index, pub.deck.slides.length - 1); t0 = Date.parse(prev.started_at);
            await recordEvent(ctx.db, pid, 'reprise', start, pub.deck.slides[start]?.title);
          } else {
            if (prev) { start = Math.min(prev.current_index, pub.deck.slides.length - 1); await endProjection(ctx.db, prev.id); }
            const r = await startProjection(ctx, { deckId: id, sessionId, mode: m });
            pid = r.projection.id; t0 = Date.parse(r.projection.started_at);
            if (start > 0) await recordSlide(ctx.db, pid, start, pub.deck.slides[start].title);
          }
          return { pub, pid, start, t0 };
        });
        if (cancelled) return;
        setDeck(pub.deck); setSlideIds(pub.slideIds); setProjectionId(pid); setIndex(start); setStartedAt(t0); setMode(m);
        await setFullscreen(true);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const total = deck?.slides.length ?? 0;
  const goTo = useCallback((i: number) => {
    if (!deck || projectionId == null) return;
    const n = Math.max(0, Math.min(total - 1, i));
    setIndex((cur) => {
      if (cur !== n) void recordSlide(ctx.db, projectionId, n, deck.slides[n].title);
      return n;
    });
    setBlack(false);
  }, [deck, projectionId, total, ctx.db]);

  const toggleBlack = useCallback(() => {
    setBlack((b) => {
      if (projectionId != null) void recordEvent(ctx.db, projectionId, 'ecran_noir', null, null, b ? 'fin' : 'début');
      return !b;
    });
  }, [projectionId, ctx.db]);

  const finish = useCallback(async () => {
    if (projectionId != null) await endProjection(ctx.db, projectionId);
    await setFullscreen(false);
    await setCaptureProtection(false);
  }, [projectionId, ctx.db]);

  // Clavier (aussi relayé depuis la fenêtre publique).
  const digits = useRef('');
  const handleKey = useCallback((key: string) => {
    if (phase !== 'run') return;
    if (/^[0-9]$/.test(key)) { digits.current += key; return; }
    if (key === 'Enter' && digits.current) { goTo(Number(digits.current) - 1); digits.current = ''; return; }
    digits.current = '';
    if (key === 'ArrowRight' || key === 'ArrowDown' || key === ' ' || key === 'PageDown') goTo(index + 1);
    else if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') goTo(index - 1);
    else if (key === 'Home') goTo(0);
    else if (key === 'End') goTo(total - 1);
    else if (key === 'b' || key === 'B') toggleBlack();
    else if (key === 'Escape') setPhase('exit');
  }, [phase, goTo, index, total, toggleBlack]);
  const keyRef = useRef(handleKey);
  keyRef.current = handleKey;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', ' ', 'PageDown', 'PageUp', 'Home', 'End'].includes(e.key)) e.preventDefault();
      keyRef.current(e.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Fenêtre publique (deux écrans).
  const link = useRef<PresenterLink | null>(null);
  const [lastAlive, setLastAlive] = useState(0);
  // AC-SS-35 : protection contre la capture inopérante (constat manuel ou échec de l'activation) → avertissement bloquant.
  const [protectionFailed, setProtectionFailed] = useState(false);
  const [protectionAck, setProtectionAck] = useState(false);
  const [now, setNow] = useState(Date.now());
  const stateRef = useRef({ deck, index, black });
  stateRef.current = { deck, index, black };
  useEffect(() => {
    if (mode !== 'deux_ecrans' || !deck) return;
    let closed = false;
    const token = crypto.randomUUID();
    const onMsg = (m: ToPresenter) => {
      if (m.t === 'hello') {
        const s = stateRef.current;
        if (s.deck) link.current?.send({ t: 'deck', deck: s.deck, index: s.index, black: s.black });
        setLastAlive(Date.now());
      } else if (m.t === 'alive') setLastAlive(Date.now());
      else if (m.t === 'key') keyRef.current(m.key);
    };
    void openPublicWindow(token, onMsg).then((l) => {
      if (closed) { void l.close(); return; }
      link.current = l;
      setLastAlive(Date.now());
    }).catch((e) => setError(`Fenêtre publique impossible à ouvrir : ${e instanceof Error ? e.message : e}`));
    void setCaptureProtection(true).then((ok) => { if (!ok && isTauri()) setProtectionFailed(true); });
    return () => { closed = true; void link.current?.close(); link.current = null; void setCaptureProtection(false); };
  }, [mode, deck]);
  useEffect(() => { link.current?.send({ t: 'nav', index, black }); }, [index, black]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const lost = mode === 'deux_ecrans' && lastAlive > 0 && now - lastAlive > LOST_AFTER_MS;
  const lostLogged = useRef(false);
  useEffect(() => {
    if (lost && !lostLogged.current && projectionId != null) { lostLogged.current = true; void recordEvent(ctx.db, projectionId, 'incident', index, null, 'fenêtre publique sans réponse'); }
    if (!lost) lostLogged.current = false;
  }, [lost, projectionId, index, ctx.db]);

  const switchToMono = useCallback(async (why: string) => {
    void link.current?.close();
    link.current = null;
    setMode('un_ecran');
    if (projectionId != null) await recordEvent(ctx.db, projectionId, 'mode', index, null, `un écran sécurisé : ${why}`);
    await setFullscreen(true);
  }, [projectionId, index, ctx.db]);

  // Débranchement de l'écran externe (application de bureau) : bascule en mode sécurisé.
  useEffect(() => {
    if (mode !== 'deux_ecrans' || !isTauri()) return;
    const t = setInterval(async () => {
      if (onScreensChanged('deux_ecrans', await screenCount()) === 'basculer_un_ecran') void switchToMono('écran externe débranché');
    }, 2000);
    return () => clearInterval(t);
  }, [mode, switchToMono]);

  if (error) {
    return (
      <div className="pr-end" role="alert"><div className="pr-end-card"><h1>Présentation impossible</h1><p>{error}</p><Button onClick={() => navigate(back)}>Retour</Button></div></div>
    );
  }
  if (!deck || !mode) return <div className="pr-end"><p>Préparation de la présentation…</p></div>;

  if (phase === 'exit') {
    return (
      <div className="pr-end" role="dialog" aria-modal="true" aria-labelledby="exit-t">
        <div className="pr-end-card">
          <ShieldCheck size={40} aria-hidden="true" />
          <h1 id="exit-t">Présentation en pause</h1>
          <p>Vos notes privées et les informations internes restent masquées tant que vous n’avez pas confirmé que le partage d’écran est arrêté.</p>
          <div className="ed-row" style={{ justifyContent: 'center' }}>
            <Button variant="primary" onClick={async () => { await finish(); navigate(back); }}>Partage arrêté · terminer et afficher Signal Desk</Button>
            <Button onClick={() => setPhase('run')}>Reprendre la présentation</Button>
          </div>
        </div>
      </div>
    );
  }

  const slide = deck.slides[index];
  const view = black ? <BlankSlide /> : <SlideView slide={slide} index={index} total={total} footer={deck.footer} accent={deck.accent} />;

  if (mode === 'un_ecran') {
    return (
      <main className="pv-stage-full" aria-label="Présentation en mode un écran sécurisé" data-testid="mono">
        <div className="pv-fit">{view}</div>
        <div className="pv-hud">
          <span><Monitor size={13} aria-hidden="true" /> Un écran sécurisé · aucune note affichée</span>
          <span>{index + 1} / {total}</span>
          <button type="button" className="v-btn v-btn-sm" onClick={() => goTo(index - 1)} aria-label="Diapositive précédente"><ChevronLeft size={14} aria-hidden="true" /></button>
          <button type="button" className="v-btn v-btn-sm" onClick={() => goTo(index + 1)} aria-label="Diapositive suivante"><ChevronRight size={14} aria-hidden="true" /></button>
          <button type="button" className="v-btn v-btn-sm" onClick={() => setPhase('exit')}>Quitter (Échap)</button>
        </div>
      </main>
    );
  }

  if ((protectionFailed || captureProtectionStatus() === 'inoperante') && !protectionAck) {
    return (
      <div className="pr-end" role="alertdialog" aria-modal="true" aria-labelledby="prot-t" aria-describedby="prot-d">
        <div className="pr-end-card">
          <ShieldAlert size={40} aria-hidden="true" />
          <h1 id="prot-t">Protection contre la capture inopérante</h1>
          <p id="prot-d">Sur cet ordinateur, la fenêtre présentateur — et donc vos notes privées — peut apparaître chez le participant si vous partagez l’écran entier. Le mode un écran sécurisé est recommandé.</p>
          <div className="ed-row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
            <Button variant="primary" onClick={() => void switchToMono('protection contre la capture inopérante')}>Passer en mode un écran sécurisé</Button>
            <Button onClick={() => { setProtectionAck(true); if (projectionId != null) void recordEvent(ctx.db, projectionId, 'incident', index, null, 'deux écrans maintenus malgré une protection inopérante'); }}>Continuer en deux écrans (je ne partage que la fenêtre publique)</Button>
          </div>
        </div>
      </div>
    );
  }

  const next = deck.slides[index + 1];
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <div className="pr-wrap" data-testid="presenter">
      <div className="pr-top">
        <span className="pr-timer" aria-label={`Temps écoulé ${fmtTime(elapsed)}`}>{fmtTime(elapsed)}</span>
        <span className="v-faint v-sm">écoulé</span>
        <span className="v-sp" />
        {lost ? <span className="pr-sync err"><Unplug size={14} aria-hidden="true" />Fenêtre publique : synchronisation perdue</span>
          : <span className="pr-sync ok" role="status">Fenêtre publique synchronisée · {index + 1} / {total}</span>}
        <span className="v-pill">Mode deux écrans</span>
        <span className={`v-pill ${captureProtectionStatus() === 'verifiee' ? '' : 'warn'}`} title="L’option de protection est activée sur la fenêtre présentateur ; son efficacité dépend du système et de l’outil de visio.">
          <ShieldAlert size={13} aria-hidden="true" /> Protection contre la capture : {captureProtectionStatus() === 'verifiee' ? 'vérifiée sur cet ordinateur' : protectionFailed || captureProtectionStatus() === 'inoperante' ? 'inopérante' : 'non vérifiée'}
        </span>
      </div>
      {lost ? (
        <div className="pr-alert" role="alert">
          <div><b>La fenêtre publique ne répond plus.</b> Le prospect voit peut-être encore la diapositive {index + 1} ; vos notes ne lui sont jamais transmises.
            <div className="ed-row" style={{ marginTop: 8 }}>
              <Button size="sm" variant="primary" onClick={() => { setMode(null); setTimeout(() => setMode('deux_ecrans'), 0); }}>Rétablir la fenêtre</Button>
              <Button size="sm" onClick={() => toggleBlack()}>Écran noir côté prospect</Button>
              <Button size="sm" onClick={() => void switchToMono('synchronisation perdue')}>Passer en mode un écran sécurisé</Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="pr-share"><Monitor size={14} aria-hidden="true" /> Dans votre outil de visio, partagez la fenêtre « Signal Desk — Présentation », jamais l’écran entier.</div>
      )}
      <div className="pr-main">
        <section aria-label="Diapositive courante">{view}</section>
        <div className="pr-side">
          <section aria-label="Diapositive suivante">
            <div className="v-cap v-faint" style={{ marginBottom: 6 }}>{next ? `Suivante · ${index + 2}. ${next.title}` : 'Dernière diapositive'}</div>
            {next ? <SlideView slide={next} index={index + 1} total={total} footer={deck.footer} accent={deck.accent} mini /> : <BlankSlide text="Fin du support" />}
          </section>
          <PresenterNotes slideIds={slideIds} index={index} />
        </div>
      </div>
      <div className="pr-bot">
        <Button onClick={() => goTo(index - 1)} disabled={index === 0}><ChevronLeft size={16} aria-hidden="true" />Précédente</Button>
        <Button variant="primary" onClick={() => goTo(index + 1)} disabled={index >= total - 1}>Suivante<ChevronRight size={16} aria-hidden="true" /></Button>
        <span className="v-faint v-sm"><Kbd>→</Kbd> <Kbd>Espace</Kbd> suivante · <Kbd>←</Kbd> précédente · numéro puis <Kbd>↵</Kbd> aller à · <Kbd>B</Kbd> écran noir · <Kbd>Échap</Kbd> quitter</span>
        <span className="v-sp" />
        <Button size="sm" onClick={() => void switchToMono('choix du présentateur')}>Mode un écran sécurisé</Button>
        <Button size="sm" onClick={() => setPhase('exit')}>Terminer</Button>
      </div>
    </div>
  );
}

/** Notes privées : chargées uniquement dans la vue présentateur à deux écrans. */
function PresenterNotes({ slideIds, index }: { slideIds: number[]; index: number }) {
  const { ctx } = useApp();
  const [notes, setNotes] = useState<string[]>([]);
  const key = useMemo(() => slideIds.join(','), [slideIds]);
  useEffect(() => { void presenterNotes(ctx.db, slideIds).then(setNotes); }, [ctx.db, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="pr-notes" aria-label="Notes privées">
      <div className="v-cap v-faint" style={{ marginBottom: 6 }}><Lock size={12} aria-hidden="true" /> Notes privées · affichées ici seulement, jamais transmises à la fenêtre publique</div>
      {notes[index]?.trim() ? notes[index] : <span className="v-faint">Aucune note pour cette diapositive.</span>}
    </section>
  );
}
