import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup } from './helpers';
import { generateDrafts, listDrafts, markDraftSent, promoteCandidate, releaseDueFollowUps } from '@/domain/prospecting/candidates';
import { callQueue, logCall } from '@/domain/prospecting/calls';
import { buildRdvReminder, rdvLabel, workday } from '@/domain/prospecting/messages';
import { dueFollowUps } from '@/domain/prospecting/smtp';
import { getCompany } from '@/domain/companies';
import { addDays, today } from '@/lib/format';
import { patchSetting } from '@/domain/settings';

async function setup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  // Campagne active (les relances, y compris téléphoniques, sont suspendues par défaut).
  await patchSetting(ctx.db, 'prospecting', { sending_paused: false });
  const add = async (siren: string, name: string) => (await ctx.db.run(
    `INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, phone, website_status, executives)
     VALUES (?, ?, 'Lyon', 'sirene', 'qualifie', 70, ?, '04 72 00 00 0${siren.slice(-1)}', 'absent', ?)`,
    [name, siren, `contact@${siren}.fr`, JSON.stringify([{ first_name: 'Anne', last_name: 'Durand', role: 'Gérante' }])],
  )).lastInsertId;
  return { ctx, add };
}

async function sendFirstEmail(ctx: Awaited<ReturnType<typeof newCtx>>, id: number) {
  await generateDrafts(ctx.db, id);
  await promoteCandidate(ctx, id, { force: true });
  const email = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
  await markDraftSent(ctx, email.id);
}

describe("séquence mixte, session d'appels et rappels de rendez-vous", () => {
  it('relance téléphonique le jour prévu, essais sans réponse puis retrait', async () => {
    const { ctx, add } = await setup();
    const id = await add('811111111', 'Fleuriste Anne');
    await sendFirstEmail(ctx, id);
    // Pas d'appel le jour de l'email : il est planifié.
    expect((await callQueue(ctx.db)).filter((x) => x.candidateId === id)).toHaveLength(0);
    const day = workday(addDays(today(), 2));
    const q = await callQueue(ctx.db, day);
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ kind: 'relance', name: 'Fleuriste Anne', contact: 'Anne Durand', inCrm: true, attempts: 0 });
    expect(q[0].draft.body).toContain('Email envoyé le');

    for (let i = 1; i <= 3; i++) {
      const item = (await callQueue(ctx.db, addDays(day, 10 * i)))[0];
      const r = await logCall(ctx, item.draft.id, 'injoignable', { todayIso: day });
      expect(r.message).toMatch(i < 3 ? /nouvel essai/ : /retiré/);
    }
    const companyId = (await ctx.db.get<{ company_id: number }>('SELECT company_id FROM prospect_candidates WHERE id = ?', [id]))!.company_id;
    expect((await ctx.db.all<any>("SELECT title FROM activities WHERE company_id = ? AND type = 'appel'", [companyId])).map((a) => a.title)).toEqual(['Appel sans réponse (1/3)', 'Appel sans réponse (2/3)', 'Appel sans réponse (3/3)']);
    // Les emails de relance prévus continuent.
    expect((await listDrafts(ctx.db, { candidateId: id })).filter((d) => d.channel === 'email' && ['planifie', 'brouillon'].includes(d.status))).toHaveLength(2);
  });

  it('« À rappeler » replanifie, « RDV pris » prépare confirmation et rappel de la veille', async () => {
    const { ctx, add } = await setup();
    const id = await add('822222222', 'Garage Durand');
    await sendFirstEmail(ctx, id);
    const day = workday(addDays(today(), 2));
    let item = (await callQueue(ctx.db, day))[0];
    const later = workday(addDays(day, 3));
    await logCall(ctx, item.draft.id, 'rappeler', { at: later, note: 'Rappeler après 17 h', todayIso: day });
    expect((await callQueue(ctx.db, day)).filter((x) => x.candidateId === id && x.draft.body.startsWith('RAPPEL CONVENU'))).toHaveLength(0);
    item = (await callQueue(ctx.db, later)).find((x) => x.draft.body.startsWith('RAPPEL CONVENU'))!;
    expect(item.draft.body).toContain('Rappeler après 17 h');

    const rdvDay = workday(addDays(today(), 10));
    const rdvAt = `${rdvDay}T14:30:00`;
    const r = await logCall(ctx, item.draft.id, 'rdv', { at: rdvAt, todayIso: later });
    expect(r.message).toMatch(/rendez-vous/);
    const cand = (await ctx.db.get<any>('SELECT outcome, company_id FROM prospect_candidates WHERE id = ?', [id]))!;
    expect(cand.outcome).toBe('rdv');
    expect((await getCompany(ctx.db, cand.company_id))!.commercial_status).toBe('rdv');
    const drafts = await listDrafts(ctx.db, { candidateId: id });
    const confirm = drafts.find((d) => d.step === 20)!;
    const reminder = drafts.find((d) => d.step === 21)!;
    expect(confirm).toMatchObject({ status: 'brouillon', recipient: 'contact@822222222.fr' });
    expect(confirm.body).toContain(rdvLabel(rdvAt));
    expect(confirm.body).toContain('Bonjour Anne Durand');
    expect(reminder).toMatchObject({ status: 'planifie', scheduled_for: workday(addDays(rdvDay, -1), -1) });
    // Les relances de prospection sont annulées, les appels aussi.
    expect(drafts.filter((d) => d.step > 0 && d.step < 20).every((d) => ['annule', 'envoye'].includes(d.status))).toBe(true);
    // La veille : le rappel arrive dans les « relances du jour » (envoi groupé), malgré le RDV.
    expect(await releaseDueFollowUps(ctx.db, reminder.scheduled_for!)).toBe(1);
    expect((await dueFollowUps(ctx)).map((d) => d.step).sort()).toEqual([20, 21]);
    expect(await callQueue(ctx.db, addDays(today(), 30))).toHaveLength(0);
  });

  it('premier appel sans email : « Pas intéressé » sans ajouter au CRM', async () => {
    const { ctx, add } = await setup();
    const id = await add('833333333', 'Salon Coiffure');
    await generateDrafts(ctx.db, id);
    const item = (await callQueue(ctx.db)).find((x) => x.candidateId === id)!;
    expect(item).toMatchObject({ kind: 'premier', inCrm: false });
    await logCall(ctx, item.draft.id, 'pas_interesse');
    const c = (await ctx.db.get<any>('SELECT outcome, company_id FROM prospect_candidates WHERE id = ?', [id]))!;
    expect(c).toMatchObject({ outcome: 'pas_interesse', company_id: null });
    expect(await callQueue(ctx.db)).toHaveLength(0);
  });

  it('rappel : « demain » seulement la veille', () => {
    const m: any = { candidate: { executives: [], name: 'X', enseigne: null, website: null, website_status: 'absent' }, prospecting: { booking_url: '' }, signature: 'G' };
    expect(buildRdvReminder(m, '2026-12-10T14:30:00').subject).toBe('Rappel : notre rendez-vous demain à 14 h 30');
    expect(rdvLabel('2026-12-10T09:00:00')).toBe('jeudi 10 décembre à 9 h');
    expect(workday('2026-12-12')).toBe('2026-12-14');
    expect(workday('2026-12-13', -1)).toBe('2026-12-11');
  });
});
