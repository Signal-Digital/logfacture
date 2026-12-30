/**
 * Lot 0 — parcours de non-régression sur l'interface 0.13 (mode démonstration,
 * données fictives, services simulés). Chaque parcours est cité par son nom
 * dans docs/v2/LOT0_VALIDATION.md.
 */
import { expect, test } from '@playwright/test';
import { closeCelebration, inPage, openWithReferenceData } from './helpers';

/** Prépare l'envoi simulé : SMTP configuré (services SIMULÉS), MX fictif, campagne pilote active, brouillons générés. */
async function preparePilotSending(page: import('@playwright/test').Page, opts: { lift: boolean }) {
  return inPage<{ candidateId: number; draftId: number }>(page, `
    const ref = window.__signalDeskDemoData;
    const svc = window.__signalDeskFakeServices;
    const { patchSetting } = await import('/src/domain/settings.ts');
    const { setCampaignStatus } = await import('/src/domain/prospecting/campaigns.ts');
    const { generateDrafts, getCandidate, listDrafts } = await import('/src/domain/prospecting/candidates.ts');
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.exemple.invalid', smtp_user: 'contact@signal-digital.exemple', smtp_from: 'contact@signal-digital.exemple', imap_enabled: true, imap_host: 'imap.exemple.invalid' });
    svc.secrets.set('smtp_password', 'fictif');
    if (arg.lift) await patchSetting(ctx.db, 'prospecting', { sending_paused: false, send_spacing_seconds: 0 });
    await setCampaignStatus(ctx.db, ref.pilot.direct, 'active');
    const c = await getCandidate(ctx.db, ref.pilot.ids.D1);
    svc.dns.set('MX ' + c.email.split('@')[1], { records: ['10 mx.'], status: 'ok' });
    await generateDrafts(ctx.db, c.id);
    const d = (await listDrafts(ctx.db, { candidateId: c.id })).find((x) => x.channel === 'email' && x.step === 0);
    return { candidateId: c.id, draftId: d.id };
  `, opts);
}

