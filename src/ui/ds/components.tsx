/**
 * Design system V2 : composants réutilisables (maquettes validées, phase 3).
 * Accessibilité : éléments natifs (button, a, dialog avec focus piégé),
 * libellés explicites, navigation clavier, aucun div cliquable sans rôle.
 */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Inbox, RotateCcw, X } from 'lucide-react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ variant = 'secondary', size, icon, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'lg'; icon?: ReactNode }) {
  return (
    <button type="button" className={`v-btn v-btn-${variant} ${size ? `v-btn-${size}` : ''} ${className}`} {...rest}>
      {icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" className={`v-icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

export function Pill({ tone, children }: { tone?: 'ok' | 'warn' | 'err' | 'info' | 'acc'; children: ReactNode }) {
  return <span className={`v-pill ${tone ?? ''}`}>{children}</span>;
}

/** Onglets soulignés reliés à des adresses (sous-vues d'un module). */
export function LinkTabs({ label, tabs, current }: { label: string; tabs: { label: string; to: string; count?: number }[]; current: string | null }) {
  return (
    <nav className="v-tabs" aria-label={label}>
      {tabs.map((t) => (
        <Link key={t.to} to={t.to} aria-current={current === t.to ? 'page' : undefined}>
          {t.label}
          {t.count != null && <span className="v-cnt">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** Onglets d'un panneau (rôle tablist, flèches gauche/droite). */
export function Tabs<K extends string>({ label, value, onChange, tabs }: { label: string; value: K; onChange: (k: K) => void; tabs: { key: K; label: string; count?: number }[] }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (i: number) => {
    const n = (i + tabs.length) % tabs.length;
    onChange(tabs[n].key);
    refs.current[n]?.focus();
  };
  return (
    <div className="v-tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.key}
          ref={(el) => { refs.current[i] = el; }}
          role="tab"
          type="button"
          aria-selected={value === t.key}
          tabIndex={value === t.key ? 0 : -1}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); move(i + 1); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); move(i - 1); }
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 38, color: value === t.key ? 'var(--text)' : 'var(--text-2)', fontWeight: 500, borderBottom: `2px solid ${value === t.key ? 'var(--accent)' : 'transparent'}`, marginBottom: -1, cursor: 'pointer' }}
        >
          {t.label}
          {t.count != null && <span className="v-cnt">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav className="v-crumb" aria-label="Fil d'Ariane">
      {items.map((it, i) => (
        <span key={i} style={{ display: 'contents' }}>
          {i > 0 && <span aria-hidden="true">›</span>}
          {it.to && i < items.length - 1 ? <Link to={it.to}>{it.label}</Link> : <span aria-current={i === items.length - 1 ? 'page' : undefined}>{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({ title, sub, crumbs, actions }: { title: string; sub?: ReactNode; crumbs?: { label: string; to?: string }[]; actions?: ReactNode }) {
  return (
    <div className="v-ph">
      <div>
        {crumbs && <Breadcrumb items={crumbs} />}
        <h1>{title}</h1>
        {sub && <div className="v-sub">{sub}</div>}
      </div>
      {actions && <div className="v-ph-act">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="v-empty v-state" role="status">
      {icon ?? <Inbox className="v-i" aria-hidden="true" />}
      <div className="v-strong">{title}</div>
      {children && <div className="v-muted v-sm" style={{ maxWidth: 460 }}>{children}</div>}
      {action && <div className="v-act">{action}</div>}
    </div>
  );
}

export function Skeleton({ rows = 5, label = 'Chargement…' }: { rows?: number; label?: string }) {
  return (
    <div className="v-skel" role="status" aria-live="polite" aria-busy="true">
      <span className="v-sr">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="v-sk-r" aria-hidden="true"><i /><i /><i /></div>
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="v-empty v-state" role="alert">
      <AlertTriangle className="v-i" aria-hidden="true" style={{ color: 'var(--danger)' }} />
      <div className="v-strong">Impossible d'afficher ces données</div>
      <div className="v-muted v-sm" style={{ maxWidth: 520 }}>{message}</div>
      {onRetry && <div className="v-act"><Button icon={<RotateCcw size={14} aria-hidden="true" />} onClick={onRetry}>Réessayer</Button></div>}
    </div>
  );
}

/** Rendu standard d'une requête : squelette, erreur avec « Réessayer », vide, données. */
export function QueryView<T>({ q, empty, children }: { q: { data: T | undefined; loading: boolean; error: string | null; reload: () => void }; empty?: (d: T) => ReactNode | null; children: (d: T) => ReactNode }) {
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (q.data === undefined) return <Skeleton />;
  const e = empty?.(q.data);
  if (e) return <>{e}</>;
  return <>{children(q.data)}</>;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Piège le focus dans un conteneur, Échap ferme, le focus revient à l'élément d'origine. */
export function useFocusTrap(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (!el) return;
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!items.length) return;
      const a = items[0], z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    el?.addEventListener('keydown', onKey);
    return () => { el?.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []);
  return ref;
}

/** Fenêtre de dialogue modale (uniquement à la demande de l'utilisateur). */
export function Dialog({ title, onClose, children, footer, size }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'lg' }) {
  const id = useId();
  const ref = useFocusTrap(onClose);
  return (
    <div className="v-dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`v-dialog ${size ?? ''}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="v-dialog-h">
          <h2 id={id}>{title}</h2>
          <IconButton label="Fermer" onClick={onClose}><X size={16} aria-hidden="true" /></IconButton>
        </div>
        <div className="v-dialog-b">{children}</div>
        {footer && <div className="v-dialog-f">{footer}</div>}
      </div>
    </div>
  );
}

/** Panneau latéral (fiche rapide) : non modal, fermable au clavier. */
export function SidePanel({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const id = useId();
  const ref = useFocusTrap(onClose);
  return (
    <aside ref={ref} className="v-sheet v-sheet-fixed" aria-labelledby={id}>
      <div className="v-sheet-h v-row" style={{ paddingBottom: 12 }}>
        <h2 id={id} style={{ flex: 1, fontSize: 'var(--fs-h2)', margin: 0 }}>{title}</h2>
        <IconButton label="Fermer le panneau" onClick={onClose}><X size={16} aria-hidden="true" /></IconButton>
      </div>
      <div className="v-sheet-b">{children}</div>
      {footer && <div className="v-sheet-f">{footer}</div>}
    </aside>
  );
}

/** Menu déroulant accessible (bouton + liste d'actions, flèches haut/bas, Échap). */
export function Menu({ trigger, label, children, width = 290, open: openProp, onOpenChange }: {
  trigger: (p: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu'; 'aria-controls': string }) => ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
  width?: number;
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
}) {
  const [inner, setInner] = useState(false);
  const open = openProp ?? inner;
  const setOpen = (o: boolean) => { setInner(o); onOpenChange?.(o); };
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const out = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    const items = Array.from(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); (wrap.current?.querySelector('[aria-haspopup]') as HTMLElement | null)?.focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    if (e.key === 'Tab') setOpen(false);
  };
  return (
    <div className="v-pop-wrap" ref={wrap}>
      {trigger({ onClick: () => setOpen(!open), 'aria-expanded': open, 'aria-haspopup': 'menu', 'aria-controls': id })}
      {open && (
        <div ref={list} id={id} className="v-pop" role="menu" aria-label={label} style={{ width }} onKeyDown={onKey}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ children, onSelect, kbd }: { children: ReactNode; onSelect: () => void; kbd?: string }) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} className="v-pop-i" onClick={onSelect}>
      <span className="v-row" style={{ gap: 8, marginRight: 'auto' }}>{children}</span>
      {kbd && <kbd>{kbd}</kbd>}
    </button>
  );
}

export function NavItem({ to, icon, label, shortcut, active, count }: { to: string; icon: ReactNode; label: string; shortcut?: string; active: boolean; count?: number }) {
  return (
    <Link to={to} aria-current={active ? 'page' : undefined} className="v-nav-i" title={shortcut ? `${label} (${shortcut})` : label} aria-keyshortcuts={shortcut?.replace('⌘', 'Meta+')}>
      {icon}
      <span>{label}</span>
      {count ? <span className="v-cnt hot">{count}<span className="v-sr"> à traiter</span></span> : shortcut ? <kbd aria-hidden="true">{shortcut}</kbd> : null}
    </Link>
  );
}
