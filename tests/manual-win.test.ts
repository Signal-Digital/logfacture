import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup } from './helpers';
import { createCompany, getCompany } from '@/domain/companies';
import { setCommercialStatus } from '@/domain/prospectStatus';
import { goalsProgress, pendingCelebrations, signedRevenue } from '@/domain/performance';
import { dashboard, periodFor } from '@/domain/reports';
import { today } from '@/lib/format';
import { agreementInstallments, agreementValue } from '@/domain/signedRevenue';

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
    // Contrat mensuel : seule l'échéance du mois compte (149 €), pas les 12 mois d'engagement.
    expect(await signedRevenue(ctx.db, today(), today())).toEqual({ count: 1, cents: 14900 });
    expect((await goalsProgress(ctx.db)).find((g) => g.key === 'ca')!.done).toBe(14900);
    // Le client passe aussi en « Gagné » : la signature n'est comptée qu'une fois (par le contrat).
    await setCommercialStatus(ctx.db, id, 'client');
    expect((await signedRevenue(ctx.db, today(), today())).count).toBe(1);
    expect((await dashboard(ctx.db, periodFor('mois'))).quotes_accepted_cents).toBe(14900);
    // Sur l'année : les échéances qui tombent dans l'année, une seule signature.
    const year = await signedRevenue(ctx.db, today().slice(0, 4) + '-01-01', today().slice(0, 4) + '-12-31');
    expect(year.count).toBe(1);
    expect(year.cents).toBe(14900 * (12 - Number(today().slice(5, 7)) + 1));
  });

  it('valeur des contrats', () => {
    expect(agreementValue(JSON.stringify({ kind: 'unique', priceCents: 90000 }), null)).toBe(90000);
    expect(agreementValue(JSON.stringify({ kind: 'recurrent', periodicity: 'trimestriel', engagementMonths: 12, priceCents: 30000 }), null)).toBe(120000);
    expect(agreementValue(null, 14900)).toBe(14900);
    const inst = agreementInstallments(JSON.stringify({ kind: 'recurrent', periodicity: 'mensuel', engagementMonths: 12, priceCents: 14900, startDate: '2027-01-31' }), null, '2026-12-17T10:00:00Z');
    expect(inst).toHaveLength(12);
    expect(inst.slice(0, 3).map((x) => x.day)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(inst.every((x) => x.cents === 14900)).toBe(true);
    expect(agreementInstallments(JSON.stringify({ kind: 'unique', priceCents: 90000 }), null, '2026-12-17T10:00:00Z')).toEqual([{ day: '2026-12-17', cents: 90000, index: 1, count: 1 }]);
  });
});
