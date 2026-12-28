/** Lot 3a V2 — Messagerie (files, fils, RDV, opposition, envoi gardé) et Accueil (état de l'agent, indicateurs). Services simulés, aucun email réel. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowTestSending, completeSetup, newCtx } from './helpers';
import { fakeServices, mail } from './fakeServices';
import { patchSetting } from '@/domain/settings';
import { syncInbox } from '@/domain/prospecting/inbox';
import { generateDrafts, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp } from '@/domain/prospecting/smtp';
import { setReplyCategory } from '@/domain/prospecting/replies';
import { findOptout } from '@/domain/prospecting/compliance';
import { saveQualification } from '@/domain/prospecting/conversion';
import { createActivity } from '@/domain/activities';
import { createCompany } from '@/domain/companies';
import { createQuote, finalizeQuote, acceptQuote } from '@/domain/quotes';
import { createInvoiceFromQuote, issueInvoice, addPayment } from '@/domain/invoices';
import { signedTotal } from '@/domain/signedRevenue';
import {
  createRdvFromThread, detectRdvProposal, markOpposition, markThreadDone, messagerieOverview, planFollowUp, prepareReply, queueFor, queueThreads, sendPrepared,
  snoozeThread, threadDetail, undoThreadDone,
} from '@/domain/v2/messagerie';
import { agentState, homeKpis, todayAgenda } from '@/domain/v2/accueil';

afterEach(() => vi.useRealTimers());

const NOW = new Date('2026-12-23T10:00:00');

/** Deux pistes contactées (premier email envoyé par services simulés), une piste avec un premier message à approuver. */
async function setup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const svc = fakeServices();
  ctx.services = svc;
  await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.exemple.invalid', smtp_user: 'contact@signal.invalid', smtp_from: 'contact@signal.invalid', imap_enabled: true, imap_host: 'imap.exemple.invalid' });
  svc.secrets.set('smtp_password', 'x');
  await allowTestSending(ctx.db, { at: '2026-12-21T10:00:00' });
  const ids: Record<string, number> = {};
  for (const [siren, name, email] of [['811234567', 'Toitures Exemple', 'julien@toitures.invalid'], ['822345678', 'Garage Exemple', 'garage@garage.invalid'], ['833456789', 'Fleurs Exemple', 'rose@fleurs.invalid']] as const) {
    svc.dns.set(`MX ${email.split('@')[1]}`, { records: ['10 mx.'], status: 'ok' });
    const id = (await ctx.db.run(
      "INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, phone, website_status, email_status) VALUES (?, ?, 'Dijon', 'sirene', 'qualifie', ?, ?, '03 80 00 00 01', 'absent', 'manuelle')",
      [name, siren, name.startsWith('Toitures') ? 71 : 55, email],
    )).lastInsertId;
    await generateDrafts(ctx.db, id);
    ids[name.split(' ')[0]] = id;
    if (name.startsWith('Fleurs')) continue; // premier message laissé à approuver
    await promoteCandidate(ctx, id, { force: true });
    const e = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    await sendDraftBySmtp(ctx, e.id);
  }
  vi.setSystemTime(NOW);
  return { ctx, svc, ids };
}

async function receiveReply(ctx: Awaited<ReturnType<typeof setup>>['ctx'], svc: ReturnType<typeof fakeServices>, from: string, text: string, uid = 1) {
  svc.inbox.push(mail({ uid, message_id: `<${uid}@x>`, from, subject: 'Re: votre site', date: '2026-12-23T08:12:00', text }));
  return syncInbox(ctx);
}

