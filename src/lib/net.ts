/**
 * Requêtes réseau de l'agent de prospection. L'implémentation Windows passe
 * par la commande native `net_fetch` (garde-fous dans src-tauri/src/net.rs) ;
 * les tests utilisent un client simulé, sans réseau.
 */
export interface NetRequest {
  url: string;
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  max_bytes?: number;
  timeout_ms?: number;
  min_interval_ms?: number;
}

export interface NetResponse {
  status: number;
  /** URL finale après redirections. */
  url: string;
  redirects: string[];
  headers: Record<string, string>;
  body: string;
  bytes: number;
  truncated: boolean;
  elapsed_ms: number;
}

export interface NetClient {
  fetch(req: NetRequest): Promise<NetResponse>;
}
