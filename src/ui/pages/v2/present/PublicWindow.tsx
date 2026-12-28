/**
 * Fenêtre publique (à partager dans l'outil de visio). Démarrée SANS base de
 * données ni tâches de fond : elle affiche uniquement ce que le présentateur
 * lui envoie (contenu public, sans notes) et relaie le clavier.
 */
import { useEffect, useRef, useState } from 'react';
import type { PublicDeck } from '@/domain/v2/deck';
import { connectAsPublic, PUBLIC_TITLE, type ToPresenter } from './channel';
import { BlankSlide, SlideView } from './SlideView';

const NAV_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', ' ', 'PageDown', 'PageUp', 'Enter', 'Escape', 'b', 'B', 'Home', 'End', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);

export function PublicWindow() {
  const token = new URLSearchParams(location.hash.split('?')[1] ?? '').get('c') ?? '';
  const [deck, setDeck] = useState<PublicDeck | null>(null);
  const [index, setIndex] = useState(0);
  const [black, setBlack] = useState(false);
  const [ended, setEnded] = useState(false);
  const post = useRef<(m: ToPresenter) => void>(() => undefined);

  useEffect(() => {
    document.title = PUBLIC_TITLE;
    document.documentElement.dataset.theme = 'dark';
    let close = () => undefined as void;
    let alive: ReturnType<typeof setInterval> | undefined;
    void connectAsPublic(token, (m) => {
      if (m.t === 'deck') { setDeck(m.deck); setIndex(m.index); setBlack(m.black); setEnded(false); }
      else if (m.t === 'nav') { setIndex(m.index); setBlack(m.black); }
      else if (m.t === 'end') { setEnded(true); setDeck(null); }
    }).then((c) => {
      post.current = c.post;
      close = c.close;
      c.post({ t: 'hello' });
      alive = setInterval(() => c.post({ t: 'alive' }), 2000);
    });
    const onKey = (e: KeyboardEvent) => {
      if (!NAV_KEYS.has(e.key)) return;
      e.preventDefault();
      post.current({ t: 'key', key: e.key });
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); clearInterval(alive); close(); };
  }, [token]);

  const slide = deck?.slides[index];
  return (
    <main className="pv-stage-full" aria-label="Présentation">
      <div className="pv-fit">
        {ended ? <BlankSlide text="Présentation terminée." />
          : !deck ? <BlankSlide text="La présentation commence dans un instant." />
          : black || !slide ? <BlankSlide />
          : <SlideView slide={slide} index={index} total={deck.slides.length} footer={deck.footer} accent={deck.accent} />}
      </div>
    </main>
  );
}