describe('files de travail (AC-MSG-01)', () => {
  it('compteurs exacts, conversations rangées par file, report et « traitée »', async () => {
    const { ctx, svc, ids } = await setup();
    await receiveReply(ctx, svc, 'Julien <julien@toitures.invalid>', 'Bonjour, oui votre remarque est juste. Pouvez-vous m’appeler jeudi en fin de matinée ?');
    const o = await messagerieOverview(ctx.db, { now: NOW });
    const keys = (q: Parameters<typeof queueThreads>[1]) => queueThreads(o, q).map((t) => t.key);
    expect(keys('reponses')).toEqual([`p${ids.Toitures}`]);
    expect(keys('prioritaires')[0]).toBe(`p${ids.Toitures}`);
    expect(keys('a_approuver')).toContain(`p${ids.Fleurs}`);
    expect(keys('a_approuver')).not.toContain(`p${ids.Toitures}`); // réponse reçue : messages prévus annulés
    expect(keys('historique').sort()).toEqual([`p${ids.Toitures}`, `p${ids.Garage}`].sort());
    for (const [q, n] of Object.entries(o.counts)) expect(n, q).toBe(o.threads.filter((t) => t.queues.includes(q as never)).length);
    expect(o.counts.reportees).toBe(0);
    expect(queueFor(o, `p${ids.Toitures}`)).toBe('prioritaires');
    // Recherche limitée à la file active.
    expect(queueThreads(o, 'historique', 'garage').map((t) => t.key)).toEqual([`p${ids.Garage}`]);
    expect(queueThreads(o, 'reponses', 'garage')).toEqual([]);
    // Report : quitte « Réponses » et « Prioritaires ».
    await snoozeThread(ctx.db, `p${ids.Toitures}`, '2027-01-15T09:00', NOW);
    const o2 = await messagerieOverview(ctx.db, { now: NOW });
    expect(o2.counts.reponses).toBe(0);
    expect(o2.counts.reportees).toBe(1);
    expect(queueThreads(o2, 'prioritaires').some((t) => t.key === `p${ids.Toitures}`)).toBe(false);
    const o3 = await messagerieOverview(ctx.db, { now: new Date('2027-01-15T10:00:00') });
    expect(queueThreads(o3, 'prioritaires').some((t) => t.key === `p${ids.Toitures}`)).toBe(true);
    // Traitée puis annulée.
    await markThreadDone(ctx.db, `p${ids.Toitures}`, NOW);
    const o4 = await messagerieOverview(ctx.db, { now: NOW });
    expect(queueThreads(o4, 'traitees').map((t) => t.key)).toEqual([`p${ids.Toitures}`]);
    expect(o4.counts.reponses).toBe(0);
    await undoThreadDone(ctx.db, `p${ids.Toitures}`);
    expect((await messagerieOverview(ctx.db, { now: NOW })).counts.reponses).toBe(1);
  });
});

