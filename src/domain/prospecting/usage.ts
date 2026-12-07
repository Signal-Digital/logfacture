/** Consommation des services payants et plafonds mensuels (bloquants). */
import type { Db } from '@/lib/db';
import { BusinessError } from '../context';
import { getSetting } from '../settings';

/** Prix publics de l'API Claude, en dollars par million de jetons (entrée / sortie). */
export const CLAUDE_PRICES: Record<string, { label: string; input: number; output: number }> = {
  'claude-opus-5-5': { label: 'Claude Opus 5.5 (meilleure qualité, recommandé)', input: 4, output: 20 },
  'claude-sonnet-5-5': { label: 'Claude Sonnet 5.5 (bon compromis)', input: 2, output: 10 },
  'claude-haiku-5-5': { label: 'Claude Haiku 5.5 (le plus économique)', input: 0.1, output: 0.5 },
};

export function claudeCostMicroUsd(model: string, input: number, output: number): number {
  const p = CLAUDE_PRICES[model] ?? CLAUDE_PRICES['claude-opus-5-5'];
  return Math.round(input * p.input + output * p.output); // (jetons × $/M) = micro-dollars
}

function monthStartUtc(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export interface MonthUsage {
  claudeUsd: number;
  claudeCalls: number;
  placesRequests: number;
}

export async function monthUsage(db: Db, now = new Date()): Promise<MonthUsage> {
  const since = monthStartUtc(now);
  const a = await db.get<{ c: number; n: number }>("SELECT COALESCE(SUM(cost_usd_micro), 0) AS c, COUNT(*) AS n FROM api_usage WHERE service = 'anthropic' AND at >= ?", [since]);
  const p = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM api_usage WHERE service = 'places' AND at >= ?", [since]);
  return { claudeUsd: (a?.c ?? 0) / 1e6, claudeCalls: a?.n ?? 0, placesRequests: p?.n ?? 0 };
}

export async function recordUsage(db: Db, u: { service: 'anthropic' | 'places'; purpose: string; model?: string; input?: number; output?: number; ok: boolean; error?: string }): Promise<void> {
  const cost = u.service === 'anthropic' && u.model ? claudeCostMicroUsd(u.model, u.input ?? 0, u.output ?? 0) : 0;
  await db.run('INSERT INTO api_usage (service, purpose, model, input_tokens, output_tokens, cost_usd_micro, ok, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    u.service, u.purpose, u.model ?? null, u.input ?? null, u.output ?? null, cost, u.ok ? 1 : 0, u.error?.slice(0, 300) ?? null,
  ]);
}

/** Vérifie le plafond avant un appel payant ; renvoie un message si le plafond est atteint. */
export async function budgetBlock(db: Db, service: 'anthropic' | 'places'): Promise<string | null> {
  const u = await monthUsage(db);
  if (service === 'anthropic') {
    const s = await getSetting(db, 'ai');
    if (u.claudeUsd >= s.monthly_budget_usd) return `Plafond IA du mois atteint (${u.claudeUsd.toFixed(2)} $ sur ${s.monthly_budget_usd} $) : messages rédigés par les modèles intégrés.`;
  } else {
    const s = await getSetting(db, 'places');
    if (u.placesRequests >= s.monthly_requests) return `Plafond Google Places du mois atteint (${u.placesRequests} recherches sur ${s.monthly_requests}).`;
  }
  return null;
}

export async function assertBudget(db: Db, service: 'anthropic' | 'places'): Promise<void> {
  const b = await budgetBlock(db, service);
  if (b) throw new BusinessError(b);
}
