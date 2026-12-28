/**
 * Lot 0 (AC-NR-08) — plafonds PAR DÉFAUT : le 21e premier contact et le
 * 41e envoi du jour sont refusés. Les tests existants vérifient le mécanisme
 * avec des plafonds abaissés (2 / 3) ; celui-ci fixe les valeurs livrées.
 * Services simulés uniquement (aucun email réel), données fictives.
 * Aucune modification du moteur de l'agent : seules ses fonctions publiques sont appelées.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowTestSending, completeSetup, newCtx } from './helpers';
import { fakeServices } from './fakeServices';
import { patchSetting, getSetting } from '@/domain/settings';
import { generateDrafts, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp } from '@/domain/prospecting/smtp';
import { sendingBudget } from '@/domain/prospecting/sendGuard';

afterEach(() => vi.useRealTimers());

async function setup() {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const svc = fakeServices();
  ctx.services = svc;
  await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.exemple.invalid', smtp_user: 'contact@signal-digital.exemple', smtp_from: 'contact@signal-digital.exemple' });
  svc.secrets.set('smtp_password', 'fictif');
  await allowTestSending(ctx.db);
  let n = 0;
  const add = async () => {
    n += 1;
    const email = `contact@prospect${n}-exemple.fr`;
    svc.dns.set(`MX prospect${n}-exemple.fr`, { records: ['10 mx.'], status: 'ok' });
    const base: Record<string, unknown> = {
      name: `Exemple Entreprise ${n}`, siren: `90000${String(n).padStart(4, '0')}`, city: 'Dijon', source: 'sirene', status: 'qualifie', score: 70, email, naf_code: '43.22A',
      website_status: 'absent', site_state: 'non_trouve', no_site_confirmed_at: '2026-12-01T10:00:00Z', email_status: 'manuelle',
      executives: JSON.stringify([{ first_name: 'Camille', last_name: 'Exemple', role: 'Gérante' }]),
    };
    const keys = Object.keys(base);
    const id = (await ctx.db.run(`INSERT INTO prospect_candidates (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => base[k] as any))).lastInsertId as number;
    await generateDrafts(ctx.db, id);
    await promoteCandidate(ctx, id, { force: true });
    const drafts = await listDrafts(ctx.db, { candidateId: id });
    return { id, first: drafts.find((d) => d.channel === 'email' && d.step === 0)! };
  };
  return { ctx, svc, add };
}

describe('lot 0 — plafonds livrés (20 premiers contacts, 40 envois par jour)', () => {
  it('21e premier contact refusé, puis 41e envoi du jour refusé (relances comprises)', async () => {
    const { ctx, svc, add } = await setup();
    const p = await getSetting(ctx.db, 'prospecting');
    expect([p.daily_new_contacts_cap, p.daily_send_cap]).toEqual([20, 40]);
    const sent: number[] = [];
    for (let i = 0; i < 20; i++) {
      const c = await add();
      await sendDraftBySmtp(ctx, c.first.id, { skipSpacing: true });
      sent.push(c.id);
    }
    const extra = await add();
    await expect(sendDraftBySmtp(ctx, extra.first.id, { skipSpacing: true })).rejects.toThrow(/Plafond de nouveaux contacts atteint : 20/);
    expect(svc.mails).toHaveLength(20);
    // Relances avancées à aujourd'hui : 20 de plus atteignent le total de 40.
    const followUps: number[] = [];
    for (const id of sent) {
      const f = (await listDrafts(ctx.db, { candidateId: id })).filter((d) => d.channel === 'email' && d.step > 0).sort((a, b) => a.step - b.step);
      for (const d of f) followUps.push(d.id);
    }
    expect(followUps.length).toBeGreaterThanOrEqual(21);
    await ctx.db.run(`UPDATE outreach_drafts SET status = 'brouillon' WHERE id IN (${followUps.map(() => '?').join(',')})`, followUps);
    for (const id of followUps.slice(0, 20)) await sendDraftBySmtp(ctx, id, { skipSpacing: true });
    expect(await sendingBudget(ctx)).toMatchObject({ newToday: 20, totalToday: 40 });
    await expect(sendDraftBySmtp(ctx, followUps[20], { skipSpacing: true })).rejects.toThrow(/Plafond quotidien atteint/);
    expect(svc.mails).toHaveLength(40);
  });
});