describe('fil de conversation (AC-MSG-02, AC-MSG-14, AC-MSG-15)', () => {
  it('emails envoyés, réponse, appel, RDV et note dans l’ordre chronologique ; RDV détecté seulement proposé ; aucun appel IA', async () => {
    const { ctx, svc, ids } = await setup();
    await receiveReply(ctx, svc, 'julien@toitures.invalid', 'Bonjour, oui, appelez-moi jeudi à 11 h.');
    const company = (await ctx.db.get<{ company_id: number }>('SELECT company_id FROM prospect_candidates WHERE id = ?', [ids.Toitures]))!.company_id;
    await createActivity(ctx.db, { type: 'appel', title: 'Appel : message laissé', company_id: company, status: 'fait' });
    await createActivity(ctx.db, { type: 'note', title: 'Note : préfère le téléphone', company_id: company });
    const apiCalls = svc.calls.length;
    const d = (await threadDetail(ctx.db, `p${ids.Toitures}`, { now: NOW }))!;
    expect(svc.calls.length).toBe(apiCalls);
    const dirs = d.timeline.map((t) => t.dir);
    expect(dirs).toContain('out');
    expect(dirs).toContain('in');
    expect(dirs).toContain('call');
    expect(dirs).toContain('note');
    const ats = d.timeline.map((t) => t.at ?? '');
    expect([...ats].sort()).toEqual(ats);
    expect(d.timeline.findIndex((t) => t.dir === 'out')).toBeLessThan(d.timeline.findIndex((t) => t.dir === 'in'));
    expect(d.reply?.category).toBe('interet');
    expect(d.stopped).toBe(true); // relances arrêtées : réponse reçue
    // RDV détecté : proposition seulement, aucune activité créée.
    expect(d.rdvProposal).toMatchObject({ at: '2026-12-24T11:00' });
    expect((await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM activities WHERE type = 'rdv'"))!.n).toBe(0);
  });

  it('détection de rendez-vous : jour, date, moment de la journée', () => {
    const now = new Date('2026-12-28T09:10:00'); // lundi
    expect(detectRdvProposal('Pouvez-vous m’appeler jeudi en fin de matinée ?', now)).toMatchObject({ at: '2026-12-31T11:00', label: 'jeu. 31/12 · 11:00' });
    expect(detectRdvProposal('Disponible le 05/01 à 14h30', now)).toMatchObject({ at: '2027-01-05T14:30' });
    expect(detectRdvProposal('Lundi matin si possible', now)?.at).toBe('2027-01-04T09:00');
    expect(detectRdvProposal('Merci, pas pour le moment.', now)).toBeNull();
  });
});

describe('catégorie corrigée (AC-MSG-04)', () => {
  it('la correction est conservée et prime sur un nouveau relevé', async () => {
    const { ctx, svc, ids } = await setup();
    await receiveReply(ctx, svc, 'julien@toitures.invalid', 'Bonjour, c’est combien à peu près ?');
    const m = (await ctx.db.get<{ id: number; category: string }>('SELECT id, category FROM inbox_messages WHERE candidate_id = ?', [ids.Toitures]))!;
    expect(m.category).toBe('tarif');
    await setReplyCategory(ctx, m.id, 'interet');
    await syncInbox(ctx, { days: 30 });
    const after = (await ctx.db.get<{ category: string; category_reason: string }>('SELECT category, category_reason FROM inbox_messages WHERE id = ?', [m.id]))!;
    expect(after).toEqual({ category: 'interet', category_reason: 'Catégorie choisie par vous.' });
  });
});

describe('envoi gardé (AC-MSG-05, AC-MSG-06, AC-MSG-16)', () => {
  it('suspension active : premier email refusé ; réponse à un message reçu envoyable ; brouillon marqué selon son origine', async () => {
    const { ctx, svc, ids } = await setup();
    await receiveReply(ctx, svc, 'julien@toitures.invalid', 'Bonjour, oui intéressé, appelez-moi.');
    await patchSetting(ctx.db, 'prospecting', { sending_paused: true });
    const first = (await listDrafts(ctx.db, { candidateId: ids.Fleurs })).find((d) => d.channel === 'email' && d.step === 0)!;
    await promoteCandidate(ctx, ids.Fleurs, { force: true });
    const sentBefore = svc.mails.length;
    await expect(sendPrepared(ctx, first.id)).rejects.toThrow(/suspendus/);
    expect(svc.mails.length).toBe(sentBefore);
    const m = (await ctx.db.get<{ id: number; reply_draft_id: number | null }>('SELECT id, reply_draft_id FROM inbox_messages WHERE candidate_id = ?', [ids.Toitures]))!;
    // Réponse préparée au relevé (modèle intégré, IA désactivée), jamais envoyée sans clic.
    expect(m.reply_draft_id).toBeTruthy();
    const draft = (await ctx.db.get<{ status: string; generator: string; step: number }>('SELECT status, generator, step FROM outreach_drafts WHERE id = ?', [m.reply_draft_id]))!;
    expect(draft).toMatchObject({ status: 'brouillon', generator: 'modele', step: 30 });
    expect(svc.mails.length).toBe(sentBefore);
    const again = await prepareReply(ctx, m.id, { fresh: true });
    expect(again.draftId).not.toBe(m.reply_draft_id);
    expect(again.generator).toBe('modele');
    await sendPrepared(ctx, again.draftId!);
    expect(svc.mails.length).toBe(sentBefore + 1);
    expect(svc.mails.at(-1)!.to).toBe('julien@toitures.invalid');
  });
});

describe('rendez-vous depuis un fil (AC-MSG-07)', () => {
  it('crée l’activité RDV (mode, lieu ou lien, durée) et crée ou rattache l’opportunité', async () => {
    const { ctx, svc, ids } = await setup();
    await receiveReply(ctx, svc, 'julien@toitures.invalid', 'Bonjour, appelez-moi jeudi à 11 h.');
    const m = (await ctx.db.get<{ id: number }>('SELECT id FROM inbox_messages WHERE candidate_id = ?', [ids.Toitures]))!;
    const r = await createRdvFromThread(ctx, { candidateId: ids.Toitures, at: '2026-12-31T11:00', durationMin: 45, mode: 'visio', location: 'https://visio.exemple.invalid/abc', opportunity: 'nouvelle', opportunityTitle: 'Refonte et SEO local', inboxId: m.id });
    const a = (await ctx.db.get<{ type: string; meeting_mode: string; location: string; duration_min: number; opportunity_id: number; due_at: string }>('SELECT type, meeting_mode, location, duration_min, opportunity_id, due_at FROM activities WHERE id = ?', [r.activityId]))!;
    expect(a).toMatchObject({ type: 'rdv', meeting_mode: 'visio', location: 'https://visio.exemple.invalid/abc', duration_min: 45, due_at: '2026-12-31T11:00:00', opportunity_id: r.opportunityId });
    const o = (await ctx.db.get<{ title: string; candidate_id: number; status: string }>('SELECT title, candidate_id, status FROM opportunities WHERE id = ?', [r.opportunityId]))!;
    expect(o).toMatchObject({ title: 'Refonte et SEO local', candidate_id: ids.Toitures, status: 'open' });
    expect((await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM opportunities WHERE company_id = ? AND status = 'open'", [r.companyId]))!.n).toBe(1);
    expect((await ctx.db.get<{ status: string }>('SELECT status FROM inbox_messages WHERE id = ?', [m.id]))!.status).toBe('traite');
    // Confirmation préparée, jamais envoyée sans clic.
    expect((await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM outreach_drafts WHERE candidate_id = ? AND step = 20 AND status = 'brouillon'", [ids.Toitures]))!.n).toBe(1);
    // Second RDV rattaché à l'opportunité existante.
    const r2 = await createRdvFromThread(ctx, { candidateId: ids.Toitures, at: '2027-01-07T15:00', durationMin: 30, mode: 'physique', location: 'Dijon', opportunity: r.opportunityId! });
    expect(r2.opportunityId).toBe(r.opportunityId);
    await expect(createRdvFromThread(ctx, { candidateId: ids.Toitures, at: '2027-01-07', durationMin: 30, mode: 'visio', opportunity: 'aucune' })).rejects.toThrow(/date/);
    // Agenda du jour.
    vi.setSystemTime(new Date('2026-12-31T08:00:00'));
    expect((await todayAgenda(ctx.db, new Date('2026-12-31T08:00:00')))[0]).toMatchObject({ time: '11:00', mode: 'Visio', durationMin: 45 });
  });
});

describe('opposition (AC-MSG-08)', () => {
  it('arrête toutes les relances programmées de l’entreprise et l’inscrit au registre', async () => {
    const { ctx, ids } = await setup();
    const company = (await ctx.db.get<{ company_id: number }>('SELECT company_id FROM prospect_candidates WHERE id = ?', [ids.Garage]))!.company_id;
    await planFollowUp(ctx.db, { companyId: company, at: '2027-01-05' });
    const pending = async () => (await ctx.db.get<{ n: number }>("SELECT (SELECT COUNT(*) FROM outreach_drafts WHERE company_id = ? AND status IN ('planifie','brouillon','approuve')) + (SELECT COUNT(*) FROM activities WHERE company_id = ? AND type IN ('relance','appel') AND status = 'a_faire') AS n", [company, company]))!.n;
    expect(await pending()).toBeGreaterThan(0);
    await markOpposition(ctx, `p${ids.Garage}`);
    expect(await pending()).toBe(0);
    expect(await findOptout(ctx.db, { email: 'garage@garage.invalid' })).toBeTruthy();
    expect((await ctx.db.get<{ do_not_contact: number }>('SELECT do_not_contact FROM companies WHERE id = ?', [company]))!.do_not_contact).toBe(1);
    await expect(planFollowUp(ctx.db, { companyId: company, at: '2027-01-05' })).rejects.toThrow(/Opposition/);
  });
});

describe('Accueil (AC-ACC-01, AC-ACC-02, AC-ACC-06)', () => {
  it('état de l’agent cohérent avec les réglages et la dernière exécution', async () => {
    const ctx = await newCtx();
    await patchSetting(ctx.db, 'prospecting', { enabled: false });
    expect((await agentState(ctx.db)).state).toBe('desactive');
    await patchSetting(ctx.db, 'prospecting', { enabled: true, sending_paused: true });
    expect((await agentState(ctx.db)).state).toBe('suspendu');
    await patchSetting(ctx.db, 'prospecting', { sending_paused: false });
    expect((await agentState(ctx.db)).state).toBe('actif');
    await ctx.db.run("INSERT INTO agent_runs (kind, status, error) VALUES ('tournee', 'erreur', 'Délai dépassé')");
    const s = await agentState(ctx.db);
    expect(s.state).toBe('erreur');
    expect(s.lastRun?.status).toBe('erreur');
  });

  it('indicateurs égaux aux modules sources ; réponses positives inconnues sans lecture des réponses', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const k0 = await homeKpis(ctx.db, NOW);
    expect(k0.positive.value).toBeNull();
    expect(k0.signed.value).toBe(0);
    const co = await createCompany(ctx.db, { name: 'Client Exemple', kind: 'client', address_line1: '1 rue', postal_code: '21000', city: 'Dijon' });
    const q = await createQuote(ctx.db, { company_id: co, title: 'Site', lines: [{ kind: 'item', designation: 'Site', quantity_milli: 1000, unit_price_cents: 150_000, discount_type: 'none', discount_value: 0, vat_rate_bp: 2000, unit: 'forfait' }] });
    await finalizeQuote(ctx.db, q);
    await acceptQuote(ctx.db, q, { via: 'manuel' });
    await ctx.db.run("UPDATE quotes SET accepted_at = '2026-12-20T10:00:00.000Z' WHERE id = ?", [q]);
    const inv = await createInvoiceFromQuote(ctx.db, q, 'totale');
    await issueInvoice(ctx.db, inv, { issueDate: '2026-12-23', dueDate: '2027-01-22' });
    await addPayment(ctx.db, inv, { amount_cents: 50_000, paid_at: '2026-12-23', method: 'virement' });
    const cand = (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status) VALUES ('Piste Exemple', 'test', 'analyse')")).lastInsertId;
    await ctx.db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, received_at, kind, category) VALUES ('a', ?, 'a@b.invalid', '2026-12-20T09:00:00.000Z', 'reponse', 'interet')", [cand]);
    await ctx.db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, received_at, kind, category) VALUES ('b', ?, 'a@b.invalid', '2026-12-21T09:00:00.000Z', 'reponse', 'tarif')", [cand]);
    await saveQualification(ctx.db, cand, { need: 'Site', service_type: 'Vitrine', deadline: 'Mars', decision_maker: 'oui', meeting_at: '2026-12-15T10:00' });
    const k = await homeKpis(ctx.db, NOW);
    expect(k.signed.value).toBe((await signedTotal(ctx.db, '2026-12-01', '2026-12-23')).cents);
    expect(k.signed.value).toBe(150_000);
    expect(k.cashed.value).toBe(50_000);
    expect(k.qualified.value).toBe(1);
    expect(k.positive.value).toBe(1); // une par piste
    expect(k.signed.series).toHaveLength(6);
  });
});
