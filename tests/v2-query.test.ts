/** Lot 1 V2 (AC-NAV-11) — invalidation ciblée : une action ne recharge que son module. */
import { describe, expect, it } from 'vitest';
import { QueryObserver } from '@tanstack/react-query';
import { affectedDomains, createQueryClient, invalidateDomains, type Domain } from '@/ui/core/query';

function observe(qc: ReturnType<typeof createQueryClient>, domain: Domain, counter: Record<string, number>) {
  counter[domain] = 0;
  const obs = new QueryObserver(qc, { queryKey: [domain, 'liste'], queryFn: async () => { counter[domain]++; return counter[domain]; } });
  return obs.subscribe(() => {});
}

describe('couche de données (TanStack Query)', () => {
  it('une action en Facturation ne recharge ni la Prospection ni les Clients', async () => {
    const qc = createQueryClient();
    const n: Record<string, number> = {};
    const unsub = (['facturation', 'prospection', 'clients', 'legacy', 'coquille'] as Domain[]).map((d) => observe(qc, d, n));
    await new Promise((r) => setTimeout(r, 10));
    expect(n).toEqual({ facturation: 1, prospection: 1, clients: 1, legacy: 1, coquille: 1 });
    await invalidateDomains(qc, affectedDomains('facturation'));
    expect(n).toMatchObject({ facturation: 2, prospection: 1, clients: 1 });
    // Domaines déclarés explicitement (ex. un devis gagné qui touche aussi les opportunités).
    await invalidateDomains(qc, affectedDomains('facturation', ['clients']));
    expect(n).toMatchObject({ facturation: 2, prospection: 1, clients: 2 });
    unsub.forEach((u) => u());
  });

  it('requêtes locales jamais mises en pause hors ligne ; cache conservé entre deux affichages', async () => {
    const qc = createQueryClient();
    expect(qc.getDefaultOptions().queries?.networkMode).toBe('always');
    let calls = 0;
    const fn = async () => ++calls;
    await qc.fetchQuery({ queryKey: ['clients', 'x'], queryFn: fn });
    await qc.fetchQuery({ queryKey: ['clients', 'x'], queryFn: fn });
    expect(calls).toBe(1);
  });
});
