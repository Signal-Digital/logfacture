/**
 * Couche de données de la V2 (TanStack Query) : requêtes à clés, cache et
 * invalidation CIBLÉE par module. Une action dans un module ne recharge que
 * les requêtes de ce module (et celles qu'elle déclare explicitement).
 *
 * Les données viennent de la base locale : aucune requête réseau, d'où
 * `networkMode: 'always'` (les requêtes ne sont jamais mises en pause hors ligne).
 */
import { QueryClient, type QueryKey } from '@tanstack/react-query';

/** Domaines d'invalidation : les 10 modules, la coquille et les anciens écrans. */
export const DOMAINS = [
  'accueil', 'objectifs', 'prospection', 'messagerie', 'opportunites',
  'clients', 'projets', 'facturation', 'finances', 'parametres',
  'coquille', 'legacy',
] as const;
export type Domain = (typeof DOMAINS)[number];

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false, networkMode: 'always' },
      mutations: { networkMode: 'always' },
    },
  });
}

export function domainKey(domain: Domain, ...parts: unknown[]): QueryKey {
  return [domain, ...parts];
}

/**
 * Invalide les requêtes des domaines indiqués (les requêtes affichées sont
 * rechargées, les autres seront relues à leur prochain affichage).
 */
export async function invalidateDomains(qc: QueryClient, domains: readonly Domain[]): Promise<void> {
  const unique = [...new Set(domains)];
  await Promise.all(unique.map((d) => qc.invalidateQueries({ queryKey: [d] })));
}

/**
 * Domaines touchés par une action : ceux qu'elle déclare, sinon le module
 * actif. Les anciens écrans (« legacy ») sont toujours rafraîchis, car ils ne
 * déclarent pas leurs dépendances ; la coquille (compteurs) aussi, ses
 * requêtes étant légères.
 */
export function affectedDomains(active: Domain | null, declared?: readonly Domain[]): Domain[] {
  const base: Domain[] = declared && declared.length ? [...declared] : active ? [active] : [];
  return [...new Set<Domain>([...base, 'legacy', 'coquille'])];
}
