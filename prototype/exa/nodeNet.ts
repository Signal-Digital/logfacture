/**
 * Accès réseau Node pour le prototype : même identité (User-Agent) que l'application,
 * délai de politesse par site, taille et durée maximales, respect de robots.txt.
 */
import type { NetClient, NetRequest, NetResponse } from '@/lib/net';

export const PROTO_UA = 'SignalDesk/2.0.0 (outil de prospection; respecte robots.txt)';

interface Robots { disallow: string[]; allow: string[] }

export function parseRobots(txt: string): Robots {
  const out: Robots = { disallow: [], allow: [] };
  let applies = false;
  let sawRule = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase();
    const v = m[2].trim();
    if (k === 'user-agent') {
      if (sawRule) { applies = false; sawRule = false; }
      if (v === '*' || /signaldesk/i.test(v)) applies = true;
    } else if (k === 'disallow' || k === 'allow') {
      sawRule = true;
      if (applies && v) (k === 'disallow' ? out.disallow : out.allow).push(v);
    }
  }
  return out;
}

export function robotsAllows(r: Robots, path: string): boolean {
  const match = (p: string) => path.startsWith(p.replace(/\*.*$/, '').replace(/\$$/, ''));
  const d = r.disallow.filter(match).sort((a, b) => b.length - a.length)[0];
  const a = r.allow.filter(match).sort((x, y) => y.length - x.length)[0];
  return !d || (!!a && a.length >= d.length);
}

export function createNodeNet(opts: { log?: (host: string, status: number | string) => void } = {}): NetClient & { requests: number } {
  const last = new Map<string, number>();
  const robots = new Map<string, Promise<Robots>>();
  const client = {
    requests: 0,
    async fetch(req: NetRequest): Promise<NetResponse> {
      const u = new URL(req.url);
      const isApi = /api\.gouv\.fr$|googleapis\.com$|overpass/.test(u.hostname);
      if (!isApi) {
        if (!robots.has(u.origin)) robots.set(u.origin, raw(`${u.origin}/robots.txt`, 6000, 200_000).then((r) => (r.status === 200 ? parseRobots(r.body) : { disallow: [], allow: [] })).catch(() => ({ disallow: [], allow: [] })));
        const rb = await robots.get(u.origin)!;
        if (!robotsAllows(rb, u.pathname)) {
          opts.log?.(u.hostname, 'robots');
          return { status: 403, url: req.url, redirects: [], headers: { 'x-signaldesk': 'robots.txt' }, body: '', bytes: 0, truncated: false, elapsed_ms: 0 };
        }
      }
      const wait = (last.get(u.hostname) ?? 0) + Math.max(1000, req.min_interval_ms ?? 1000) - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last.set(u.hostname, Date.now());
      client.requests += 1;
      try {
        const r = await raw(req.url, req.timeout_ms ?? 15000, req.max_bytes ?? 2_000_000, req.headers, req.method);
        opts.log?.(u.hostname, r.status);
        return r;
      } catch (e: any) {
        const code = e?.cause?.code ?? e?.code ?? '';
        opts.log?.(u.hostname, code || 'erreur');
        throw new Error(code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? `Connexion impossible : dns error (${code})` : `Erreur réseau : ${code || e?.message}`);
      }
    },
  };
  return client;
}

async function raw(url: string, timeout: number, maxBytes: number, headers: Record<string, string> = {}, method = 'GET'): Promise<NetResponse> {
  const t = Date.now();
  const r = await fetch(url, { method, headers: { 'user-agent': PROTO_UA, ...headers }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  let body = '';
  let truncated = false;
  if (r.body) {
    const reader = r.body.getReader();
    const chunks: Uint8Array[] = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > maxBytes) { truncated = true; await reader.cancel(); break; }
      chunks.push(value);
    }
    body = new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
  }
  const h: Record<string, string> = {};
  r.headers.forEach((v, k) => (h[k] = v));
  return { status: r.status, url: r.url, redirects: [], headers: h, body, bytes: body.length, truncated, elapsed_ms: Date.now() - t };
}
