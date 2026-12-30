/**
 * Client Exa minimal pour le prototype (phase B).
 *
 * - Serveur standard (api.exa.ai, traitement aux États-Unis). Le serveur européen
 *   (api.eu.exa.ai) n'accepte que les clés d'une équipe « EU » ouverte par Exa sur demande.
 * - Recherche « lite » par défaut : le type le moins cher (0,004 $ jusqu'à 10 résultats).
 * - Budget plafonné : l'appel est refusé AVANT envoi si le coût estimé le ferait dépasser.
 *   Le coût réel renvoyé par Exa (`costDollars.total`) remplace l'estimation ; les échecs et
 *   nouvelles tentatives sont comptés (estimation prudente si Exa ne renvoie pas de coût).
 * - La clé n'est jamais journalisée ni renvoyée.
 * - Les requêtes ne contiennent que des données d'entreprise publiques (raison sociale,
 *   métier, ville) : jamais de nom de dirigeant ni d'adresse email.
 */

export const EXA_BASE = 'https://api.exa.ai';
export const EXA_BASE_EU = 'https://api.eu.exa.ai';

/** Tarifs publics (docs Exa, page Pricing, consultée le 29/12/2026), en dollars par requête. */
export const EXA_PRICES = {
  lite: 0.004,
  auto: 0.007,
  extraResult: 0.001,
} as const;

export class BudgetExceeded extends Error {
  constructor(public spent: number, public cap: number, public next: number) {
    super(`Budget Exa atteint : ${spent.toFixed(4)} $ dépensés, plafond ${cap.toFixed(2)} $ (appel suivant estimé à ${next.toFixed(4)} $).`);
  }
}

export interface ExaResult {
  url: string;
  title: string | null;
}

export interface ExaCall {
  at: string;
  purpose: string;
  query: string;
  status: number | 'erreur';
  results: number;
  cost: number;
  estimated: boolean;
  ms: number;
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>;

export function estimateSearchCost(type: 'lite' | 'auto', numResults: number): number {
  return EXA_PRICES[type] + Math.max(0, numResults - 10) * EXA_PRICES.extraResult;
}

export class ExaClient {
  readonly calls: ExaCall[] = [];
  private spentUsd = 0;

  constructor(
    private readonly key: string,
    readonly capUsd: number,
    private readonly fetchFn: FetchLike = fetch as unknown as FetchLike,
    readonly base: string = EXA_BASE,
  ) {
    if (!key || key.length < 10) throw new Error('Clé Exa absente du trousseau.');
  }

  get spent(): number {
    return Math.round(this.spentUsd * 1e6) / 1e6;
  }

  /** Recherche ; renvoie null si le service est indisponible après une nouvelle tentative. */
  async search(query: string, opts: { purpose: string; numResults?: number; type?: 'lite' | 'auto' }): Promise<ExaResult[] | null> {
    const type = opts.type ?? 'lite';
    const numResults = Math.min(25, Math.max(1, opts.numResults ?? 10));
    const est = estimateSearchCost(type, numResults);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.spentUsd + est > this.capUsd) throw new BudgetExceeded(this.spentUsd, this.capUsd, est);
      const t = Date.now();
      let status: number | 'erreur' = 'erreur';
      let body = '';
      try {
        const res = await this.fetchFn(`${this.base}/search`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': this.key },
          body: JSON.stringify({ query, type, numResults, userLocation: 'FR' }),
          signal: AbortSignal.timeout(30000),
        });
        status = res.status;
        body = await res.text();
      } catch {
        status = 'erreur';
      }
      let json: any = null;
      try { json = body ? JSON.parse(body) : null; } catch { json = null; }
      const real = typeof json?.costDollars?.total === 'number' ? json.costDollars.total : null;
      // Échec : on compte l'estimation par prudence (une requête refusée peut être facturée).
      const cost = status === 200 ? real ?? est : real ?? (status === 'erreur' || status >= 500 || status === 429 ? est : 0);
      this.spentUsd += cost;
      const results: ExaResult[] = status === 200 && Array.isArray(json?.results) ? json.results.map((r: any) => ({ url: String(r.url ?? ''), title: r.title ?? null })).filter((r: ExaResult) => /^https?:\/\//.test(r.url)) : [];
      this.calls.push({ at: new Date().toISOString(), purpose: opts.purpose, query, status, results: results.length, cost, estimated: real == null, ms: Date.now() - t });
      if (status === 200) return results;
      if (status === 401 || status === 402 || status === 403) {
        // Message d'erreur d'Exa (étiquette et explication), jamais la clé.
        const detail = [json?.tag, typeof json?.error === 'string' ? json.error.slice(0, 200) : null].filter(Boolean).join(' — ');
        throw new Error(`Exa refuse la requête (code ${status}${detail ? ` : ${detail}` : ''}) sur ${this.base}.`);
      }
      if (status === 400) return null;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return null;
  }
}
