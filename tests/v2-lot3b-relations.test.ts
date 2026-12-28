/**
 * Lot 3b V2 — Clients : liste unique et 5 vues sans duplication (AC-CLI-01),
 * montants de la fiche égaux à ceux de la facturation (AC-CLI-04), « Ne plus
 * contacter » depuis le registre d'opposition (AC-CLI-06), activité avec la
 * piste d'origine (AC-CLI-03), renouvellements (AC-CLI-07). Données fictives.
 */
import { describe, expect, it, vi } from 'vitest';
import { newCtx } from './helpers';
import { clientFinancials, createCompany } from '@/domain/companies';
import { addOptout } from '@/domain/prospecting/compliance';
import { loadDemoData } from '@/domain/v2/demo';
import { PILOT_NOW } from '@/domain/v2/demoPilot';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import {
  getRelation, listRelations, relationActivity, relationBilling, relationCounts, relationDeals, relationDocuments, relationOverview, RELATION_VIEWS,
} from '@/domain/v2/relations';
import { createDeal } from '@/domain/v2/opportunities';

describe('liste unique des relations', () => {
  it('5 vues enregistrées ; chaque entreprise dans « Toutes » et dans la vue de son statut, une seule fois (AC-CLI-01)', async () => {
    const { db } = await newCtx();
    const p = await createCompany(db, { name: 'Exemple Prospect', kind: 'prospect' });
    const c = await createCompany(db, { name: 'Exemple Client', kind: 'client' });
    const a = await createCompany(db, { name: 'Exemple Ancien', kind: 'ancien_client' });
    const x = await createCompany(db, { name: 'Exemple Agence', kind: 'partenaire' });
    // Statut de relation explicite (V2) prioritaire sur le type historique.
    const r = await createCompany(db, { name: 'Exemple Requalifié', kind: 'client' });
    await db.run("UPDATE companies SET relationship_status = 'ancien_client' WHERE id = ?", [r]);
    expect(RELATION_VIEWS.map((v) => v.label)).toEqual(['Toutes', 'Prospects validés', 'Clients actifs', 'Anciens clients', 'Partenaires']);
    const ids = async (view: any) => (await listRelations(db, { view })).map((x) => x.id).sort();
    expect(await ids('tous')).toEqual([p, c, a, x, r].sort());
    expect(await ids('prospects')).toEqual([p]);
    expect(await ids('clients')).toEqual([c]);
    expect(await ids('anciens')).toEqual([a, r].sort());
    expect(await ids('partenaires')).toEqual([x]);
    expect(await relationCounts(db)).toEqual({ tous: 5, prospects: 1, clients: 1, anciens: 2, partenaires: 1 });
    // Passer de prospect à client ne crée aucune copie.
    const { convertToClient } = await import('@/domain/companies');
    await convertToClient(db, p);
    expect(await ids('tous')).toHaveLength(5);
    expect(await ids('clients')).toEqual([c, p].sort());
  });

  it('montants de la liste et de la fiche = ceux de la facturation (AC-CLI-04)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(PILOT_NOW));
    const { db } = await newCtx();
    const ref = await seedReferenceDataset(db);
    vi.useRealTimers();
    const rows = await listRelations(db);
    for (const id of Object.values(ref.companies)) {
      const fin = await clientFinancials(db, id);
      const row = rows.find((x) => x.id === id)!;
      expect(row.signed_cents).toBe(fin.quotes_accepted_cents);
      expect(row.paid_cents).toBe(fin.paid_cents);
      expect(row.due_cents).toBe(fin.due_cents);
      const head = (await getRelation(db, id))!;
      expect(head.financials).toEqual(fin);
    }
    const cab = rows.find((x) => x.id === ref.companies.cabinet)!;
    expect(cab.paid_cents).toBe(20000);
    expect(cab.due_cents).toBeGreaterThan(0);
    const billing = await relationBilling(db, ref.companies.cabinet);
    expect(billing.payments.reduce((a, p) => a + p.amount_cents, 0)).toBe(cab.paid_cents);
    expect(billing.invoices.reduce((a, i) => a + i.balance_cents, 0)).toBe(cab.due_cents);
    const docs = await relationDocuments(db, ref.companies.cabinet);
    expect(docs.quotes.length + docs.invoices.length).toBeGreaterThanOrEqual(2);
  });

  it('« Ne plus contacter » : registre d’opposition (email, domaine, SIREN), sans modifier la fiche (AC-CLI-06)', async () => {
    const { db } = await newCtx();
    const a = await createCompany(db, { name: 'Exemple A', email: 'contact@exemple-a.invalid' });
    const b = await createCompany(db, { name: 'Exemple B', siren: '552100554' });
    const c = await createCompany(db, { name: 'Exemple C', website: 'https://exemple-c.fr' });
    await addOptout(db, 'domaine', 'exemple-c.fr');
    await addOptout(db, 'siren', '552100554');
    await addOptout(db, 'email', 'contact@exemple-a.invalid');
    const rows = await listRelations(db);
    for (const id of [a, b, c]) expect(rows.find((x) => x.id === id)!.do_not_contact).toBe(true);
    expect((await getRelation(db, a))!.do_not_contact).toBe(true);
    expect((await db.get<any>('SELECT do_not_contact FROM companies WHERE id = ?', [a])).do_not_contact).toBeNull();
  });
});

describe('fiche relation', () => {
  it('activité : piste d’origine et historique unifié ; opportunités et projets ; renouvellements (AC-CLI-03, 07)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(PILOT_NOW));
    const { db } = await newCtx();
    await loadDemoData(db, { allowed: true });
    vi.useRealTimers();
    const any = (await db.get<{ id: number }>('SELECT id FROM companies ORDER BY id LIMIT 1'))!.id;
    // Piste d'origine rattachée à la fiche (validation par l'agent).
    await db.run("INSERT INTO prospect_candidates (name, source, status, score, company_id, found_at) VALUES ('Exemple piste', 'sirene', 'ajoute_crm', 74, ?, '2026-11-02T09:00:00Z')", [any]);
    const origin = await relationActivity(db, any);
    expect(origin.origin).toMatchObject([{ name: 'Exemple piste', source: 'sirene', score: 74, found_at: '2026-11-02T09:00:00Z' }]);
    const deal = await createDeal(db, { company_id: any, title: 'Refonte (exemple)', amount_cents: null });
    await db.run(
      "INSERT INTO contracts (company_id, title, amount_cents, periodicity, start_date, renewal_date, status) VALUES (?, 'Maintenance (exemple)', 4900, 'mensuel', '2026-01-01', '2027-01-01', 'actif')",
      [any],
    );
    const ov = await relationOverview(db, any);
    expect(ov.renewals.map((r) => r.title)).toContain('Maintenance (exemple)');
    const head = (await getRelation(db, any))!;
    expect(head.recurring_monthly_cents).toBeGreaterThanOrEqual(4900);
    const deals = await relationDeals(db, any);
    expect(deals.deals.map((d) => d.id)).toContain(deal);
    expect(deals.contracts.length).toBeGreaterThan(0);
    const act = await relationActivity(db, any);
    expect(act.interactions.some((i) => i.title.includes('Refonte (exemple)'))).toBe(true);
  });
});
