/** Prospection → LinkedIn : espace de travail manuel (données fictives, aucune connexion à LinkedIn). */
import { expect, test } from '@playwright/test';
import { openWithReferenceData } from './helpers';

test.describe('Prospection — LinkedIn', () => {
  test('ajout avec étapes réalisées, prochaine action, relance J+5, vue d’ensemble, liste sans débordement, suppression', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openWithReferenceData(page);
    await page.goto('/#/prospection/linkedin?periode=jour');
    await expect(page.getByText('Prospection manuelle')).toBeVisible();
    await page.getByRole('button', { name: 'Ajouter un prospect' }).click();
    const add = page.getByRole('dialog', { name: 'Ajouter un prospect LinkedIn' });
    await add.getByLabel('Entreprise ou personne').fill('Atelier LinkedIn Exemple');
    await add.getByLabel('Profil LinkedIn').fill('linkedin.com/in/atelier-exemple');
    await add.getByLabel('Secteur d’activité (facultatif)').fill('Ébénisterie');
    await add.getByLabel('Invitation envoyée').check();
    await add.getByLabel('Invitation acceptée').check();
    await add.getByRole('button', { name: 'Ajouter' }).click();

    const panel = page.getByTestId('linkedin-actions');
    await expect(panel.locator('.li-stage')).toHaveText('Connexion acceptée');
    const next = panel.getByTestId('linkedin-next');
    await next.getByRole('button', { name: 'Message envoyé' }).click();
    await expect(panel.getByTestId('linkedin-fu-suggest')).toBeVisible();
    await panel.getByTestId('linkedin-fu-suggest').getByRole('button', { name: 'Programmer la relance' }).click();
    await expect(panel.getByText(/Relance prévue le/)).toBeVisible();
    await next.getByRole('button', { name: 'Positive' }).click();
    await next.getByRole('button', { name: 'Besoin identifié' }).click();
    await expect(panel.locator('.li-stage').first()).toHaveText('Besoin identifié');
    await panel.getByText('Qualification commerciale (facultatif)').click();
    await panel.getByLabel('Problème principal identifié').fill('Peu de demandes en ligne (fictif)');
    await panel.getByRole('button', { name: 'Enregistrer la qualification' }).click();
    await expect(page.getByText('Qualification enregistrée')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).last().click();

    await expect(page.getByTestId('linkedin-goal')).toContainText('1 / 20 invitations aujourd’hui');
    const kpis = page.getByTestId('linkedin-kpis');
    await expect(kpis).toContainText('Invitations envoyées1');
    await expect(kpis).toContainText('1 positive');
    await expect(kpis).toContainText('Besoins identifiés1');
    await expect(page.getByTestId('linkedin-cohorts')).toContainText('1 / 1 premiers messages');
    await page.getByLabel('Secteur').selectOption('Ébénisterie');
    await expect(kpis).toContainText('Prospects ayant répondu1');

    await page.getByRole('link', { name: /^Prospects/ }).click();
    await page.getByLabel('Rechercher un prospect').fill('atelier');
    const row = page.getByRole('row', { name: /Atelier LinkedIn Exemple/ });
    await expect(row).toContainText('Besoin identifié');
    await expect(row).toContainText('dernière réponse positive');
    // Aucun débordement horizontal sur un écran de 13 pouces.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const tbl = page.getByRole('table', { name: 'Prospects suivis sur LinkedIn' });
    expect(await tbl.evaluate((t) => t.scrollWidth <= (t.parentElement as HTMLElement).clientWidth + 1)).toBe(true);
    await page.getByLabel('Étape').selectOption('client');
    await expect(page.getByText('Aucun prospect ne correspond à ces filtres.')).toBeVisible();
    await page.getByLabel('Étape').selectOption('');

    await row.getByRole('button', { name: 'Autres actions pour Atelier LinkedIn Exemple' }).click();
    await page.getByRole('menuitem', { name: 'Supprimer…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByRole('row', { name: /Atelier LinkedIn Exemple/ })).toHaveCount(0);
  });

  test('publications : relevés J+1 puis J+3 sans écraser le précédent, totaux de la période', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openWithReferenceData(page);
    await page.goto('/#/prospection/linkedin?vue=publications');
    await page.getByRole('button', { name: 'Ajouter une publication' }).click();
    const d = page.getByRole('dialog', { name: 'Ajouter une publication' });
    await d.getByLabel('Sujet').fill('Étude de cas fictive');
    await d.getByLabel('Format').selectOption('carrousel');
    await d.getByRole('button', { name: 'Ajouter' }).click();
    const post = page.getByRole('row', { name: /Étude de cas fictive/ });
    await post.getByRole('button', { name: 'Relevé' }).click();
    let m = page.getByRole('dialog', { name: /Relevé · Étude de cas fictive/ });
    await expect(m.getByLabel('Relevé', { exact: true })).toHaveValue('J+1');
    await m.getByLabel('Impressions').fill('300');
    await m.getByLabel('Réactions').fill('12');
    await m.getByRole('button', { name: 'Enregistrer le relevé' }).click();
    await expect(page.getByTestId('linkedin-post-totals')).toContainText('Impressions300');
    await post.getByRole('button', { name: 'Relevé' }).click();
    m = page.getByRole('dialog', { name: /Relevé · Étude de cas fictive/ });
    await expect(m.getByLabel('Relevé', { exact: true })).toHaveValue('J+3');
    await expect(m.getByRole('table', { name: 'Relevés enregistrés' }).getByRole('row')).toHaveCount(2);
    await m.getByLabel('Impressions').fill('800');
    await m.getByLabel('Contacts entrants').fill('1');
    await m.getByRole('button', { name: 'Enregistrer le relevé' }).click();
    const totals = page.getByTestId('linkedin-post-totals');
    await expect(totals).toContainText('Impressions800');
    await expect(totals).toContainText('Contacts entrants1');
    await post.getByRole('button', { name: 'Relevé' }).click();
    await expect(page.getByRole('table', { name: 'Relevés enregistrés' }).getByRole('row')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});
