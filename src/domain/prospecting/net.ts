/**
 * Point d'accès réseau unique du module de prospection.
 * - refuse toute requête tant que l'agent n'est pas activé dans ses réglages ;
 * - consigne chaque requête dans `agent_http_log` (transparence : l'utilisateur
 *   voit exactement quels sites ont été contactés, quand et pourquoi).
 */
import type { Db } from '@/lib/db';
import type { NetRequest, NetResponse } from '@/lib/net';
import { BusinessError, type Ctx } from '../context';
import { getSetting } from '../settings';

export const SIRENE_API = 'https://recherche-entreprises.api.gouv.fr';

function splitUrl(url: string): { host: string; path: string } {
  try {
    const u = new URL(url);
    return { host: u.host, path: (u.pathname + u.search).slice(0, 500) };
  } catch {
    return { host: '?', path: url.slice(0, 500) };
  }
}

export async function agentFetch(ctx: Ctx, req: NetRequest, purpose: string): Promise<NetResponse> {
  const s = await getSetting(ctx.db, 'prospecting');
  if (!s.enabled) {
    throw new BusinessError("L'agent de prospection est désactivé : activez-le dans ses réglages pour autoriser les accès réseau.");
  }
  if (!ctx.net) throw new BusinessError("L'accès réseau est disponible uniquement dans l'application de bureau (Windows ou Mac).");
  const { host, path } = splitUrl(req.url);
  const method = req.method ?? 'GET';
  try {
    const res = await ctx.net.fetch(req);
    await ctx.db.run(
      'INSERT INTO agent_http_log (method, host, path, status, bytes, elapsed_ms, purpose) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [method, host, path, res.status, res.bytes, res.elapsed_ms, purpose],
    );
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await ctx.db.run('INSERT INTO agent_http_log (method, host, path, purpose, error) VALUES (?, ?, ?, ?, ?)', [method, host, path, purpose, msg.slice(0, 500)]);
    throw new BusinessError(`Accès réseau impossible (${host}) : ${msg}`);
  }
}

export interface ConnectionTest {
  ok: boolean;
  elapsed_ms: number;
  message: string;
}

/** Vérifie que l'API publique des entreprises répond (aucune donnée personnelle envoyée). */
export async function testConnection(ctx: Ctx): Promise<ConnectionTest> {
  const res = await agentFetch(ctx, { url: `${SIRENE_API}/search?q=boulangerie&per_page=1`, headers: { accept: 'application/json' }, timeout_ms: 15000 }, 'Test de connexion');
  if (res.status !== 200) return { ok: false, elapsed_ms: res.elapsed_ms, message: `Réponse inattendue du service (code ${res.status}).` };
  try {
    const json = JSON.parse(res.body);
    const total = Number(json.total_results ?? 0);
    return { ok: true, elapsed_ms: res.elapsed_ms, message: `Connexion établie : l'annuaire des entreprises répond (${total.toLocaleString('fr-FR')} boulangeries référencées).` };
  } catch {
    return { ok: false, elapsed_ms: res.elapsed_ms, message: 'Le service a répondu dans un format inattendu.' };
  }
}

export interface HttpLogRow {
  id: number;
  at: string;
  method: string;
  host: string;
  path: string;
  status: number | null;
  bytes: number | null;
  elapsed_ms: number | null;
  purpose: string;
  error: string | null;
}

export async function listHttpLog(db: Db, limit = 300): Promise<HttpLogRow[]> {
  return db.all<HttpLogRow>('SELECT * FROM agent_http_log ORDER BY id DESC LIMIT ?', [limit]);
}

/** Supprime les entrées du journal réseau plus anciennes que `days` jours (action manuelle). */
export async function purgeHttpLog(db: Db, days: number, now = new Date()): Promise<number> {
  const limit = new Date(now.getTime() - Math.max(1, days) * 86400000).toISOString();
  const r = await db.run('DELETE FROM agent_http_log WHERE at < ?', [limit]);
  return r.changes;
}
