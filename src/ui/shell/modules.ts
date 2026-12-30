/**
 * Navigation de la V2 : 10 modules (maquettes validées, FUNCTIONAL_ARCHITECTURE § 1).
 * Chaque module a un domaine d'invalidation, un raccourci et au plus 3 sous-vues.
 */
import type { Domain } from '@/ui/core/query';

export type ModuleId = 'accueil' | 'objectifs' | 'prospection' | 'messagerie' | 'opportunites' | 'clients' | 'projets' | 'facturation' | 'finances' | 'parametres';

export interface ModuleTab { label: string; to: string; /** Préfixes d'adresse rattachés à l'onglet. */ match: string[] }
export interface ModuleDef {
  id: ModuleId;
  label: string;
  group: 'Pilotage' | 'Acquisition et ventes' | 'Gestion' | null;
  path: string;
  /** Touche du raccourci (⌘/Ctrl + touche). */
  key: string;
  domain: Domain;
  tabs?: ModuleTab[];
}

export const MODULES: ModuleDef[] = [
  { id: 'accueil', label: 'Accueil', group: 'Pilotage', path: '/accueil', key: '1', domain: 'accueil',
    tabs: [
      { label: "Aujourd'hui", to: '/accueil', match: ['/accueil'] },
      { label: 'Tableau de bord', to: '/accueil/tableau-de-bord', match: ['/accueil/tableau-de-bord'] },
      { label: 'Interface précédente', to: '/accueil/ancienne', match: ['/accueil/ancienne'] },
    ] },
  { id: 'objectifs', label: 'Objectifs', group: 'Pilotage', path: '/objectifs', key: '2', domain: 'objectifs' },
  { id: 'prospection', label: 'Prospection', group: 'Acquisition et ventes', path: '/prospection', key: '3', domain: 'prospection',
    tabs: [
      { label: 'Campagnes', to: '/prospection', match: ['/prospection'] },
      { label: 'Pistes', to: '/prospection/pistes', match: ['/prospection/pistes', '/prospection/linkedin'] },
      { label: 'Performances', to: '/prospection/performances', match: ['/prospection/performances'] },
    ] },
  { id: 'messagerie', label: 'Messagerie', group: 'Acquisition et ventes', path: '/messagerie', key: '4', domain: 'messagerie',
    tabs: [
      { label: 'Conversations', to: '/messagerie', match: ['/messagerie'] },
      { label: 'Interface précédente', to: '/messagerie/ancienne', match: ['/messagerie/ancienne'] },
    ] },
  { id: 'opportunites', label: 'Opportunités', group: 'Acquisition et ventes', path: '/opportunites', key: '5', domain: 'opportunites',
    tabs: [
      { label: 'Pipeline', to: '/opportunites', match: ['/opportunites'] },
      { label: 'Liste', to: '/opportunites/liste', match: ['/opportunites/liste'] },
      { label: 'Prévisions', to: '/opportunites/previsions', match: ['/opportunites/previsions'] },
    ] },
  { id: 'clients', label: 'Clients', group: 'Gestion', path: '/clients', key: '6', domain: 'clients',
    tabs: [
      { label: 'Entreprises', to: '/clients', match: ['/clients'] },
      { label: 'Contacts', to: '/clients/contacts', match: ['/clients/contacts'] },
    ] },
  { id: 'projets', label: 'Projets', group: 'Gestion', path: '/projets', key: '7', domain: 'projets',
    tabs: [
      { label: 'Tableau', to: '/projets', match: ['/projets'] },
      { label: 'Liste', to: '/projets/liste', match: ['/projets/liste'] },
      { label: 'Modèles', to: '/projets/modeles', match: ['/projets/modeles'] },
    ] },
  { id: 'facturation', label: 'Facturation', group: 'Gestion', path: '/facturation/devis', key: '8', domain: 'facturation',
    tabs: [
      { label: 'Devis', to: '/facturation/devis', match: ['/facturation/devis'] },
      { label: 'Factures', to: '/facturation/factures', match: ['/facturation/factures'] },
      { label: 'Contrats et abonnements', to: '/facturation/contrats', match: ['/facturation/contrats'] },
    ] },
  { id: 'finances', label: 'Finances', group: 'Gestion', path: '/finances', key: '9', domain: 'finances',
    tabs: [
      { label: 'Synthèse', to: '/finances', match: ['/finances'] },
      { label: 'Trésorerie', to: '/finances/tresorerie', match: ['/finances/tresorerie'] },
      { label: 'Micro-entreprise', to: '/finances/micro-entreprise', match: ['/finances/micro-entreprise'] },
    ] },
  { id: 'parametres', label: 'Paramètres', group: null, path: '/parametres', key: ',', domain: 'parametres' },
];

