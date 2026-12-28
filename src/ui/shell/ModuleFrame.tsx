/**
 * Cadre d'un module : fil d'Ariane, sous-vues (au plus 3) et, pour les écrans
 * repris de la 0.13 pendant la transition, la mention « ancienne interface ».
 */
import { type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { History } from 'lucide-react';
import { Breadcrumb, LinkTabs } from '../ds/components';
import { activeTab, moduleOf } from './modules';

export function ModuleFrame({ children, legacy = true, crumb, flush }: { children: ReactNode; legacy?: boolean; crumb?: string; flush?: boolean }) {
  const { pathname } = useLocation();
  const mod = moduleOf(pathname);
  if (!mod) return <>{children}</>;
  const tab = activeTab(mod, pathname);
  const items: { label: string; to?: string }[] = [{ label: mod.label, to: mod.path }];
  if (tab && tab.to !== mod.path) items.push({ label: tab.label, to: tab.to });
  if (crumb) items.push({ label: crumb });
  return (
    <div data-module={mod.id}>
      <div className="v-mod-h">
        <div className="v-row" style={{ minHeight: 22 }}>
          <Breadcrumb items={items} />
          <span className="v-sp" />
          {legacy && (
            <span className="v-legacy" title="Écran repris de la version 0.13 pendant la transition : toutes ses fonctions restent disponibles.">
              <History size={12} aria-hidden="true" />Ancienne interface
            </span>
          )}
        </div>
        {mod.tabs && !crumb && <LinkTabs label={`Vues du module ${mod.label}`} tabs={mod.tabs} current={tab?.to ?? null} />}
      </div>
      <div className={`v-mod-b ${flush ? 'flush' : ''}`}>{children}</div>
    </div>
  );
}
