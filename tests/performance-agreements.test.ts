import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup, clientInput } from './helpers';
import { createCompany, getCompany, listCompanies } from '@/domain/companies';
import { setCommercialStatus } from '@/domain/prospectStatus';
import { createQuote, finalizeQuote, getQuote } from '@/domain/quotes';
import { createActivity } from '@/domain/activities';
import { patchSetting } from '@/domain/settings';
import {
  acknowledgeCelebrations, goalsProgress, isoWeekKey, pendingCelebrations, performanceStats, todayBoard, weekStart,
} from '@/domain/performance';
import { createAgreement, listSignatureItems, markAgreementSent, markAgreementSigned, setAgreementStatus } from '@/domain/agreements';
import { listDocuments } from '@/domain/documents';
import type { DocLine } from '@/domain/docCommon';
import { addDays, today } from '@/lib/format';

const line: DocLine = { kind: 'item', designation: 'Site vitrine', quantity_milli: 1000, unit_price_cents: 150000, discount_type: 'none', discount_value: 0, vat_rate_bp: 2000 };
const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

describe('performance commerciale', () => {
  it('périodes : semaine du lundi et numéro ISO', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // dimanche → lundi précédent
    expect(weekStart('2026-12-07')).toBe('2026-12-07'); // lundi
    expect(isoWeekKey('2026-12-07')).toBe('2026-S50');
    expect(isoWeekKey('2027-01-01')).toBe('2026-S53');
  });

  it('objectifs, statistiques, tableau du jour et célébrations (une seule fois)', async () => {
    const { db } = await newCtx();
    await completeSetup(db);
    await patchSetting(db, 'goals', { daily_contacts: 2, weekly_rdv: 1, monthly_quotes: 1, monthly_signed_cents: 100000, celebrations: true });
    expect(await pendingCelebrations(db)).toEqual([]); // première utilisation : rien de l'historique
    const c = await createCompany(db, clientInput);
    await createActivity(db, { type: 'appel', title: 'Appel', company_id: c, status: 'fait' });
    let g = await goalsProgress(db);
    expect(g.find((x) => x.key === 'contacts')).toMatchObject({ done: 1, target: 2, reached: false });
    await createActivity(db, { type: 'email', title: 'Email', company_id: c, status: 'fait' });
    await createActivity(db, { type: 'rdv', title: 'Rendez-vous découverte', company_id: c, due_at: `${addDays(today(), 2)}T10:00:00` });
    await createActivity(db, { type: 'relance', title: 'Relancer', company_id: c, due_at: `${addDays(today(), -1)}T09:00:00` });
    const q = await createQuote(db, { company_id: c, lines: [line] });
    await finalizeQuote(db, q);
    const { acceptQuote } = await import('@/domain/quotes');
    await acceptQuote(db, q, { via: 'manuel' });
    g = await goalsProgress(db);
    expect(g.map((x) => [x.key, x.done, x.reached])).toEqual([['contacts', 2, true], ['rdv', 1, true], ['devis', 1, true], ['ca', 150000, true]]);

    const cel = await pendingCelebrations(db);
    expect(cel.map((x) => x.kind).sort()).toEqual(['objectif', 'objectif', 'objectif', 'objectif', 'rdv', 'signature']);
    expect(cel.find((x) => x.kind === 'signature')!.title).toContain('Boulangerie Martin');
    await acknowledgeCelebrations(db, cel.map((x) => x.key));
    expect(await pendingCelebrations(db)).toEqual([]);
    await patchSetting(db, 'goals', { celebrations: false });
    await createActivity(db, { type: 'rdv', title: 'Second rendez-vous', company_id: c, due_at: `${addDays(today(), 3)}T10:00:00` });
    expect(await pendingCelebrations(db)).toEqual([]);

    const st = await performanceStats(db, 30);
    expect(st).toMatchObject({ contacts: 2, rdv: 2, quotesSent: 1, quotesSigned: 1, signedCents: 150000, signRate: 100 });
    const b = await todayBoard(db);
    expect(b.todo.map((t) => [t.title, t.late])).toEqual([['Relancer', true]]);
    expect(b.rdvUpcoming).toHaveLength(2);
    expect(b.awaitingSignature).toHaveLength(0);
  });
});

describe('contrats et signatures', () => {
  it('contrat importé : envoi, signature avec PDF signé, devis lié accepté ; vue unifiée', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const c = await createCompany(ctx.db, clientInput);
    const q = await createQuote(ctx.db, { company_id: c, lines: [line] });
    await finalizeQuote(ctx.db, q);
    await expect(createAgreement(ctx, { title: 'Contrat', companyId: c, file: { name: 'x.pdf', bytes: new Uint8Array([1, 2, 3]) } })).rejects.toThrow(/PDF/);
    const id = await createAgreement(ctx, { title: 'Contrat de prestation — site vitrine', companyId: c, quoteId: q, file: { name: 'contrat.pdf', bytes: PDF }, signerEmail: 'paul@boulangerie.fr' });
    let items = await listSignatureItems(ctx.db, 'a_signer');
    expect(items.map((i) => [i.kind, i.status])).toEqual(expect.arrayContaining([['devis', 'envoye'], ['contrat', 'brouillon']]));
    await markAgreementSent(ctx.db, id);
    await markAgreementSigned(ctx, id, { signedFile: { name: 'contrat-signe.pdf', bytes: PDF }, acceptLinkedQuote: true });
    expect((await getQuote(ctx.db, q))!.status).toBe('accepte');
    expect((await getCompany(ctx.db, c))!.kind).toBe('client');
    items = await listSignatureItems(ctx.db, 'signes');
    expect(items.map((i) => i.kind).sort()).toEqual(['contrat', 'devis']);
    const docs = await listDocuments(ctx.db, {});
    expect(docs.filter((d) => d.doc_type === 'contrat')).toHaveLength(2);
    expect(docs.every((d) => d.doc_type !== 'contrat' || d.locked === 1)).toBe(true);
    await expect(setAgreementStatus(ctx.db, id, 'annule')).rejects.toThrow(/signé/);
    expect(await listSignatureItems(ctx.db, 'a_signer')).toEqual([]);
  });
});

describe('prospects perdus masqués', () => {
  it('masqués de la liste « En cours », accessibles avec le filtre « Perdu », jamais supprimés', async () => {
    const { db } = await newCtx();
    const a = await createCompany(db, { name: 'Garage Durand', kind: 'prospect' });
    const b = await createCompany(db, { name: 'Fleuriste Rose', kind: 'prospect' });
    await setCommercialStatus(db, b, 'perdu', { reason: 'Budget insuffisant' });
    expect((await listCompanies(db, { kind: 'prospect', hideLost: true })).map((c) => c.id)).toEqual([a]);
    expect((await listCompanies(db, { kind: 'prospect', hideLost: true, status: 'perdu' })).map((c) => c.id)).toEqual([b]);
    expect(await listCompanies(db, { kind: 'prospect' })).toHaveLength(2);
    expect((await getCompany(db, b))!.lost_reason).toBe('Budget insuffisant');
  });
});
