/** Prospection → LinkedIn : suivi manuel (données fictives, aucune connexion à LinkedIn). */
import { expect, test } from '@playwright/test';
import { openWithReferenceData } from './helpers';

test.describe('Prospection — LinkedIn', () => {
  test('ajout d’un prospect, actions en un clic, statistiques et objectif quotidien', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/prospection/linkedin?periode=jour');
    await page.getByRole('button', { name: 'Ajouter un prospect LinkedIn' }).click();
    const add = page.getByRole('dialog');
    await add.getByLabel('Entreprise ou personne').fill('Atelier LinkedIn Exemple');
    await add.getByLabel('Profil LinkedIn').fill('linkedin.com/in/atelier-exemple');
    await add.getByLabel('Secteur d’activité (facultatif)').fill('Ébénisterie');
    await add.getByRole('button', { name: 'Ajouter' }).click();
    const panel = page.getByTestId('linkedin-actions');
    await panel.getByRole('button', { name: 'Invitation envoyée', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Invitation envoyée', exact: true })).toBeDisabled();
    await panel.getByRole('button', { name: 'Invitation acceptée', exact: true }).click();
    await panel.getByRole('button', { name: 'Message envoyé', exact: true }).click();
    await panel.getByRole('button', { name: 'Réponse positive', exact: true }).click();
    await expect(panel.getByRole('list', { name: 'Actions LinkedIn enregistrées' }).getByRole('listitem')).toHaveCount(4);
    await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).last().click();
    const kpis = page.getByTestId('linkedin-kpis');
    await expect(kpis).toContainText('Invitations envoyées1');
    await expect(kpis).toContainText('cohorte aujourd’hui : 1 / 1 invitations');
    await expect(page.getByRole('row', { name: /Atelier LinkedIn Exemple/ })).toContainText('Message reçu (positive)');
    await page.getByLabel('Secteur').selectOption('Ébénisterie');
    await expect(kpis).toContainText('Réponses positives1');
    await page.goto('/#/objectifs');
    await expect(page.getByTestId('linkedin-goals').getByRole('row', { name: /aujourd’hui/ }).getByRole('cell').nth(1)).toHaveText('1');
    await page.goto('/#/prospection/linkedin?periode=jour');
    await page.getByRole('button', { name: 'Supprimer Atelier LinkedIn Exemple de la liste LinkedIn' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByRole('row', { name: /Atelier LinkedIn Exemple/ })).toHaveCount(0);
    await expect(page.getByTestId('linkedin-kpis')).toContainText('Invitations envoyées0');
    await page.goto('/#/objectifs');
    await expect(page.getByTestId('linkedin-goals')).toContainText('20 invitations par jour ouvré');
    await expect(page.getByTestId('linkedin-goals').getByRole('row', { name: /aujourd’hui/ }).getByRole('cell').nth(1)).toHaveText('0');
  });
});