const PREFIX: [string, ModuleId][] = MODULES.map((m) => [m.path.split('/').slice(0, 2).join('/'), m.id]);

export function moduleOf(pathname: string): ModuleDef | null {
  const first = '/' + (pathname.split('/')[1] ?? '');
  const hit = PREFIX.find(([p]) => p === first);
  return hit ? MODULES.find((m) => m.id === hit[1])! : null;
}

/** Onglet actif : le préfixe le plus long qui correspond. */
export function activeTab(mod: ModuleDef, pathname: string): ModuleTab | null {
  if (!mod.tabs) return null;
  let best: ModuleTab | null = null;
  let len = -1;
  for (const t of mod.tabs) for (const m of t.match) {
    if ((pathname === m || pathname.startsWith(m + '/')) && m.length > len) { best = t; len = m.length; }
  }
  return best;
}

export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl';

/**
 * Anciennes adresses (0.13) → nouvelles. Les anciens écrans continuent de
 * naviguer vers leurs adresses : la redirection conserve paramètres et requête.
 */
const AGENT_TAB_TARGET: Record<string, string> = {
  messages: '/messagerie', appels: '/messagerie/appels',
  prospects: '/prospection/pistes', campagnes: '/prospection', rapports: '/prospection/performances',
  reglages: '/parametres/prospection', services: '/parametres/prospection', rgpd: '/parametres/prospection', journal: '/parametres/diagnostics',
};
const SETTINGS_SECTION: Record<string, string> = {
  entreprise: 'entreprise', tva: 'facturation', paiement: 'facturation', numerotation: 'facturation', devis: 'facturation',
  pipeline: 'general', projets: 'general', automatisations: 'general', emails: 'email', sauvegardes: 'sauvegardes',
  securite: 'securite', apparence: 'apparence', aide: 'general',
};

export function legacyTarget(pathname: string, search: string): string | null {
  const q = new URLSearchParams(search);
  const seg = pathname.split('/').filter(Boolean);
  const qs = (p: URLSearchParams = q) => (p.toString() ? `?${p.toString()}` : '');
  const [a, b, c] = seg;
  switch (a) {
    case undefined: return '/accueil' + qs();
    case 'tableau-de-bord': return '/accueil/tableau-de-bord' + qs();
    case 'micro-entreprise': return '/finances/micro-entreprise' + qs();
    case 'signatures': return (b === 'nouveau' ? '/facturation/contrats/nouveau' : '/facturation/contrats') + qs();
    case 'prospects': return '/clients/prospects' + qs();
    case 'entreprises': return (b ? `/clients/${b}` : '/clients') + qs();
    case 'contacts': { const p = new URLSearchParams(q); p.set('onglet', 'contacts'); return '/clients' + qs(p); }
    case 'pipeline': return '/opportunites' + qs();
    case 'agent': {
      if (b === 'prospects' && c) return `/prospection/pistes/${c}` + qs();
      const tab = q.get('onglet') ?? '';
      const camp = q.get('campagne');
      if (tab === 'campagnes' && camp && /^\d+$/.test(camp)) { const p = new URLSearchParams(q); p.delete('onglet'); p.delete('campagne'); return `/prospection/campagnes/${camp}` + qs(p); }
      if (AGENT_TAB_TARGET[tab]) { const p = new URLSearchParams(q); p.delete('onglet'); return AGENT_TAB_TARGET[tab] + qs(p); }
      return '/prospection' + qs();
    }
    case 'activites': return '/messagerie/activites' + qs();
    case 'devis': return '/facturation/devis' + (b ? `/${b}` : '') + qs();
    case 'factures': return '/facturation/factures' + (b ? `/${b}` : '') + qs();
    case 'paiements': return '/finances' + qs();
    case 'catalogue': return '/parametres/catalogue' + qs();
    case 'contrats': { const p = new URLSearchParams(q); p.set('vue', 'abonnements'); return '/facturation/contrats' + qs(p); }
    case 'documents': { const p = new URLSearchParams(q); p.set('vue', 'documents'); return '/parametres/documents' + qs(p); }
    case 'modeles': return (b ? `/parametres/modeles/${b}` : '/parametres/documents') + qs();
    case 'rapports': return '/finances/rapports' + qs();
    default: return null;
  }
}

/** Ancienne section de paramètres → nouvelle section (null si déjà nouvelle). */
export function legacySettingsSection(section: string): string | null {
  return SETTINGS_SECTION[section] && SETTINGS_SECTION[section] !== section ? SETTINGS_SECTION[section] : null;
}
