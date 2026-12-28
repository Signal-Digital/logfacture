/**
 * Lot 0 — jeu de données de référence : il doit rester fictif, cohérent et sans
 * aucun envoi (suspension globale maintenue).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx } from './helpers';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import { getQuote } from '@/domain/quotes';
import { getInvoice } from '@/domain/invoices';
import { getSetting } from '@/domain/settings';
import { PILOT_NOW } from './fixtures/pilot';

afterEach(() => vi.useRealTimers());

describe('jeu de données de référence (fictif)', () => {
  it('cohérent : devis accepté et envoyé, facture émise partiellement payée, 20 prospects pilotes ; envois suspendus', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(PILOT_NOW));
    const ctx = await newCtx();
    const ref = await seedReferenceDataset(ctx.db);
    expect((await getQuote(ctx.db, ref.quoteAccepted))!.status).toBe('accepte');
    expect((await getQuote(ctx.db, ref.quoteSent))!.status).toBe('envoye');
    const inv = (await getInvoice(ctx.db, ref.invoicePartial))!;
    expect(inv.status).toBe('partiellement_payee');
    expect(inv.balance.due_cents).toBe(72000 - 20000);
    expect(Object.keys(ref.pilot.ids)).toHaveLength(20);
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(true);
    // Aucune file d'envoi : rien n'est parti.
    const sent = await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE status = 'envoye' AND sent_at >= '2026-12-01'");
    expect(sent!.n).toBe(0);
  });

  it('fictif uniquement : noms « Exemple », adresses en .invalid (pilote : exemple-*.fr, réécrites en .invalid au chargement de démonstration), SIREN fictifs', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(PILOT_NOW));
    const ctx = await newCtx();
    await seedReferenceDataset(ctx.db);
    const companies = await ctx.db.all<{ name: string; email: string | null; siren: string | null }>('SELECT name, email, siren FROM companies');
    expect(companies.length).toBeGreaterThanOrEqual(3);
    for (const c of companies) {
      expect(c.name).toMatch(/Exemple/);
      if (c.email) expect(c.email).toMatch(/\.invalid$|@[a-z-]*exemple[a-z-]*\.fr$/);
      if (c.siren) expect(c.siren).toMatch(/^9{8}\d$|^9000000\d\d$/);
    }
    const cands = await ctx.db.all<{ name: string; siren: string; email: string | null }>('SELECT name, siren, email FROM prospect_candidates');
    for (const c of cands) {
      expect(c.name).toMatch(/Exemple/);
      expect(c.siren).toMatch(/^9000000\d\d$/);
      // Le pilote existant utilise aussi des adresses fictives chez de grands fournisseurs (ex. exemple.piscines@…) : jamais envoyées.
      if (c.email) expect(c.email).toMatch(/exemple/);
    }
  });
});
