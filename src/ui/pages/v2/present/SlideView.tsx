/**
 * Rendu d'une diapositive publique (16:9, tailles relatives au conteneur).
 * N'accepte qu'une `PublicSlide` : aucune note ne peut y être affichée.
 */
import type { CSSProperties } from 'react';
import { EVIDENCE_LABEL, type PublicSlide } from '@/domain/v2/deck';
import './present.css';

export function SlideView({ slide, index, total, footer, accent, mini, className = '' }: {
  slide: PublicSlide; index: number; total: number; footer: string; accent: string; mini?: boolean; className?: string;
}) {
  const d = slide.data;
  const style = { '--sl-accent': accent } as CSSProperties;
  const cls = `pv-slide pv-${slide.type} ${mini ? 'pv-mini' : ''} ${className}`;
  if (d.full_bleed) {
    return <div className={`${cls} pv-bleed`} style={style}>{d.image ? <img src={d.image} alt={slide.title} /> : <div className="pv-in">Image manquante</div>}</div>;
  }
  const foot = !mini && (
    <div className="pv-foot" aria-hidden="true"><span>{footer}</span><span>{index + 1} / {total}</span></div>
  );
  const kicker = d.kicker ? <div className="pv-kick">{d.kicker}</div> : null;
  const title = d.title ? <h2 className="pv-title">{d.title}</h2> : null;
  let body: JSX.Element | null = null;
  switch (slide.type) {
    case 'couverture':
      return (
        <div className={cls} style={style}>
          <div className="pv-in">{kicker}<h2 className="pv-title pv-cover-t">{d.title}</h2><div className="pv-sub">{d.subtitle}</div></div>
        </div>
      );
    case 'citation':
      return (
        <div className={cls} style={style}>
          <div className="pv-in pv-quote"><blockquote>« {d.quote} »</blockquote><div className="pv-sub">{d.author}</div></div>{foot}
        </div>
      );
    case 'texte': body = <p className="pv-body">{d.body}</p>; break;
    case 'liste': case 'contact': body = <ul className="pv-list">{(d.items ?? []).filter(Boolean).map((x, i) => <li key={i}>{x}</li>)}</ul>; break;
    case 'diagnostic':
      body = <div className="pv-cols">{(d.findings ?? []).map((f, i) => <div className="pv-col" key={i}><b>{f.title}</b><span>{f.text}</span><em>{EVIDENCE_LABEL[f.evidence]}</em></div>)}</div>;
      break;
    case 'etapes':
      body = <div className="pv-cols">{(d.steps ?? []).map((s, i) => <div className="pv-col" key={i}><b>{s.title}</b><span>{s.text}</span></div>)}</div>;
      break;
    case 'chiffres':
      body = <div className="pv-cols">{(d.figures ?? []).map((g, i) => <div className="pv-fig" key={i}><strong>{g.value}</strong><span>{g.label}</span></div>)}</div>;
      break;
    case 'tarifs':
      body = (
        <div className="pv-prices">
          {(d.prices ?? []).filter((p) => p.label || p.amount).map((p, i) => <div className="pv-price" key={i}><b>{p.label}</b><strong>{p.amount}</strong>{p.detail && <span>{p.detail}</span>}</div>)}
          {d.note && <div className="pv-note">{d.note}</div>}
        </div>
      );
      break;
    case 'deux_colonnes':
      body = (
        <div className="pv-two">
          {[d.left, d.right].map((c, i) => c && <div key={i}><div className="pv-kick">{c.title}</div><ul className="pv-list">{c.items.filter(Boolean).map((x, j) => <li key={j}>{x}</li>)}</ul></div>)}
        </div>
      );
      break;
    case 'realisations':
      body = <div className="pv-cols">{(d.references ?? []).map((r, i) => <div className="pv-col" key={i}><b>{r.client}</b>{r.sector && <em>{r.sector}</em>}<span>{r.text}</span>{r.result && <span className="pv-res">{r.result}</span>}</div>)}</div>;
      break;
    case 'image':
      body = (
        <figure className="pv-fig-img">
          {d.image ? <img src={d.image} alt={d.caption || slide.title} style={{ objectFit: d.fit ?? 'contain' }} /> : <div className="pv-noimg">Aucune image</div>}
          {d.caption && <figcaption>{d.caption}</figcaption>}
        </figure>
      );
      break;
  }
  return (
    <div className={cls} style={style}>
      <div className="pv-in">{kicker}{title}{body}</div>
      {foot}
    </div>
  );
}

/** Écran noir (touche B) ou attente. */
export function BlankSlide({ text }: { text?: string }) {
  return <div className="pv-slide pv-blank">{text && <div className="pv-in pv-wait">{text}</div>}</div>;
}
