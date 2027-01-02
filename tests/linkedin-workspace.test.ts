/** Espace LinkedIn : étapes, file du jour, cohortes, relances, qualification, CRM, publications (données fictives). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx } from './helpers';
import {
  addLinkedInProspect, crmMatches, getQualification, linkToCompany, linkedInBoard, linkedInEvents, linkedInStats, nextStepOf, recordLinkedIn,
  resumeFollowUps, saveQualification, sectorSuggestions, setNeed, sortRows, stageOf, undoLinkedIn,
} from '@/domain/prospecting/linkedin';
import { addMetrics, addPost, deleteMetrics, deletePost, listPosts } from '@/domain/prospecting/linkedinPosts';
import { createCompany } from '@/domain/companies';

afterEach(() => { vi.useRealTimers(); });

async function setup() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T10:00:00'));
  return newCtx();
}
const url = (s: string) => `https://www.linkedin.com/in/${s}`;

describe('ajout d’un prospect avec étapes déjà réalisées', () => {
  it('étapes datées et relance programmées en une fois ; ordre des dates contrôlé sans création partielle', async () => {
    const { db } = await setup();
    const id = await addLinkedInProspect(db, {
      name: 'Alpha Exemple', url: url('alpha'), sector: 'Plomberie',
      steps: { invitation: '2026-12-20', acceptation: '2026-12-22', message: '2026-12-23' }, followUp: '2026-12-28',
    });
    const ev = await linkedInEvents(db, id);
    expect(ev.map((e) => [e.kind, e.at.slice(0, 10)])).toEqual([
      ['relance', '2026-12-30'], ['message_envoye', '2026-12-23'], ['acceptation', '2026-12-22'], ['invitation', '2026-12-20'],
    ]);
    expect(ev[0].due_at).toBe('2026-12-28');
    await expect(addLinkedInProspect(db, { name: 'Beta Exemple', url: url('beta'), steps: { acceptation: '2026-12-22' } })).rejects.toThrow(/invitation avant/);
    await expect(addLinkedInProspect(db, { name: 'Beta Exemple', url: url('beta'), steps: { invitation: '2026-12-22', acceptation: '2026-12-21' } })).rejects.toThrow(/précéder l’invitation/);
    await expect(addLinkedInProspect(db, { name: 'Beta Exemple', url: url('beta'), steps: { invitation: '2027-01-05' } })).rejects.toThrow(/futur/);
    expect(await db.get("SELECT id FROM prospect_candidates WHERE name = 'Beta Exemple'")).toBeUndefined();
    expect(await sectorSuggestions(db)).toContain('Plomberie');
  });
});

describe('étape, prochaine action, file « À traiter aujourd’hui »', () => {
  it('chaque prospect est classé dans la bonne file ; tri par priorité puis par relance', async () => {
    const { db } = await setup();
    const acc = await addLinkedInProspect(db, { name: 'Acceptee Exemple', url: url('acc'), steps: { invitation: '2026-12-26', acceptation: '2026-12-28' } });
    const rep = await addLinkedInProspect(db, { name: 'Reponse Exemple', url: url('rep'), steps: { invitation: '2026-12-20', message: '2026-12-21' } });
    await recordLinkedIn(db, rep, { kind: 'message_recu', sentiment: 'neutre', at: '2026-12-29' });
    const jour = await addLinkedInProspect(db, { name: 'Jour Exemple', url: url('jour'), steps: { invitation: '2026-12-20', message: '2026-12-21' }, followUp: '2026-12-30' });
    const retard = await addLinkedInProspect(db, { name: 'Retard Exemple', url: url('retard'), steps: { invitation: '2026-12-20', message: '2026-12-21' }, followUp: '2026-12-26' });
    const futur = await addLinkedInProspect(db, { name: 'Futur Exemple', url: url('futur'), steps: { invitation: '2026-12-20', message: '2026-12-21' }, followUp: '2027-01-04' });
    const neg = await addLinkedInProspect(db, { name: 'Negatif Exemple', url: url('neg'), steps: { invitation: '2026-12-20', message: '2026-12-21' } });
    await recordLinkedIn(db, neg, { kind: 'message_recu', sentiment: 'negative' });
    const board = await linkedInBoard(db);
    const by = Object.fromEntries(board.map((r) => [r.id, r]));
    expect(by[acc]).toMatchObject({ stage: 'acceptation', todo: 'acceptee' });
    expect(by[rep]).toMatchObject({ stage: 'reponse', todo: 'reponse', lastSentiment: 'neutre' });
    expect(by[jour]).toMatchObject({ stage: 'message_envoye', todo: 'relance_jour' });
    expect(by[retard]).toMatchObject({ todo: 'relance_retard' });
    expect(by[futur]).toMatchObject({ todo: null, nextFollowUp: { due: '2027-01-04' } });
    expect(by[neg]).toMatchObject({ stage: 'non_interesse', todo: null, stopped: true, lastSentiment: 'negative' });
    expect(board.map((r) => r.id)).toEqual([retard, rep, acc, jour, futur, neg]);
    expect(sortRows(board, 'relance').slice(0, 3).map((r) => r.id)).toEqual([retard, jour, futur]);
    // Prochaine action selon l'étape.
    expect(nextStepOf('acceptation', [])).toBe('message_envoye');
    expect(nextStepOf('message_envoye', [])).toBe('relance');
    const evRep = [...(await linkedInEvents(db, rep))].reverse();
    expect(nextStepOf(stageOf(evRep, null), evRep)).toBe('message_envoye'); // réponse neutre → relancer la conversation
    await recordLinkedIn(db, rep, { kind: 'message_recu', sentiment: 'positive' });
    const ev2 = [...(await linkedInEvents(db, rep))].reverse();
    expect(nextStepOf(stageOf(ev2, null), ev2)).toBe('besoin');
  });

  it('besoin identifié : étape « besoin » puis RDV ; qualification facultative conservée', async () => {
    const { db } = await setup();
    const id = await addLinkedInProspect(db, { name: 'Besoin Exemple', url: url('besoin'), steps: { invitation: '2026-12-20', message: '2026-12-21' } });
    await recordLinkedIn(db, id, { kind: 'message_recu', sentiment: 'positive' });
    await setNeed(db, id, '2026-12-30');
    await saveQualification(db, id, { problem: 'Peu de demandes en ligne', channel: 'Bouche-à-oreille', objection: 'Budget', next_action: 'Proposer un appel', notes: 'Fictif' });
    expect((await linkedInBoard(db))[0].stage).toBe('besoin');
    expect(await getQualification(db, id)).toMatchObject({ problem: 'Peu de demandes en ligne', channel: 'Bouche-à-oreille', need_at: '2026-12-30T12:00' });
    await recordLinkedIn(db, id, { kind: 'rdv' });
    expect((await linkedInBoard(db))[0].stage).toBe('rdv');
    await setNeed(db, id, null);
    expect((await getQualification(db, id)).need_at).toBeNull();
    expect((await getQualification(db, id)).problem).toBe('Peu de demandes en ligne');
  });
});

describe('réponse négative : relances interrompues jusqu’à décision manuelle', () => {
  it('relance refusée, reprise manuelle possible ; annulation de la réponse lève l’interruption ; refus de contact respecté', async () => {
    const { db } = await setup();
    const id = await addLinkedInProspect(db, { name: 'Stop Exemple', url: url('stop'), steps: { invitation: '2026-12-20', message: '2026-12-21' }, followUp: '2027-01-02' });
    const neg = await recordLinkedIn(db, id, { kind: 'message_recu', sentiment: 'negative' });
    expect((await linkedInEvents(db, id)).find((e) => e.kind === 'relance')!.done_at).not.toBeNull(); // relance en attente close
    await expect(recordLinkedIn(db, id, { kind: 'relance', due_at: '2027-01-06' })).rejects.toThrow(/interrompues/);
    await resumeFollowUps(db, id);
    await recordLinkedIn(db, id, { kind: 'relance', due_at: '2027-01-06' });
    // Nouvelle réponse négative puis annulation de cette saisie : l'interruption est levée.
    const neg2 = await recordLinkedIn(db, id, { kind: 'message_recu', sentiment: 'negative' });
    expect(neg2).not.toBe(neg);
    await undoLinkedIn(db, neg2);
    expect((await getQualification(db, id)).followups_stopped_at).toBeNull();
    // Refus de contact : reprise impossible.
    await recordLinkedIn(db, id, { kind: 'message_recu', sentiment: 'negative' });
    await db.run("UPDATE prospect_candidates SET status = 'oppose' WHERE id = ?", [id]);
    await expect(resumeFollowUps(db, id)).rejects.toThrow(/ne plus être contacté/);
  });
});

describe('statistiques : actions de la période et cohortes', () => {
  it('répondants distincts, besoins, taux de réponse et de transformation en RDV par cohorte de premiers messages', async () => {
    const { db } = await setup();
    // Premier message le mois dernier, réponse cette semaine : compte dans les actions de la semaine, pas dans sa cohorte.
    const old = await addLinkedInProspect(db, { name: 'Ancien Exemple', url: url('old'), sector: 'Coiffure', steps: { invitation: '2026-11-20', message: '2026-11-25' } });
    await recordLinkedIn(db, old, { kind: 'message_recu', sentiment: 'positive', at: '2026-12-29' });
    await recordLinkedIn(db, old, { kind: 'message_recu', sentiment: 'neutre', at: '2026-12-30' });
    const a = await addLinkedInProspect(db, { name: 'Cohorte A', url: url('ca'), sector: 'Plomberie', steps: { invitation: '2026-12-28', acceptation: '2026-12-29', message: '2026-12-29' } });
    await recordLinkedIn(db, a, { kind: 'message_recu', sentiment: 'positive' });
    await setNeed(db, a, '2026-12-30');
    await recordLinkedIn(db, a, { kind: 'rdv' });
    const b = await addLinkedInProspect(db, { name: 'Cohorte B', url: url('cb'), sector: 'Plomberie', steps: { invitation: '2026-12-28', message: '2026-12-30' } });
    void b;
    const w = await linkedInStats(db, 'semaine');
    expect(w).toMatchObject({
      invitations: 2, accepted: 1, firstMessages: 2, replies: 3, positive: 2, neutral: 1, negative: 0, responders: 2, respondersAllTime: 2, needs: 1, rdv: 1,
      cohort: { invited: 2, accepted: 1, rate: 50 },
      responseCohort: { sent: 2, replied: 1, rate: 50 },
      rdvCohort: { sent: 2, rdv: 1, rate: 50 },
    });
    const plumbing = await linkedInStats(db, 'semaine', { sector: 'Plomberie' });
    expect(plumbing).toMatchObject({ replies: 1, responders: 1, respondersAllTime: 1 });
    const day = await linkedInStats(db, 'jour');
    expect(day).toMatchObject({ firstMessages: 1, responseCohort: { sent: 1, replied: 0, rate: 0 }, needs: 1 });
    const month = await linkedInStats(db, 'mois');
    expect(month.responseCohort).toEqual({ sent: 2, replied: 1, rate: 50 }); // l'ancien premier message (novembre) n'entre pas dans la cohorte
  });
});

describe('fiche CRM associée sans doublon', () => {
  it('retrouve une fiche du même nom et l’associe ; aucune fiche créée', async () => {
    const { db } = await setup();
    const co = await createCompany(db, { name: 'Gamma Exemple', kind: 'prospect' });
    const id = await addLinkedInProspect(db, { name: 'gamma exemple', url: url('gamma') });
    const before = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM companies'))!.n;
    const m = await crmMatches(db, id);
    expect(m.linked).toBeNull();
    expect(m.matches.map((x) => x.id)).toEqual([co]);
    await linkToCompany(db, id, co);
    expect((await crmMatches(db, id)).linked).toEqual({ id: co, name: 'Gamma Exemple' });
    expect((await linkedInBoard(db))[0].companyId).toBe(co);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM companies'))!.n).toBe(before);
  });
});

describe('publications : relevés successifs sans écrasement', () => {
  it('J+1, J+3, J+7 ajoutés ; doublon refusé ; totaux sur le dernier relevé ; période ; suppression', async () => {
    const { db } = await setup();
    const p1 = await addPost(db, { published_on: '2026-12-22', subject: 'Étude de cas fictive', url: 'https://www.linkedin.com/posts/exemple-1?utm=x', format: 'carrousel' });
    const p2 = await addPost(db, { published_on: '2026-11-10', subject: 'Conseil fictif', format: 'texte' });
    await expect(addPost(db, { published_on: '2026-12-23', subject: 'Doublon', url: 'https://www.linkedin.com/posts/exemple-1' })).rejects.toThrow(/déjà enregistrée/);
    await expect(addPost(db, { published_on: '2027-01-05', subject: 'Futur' })).rejects.toThrow(/futur/);
    await expect(addPost(db, { published_on: '2026-12-22', subject: 'Ailleurs', url: 'https://exemple.invalid/p' })).rejects.toThrow(/linkedin\.com/);
    await addMetrics(db, p1, { checkpoint: 'J+1', measured_on: '2026-12-23', impressions: 300, reactions: 10, comments: 2, reposts: 0 });
    const j3 = await addMetrics(db, p1, { checkpoint: 'J+3', measured_on: '2026-12-25', impressions: 800, reactions: 25, comments: 5, reposts: 1, inbound_contacts: 1 });
    await expect(addMetrics(db, p1, { checkpoint: 'J+1', measured_on: '2026-12-24', impressions: 1 })).rejects.toThrow(/déjà enregistré/);
    await expect(addMetrics(db, p1, { checkpoint: 'J+7', measured_on: '2026-12-21', impressions: 1 })).rejects.toThrow(/précéder/);
    await expect(addMetrics(db, p1, { checkpoint: 'J+7', measured_on: '2026-12-29' })).rejects.toThrow(/au moins une valeur/);
    await addMetrics(db, p1, { checkpoint: 'J+7', measured_on: '2026-12-29', impressions: 1200, reactions: 40, comments: 9, reposts: 3, inbound_contacts: 2, rdv: 1 });
    await addMetrics(db, p2, { checkpoint: 'J+7', measured_on: '2026-11-17', impressions: 500, reactions: 12 });
    const month = await listPosts(db, 'mois');
    expect(month.posts.map((p) => p.id)).toEqual([p1]);
    expect(month.posts[0].metrics.map((m) => m.checkpoint)).toEqual(['J+1', 'J+3', 'J+7']);
    expect(month.posts[0].metrics[0].impressions).toBe(300); // J+1 conservé
    expect(month.totals).toMatchObject({ count: 1, measured: 1, impressions: 1200, reactions: 40, comments: 9, reposts: 3, inbound_contacts: 2, rdv: 1 });
    const all = await listPosts(db, 'tout');
    expect(all.totals).toMatchObject({ count: 2, impressions: 1700, reactions: 52, inbound_contacts: 2 });
    await deleteMetrics(db, j3);
    expect((await listPosts(db, 'mois')).posts[0].metrics.map((m) => m.checkpoint)).toEqual(['J+1', 'J+7']);
    await deletePost(db, p2);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM linkedin_post_metrics WHERE post_id = ?', [p2]))!.n).toBe(0);
    // Les publications n'entrent pas dans l'historique d'une piste.
    expect((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'linkedin_publication%' AND entity_id IS NOT NULL"))!.n).toBe(0);
  });
});
