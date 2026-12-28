/**
 * Coquille de la V2 : menu à 10 modules, barre supérieure (palette ⌘K, Créer ⌘N,
 * notifications, état de l'agent, thème, aide) et raccourcis clavier.
 */
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, BookOpen, Briefcase, Building2, CalendarCheck, FileSignature, FolderKanban, Home, Inbox, KanbanSquare, Landmark, Lock, Moon,
  Package, PanelLeft, Plus, Radar, Receipt, Search, Settings, Sun, Target, UserPlus, Users,
} from 'lucide-react';
import { useApp, useQ } from '../core/app';
import { computeNotices } from '@/domain/notifications';
import { activityCounts } from '@/domain/activities';
import { getSetting, patchSetting } from '@/domain/settings';
import { sendingBudget } from '@/domain/prospecting/sendGuard';
import { CompanyFormModal } from '../forms/CompanyForm';
import { ActivityFormModal, OpportunityFormModal } from '../forms/smallForms';
import { Celebrations } from '../components/Celebrations';
import { Menu, MenuItem, NavItem, Skeleton } from '../ds/components';
import { MODULES, MOD_LABEL, moduleOf, type ModuleId } from './modules';
import { Palette, type PaletteCommand } from './Palette';

const ICONS: Record<ModuleId, typeof Home> = {
  accueil: Home, objectifs: Target, prospection: Radar, messagerie: Inbox, opportunites: KanbanSquare,
  clients: Building2, projets: FolderKanban, facturation: Receipt, finances: Landmark, parametres: Settings,
};

type Quick = null | 'prospect' | 'client' | 'activite' | 'opportunite';

