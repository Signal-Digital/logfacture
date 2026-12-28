/** Palette de commandes ⌘K : rechercher, aller à, créer. */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Plus, Search, SunMoon } from 'lucide-react';
import { useApp } from '../core/app';
import { useFocusTrap } from '../ds/components';
import { MODULES, MOD_LABEL } from './modules';
import { KIND_LABEL, paletteSearch, type PaletteHit } from './paletteSearch';
import { norm } from './settingsSections';

export interface PaletteCommand { key: string; label: string; hint?: string; kbd?: string; icon?: ReactNode; run: () => void }

export function Palette({ onClose, commands }: { onClose: () => void; commands: PaletteCommand[] }) {
  const { ctx } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PaletteHit[]>([]);
  const [sel, setSel] = useState(0);
  const ref = useFocusTrap(onClose);
  const listId = useId();

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const r = await paletteSearch(ctx.db, q);
      if (alive) { setHits(r); setSel(0); }
    }, 100);
    return () => { alive = false; clearTimeout(t); };
  }, [q, ctx.db]);

  const allCommands = useMemo<PaletteCommand[]>(() => [
    ...MODULES.map((m) => ({ key: `go-${m.id}`, label: `Aller à ${m.label}`, kbd: `${MOD_LABEL}${m.key}`, icon: <ArrowRight size={16} aria-hidden="true" />, run: () => nav(m.path) })),
    ...commands,
  ], [commands, nav]);

  const shownCommands = useMemo(() => {
    const n = norm(q);
    return n ? allCommands.filter((c) => norm(c.label).includes(n)) : commands.slice(0, 8);
  }, [q, allCommands, commands]);

  type Row = { id: string; group: string; label: string; sub?: string; kbd?: string; icon?: ReactNode; act: () => void };
  const rows: Row[] = [
    ...hits.map((h) => ({ id: h.key, group: h.kind === 'parametre' ? 'Paramètres' : h.kind === 'piste' ? 'Pistes de prospection' : 'Résultats', label: h.title, sub: `${KIND_LABEL[h.kind]}${h.subtitle ? ' · ' + h.subtitle : ''}`, icon: <Search size={16} aria-hidden="true" />, act: () => nav(h.route) })),
    ...shownCommands.map((c) => ({ id: c.key, group: 'Commandes', label: c.label, sub: c.hint, kbd: c.kbd, icon: c.icon ?? <Plus size={16} aria-hidden="true" />, act: c.run })),
  ];
  const go = (r: Row) => { onClose(); r.act(); };
  const optId = (i: number) => `${listId}-o${i}`;

  let lastGroup = '';
  return (
    <div className="v-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="v-palette" role="dialog" aria-modal="true" aria-label="Palette de commandes">
        <div className="v-palette-in">
          <Search size={20} aria-hidden="true" />
          <input
            data-autofocus
            value={q}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={rows[sel] ? optId(sel) : undefined}
            aria-label="Rechercher ou lancer une commande"
            placeholder="Rechercher une entreprise, un devis, une facture, une piste, un réglage…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              if (e.key === 'Enter' && rows[sel]) { e.preventDefault(); go(rows[sel]); }
            }}
          />
          <kbd>Échap</kbd>
        </div>
        <div className="v-pal-list" id={listId} role="listbox" aria-label="Résultats">
          {q.trim().length >= 2 && hits.length === 0 && shownCommands.length === 0 && (
            <div className="v-pal-g" role="presentation">Aucun résultat pour « {q} ».</div>
          )}
          {rows.map((r, i) => {
            const header = r.group !== lastGroup ? <div className="v-pal-g" role="presentation">{r.group}</div> : null;
            lastGroup = r.group;
            return (
              <div key={r.id} role="presentation">
                {header}
                <div
                  id={optId(i)}
                  role="option"
                  aria-selected={i === sel}
                  className={`v-pal-i ${i === sel ? 'sel' : ''}`}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => go(r)}
                >
                  {r.icon}
                  <span style={{ flex: 'none', maxWidth: '55%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
                  {r.sub && <span className="v-sub2">{r.sub}</span>}
                  {r.kbd && <kbd>{r.kbd}</kbd>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="v-pal-f" aria-hidden="true">
          <span><kbd>↑</kbd> <kbd>↓</kbd> naviguer</span><span><kbd>↵</kbd> ouvrir</span><span style={{ marginLeft: 'auto' }}><SunMoon size={12} /> {MOD_LABEL === '⌘' ? 'macOS' : 'Windows'} · raccourcis adaptés</span>
        </div>
      </div>
    </div>
  );
}
