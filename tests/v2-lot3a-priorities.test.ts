/** Lot 3a V2 — règle unique de priorisation (AC-ACC-03) : un jeu de données couvrant chaque rang et chaque exception critique. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeSetup, newCtx } from './helpers';
import type { Db } from '@/lib/db';
import { createCompany } from '@/domain/companies';
import { createActivity } from '@/domain/activities';
import { createOpportunity, listStages } from '@/domain/pipeline';
import { createQuote, finalizeQuote, acceptQuote } from '@/domain/quotes';
import { createInvoiceFromQuote, issueInvoice } from '@/domain/invoices';
import { patchSetting } from '@/domain/settings';
import { periodOf, setDeclared } from '@/domain/micro';
import {
  CRITICAL_INVOICE_CENTS, HOME_LIMIT, collectPriorities, comparePriorities, homePriorities, setCallsPerDay, callsPerDay, sortPriorities, type PriorityItem,
} from '@/domain/v2/priorities';
import { markThreadDone, snoozeThread, undoThreadDone } from '@/domain/v2/messagerie';

const NOW = new Date('2026-12-23T10:00:00');

function freeze(at: Date = NOW) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);
}
afterEach(() => vi.useRealTimers());

const item = (p: Partial<PriorityItem> & { key: string; rank: PriorityItem['rank'] }): PriorityItem => ({
  critical: false, kind: 'relance', title: p.key, detail: '', why: '', cta: 'Ouvrir', route: '/', amountCents: null, score: null, since: null, threadKey: null, ...p,
});

async function candidate(db: Db, name: string, opts: { score?: number; companyId?: number | null; status?: string } = {}): Promise<number> {
  return (await db.run(
    "INSERT INTO prospect_candidates (name, source, status, score, company_id, email, phone) VALUES (?, 'test', ?, ?, ?, ?, '03 80 00 00 00')",
    [name, opts.status ?? 'analyse', opts.score ?? null, opts.companyId ?? null, `contact@${name.toLowerCase().replace(/\W+/g, '-')}.invalid`],
  )).lastInsertId;
}

async function reply(db: Db, candidateId: number, category: string, at: string, status = 'a_traiter'): Promise<number> {
  const kind = category === 'refus' ? 'pas_interesse' : category === 'rebond' ? 'rebond' : 'reponse';
  return (await db.run(
    'INSERT INTO inbox_messages (message_key, candidate_id, from_email, subject, received_at, snippet, kind, status, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [`k-${candidateId}-${at}-${category}`, candidateId, 'x@exemple.invalid', 'Re: votre site', at, 'Bonjour, pouvez-vous m’appeler jeudi ?', kind, status, category],
  )).lastInsertId;
}

async function stage(db: Db, name: string): Promise<number> {
  return (await listStages(db)).find((s) => s.name === name)!.id;
}

async function overdueInvoice(db: Db, companyId: number, cents: number, dueDate: string, issueDate: string): Promise<number> {
  const q = await createQuote(db, { company_id: companyId, title: 'Prestation fictive', lines: [{ kind: 'item', designation: 'Prestation', quantity_milli: 1000, unit_price_cents: cents, discount_type: 'none', discount_value: 0, vat_rate_bp: 0, unit: 'forfait' }] });
  await finalizeQuote(db, q);
  await acceptQuote(db, q, { via: 'manuel' });
  const inv = await createInvoiceFromQuote(db, q, 'totale');
  await issueInvoice(db, inv, { issueDate, dueDate });
  return inv;
}

describe('ordre de la règle unique (fonction pure)', () => {
  it('rang, puis exception critique en tête, puis montant connu, puis score, puis ancienneté', () => {
    const items = [
      item({ key: 'r5', rank: 5 }),
      item({ key: 'r1-score', rank: 1, score: 80 }),
      item({ key: 'r1-montant', rank: 1, amountCents: 100 }),
      item({ key: 'critique', rank: 1, critical: true }),
      item({ key: 'r1-score-bas', rank: 1, score: 40 }),
      item({ key: 'r1-ancien', rank: 1, since: '2026-12-01' }),
      item({ key: 'r1-recent', rank: 1, since: '2026-12-20' }),
      item({ key: 'r2', rank: 2, amountCents: 999_999 }),
      item({ key: 'r6', rank: 6 }),
      item({ key: 'r3', rank: 3 }),
      item({ key: 'r4', rank: 4 }),
    ];
    expect(sortPriorities(items).map((i) => i.key)).toEqual(['critique', 'r1-montant', 'r1-score', 'r1-score-bas', 'r1-ancien', 'r1-recent', 'r2', 'r3', 'r4', 'r5', 'r6']);
  });

  it('montant le plus élevé d’abord, même avec un score plus faible ; tri total et stable', () => {
    const a = item({ key: 'a', rank: 3, amountCents: 500_000, score: 10 });
    const b = item({ key: 'b', rank: 3, amountCents: 100_000, score: 90 });
    expect(comparePriorities(a, b)).toBeLessThan(0);
    expect(comparePriorities(b, a)).toBeGreaterThan(0);
    expect(comparePriorities(a, { ...a })).toBe(0);
  });
});

describe('collecte : un jeu couvrant les rangs 1 à 6 (AC-ACC-03)', () => {
  it('chaque source au bon rang, tri respecté, 7 actions au maximum sur l’Accueil', async () => {
    freeze();
    const ctx = await newCtx();
    const db = ctx.db;
    await completeSetup(db);
    await patchSetting(db, 'prospecting', { enabled: true });
    // Rang 1 : deux réponses positives (scores 71 et 55) ; rang 5 : une réponse ambiguë.
    const hot = await candidate(db, 'Toitures Exemple', { score: 71 });
    const warm = await candidate(db, 'Piscines Exemple', { score: 55 });
    const vague = await candidate(db, 'Maçonnerie Exemple', { score: 90 });
    await reply(db, hot, 'interet', '2026-12-23T08:00:00.000Z');
    await reply(db, warm, 'tarif', '2026-12-22T08:00:00.000Z');
    await reply(db, vague, 'ambigue', '2026-12-22T09:00:00.000Z');
    // Réponse déjà traitée : ignorée.
    await reply(db, await candidate(db, 'Déjà Traité'), 'interet', '2026-12-21T08:00:00.000Z', 'traite');
    // Rang 2 : RDV dans 4 h, et RDV tenu hier non clos.
    const co = await createCompany(db, { name: 'Atelier Exemple', kind: 'prospect' });
    await createActivity(db, { type: 'rdv', title: 'Présentation', company_id: co, due_at: '2026-12-23T14:00:00' });
    await createActivity(db, { type: 'rdv', title: 'Découverte', company_id: co, due_at: '2026-12-22T11:00:00' });
    await createActivity(db, { type: 'rdv', title: 'Trop loin', company_id: co, due_at: '2026-12-28T11:00:00' });
    // Rang 3 : négociation sans activité depuis plus de 7 jours (montant connu), offre envoyée récente (exclue).
    const nego = await createCompany(db, { name: 'Piscines du Val Exemple', kind: 'prospect' });
    const opp = await createOpportunity(db, { company_id: nego, title: 'Site et maintenance', stage_id: await stage(db, 'Négociation'), amount_cents: 420_000 });
    await db.run("UPDATE opportunities SET created_at = '2026-12-01T09:00:00.000Z' WHERE id = ?", [opp]);
    const fresh = await createCompany(db, { name: 'Récente Exemple', kind: 'prospect' });
    await createActivity(db, { type: 'appel', title: 'Appel fait', company_id: fresh, status: 'fait' });
    await createOpportunity(db, { company_id: fresh, title: 'Offre récente', stage_id: await stage(db, 'Devis envoyé'), amount_cents: 900_000 });
    // Rang 4 : facture échue depuis 12 jours (sous le seuil critique) ; devis qui expire dans 2 jours.
    const client = await createCompany(db, { name: 'Boulangerie Exemple', kind: 'client', address_line1: '1 rue', postal_code: '21000', city: 'Dijon' });
    await overdueInvoice(db, client, 99_000, '2026-12-11', '2026-11-20');
    const q = await createQuote(db, { company_id: client, title: 'Devis qui expire', validity_date: '2026-12-25', lines: [{ kind: 'item', designation: 'X', quantity_milli: 1000, unit_price_cents: 50_000, discount_type: 'none', discount_value: 0, vat_rate_bp: 0, unit: 'forfait' }] });
    await finalizeQuote(db, q);
    await db.run("UPDATE quotes SET validity_date = '2026-12-25' WHERE id = ?", [q]);
    // Rang 5 : un premier message à valider, une relance commerciale due.
    const p = await candidate(db, 'Nouvelle Piste', { score: 60, status: 'qualifie' });
    await db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, recipient, subject, body, status) VALUES (?, 'email', 0, 'a@b.invalid', 'Objet', 'Texte', 'brouillon')", [p]);
    await createActivity(db, { type: 'relance', title: 'Relancer le cabinet', company_id: client, due_at: '2026-12-22T09:00:00' });
    // Rang 6 : tâche interne due, dépense sans catégorie.
    await createActivity(db, { type: 'tache', title: 'Classer les justificatifs', due_at: '2026-12-23T08:00:00' });
    await db.run("INSERT INTO expenses (date, label, amount_cents) VALUES ('2026-12-20', 'Hébergement', 1200)");

    const all = await collectPriorities(db, { now: NOW });
    const keys = all.map((i) => `${i.rank}:${i.kind}:${i.title}`);
    // Ordre des rangs non décroissant.
    const ranks = all.map((i) => (i.critical ? 0 : i.rank));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    // Rang 1 : réponses positives triées par score (71 avant 55).
    expect(all[0]).toMatchObject({ rank: 1, kind: 'reponse', title: 'Répondre à Toitures Exemple', route: `/messagerie?fil=p${hot}`, threadKey: `p${hot}` });
    expect(all[1]).toMatchObject({ rank: 1, kind: 'reponse', title: 'Répondre à Piscines Exemple' });
    // Rang 2 : préparer (à venir) et qualifier (tenu) ; le RDV dans 5 jours n'apparaît pas.
    const r2 = all.filter((i) => i.rank === 2);
    expect(r2.map((i) => i.kind).sort()).toEqual(['rdv_preparer', 'rdv_qualifier']);
    expect(r2.every((i) => i.route === `/clients/${co}`)).toBe(true);
    // Rang 3 : seule l'opportunité inactive depuis plus de 7 jours.
    const r3 = all.filter((i) => i.rank === 3);
    expect(r3).toHaveLength(1);
    expect(r3[0]).toMatchObject({ kind: 'opportunite', amountCents: 420_000, route: `/clients/${nego}` });
    // Rang 4 : facture échue (non critique) et devis qui expire, triés par montant (facture 990 € > devis 500 €).
    const r4 = all.filter((i) => i.rank === 4);
    expect(r4.map((i) => i.kind)).toEqual(['facture', 'devis']);
    expect(r4[0].critical).toBe(false);
    // Rang 5 : réponse ambiguë, premier message, relance commerciale.
    const r5 = all.filter((i) => i.rank === 5).map((i) => i.kind).sort();
    expect(r5).toEqual(['message_a_lire', 'pistes', 'premiers_messages', 'relance']);
    // Rang 6.
    expect(all.filter((i) => i.rank === 6).map((i) => i.kind).sort()).toEqual(['depenses', 'tache']);
    // Aucune réponse déjà traitée.
    expect(keys.some((k) => k.includes('Déjà Traité'))).toBe(false);
    // Accueil : 7 au maximum, total exact.
    const home = await homePriorities(db, { now: NOW });
    expect(home.items).toHaveLength(HOME_LIMIT);
    expect(home.total).toBe(all.length);
    expect(home.items.map((i) => i.key)).toEqual(all.slice(0, 7).map((i) => i.key));
  });
});

describe('exceptions critiques remontées au rang 1', () => {
  it('URSSAF échue : rang 1, avant une réponse positive ; sous 7 jours : rang 4', async () => {
    const ctx = await newCtx();
    const db = ctx.db;
    await patchSetting(db, 'micro', { activity: 'bnc', periodicity: 'trimestrielle' });
    await db.run("INSERT INTO audit_log (entity_type, entity_id, action, summary, at) VALUES ('sauvegarde', 0, 'creation', 'Sauvegarde', '2027-01-29T08:00:00.000Z')");
    const c = await candidate(db, 'Réponse Exemple', { score: 99 });
    await reply(db, c, 'interet', '2027-02-01T08:00:00.000Z');
    // Échéance du 4e trimestre 2026 : 31/01/2027.
    const late = await collectPriorities(db, { now: new Date('2027-02-02T10:00:00') });
    expect(late[0]).toMatchObject({ kind: 'urssaf', rank: 1, critical: true, route: '/finances/micro-entreprise' });
    expect(late[1]).toMatchObject({ kind: 'reponse', rank: 1 });
    const in48h = await collectPriorities(db, { now: new Date('2027-01-30T10:00:00') });
    expect(in48h.find((i) => i.kind === 'urssaf')).toMatchObject({ rank: 1, critical: true });
    const in5 = await collectPriorities(db, { now: new Date('2027-01-26T10:00:00') });
    expect(in5.find((i) => i.kind === 'urssaf')).toMatchObject({ rank: 4, critical: false });
    const far = await collectPriorities(db, { now: new Date('2027-01-10T10:00:00') });
    expect(far.find((i) => i.kind === 'urssaf')).toBeUndefined();
    // Déclaration faite : plus d'action.
    await setDeclared(db, periodOf('2026-11-01', 'trimestrielle').key, true);
    expect((await collectPriorities(db, { now: new Date('2027-02-02T10:00:00') })).find((i) => i.kind === 'urssaf')).toBeUndefined();
  });

  it('micro-entreprise non configurée : aucune échéance URSSAF inventée', async () => {
    const ctx = await newCtx();
    const all = await collectPriorities(ctx.db, { now: new Date('2027-02-02T10:00:00') });
    expect(all.find((i) => i.kind === 'urssaf')).toBeUndefined();
  });

  it('facture échue depuis plus de 30 jours au-dessus du seuil : critique ; sous le seuil : rang 4', async () => {
    freeze(new Date('2026-12-23T10:00:00'));
    const ctx = await newCtx();
    const db = ctx.db;
    await completeSetup(db);
    const co = await createCompany(db, { name: 'Client Exemple', kind: 'client', address_line1: '1 rue', postal_code: '21000', city: 'Dijon' });
    const big = await overdueInvoice(db, co, CRITICAL_INVOICE_CENTS, '2026-11-10', '2026-10-20');
    const small = await overdueInvoice(db, co, CRITICAL_INVOICE_CENTS - 100, '2026-11-11', '2026-10-21');
    const all = await collectPriorities(db, { now: new Date('2026-12-23T10:00:00') });
    expect(all[0]).toMatchObject({ key: `facture:${big}`, rank: 1, critical: true, route: `/facturation/factures/${big}` });
    expect(all.find((i) => i.key === `facture:${small}`)).toMatchObject({ rank: 4, critical: false });
  });

  it('sauvegarde absente depuis plus de 7 jours : critique ; base récente sans sauvegarde : pas d’alerte', async () => {
    const ctx = await newCtx();
    const db = ctx.db;
    const now = new Date();
    expect((await collectPriorities(db, { now })).find((i) => i.kind === 'sauvegarde')).toBeUndefined();
    const later = new Date(now.getTime() + 10 * 86_400_000);
    expect((await collectPriorities(db, { now: later }))[0]).toMatchObject({ kind: 'sauvegarde', rank: 1, critical: true, route: '/parametres/sauvegardes' });
    await db.run("INSERT INTO audit_log (entity_type, entity_id, action, summary, at) VALUES ('sauvegarde', 0, 'creation', 'Sauvegarde', ?)", [new Date(later.getTime() - 86_400_000).toISOString()]);
    expect((await collectPriorities(db, { now: later })).find((i) => i.kind === 'sauvegarde')).toBeUndefined();
  });

  it('erreur bloquante de l’agent : dernière exécution en erreur, ou rebonds anormaux', async () => {
    const ctx = await newCtx();
    const db = ctx.db;
    await db.run("INSERT INTO agent_runs (kind, status, error) VALUES ('tournee', 'erreur', 'Annuaire injoignable')");
    const a = await collectPriorities(db, { now: new Date() });
    expect(a[0]).toMatchObject({ kind: 'agent', critical: true, route: '/prospection' });
    expect(a[0].detail).toContain('Annuaire injoignable');
    await db.run("INSERT INTO agent_runs (kind, status) VALUES ('tournee', 'termine')");
    expect((await collectPriorities(db, { now: new Date() })).find((i) => i.kind === 'agent')).toBeUndefined();
    // Trois avis pour la même adresse : un seul échec (doublons comptés une fois), aucune alerte.
    const c = await candidate(db, 'Rebond Exemple');
    for (let i = 0; i < 3; i++) await db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, received_at, kind) VALUES (?, ?, 'mailer-daemon@x.invalid', ?, 'rebond')", [`b${i}`, c, new Date().toISOString()]);
    expect((await collectPriorities(db, { now: new Date() })).find((i) => i.kind === 'agent')).toBeUndefined();
    // Trois adresses distinctes en échec : alerte.
    for (const n of ['Rebond Deux', 'Rebond Trois']) {
      const k = await candidate(db, n);
      await db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, received_at, kind) VALUES (?, ?, 'mailer-daemon@x.invalid', ?, 'rebond')", [`x${k}`, k, new Date().toISOString()]);
    }
    expect((await collectPriorities(db, { now: new Date() }))[0]).toMatchObject({ kind: 'agent', critical: true });
  });
});

describe('conversations reportées et traitées (AC-MSG-11, AC-MSG-12)', () => {
  it('reportée : retirée des priorités, revient à la date choisie ; traitée : disparaît, annulable', async () => {
    const ctx = await newCtx();
    const db = ctx.db;
    const c = await candidate(db, 'Couverture Exemple', { score: 70 });
    await reply(db, c, 'interet', '2026-12-23T08:00:00.000Z');
    const key = `p${c}`;
    const has = async (at: Date) => (await collectPriorities(db, { now: at })).some((i) => i.threadKey === key);
    expect(await has(NOW)).toBe(true);
    await snoozeThread(db, key, '2027-01-15T09:00', NOW);
    expect(await has(NOW)).toBe(false);
    expect(await has(new Date('2027-01-15T09:30:00'))).toBe(true);
    await expect(snoozeThread(db, key, '2026-12-01T09:00', NOW)).rejects.toThrow(/futur/);
    // Traitée : la réponse passe en « traité », la conversation quitte les priorités, puis annulation.
    await markThreadDone(db, key, NOW);
    expect(await has(new Date('2027-01-15T09:30:00'))).toBe(false);
    expect((await db.get<{ status: string }>('SELECT status FROM inbox_messages WHERE candidate_id = ?', [c]))!.status).toBe('traite');
    await undoThreadDone(db, key);
    expect((await db.get<{ status: string }>('SELECT status FROM inbox_messages WHERE candidate_id = ?', [c]))!.status).toBe('a_traiter');
    expect(await has(NOW)).toBe(true);
  });

  it('reportée sans autre action : revient comme « reprendre la conversation »', async () => {
    const ctx = await newCtx();
    const db = ctx.db;
    const c = await candidate(db, 'Calme Exemple');
    await snoozeThread(db, `p${c}`, '2027-01-04T09:00', NOW);
    expect((await collectPriorities(db, { now: NOW })).find((i) => i.kind === 'reprise')).toBeUndefined();
    const back = (await collectPriorities(db, { now: new Date('2027-01-04T10:00:00') })).find((i) => i.kind === 'reprise');
    expect(back).toMatchObject({ rank: 5, threadKey: `p${c}`, route: `/messagerie?fil=p${c}` });
  });
});

describe('appels proposés (AC-MSG-10)', () => {
  it('10 par jour par défaut, réglable', async () => {
    const ctx = await newCtx();
    expect(await callsPerDay(ctx.db)).toBe(10);
    await setCallsPerDay(ctx.db, 6);
    expect(await callsPerDay(ctx.db)).toBe(6);
    await expect(setCallsPerDay(ctx.db, 0)).rejects.toThrow();
  });
});
