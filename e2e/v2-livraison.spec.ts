/**
 * Livraison 2.0 — compléments : modèles de réponse et signature (Messagerie),
 * « Ne plus contacter » et accès Sales Studio depuis la fiche entreprise,
 * pipeline en 7 étapes. Données fictives, services simulés, aucun envoi.
 */
import { expect, test, type Page } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';
import { createStudioOpportunity } from './studioHelpers';

async function receiveReply(page: Page): Promise<number> {
  return inPage(page, `
    const ref = window.__signalDeskDemoData;
    const svc = window.__signalDeskFakeServices;
    const { patchSetting } = await import('/src/domain/settings.ts');
    const { syncInbox } = await import('/src/domain/prospecting/inbox.ts');
    await patchSetting(ctx.db, 'email', { imap_enabled: true, imap_host: 'imap.exemple.invalid', smtp_user: 'contact@signal-digital.exemple', signature: 'G. Z. (exemple)\\nSignal Digital' });
    const c = await ctx.db.get('SELECT email FROM prospect_candidates WHERE id = ?', [ref.pilot.ids.D9]);
    svc.inbox.push({ uid: 8, message_id: '<livraison-8@exemple.invalid>', from: 'Hugo Exemple <' + c.email + '>', subject: 'Re: votre site', date: '2026-12-23T08:12:00',
      in_reply_to: '', references: '', auto_submitted: '', content_type: 'text/plain', text: 'Bonjour, pas pour le moment, merci.\\n\\nHugo Exemple' });
    svc.secrets.set('smtp_password', 'fictif');
    await syncInbox(ctx);
    return ref.pilot.ids.D9;
  `);
}

