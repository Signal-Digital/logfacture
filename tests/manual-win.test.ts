import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup } from './helpers';
import { createCompany, getCompany } from '@/domain/companies';
import { setCommercialStatus } from '@/domain/prospectStatus';
import { goalsProgress, pendingCelebrations, signedRevenue } from '@/domain/performance';
import { dashboard, periodFor } from '@/domain/reports';
import { today } from '@/lib/format';
import { agreementValue } from '@/domain/signedRevenue';

describe('client gagné saisi à la main', () => {
  it("compte dans le chiffre signé, l'objectif et le tableau de bord, une seule fois", async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    await pendingCelebrations(ctx.db); // première utilisation : mémoire des célébrations
    const id = await createCompany(ctx.db, { name: 'Boulangerie Martin', kind: 'prospect', city: 'Lyon' });
    await setCommercialStatus(ctx.db, id, 'rdv');
    const before = await signedRevenue(ctx.db, today(), today());
    expect(before).toEqual({ count: 0, cents: 0 });

    await setCommercialStatus(ctx.db, id, 'client', { signedCents: 150000 });
    expect((await getCompany(ctx.db, id))!.kind).toBe('client');
    expect(await signedRevenue(ctx.db, today(), today())).toEqual({ count: 1, cents: 150000 });
    const ca = (await goalsProgress(ctx.db)).find((g) => g.key === 'ca')!;
    expect(ca.done).toBe(150000);
    const d = await dashboard(ctx.db, periodFor('mois'));
    expect(d.quotes_accepted_cents).toBe(150000);
    expect((await pendingCelebrations(ctx.db)).some((c) => c.title === 'Client gagné : Boulangerie Martin !')).toBe(true);

    // Corriger le montant ensuite (re-choisir « Gagné ») : pas de double comptage.
    await setCommercialStatus(ctx.db, id, 'client', { signedCents: 180000 });
    expect(await signedRevenue(ctx.db, today(), today())).toEqual({ count: 1, cents: 180000 });
    expect((await ctx.db.all("SELECT id FROM opportunities WHERE company_id = ? AND status = 'won'", [id]))).toHaveLength(1);
  });

  it('un contrat signé compte (valeur de l\'engagement), sans double comptage avec le statut Gagné', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const id = await createCompany(ctx.db, { name: 'Sarl GH Laverie', kind: 'prospect', city: 'Caen' });
    const doc = (await ctx.db.run("INSERT INTO documents (title, file_path, file_name) VALUES ('Contrat', 'x.pdf', 'x.pdf')")).lastInsertId;
    const data = JSON.stringify({ kind: 'recurrent', periodicity: 'mensuel', engagementMonths: 12, priceCents: 14900 });
    await ctx.db.run("INSERT INTO agreements (title, company_id, document_id, status, signed_at, data) VALUES ('Contrat d''accompagnement', ?, ?, 'signe', strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?)", [id, doc, data]);
    expect(await signedRevenue(ctx.db, today(), today())).toEqual({ count: 1, cents: 178800 });
    expect((await goalsProgress(ctx.db)).find((g) => g.key === 'ca')!.done).toBe(178800);
    // Le client passe aussi en « Gagné » : la signature n'est comptée qu'une fois (par le contrat).
    await setCommercialStatus(ctx.db, id, 'client');
    expect((await signedRevenue(ctx.db, today(), today())).count).toBe(1);
    expect((await dashboard(ctx.db, periodFor('mois'))).quotes_accepted_cents).toBe(178800);
  });

  it('valeur des contrats', () => {
    expect(agreementValue(JSON.stringify({ kind: 'unique', priceCents: 90000 }), null)).toBe(90000);
    expect(agreementValue(JSON.stringify({ kind: 'recurrent', periodicity: 'trimestriel', engagementMonths: 12, priceCents: 30000 }), null)).toBe(120000);
    expect(agreementValue(null, 14900)).toBe(14900);
  });
});
