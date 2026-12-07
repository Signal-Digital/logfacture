import { describe, expect, it } from 'vitest';
import { newCtx, completeSetup } from './helpers';
import { applyContactRequirement, generateDrafts, hasRequiredContacts, listDrafts, missingContacts, updateCandidateContact } from '@/domain/prospecting/candidates';
import { getSetting, setSetting } from '@/domain/settings';

describe('agent : fiches complètes uniquement', () => {
  it('règle les coordonnées exigées', () => {
    const both = { required_contacts: 'email_et_telephone' as const };
    expect(hasRequiredContacts(both, { email: 'a@b.fr', phone: '01 02 03 04 05' })).toBe(true);
    expect(hasRequiredContacts(both, { email: 'a@b.fr', phone: null })).toBe(false);
    expect(hasRequiredContacts(both, { email: ' ', phone: '01' })).toBe(false);
    expect(hasRequiredContacts({ required_contacts: 'email' }, { email: 'a@b.fr', phone: null })).toBe(true);
    expect(hasRequiredContacts({ required_contacts: 'telephone' }, { email: 'a@b.fr', phone: null })).toBe(false);
    expect(hasRequiredContacts({ required_contacts: 'aucune' }, { email: null, phone: null })).toBe(true);
    expect(missingContacts(both, { email: null, phone: null })).toEqual(['email', 'téléphone']);
  });

  it('retire les fiches incomplètes de « À valider », sans rien supprimer, et les y remet une fois complétées', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    expect((await getSetting(ctx.db, 'prospecting')).required_contacts).toBe('email_et_telephone');
    const add = async (siren: string, email: string | null, phone: string | null, score = 70) => (await ctx.db.run(
      "INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, phone, website_status) VALUES (?, ?, 'Lyon', 'sirene', 'qualifie', ?, ?, ?, 'absent')",
      [`Entreprise ${siren}`, siren, score, email, phone],
    )).lastInsertId;
    const complete = await add('811111111', 'a@a.fr', '04 72 00 00 00');
    const noPhone = await add('822222222', 'b@b.fr', null);
    const contacted = await add('833333333', 'c@c.fr', null);
    await generateDrafts(ctx.db, noPhone);
    await generateDrafts(ctx.db, contacted);
    await ctx.db.run("UPDATE outreach_drafts SET status = 'envoye' WHERE candidate_id = ? AND step = 0", [contacted]);

    expect(await applyContactRequirement(ctx.db)).toEqual({ demoted: 1, promoted: 0 });
    const st = async (id: number) => (await ctx.db.get<{ status: string }>('SELECT status FROM prospect_candidates WHERE id = ?', [id]))!.status;
    expect(await st(complete)).toBe('qualifie');
    expect(await st(noPhone)).toBe('analyse');
    expect(await st(contacted)).toBe('qualifie');
    expect((await listDrafts(ctx.db, { candidateId: noPhone })).every((d) => d.status === 'annule')).toBe(true);

    await updateCandidateContact(ctx.db, noPhone, { phone: '04 72 11 11 11' });
    expect(await st(noPhone)).toBe('qualifie');

    // Réglage assoupli : les fiches au-dessus du seuil reviennent.
    const low = await add('844444444', null, null, 80);
    await ctx.db.run("UPDATE prospect_candidates SET status = 'analyse' WHERE id = ?", [low]);
    await setSetting(ctx.db, 'prospecting', { ...(await getSetting(ctx.db, 'prospecting')), required_contacts: 'aucune' });
    expect((await applyContactRequirement(ctx.db)).promoted).toBe(1);
    expect(await st(low)).toBe('qualifie');
  });
});