test.describe('Livraison 2.0 — compléments', () => {
  test('Messagerie : modèle de réponse et signature pré-remplissent l’éditeur, sans IA ni envoi ; gestion des modèles', async ({ page }) => {
    await openWithReferenceData(page, { fakeServices: true });
    await receiveReply(page);
    await page.goto('/#/messagerie?file=reponses');
    await page.getByRole('region', { name: 'Conversations' }).getByRole('button', { name: /Charpente Exemple/ }).click();
    const composer = page.getByRole('region', { name: 'Conversation', exact: true }).getByRole('region', { name: 'Réponse' });
    await composer.getByRole('button', { name: /Préparer la réponse|Repartir du modèle/ }).click();
    const text = composer.getByRole('textbox', { name: 'Texte de la réponse' });
    await expect(text).toHaveValue(/Bonjour/);
    await composer.getByRole('button', { name: 'Modèles' }).click();
    await page.getByRole('menuitem', { name: 'Pas le bon moment' }).click();
    await page.getByRole('dialog', { name: 'Remplacer le texte ?' }).getByRole('button', { name: 'Remplacer' }).click();
    await expect(text).toHaveValue(/Merci pour votre retour/);
    await expect(text).not.toHaveValue(/\{\w+\}/);
    await expect(text).toHaveValue(/G\. Z\. \(exemple\)\nSignal Digital$/);
    await expect(composer.getByText('Modèle : Pas le bon moment · sans IA')).toBeVisible();
    // Signature déjà présente : pas de doublon.
    await composer.getByRole('button', { name: 'Signature' }).click();
    await page.getByRole('menuitem', { name: 'Insérer la signature' }).click();
    await expect(page.getByText('La signature est déjà dans le texte.')).toBeVisible();
    expect(await inPage<number>(page, 'return window.__signalDeskFakeServices.mails.length;')).toBe(0);
    await expectNoSeriousViolations(page, 'messagerie-modeles');

    // Gestion des modèles.
    await page.getByRole('button', { name: 'Modèles et signature' }).click();
    const dlg = page.getByRole('dialog', { name: 'Modèles et signature' });
    await expect(dlg.getByRole('list', { name: 'Modèles de réponse' }).getByRole('listitem')).toHaveCount(5);
    await dlg.getByRole('button', { name: 'Nouveau modèle' }).click();
    await dlg.getByLabel('Nom du modèle').fill('Relance douce (exemple)');
    await dlg.getByLabel('Texte').fill('Bonjour {nom}');
    await dlg.getByRole('button', { name: 'Enregistrer le modèle' }).click();
    await expect(page.getByText(/Variable inconnue : \{nom\}/)).toBeVisible();
    await dlg.getByLabel('Texte').fill('Bonjour {prenom},\n\nJe reviens vers vous.\n\n{signature}');
    await dlg.getByRole('button', { name: 'Enregistrer le modèle' }).click();
    await expect(dlg.getByRole('list', { name: 'Modèles de réponse' }).getByRole('listitem')).toHaveCount(6);
    await expectNoSeriousViolations(page, 'messagerie-gestion-modeles');
  });

  test('fiche entreprise : accès direct au Sales Studio, puis « Ne plus contacter » via le registre d’opposition de l’agent', async ({ page }) => {
    await openWithReferenceData(page, { fakeServices: true });
    const opp = await createStudioOpportunity(page);
    const companyId = await inPage<number>(page, 'return (await ctx.db.get("SELECT company_id FROM opportunities WHERE id = ?", [arg])).company_id', opp);
    await page.goto(`/#/clients/${companyId}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Exemple Toitures Valet' })).toBeVisible();
    await page.getByRole('button', { name: 'Préparer le rendez-vous' }).click();
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${opp}/studio`));
    await page.goto(`/#/clients/${companyId}`);
    await expect(page.getByRole('link', { name: 'Reprendre la session' })).toBeVisible();

    await page.getByRole('button', { name: 'Plus d’actions' }).click();
    await page.getByRole('menuitem', { name: 'Ne plus contacter…' }).click();
    const c = page.getByRole('dialog', { name: 'Ne plus contacter cette entreprise ?' });
    await expect(c).toContainText('registre d’opposition');
    await c.getByRole('button', { name: 'Enregistrer l’opposition' }).click();
    await expect(page.getByText(/Opposition enregistrée/)).toBeVisible();
    await expect(page.getByText('Ne plus contacter', { exact: true })).toBeVisible();
    const st = await inPage<{ dnc: number; optout: number; guard: boolean }>(page, `
      const { findOptout } = await import('/src/domain/prospecting/compliance.ts');
      const co = await ctx.db.get('SELECT do_not_contact, siren FROM companies WHERE id = ?', [arg]);
      return { dnc: co.do_not_contact, optout: (await ctx.db.get("SELECT COUNT(*) AS n FROM prospecting_optout WHERE kind = 'siren' AND value = ?", [co.siren])).n, guard: !!(await findOptout(ctx.db, { siren: co.siren })) };`, companyId);
    expect(st).toEqual({ dnc: 1, optout: 1, guard: true });
    // L'opportunité, le devis éventuel et l'historique sont conservés.
    expect(await inPage<number>(page, 'return (await ctx.db.get("SELECT COUNT(*) AS n FROM opportunities WHERE id = ?", [arg])).n', opp)).toBe(1);
    await page.getByRole('button', { name: 'Plus d’actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Ne plus contacter…' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expectNoSeriousViolations(page, 'fiche-opposition');
  });

  test('pipeline : les 5 étapes ouvertes validées dans l’ordre, « À qualifier » seulement pour les anciennes affaires', async ({ page }) => {
    await openWithReferenceData(page, { fakeServices: true });
    await createStudioOpportunity(page);
    await page.goto('/#/opportunites');
    const heads = page.locator('.opp-board h2');
    // Les données de référence contiennent une affaire 0.13 « avant contact » : la colonne « À qualifier » s'affiche donc en tête.
    await expect(heads).toHaveText(['À qualifier', 'Contact établi', 'RDV planifié', 'Besoin qualifié', 'Offre envoyée', 'Négociation']);
    await expect(page.locator('.opp-board').getByText(/étape enregistrée :/).first()).toBeVisible();
    await expectNoSeriousViolations(page, 'pipeline-7-etapes');
  });
});