export function Shell({ onLock, canLock }: { onLock: () => void; canLock: boolean }) {
  const { settings, ctx, run, reloadSettings, platform, setActiveDomain } = useApp();
  const nav = useNavigate();
  const location = useLocation();
  const mod = moduleOf(location.pathname);
  const [palette, setPalette] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [quick, setQuick] = useState<Quick>(null);
  const collapsed = settings.appearance.sidebar_collapsed;

  useEffect(() => { setActiveDomain(mod?.domain ?? null); }, [mod, setActiveDomain]);
  useEffect(() => { document.documentElement.classList.toggle('side-collapsed', collapsed); }, [collapsed]);
  useEffect(() => {
    document.title = mod ? `${mod.label} · Signal Desk` : 'Signal Desk';
    document.getElementById('main')?.scrollTo?.(0, 0);
  }, [mod, location.pathname]);

  const counts = useQ('coquille', ['compteurs'], (c) => activityCounts(c.db));
  const notices = useQ('coquille', ['notifications'], (c) => computeNotices(c.db));
  const agent = useQ('coquille', ['agent'], async (c) => {
    const s = await getSetting(c.db, 'prospecting');
    const b = await sendingBudget(c);
    const inbox = (await c.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM inbox_messages WHERE status = 'a_traiter'"))?.n ?? 0;
    return { enabled: s.enabled, paused: b.paused, inbox };
  });

  const toggleTheme = () =>
    run(async () => {
      const dark = document.documentElement.dataset.theme === 'dark';
      await patchSetting(ctx.db, 'appearance', { theme: dark ? 'clair' : 'sombre' });
      await reloadSettings();
    }, undefined, { invalidate: ['coquille'] });
  const toggleSide = () =>
    run(async () => { await patchSetting(ctx.db, 'appearance', { sidebar_collapsed: !collapsed }); await reloadSettings(); }, undefined, { invalidate: ['coquille'] });

  const createCommands = useMemo<PaletteCommand[]>(() => [
    { key: 'new-prospect', label: 'Nouveau prospect', kbd: 'Ctrl+Alt+P', icon: <UserPlus size={16} aria-hidden="true" />, run: () => setQuick('prospect') },
    { key: 'new-quote', label: 'Nouveau devis', kbd: 'Ctrl+Alt+D', icon: <FileSignature size={16} aria-hidden="true" />, run: () => nav('/facturation/devis/nouveau') },
    { key: 'new-invoice', label: 'Nouvelle facture', kbd: 'Ctrl+Alt+F', icon: <Receipt size={16} aria-hidden="true" />, run: () => nav('/facturation/factures/nouvelle') },
    { key: 'new-activity', label: 'Nouvelle activité ou relance', kbd: 'Ctrl+Alt+A', icon: <CalendarCheck size={16} aria-hidden="true" />, run: () => setQuick('activite') },
    { key: 'new-client', label: 'Nouveau client', icon: <Users size={16} aria-hidden="true" />, run: () => setQuick('client') },
    { key: 'new-opp', label: 'Nouvelle opportunité', icon: <Briefcase size={16} aria-hidden="true" />, run: () => setQuick('opportunite') },
    { key: 'new-project', label: 'Nouveau projet', icon: <FolderKanban size={16} aria-hidden="true" />, run: () => nav('/projets?nouveau=1') },
    { key: 'new-service', label: 'Nouvelle prestation du catalogue', icon: <Package size={16} aria-hidden="true" />, run: () => nav('/parametres/catalogue?nouveau=1') },
    { key: 'theme', label: 'Basculer le thème clair / sombre', icon: <Moon size={16} aria-hidden="true" />, run: toggleTheme },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [nav]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (e.altKey) {
        const code = e.code; // Alt modifie e.key sur macOS
        if (code === 'KeyP') { e.preventDefault(); setQuick('prospect'); }
        else if (code === 'KeyD') { e.preventDefault(); nav('/facturation/devis/nouveau'); }
        else if (code === 'KeyF') { e.preventDefault(); nav('/facturation/factures/nouvelle'); }
        else if (code === 'KeyA') { e.preventDefault(); setQuick('activite'); }
        return;
      }
      if (e.shiftKey) return;
      if (k === 'k') { e.preventDefault(); setPalette(true); return; }
      if (k === 'n') { e.preventDefault(); setCreateOpen(true); return; }
      if (k === 'l' && canLock) { e.preventDefault(); onLock(); return; }
      if (k === '\\') { e.preventDefault(); toggleSide(); return; }
      const target = MODULES.find((m) => m.key === e.key || (m.key === ',' && e.code === 'Comma') || (/^[1-9]$/.test(m.key) && e.code === `Digit${m.key}`));
      if (target) { e.preventDefault(); nav(target.path); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, onLock, canLock, collapsed]);

  const dark = settings.appearance.theme === 'sombre' || (settings.appearance.theme !== 'clair' && document.documentElement.dataset.theme === 'dark');
  const noticeList = notices.data ?? [];
  const lateCount = counts.data ? counts.data.late + counts.data.today : 0;
  const groups = ['Pilotage', 'Acquisition et ventes', 'Gestion'] as const;
  const navCount = (id: ModuleId) => (id === 'accueil' ? lateCount : id === 'messagerie' ? agent.data?.inbox ?? 0 : 0);

  return (
    <div className="v-app">
      <a href="#main" className="v-sr" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }} onFocus={(e) => e.currentTarget.classList.remove('v-sr')} onBlur={(e) => e.currentTarget.classList.add('v-sr')}>Aller au contenu</a>
      <aside className="v-side" aria-label="Navigation principale">
        <div className="v-brand">
          <span className="v-brand-mark" aria-hidden="true"><Radar size={14} /></span>
          <div>Signal Desk<small>{settings.company.trade_name || 'Signal Digital'}</small></div>
          <button type="button" className="v-icon-btn v-side-tg" onClick={toggleSide} aria-label={`${collapsed ? 'Déplier' : 'Replier'} la barre latérale (${MOD_LABEL}\\)`} title={`${collapsed ? 'Déplier' : 'Replier'} la barre latérale (${MOD_LABEL}\\)`}>
            <PanelLeft size={16} aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="Modules">
          {groups.map((g) => (
            <div key={g} role="group" aria-labelledby={`nav-${g}`}>
              <div className="v-nav-g" id={`nav-${g}`}>{g}</div>
              {MODULES.filter((m) => m.group === g).map((m) => {
                const Icon = ICONS[m.id];
                return <NavItem key={m.id} to={m.path} active={mod?.id === m.id} label={m.label} shortcut={`${MOD_LABEL}${m.key}`} count={navCount(m.id) || undefined} icon={<Icon className="v-i" aria-hidden="true" />} />;
              })}
            </div>
          ))}
        </nav>
        <div className="v-side-foot">
          {canLock && (
            <button type="button" className="v-nav-i" onClick={onLock} title={`Verrouiller (${MOD_LABEL}L)`}><Lock className="v-i" aria-hidden="true" /><span>Verrouiller</span></button>
          )}
          <NavItem to="/parametres" active={mod?.id === 'parametres'} label="Paramètres" shortcut={`${MOD_LABEL},`} icon={<Settings className="v-i" aria-hidden="true" />} />
        </div>
      </aside>
      <header className="v-top">
        <button type="button" className="v-search" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K Meta+K" title="Rechercher ou lancer une commande">
          <Search size={16} aria-hidden="true" />
          <span>Rechercher, aller à, créer…</span>
          <kbd aria-hidden="true">{MOD_LABEL}</kbd><kbd aria-hidden="true">K</kbd>
        </button>
        <div className="v-top-sp" />
        {platform.kind === 'browser' && <span className="v-mock-tag" title="Données en mémoire, non conservées">Démonstration navigateur</span>}
        {platform.info.channel === 'developpement' && (
          <span className="v-dev-tag" data-testid="dev-channel" title={`Version de développement isolée : données, trousseau et sauvegardes séparés de la production ; aucun email réel envoyé ni lu. Identifiant ${platform.info.identifier ?? ''}`}>
            Développement · {platform.info.version} · {platform.info.commit}
          </span>
        )}
        <Link className="v-agent-chip" to="/prospection" data-testid="agent-chip" title={agent.data ? `${agent.data.enabled ? 'Agent activé' : 'Agent désactivé : aucune requête réseau'} · ${agent.data.paused ? 'envois de prospection suspendus : aucun premier email ni relance ne part' : 'envois de prospection autorisés dans les limites du jour'}` : 'État de l’agent'}>
          <span className={`v-dot ${agent.data?.enabled ? 'ok' : ''}`} aria-hidden="true" />
          <span className="v-ag-l">{agent.data?.enabled ? 'Agent activé' : 'Agent désactivé'}</span>
          <span className="v-faint v-ag-l" aria-hidden="true">·</span>
          <span className={`v-dot ${agent.data?.paused ? 'warn' : 'ok'}`} aria-hidden="true" />
          {agent.data?.paused ? 'Prospection suspendue' : 'Envois autorisés'}
        </Link>
        <Menu
          label="Créer"
          open={createOpen}
          onOpenChange={setCreateOpen}
          width={300}
          trigger={(p) => (
            <button type="button" className="v-btn v-btn-primary v-btn-sm" {...p} aria-keyshortcuts="Control+N Meta+N">
              <Plus size={14} aria-hidden="true" />Créer<span className="v-kbd-in" aria-hidden="true">{MOD_LABEL}N</span>
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="v-pop-h">Création rapide</div>
              {createCommands.filter((c) => c.key !== 'theme').map((c) => (
                <MenuItem key={c.key} kbd={c.kbd} onSelect={() => { close(); c.run(); }}>{c.icon}{c.label}</MenuItem>
              ))}
            </>
          )}
        </Menu>
        <Menu
          label="Notifications"
          width={360}
          trigger={(p) => (
            <button type="button" className="v-icon-btn" {...p} aria-label={`Notifications (${noticeList.length})`} title="Notifications">
              <Bell size={18} aria-hidden="true" />
              {noticeList.length > 0 && <span className="v-badge-dot" style={{ background: noticeList.some((n) => n.level === 'danger') ? 'var(--danger)' : 'var(--accent)' }} aria-hidden="true" />}
            </button>
          )}
        >
          {(close) => (
            <div style={{ maxHeight: 420, overflowY: 'auto' }}>
              <div className="v-pop-h">Notifications</div>
              {noticeList.length === 0 && <div className="v-pop-h">Tout est à jour.</div>}
              {noticeList.map((n) => (
                <MenuItem key={n.key} onSelect={() => { close(); nav(n.route); }}>
                  <span className={`v-dot ${n.level === 'danger' ? 'err' : n.level === 'warning' ? 'warn' : 'acc'}`} aria-hidden="true" />
                  <span style={{ display: 'flex', flexDirection: 'column', whiteSpace: 'normal' }}>
                    <span className="v-strong">{n.title}</span>
                    <span className="v-muted v-sm">{n.detail}</span>
                  </span>
                </MenuItem>
              ))}
            </div>
          )}
        </Menu>
        <button type="button" className="v-icon-btn" onClick={toggleTheme} aria-label={dark ? 'Passer au thème clair' : 'Passer au thème sombre'} title="Thème clair / sombre">
          {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
        <Link className="v-icon-btn" to="/parametres/general?vue=aide" aria-label="Aide et raccourcis" title="Aide et raccourcis"><BookOpen size={18} aria-hidden="true" /></Link>
      </header>
      <main className="v-main" id="main" tabIndex={-1}>
        <Suspense fallback={<div className="v-mod-b"><Skeleton rows={6} /></div>}>
          <Outlet />
        </Suspense>
        <Celebrations />
      </main>
      {palette && <Palette onClose={() => setPalette(false)} commands={createCommands} />}
      {(quick === 'prospect' || quick === 'client') && <CompanyFormModal kind={quick} onClose={() => setQuick(null)} />}
      {quick === 'activite' && <ActivityFormModal onClose={() => setQuick(null)} />}
      {quick === 'opportunite' && <OpportunityFormModal onClose={() => setQuick(null)} />}
    </div>
  );
}
