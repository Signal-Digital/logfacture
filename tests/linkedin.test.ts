/** Suivi manuel de la prospection LinkedIn (données fictives). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx } from './helpers';
import {
  addLinkedInProspect, closeFollowUp, linkedInBoard, removeFromLinkedIn, linkedInEvents, linkedInStats, normalizeLinkedInUrl, recordLinkedIn, setLinkedInUrl, undoLinkedIn,
} from '@/domain/prospecting/linkedin';
import { linkedInDailyTarget, saveLinkedInDailyTarget } from '@/domain/v2/objectives';
import { getSetting } from '@/domain/settings';
import { createCompany } from '@/domain/companies';

afterEach(() => { vi.useRealTimers(); });

async function setup() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T10:00:00'));
  return newCtx();
}

describe('LinkedIn : profils et doublons', () => {
  it('URL normalisée ; profil déjà suivi ou même nom et ville refusés', async () => {
    const ctx = await setup();
    expect(normalizeLinkedInUrl('linkedin.com/in/Jean-Exemple/?trk=x')).toBe('https://www.linkedin.com/in/jean-exemple');
    expect(normalizeLinkedInUrl('https://fr.linkedin.com/company/exemple-sarl/about/')).toBe('https://www.linkedin.com/company/exemple-sarl');
    expect(() => normalizeLinkedInUrl('https://exemple.invalid/in/x')).toThrow(/linkedin\.com/);
    expect(() => normalizeLinkedInUrl('https://www.linkedin.com/feed/')).toThrow(/profil/);
    const a = await addLinkedInProspect(ctx.db, { name: 'Menuiserie Exemple', url: 'https://www.linkedin.com/in/jean-exemple', city: 'Dijon', sector: 'Menuiserie' });
    await expect(addLinkedInProspect(ctx.db, { name: 'Autre', url: 'linkedin.com/in/JEAN-exemple/' })).rejects.toThrow(/déjà rattaché à la piste « Menuiserie Exemple »/);
    await expect(addLinkedInProspect(ctx.db, { name: 'menuiserie exemple', url: 'https://www.linkedin.com/in/autre', city: 'dijon' })).rejects.toThrow(/porte déjà ce nom/);
    const b = (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status) VALUES ('Piste Existante', 'sirene', 'qualifie')")).lastInsertId as number;
    await expect(setLinkedInUrl(ctx.db, b, 'https://www.linkedin.com/in/jean-exemple')).rejects.toThrow(/déjà rattaché/);
    expect(await setLinkedInUrl(ctx.db, b, 'https://www.linkedin.com/in/piste-existante/')).toBe('https://www.linkedin.com/in/piste-existante');
    expect((await linkedInBoard(ctx.db)).map((r) => r.id).sort()).toEqual([a, b].sort());
  });
});

describe('LinkedIn : actions datées', () => {
  it('invitation → acceptation → messages → relance → RDV → client ; historique, pipeline, doublons d’actions', async () => {
    const ctx = await setup();
    const co = await createCompany(ctx.db, { name: 'Plomberie Exemple', kind: 'prospect' });
    const id = (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status, company_id, linkedin_url) VALUES ('Plomberie Exemple', 'sirene', 'ajoute_crm', ?, 'https://www.linkedin.com/in/plombier-exemple')", [co])).lastInsertId as number;
    await expect(recordLinkedIn(ctx.db, id, { kind: 'acceptation' })).rejects.toThrow(/d’abord l’invitation/);
    await recordLinkedIn(ctx.db, id, { kind: 'invitation', at: '2026-12-28' });
    await expect(recordLinkedIn(ctx.db, id, { kind: 'invitation' })).rejects.toThrow(/Déjà enregistré/);
    expect((await ctx.db.get<{ commercial_status: string }>('SELECT commercial_status FROM companies WHERE id = ?', [co]))!.commercial_status).toBe('contacte');
    await recordLinkedIn(ctx.db, id, { kind: 'acceptation', at: '2026-12-29' });
    await recordLinkedIn(ctx.db, id, { kind: 'message_envoye', at: '2026-12-29' });
    await expect(recordLinkedIn(ctx.db, id, { kind: 'message_recu' })).rejects.toThrow(/Qualifiez/);
    await recordLinkedIn(ctx.db, id, { kind: 'message_recu', sentiment: 'positive', note: 'Intéressé, rappeler en janvier' });
    await expect(recordLinkedIn(ctx.db, id, { kind: 'relance' })).rejects.toThrow(/date de la relance/);
    await expect(recordLinkedIn(ctx.db, id, { kind: 'message_envoye', at: '2027-01-15' })).rejects.toThrow(/futur/);
    const fu = await recordLinkedIn(ctx.db, id, { kind: 'relance', due_at: '2027-01-05' });
    expect((await linkedInBoard(ctx.db))[0].nextFollowUp).toEqual({ id: fu, due: '2027-01-05' });
    await recordLinkedIn(ctx.db, id, { kind: 'rdv' }); // clôt la relance en attente
    expect((await linkedInBoard(ctx.db))[0]).toMatchObject({ stage: 'rdv', nextFollowUp: null, lastSentiment: 'positive' });
    expect((await ctx.db.get<{ commercial_status: string }>('SELECT commercial_status FROM companies WHERE id = ?', [co]))!.commercial_status).toBe('rdv');
    await recordLinkedIn(ctx.db, id, { kind: 'client', amount_cents: 180000 });
    expect((await ctx.db.get<{ commercial_status: string }>('SELECT commercial_status FROM companies WHERE id = ?', [co]))!.commercial_status).toBe('client');
    const ev = await linkedInEvents(ctx.db, id);
    expect(ev.map((e) => e.kind)).toEqual(['client', 'rdv', 'relance', 'message_recu', 'message_envoye', 'acceptation', 'invitation']);
    expect(ev.every((e) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(e.at))).toBe(true);
    // Historique de la piste.
    const hist = await ctx.db.all<{ summary: string }>("SELECT summary FROM audit_log WHERE entity_type = 'prospection' AND entity_id = ? AND action LIKE 'linkedin%' ORDER BY id", [id]);
    expect(hist.map((h) => h.summary)).toContain('LinkedIn : message reçu (réponse positive) — Intéressé, rappeler en janvier');
    expect(hist.at(-1)!.summary).toMatch(/client signé \(1\s800 € HT\)/);
    // Annulation d'une saisie : retirée, tracée.
    await undoLinkedIn(ctx.db, ev[0].id);
    expect((await linkedInEvents(ctx.db, id)).some((e) => e.kind === 'client')).toBe(false);
    expect((await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'linkedin_annulation'"))!.n).toBe(1);
    await closeFollowUp(ctx.db, fu); // déjà close : sans effet
  });

  it('prospect opposé : ni invitation ni message ; profil exigé pour inviter', async () => {
    const ctx = await setup();
    const id = (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status) VALUES ('Sans Profil', 'sirene', 'qualifie')")).lastInsertId as number;
    await expect(recordLinkedIn(ctx.db, id, { kind: 'invitation' })).rejects.toThrow(/profil LinkedIn/);
    await ctx.db.run("UPDATE prospect_candidates SET status = 'oppose', linkedin_url = 'https://www.linkedin.com/in/oppose' WHERE id = ?", [id]);
    await expect(recordLinkedIn(ctx.db, id, { kind: 'invitation' })).rejects.toThrow(/ne plus être contacté/);
  });
});

describe('LinkedIn : statistiques', () => {
  it('jour, semaine, mois ; cohorte d’acceptation ; premiers messages ; CA ; filtre par secteur', async () => {
    const ctx = await setup();
    const mk = async (name: string, sector: string) => addLinkedInProspect(ctx.db, { name, url: `https://www.linkedin.com/in/${name.toLowerCase().replace(/\s/g, '-')}`, sector });
    const a = await mk('Alpha Exemple', 'Plomberie');
    const b = await mk('Beta Exemple', 'Plomberie');
    const c = await mk('Gamma Exemple', 'Coiffure');
    await recordLinkedIn(ctx.db, a, { kind: 'invitation', at: '2026-12-02' }); // mois, hors semaine
    await recordLinkedIn(ctx.db, b, { kind: 'invitation', at: '2026-12-29' }); // semaine
    await recordLinkedIn(ctx.db, c, { kind: 'invitation' }); // aujourd'hui
    await recordLinkedIn(ctx.db, a, { kind: 'acceptation', at: '2026-12-29' });
    await recordLinkedIn(ctx.db, c, { kind: 'acceptation' });
    await recordLinkedIn(ctx.db, a, { kind: 'message_envoye', at: '2026-12-29' });
    await recordLinkedIn(ctx.db, a, { kind: 'message_envoye' }); // second message : pas un premier message
    await recordLinkedIn(ctx.db, a, { kind: 'message_recu', sentiment: 'positive' });
    await recordLinkedIn(ctx.db, c, { kind: 'message_recu', sentiment: 'negative' });
    await recordLinkedIn(ctx.db, a, { kind: 'rdv' });
    await recordLinkedIn(ctx.db, a, { kind: 'client', amount_cents: 150000 });
    const day = await linkedInStats(ctx.db, 'jour');
    expect(day).toMatchObject({ invitations: 1, accepted: 1, cohort: { invited: 1, accepted: 1, rate: 100 }, firstMessages: 0, positive: 1, negative: 1, rdv: 1, clients: 1, revenueCents: 150000 });
    const week = await linkedInStats(ctx.db, 'semaine');
    expect(week).toMatchObject({ invitations: 2, accepted: 2, cohort: { invited: 2, accepted: 1, rate: 50 }, firstMessages: 1 });
    const month = await linkedInStats(ctx.db, 'mois');
    expect(month).toMatchObject({ invitations: 3, cohort: { invited: 3, accepted: 2, rate: 66.7 } });
    expect(month.sectors).toEqual(['Coiffure', 'Plomberie']);
    const plumbing = await linkedInStats(ctx.db, 'mois', { sector: 'Plomberie' });
    expect(plumbing).toMatchObject({ invitations: 2, negative: 0, positive: 1, revenueCents: 150000 });
    expect((await linkedInBoard(ctx.db, { sector: 'Coiffure' })).map((r) => r.id)).toEqual([c]);
  });
});

describe('LinkedIn : objectifs et agent email', () => {
  it('20 invitations par jour par défaut, réglable ; paramètres de l’agent email inchangés', async () => {
    const ctx = await setup();
    const before = await getSetting(ctx.db, 'prospecting');
    expect(await linkedInDailyTarget(ctx.db)).toBe(20);
    await expect(saveLinkedInDailyTarget(ctx.db, 0)).rejects.toThrow(/entre 1 et 100/);
    await saveLinkedInDailyTarget(ctx.db, 15);
    expect(await linkedInDailyTarget(ctx.db)).toBe(15);
    const id = await addLinkedInProspect(ctx.db, { name: 'Delta Exemple', url: 'https://www.linkedin.com/in/delta' });
    await recordLinkedIn(ctx.db, id, { kind: 'invitation' });
    await recordLinkedIn(ctx.db, id, { kind: 'message_envoye' });
    expect(await getSetting(ctx.db, 'prospecting')).toEqual(before);
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outreach_drafts'))!.n).toBe(0);
  });
});

describe('LinkedIn : suppression depuis la liste', () => {
  it('prospect ajouté depuis LinkedIn supprimé ; piste de campagne conservée, suivi retiré ; statistiques recalculées', async () => {
    const ctx = await setup();
    const li = await addLinkedInProspect(ctx.db, { name: 'Epsilon Exemple', url: 'https://www.linkedin.com/in/epsilon' });
    const camp = (await ctx.db.run("INSERT INTO prospect_candidates (name, source, status, linkedin_url) VALUES ('Zeta Exemple', 'sirene', 'qualifie', 'https://www.linkedin.com/in/zeta')")).lastInsertId as number;
    await recordLinkedIn(ctx.db, li, { kind: 'invitation' });
    await recordLinkedIn(ctx.db, camp, { kind: 'invitation' });
    expect((await linkedInStats(ctx.db, 'jour')).invitations).toBe(2);
    expect(await removeFromLinkedIn(ctx.db, li)).toBe('supprime');
    expect(await ctx.db.get('SELECT id FROM prospect_candidates WHERE id = ?', [li])).toBeUndefined();
    expect(await removeFromLinkedIn(ctx.db, camp)).toBe('retire');
    expect((await ctx.db.get<{ linkedin_url: string | null }>('SELECT linkedin_url FROM prospect_candidates WHERE id = ?', [camp]))!.linkedin_url).toBeNull();
    expect(await linkedInBoard(ctx.db)).toEqual([]);
    expect((await linkedInStats(ctx.db, 'jour')).invitations).toBe(0);
    // Un prospect opposé n'est jamais supprimé (registre d'opposition conservé).
    const opp = await addLinkedInProspect(ctx.db, { name: 'Eta Exemple', url: 'https://www.linkedin.com/in/eta' });
    await ctx.db.run("UPDATE prospect_candidates SET status = 'oppose' WHERE id = ?", [opp]);
    expect(await removeFromLinkedIn(ctx.db, opp)).toBe('retire');
    expect((await ctx.db.get<{ status: string }>('SELECT status FROM prospect_candidates WHERE id = ?', [opp]))!.status).toBe('oppose');
  });
});
