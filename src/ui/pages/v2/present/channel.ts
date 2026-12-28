/**
 * Liaison présentateur ⇄ fenêtre publique (lot 5).
 *
 * La fenêtre publique est un simple afficheur : elle ne lit pas la base et ne
 * reçoit QUE des messages `ToPublic`, construits à partir de `PublicDeck`
 * (type sans notes). Application de bureau : événements Tauri adressés à la
 * fenêtre `presentation-public`. Navigateur (démonstration) : fenêtre
 * surgissante et BroadcastChannel.
 */
import type { PublicDeck } from '@/domain/v2/deck';

export const PUBLIC_LABEL = 'presentation-public';
export const PUBLIC_TITLE = 'Signal Desk — Présentation';
const EV_TO_PUBLIC = 'sd-pres-public';
const EV_TO_PRESENTER = 'sd-pres-presenter';

export type ToPublic =
  | { t: 'deck'; deck: PublicDeck; index: number; black: boolean }
  | { t: 'nav'; index: number; black: boolean }
  | { t: 'end' };
export type ToPresenter = { t: 'hello' } | { t: 'alive' } | { t: 'key'; key: string };

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface PresenterLink {
  send(m: ToPublic): void;
  close(): Promise<void>;
}

/** Ouvre la fenêtre publique et retourne la liaison. `onMessage` reçoit hello / alive / key. */
export async function openPublicWindow(token: string, onMessage: (m: ToPresenter) => void): Promise<PresenterLink> {
  const url = `#/presentation-publique?c=${encodeURIComponent(token)}`;
  if (isTauri()) {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const { emitTo, listen } = await import('@tauri-apps/api/event');
    const { availableMonitors, currentMonitor } = await import('@tauri-apps/api/window');
    const unlisten = await listen<ToPresenter>(EV_TO_PRESENTER, (e) => onMessage(e.payload));
    const existing = await WebviewWindow.getByLabel(PUBLIC_LABEL);
    if (existing) await existing.destroy();
    const mine = await currentMonitor();
    const other = (await availableMonitors()).find((m) => !mine || m.name !== mine.name || m.position.x !== mine.position.x || m.position.y !== mine.position.y);
    const pos = other ? { x: other.position.x / other.scaleFactor + 40, y: other.position.y / other.scaleFactor + 40 } : {};
    const win = new WebviewWindow(PUBLIC_LABEL, { url: `index.html${url}`, title: PUBLIC_TITLE, width: 1280, height: 720, focus: false, ...pos });
    win.once('tauri://created', () => { if (other) void win.setFullscreen(true); });
    return {
      send: (m) => void emitTo(PUBLIC_LABEL, EV_TO_PUBLIC, m),
      async close() {
        unlisten();
        const w = await WebviewWindow.getByLabel(PUBLIC_LABEL);
        if (w) await w.destroy();
      },
    };
  }
  const bc = new BroadcastChannel(`sd-pres-${token}`);
  bc.onmessage = (e) => onMessage(e.data as ToPresenter);
  const popup = window.open(`${location.pathname}${location.search}${url}`, 'sd-presentation-public', 'popup,width=1280,height=720');
  return {
    send: (m) => bc.postMessage(m),
    async close() {
      bc.postMessage({ t: 'end' } satisfies ToPublic);
      bc.close();
      popup?.close();
    },
  };
}

/** Côté fenêtre publique : réception des messages et envoi des signaux au présentateur. */
export async function connectAsPublic(token: string, onMessage: (m: ToPublic) => void): Promise<{ post(m: ToPresenter): void; close(): void }> {
  if (isTauri()) {
    const { emitTo } = await import('@tauri-apps/api/event');
    const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const un = await getCurrentWebviewWindow().listen<ToPublic>(EV_TO_PUBLIC, (e) => onMessage(e.payload));
    return { post: (m) => void emitTo('main', EV_TO_PRESENTER, m), close: un };
  }
  const bc = new BroadcastChannel(`sd-pres-${token}`);
  bc.onmessage = (e) => onMessage(e.data as ToPublic);
  return { post: (m) => bc.postMessage(m), close: () => bc.close() };
}

/** Nombre d'écrans détectés (navigateur : 2 seulement si l'écran étendu est signalé). */
export async function screenCount(): Promise<number> {
  if (isTauri()) {
    try {
      const { availableMonitors } = await import('@tauri-apps/api/window');
      return (await availableMonitors()).length;
    } catch {
      return 1;
    }
  }
  return (window.screen as Screen & { isExtended?: boolean }).isExtended ? 2 : 1;
}

export async function setFullscreen(on: boolean): Promise<void> {
  try {
    if (isTauri()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().setFullscreen(on);
    } else if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    else if (!on && document.fullscreenElement) await document.exitFullscreen?.();
  } catch {
    /* plein écran refusé (navigateur sans geste) : la présentation continue en fenêtre */
  }
}

/**
 * Protection contre la capture de la fenêtre présentateur (option `contentProtected`).
 * Son efficacité dépend du système et de l'outil de visio : elle reste affichée
 * « non vérifiée » tant que le fondateur ne l'a pas constatée sur sa machine.
 */
export async function setCaptureProtection(on: boolean): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setContentProtected(on);
    return true;
  } catch {
    return false;
  }
}

const VERIFIED_KEY = 'sd.presentation.captureProtectionVerified';
/**
 * Constat manuel de la protection contre la capture, propre à cet ordinateur (AC-SS-35, AC-SS-40) :
 * « verifiee » (fenêtre présentateur invisible chez le participant), « inoperante » (visible), sinon non vérifiée.
 */
export type CaptureStatus = 'verifiee' | 'inoperante' | 'non_verifiee';
export function captureProtectionStatus(): CaptureStatus {
  if (typeof localStorage === 'undefined') return 'non_verifiee';
  const v = localStorage.getItem(VERIFIED_KEY);
  return v === 'oui' ? 'verifiee' : v === 'inoperante' ? 'inoperante' : 'non_verifiee';
}
export const captureProtectionVerified = () => captureProtectionStatus() === 'verifiee';
export function setCaptureProtectionStatus(v: CaptureStatus): void {
  if (v === 'verifiee') localStorage.setItem(VERIFIED_KEY, 'oui');
  else if (v === 'inoperante') localStorage.setItem(VERIFIED_KEY, 'inoperante');
  else localStorage.removeItem(VERIFIED_KEY);
}
/** Mode proposé par défaut : un écran sécurisé avec un seul écran, ou si la protection est connue inopérante. */
export function defaultMode(screens: number): 'deux_ecrans' | 'un_ecran' {
  return screens >= 2 && captureProtectionStatus() !== 'inoperante' ? 'deux_ecrans' : 'un_ecran';
}

/** Décision en cas de changement d'écrans pendant une projection à deux écrans (AC-SS-37). */
export function onScreensChanged(mode: 'deux_ecrans' | 'un_ecran', screens: number): 'basculer_un_ecran' | 'rien' {
  return mode === 'deux_ecrans' && screens < 2 ? 'basculer_un_ecran' : 'rien';
}

/** Délai sans signal de la fenêtre publique avant d'alerter (synchronisation perdue). */
export const LOST_AFTER_MS = 8000;