test.describe('parcours de référence (0.13, données fictives)', () => {
  test('devis → facture → paiement', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    await page.goto(`/#/devis/${ref.quoteAccepted}`);
    await expect(page.getByText('Accepté').first()).toBeVisible();
    await page.getByRole('button', { name: 'Facturer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.waitForURL(/factures\/\d+$/);
    const invoiceId = Number(new URL(page.url()).hash.split('/').pop());
    await page.getByRole('button', { name: 'Émettre' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Émettre' }).click();
    await expect(page.getByRole('button', { name: 'Enregistrer un paiement' })).toBeVisible();
    await closeCelebration(page);
    await page.getByRole('button', { name: 'Enregistrer un paiement' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await closeCelebration(page);
    const inv = await inPage<{ status: string; due: number; number: string }>(page, `
      const { getInvoice } = await import('/src/domain/invoices.ts');
      const i = await getInvoice(ctx.db, arg);
      return { status: i.status, due: i.balance.due_cents, number: i.number };
    `, invoiceId);
    expect(inv).toMatchObject({ status: 'payee', due: 0 });
    expect(inv.number).toMatch(/^F-2026-\d{4}$/);
    // Facture émise immuable (déclencheurs SQLite) : toute modification est refusée.
    const refused = await inPage<string>(page, `
      try { await ctx.db.run("UPDATE invoices SET title = 'modifié' WHERE id = ?", [arg]); return 'accepté'; }
      catch (e) { return String(e && e.message || e); }
    `, invoiceId);
    expect(refused).not.toBe('accepté');
  });

  test('validation d’un prospect et de son premier email (pilote), puis envoi simulé', async ({ page }) => {
    const ref = await openWithReferenceData(page, { fakeServices: true });
    const { candidateId } = await preparePilotSending(page, { lift: true });
    // 1. Sans validation : prospect hors CRM, aucun envoi possible.
    await page.goto(`/#/prospection/ancienne/pistes/${candidateId}`);
    await expect(page.getByText('Prospect à valider dans la campagne avant envoi.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Envoyer', exact: true })).toBeDisabled();
    // 2. Validation du prospect dans la campagne pilote (tableau des prospects retenus).
    await page.goto(`/#/prospection/ancienne?onglet=campagnes&campagne=${ref.pilot.direct}`);
    const name = await inPage<string>(page, `const { getCandidate } = await import('/src/domain/prospecting/candidates.ts'); return (await getCandidate(ctx.db, arg)).name;`, candidateId);
    const target = page.locator('tr', { hasText: name });
    await target.getByRole('button', { name: 'Valider' }).click();
    await expect(target.getByRole('button', { name: 'Validé' })).toBeVisible();
    // 3. Ajout au CRM, approbation du premier email, puis envoi (services simulés).
    await page.goto(`/#/prospection/ancienne/pistes/${candidateId}`);
    await page.getByRole('button', { name: 'Valider et ajouter au CRM' }).click();
    await expect(page.getByText('Prospect ajouté au CRM').first()).toBeVisible();
    expect(await inPage<number>(page, 'return window.__signalDeskFakeServices.mails.length;')).toBe(0);
    // Carte du premier email (les cartes Appel et LinkedIn ont leur propre bouton d'approbation).
    // (seule la carte email porte un bouton « Envoyer » ; on retient le conteneur le plus proche).
    const emailCard = page.locator('.card', { hasText: 'Premier email' }).filter({ has: page.getByRole('button', { name: 'Envoyer', exact: true }) }).last();
    await emailCard.getByRole('button', { name: 'Approuver ce premier email' }).click();
    await expect(page.getByText('Premier email approuvé').first()).toBeVisible();
    // Adresse saisie sans source : envoi bloqué jusqu'à « Confirmer l'adresse » avec la source.
    await expect(page.getByText('Non vérifiée').first()).toBeVisible();
    await page.getByRole('button', { name: 'Confirmer l’adresse' }).first().click();
    await page.getByRole('dialog').getByLabel('Où avez-vous trouvé cette adresse ?').fill('page Contact du site (fictif)');
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmer' }).click();
    await expect(page.getByText('Adresse confirmée').first()).toBeVisible();
    await expect(emailCard.getByRole('button', { name: 'Envoyer', exact: true })).toBeEnabled();
    await emailCard.getByRole('button', { name: 'Envoyer', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByText(/Email envoyé/).first()).toBeVisible();
    const mails = await inPage<number>(page, 'return window.__signalDeskFakeServices.mails.length;');
    expect(mails).toBe(1);
  });

  test('suspension globale ⇒ aucun envoi', async ({ page }) => {
    const ref = await openWithReferenceData(page, { fakeServices: true });
    const { draftId } = await preparePilotSending(page, { lift: false });
    await inPage(page, `
      const { reviewCandidate, approveFirstEmail } = await import('/src/domain/prospecting/conversion.ts');
      const { promoteCandidate } = await import('/src/domain/prospecting/candidates.ts');
      await reviewCandidate(ctx.db, window.__signalDeskDemoData.pilot.ids.D1);
      await promoteCandidate(ctx, window.__signalDeskDemoData.pilot.ids.D1, { force: true });
      await approveFirstEmail(ctx.db, arg);
    `, draftId);
    await page.goto(`/#/prospection/ancienne?onglet=campagnes&campagne=${ref.pilot.direct}`);
    await expect(page.getByText('Envois de prospection suspendus').first()).toBeVisible();
    // Tentative d'envoi : refusée par la suspension, rien ne part, rien n'est mis en file.
    const err = await inPage<string>(page, `
      const { sendDraftBySmtp } = await import('/src/domain/prospecting/smtp.ts');
      try { await sendDraftBySmtp(ctx, arg, { skipSpacing: true }); return 'envoyé'; } catch (e) { return String(e && e.message || e); }
    `, draftId);
    expect(err).toMatch(/suspendu/i);
    expect(await inPage<number>(page, 'return window.__signalDeskFakeServices.mails.length;')).toBe(0);
    // L'interface ne propose pas d'envoi effectif tant que la suspension est active.
    await page.goto(`/#/prospection/ancienne/pistes/${ref.pilot.ids.D1}`);
    const send = page.getByRole('button', { name: 'Envoyer', exact: true }).first();
    if (await send.count()) {
      await send.click();
      const dlg = page.getByRole('dialog');
      if (await dlg.count()) await dlg.getByRole('button', { name: 'Envoyer' }).click();
    }
    expect(await inPage<number>(page, 'return window.__signalDeskFakeServices.mails.length;')).toBe(0);
  });

  test('réponse → rendez-vous', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    const id = ref.pilot.ids.D1;
    await page.goto(`/#/prospection/ancienne/pistes/${id}`);
    await page.getByRole('button', { name: 'Valider et ajouter au CRM' }).click();
    await expect(page.getByText('Prospect ajouté au CRM').first()).toBeVisible();
    await page.getByRole('button', { name: 'Rendez-vous pris' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.locator('input').first().fill('2026-12-30T10:00');
    await dlg.locator('textarea').fill('Visio fictive (jeu de référence)');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Rendez-vous enregistré dans le CRM').first()).toBeVisible();
    const r = await inPage<{ outcome: string; rdv: number; status: string; pending: number }>(page, `
      const c = await ctx.db.get('SELECT outcome, company_id FROM prospect_candidates WHERE id = ?', [arg]);
      const rdv = await ctx.db.get("SELECT COUNT(*) AS n FROM activities WHERE company_id = ? AND type = 'rdv'", [c.company_id]);
      const co = await ctx.db.get('SELECT commercial_status FROM companies WHERE id = ?', [c.company_id]);
      const p = await ctx.db.get("SELECT COUNT(*) AS n FROM outreach_drafts WHERE candidate_id = ? AND step > 0 AND status IN ('a_valider','planifie') AND channel <> 'email_rdv'", [arg]);
      return { outcome: c.outcome, rdv: rdv.n, status: co.commercial_status, pending: p.n };
    `, id);
    expect(r).toMatchObject({ outcome: 'rdv', rdv: 1, status: 'rdv' });
  });
});
