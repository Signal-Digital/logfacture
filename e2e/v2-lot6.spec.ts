/**
 * Lot 6 V2 — Projets : création depuis « Site vitrine » (reprise d'un devis
 * accepté), saisie de temps, minuteur persistant, jalon atteint, rentabilité
 * indicative, vues Tableau et Liste sur les mêmes projets, ancienne interface.
 * AC-PRJ-01, 02, 04, 05, 06, 07 ; phase 3.2 : AC-PRJ-02 (minuteur), AC-PRJ-03 (Estimation).
 */
import { expect, test } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';

test.describe('Projets V2', () => {
  test('créer depuis « Site vitrine », saisir du temps, atteindre un jalon, voir la rentabilité', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    await page.goto('/#/projets');
    await expect(page.getByRole('heading', { name: 'Projets', level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Vues du module Projets' }).getByRole('link')).toHaveText(['Tableau', 'Liste', 'Modèles']);
    await page.getByRole('button', { name: 'Nouveau projet' }).click();
    const dlg = page.getByRole('dialog', { name: 'Nouveau projet' });
    await dlg.getByLabel('Client').selectOption({ label: 'Exemple Boulangerie du Port' });
    await dlg.getByLabel('Devis accepté (facultatif)').selectOption({ index: 1 });
    await expect(dlg.getByLabel('Nom du projet')).toHaveValue('Site vitrine (exemple)');
    await expect(dlg.getByLabel('Montant HT (€)')).toHaveValue('1850,00');
    await expect(dlg.getByLabel('Modèle')).toHaveValue('site-vitrine');
    await expect(dlg.getByText(/8 jalons · 9 tâches · 4 livrables · temps estimé 32 h/)).toBeVisible();
    await dlg.getByRole('button', { name: 'Créer le projet' }).click();
    await expect(page).toHaveURL(/#\/projets\/\d+$/);
    const id = Number(page.url().split('/').pop());
    await expect(page.getByRole('heading', { name: 'Site vitrine (exemple)', level: 1 })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Jalons' }).getByRole('listitem')).toHaveCount(8);
    const tasks = page.getByRole('table', { name: 'Tâches du projet' });
    await expect(tasks.getByRole('row')).toHaveCount(1 + 9 + 4 + 1);
    await expect(tasks.getByText('Mentions légales et confidentialité')).toBeVisible();

    // Rentabilité indicative estimée : (1 850 − 0) ÷ 32 h, avec la mention Estimation.
    const prof = page.getByTestId('pj-rentabilite');
    await expect(prof).toHaveText('≈ 57,81 €/h');
    await expect(page.locator('.v-fact').filter({ hasText: 'Rentabilité indicative' }).getByText('Estimation')).toBeVisible();
    await expect(page.getByText(/Rentabilité réelle = .*non calculée/)).toBeVisible();

    // Saisie manuelle du temps sur une tâche.
    await page.getByRole('button', { name: 'Saisir du temps' }).first().click();
    const te = page.getByRole('dialog', { name: 'Saisir du temps' });
    await te.getByLabel('Durée').fill('1 h 30');
    await te.getByLabel('Tâche').selectOption({ label: 'Réunion de lancement et recueil des besoins' });
    await te.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(te).toHaveCount(0);
    await expect(page.locator('.v-fact').filter({ hasText: 'Temps réel / estimé' })).toContainText('1 h 30');
    await expect(tasks.getByRole('row', { name: /Réunion de lancement/ })).toContainText('1 h 30');

    // Sous-tâche (un seul niveau).
    await page.getByRole('button', { name: 'Actions pour « Optimisation SEO de base »' }).click();
    await page.getByRole('menuitem', { name: 'Ajouter une sous-tâche' }).click();
    const sd = page.getByRole('dialog', { name: /Nouvelle sous-tâche/ });
    await sd.getByLabel('Intitulé').fill('Balises titre et description');
    await sd.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(tasks.getByText('Balises titre et description')).toBeVisible();

    // Terminer une tâche.
    await page.getByRole('button', { name: 'Marquer « Réunion de lancement et recueil des besoins » comme terminée' }).click();
    await expect(page.getByRole('button', { name: 'Rouvrir « Réunion de lancement et recueil des besoins »' })).toBeVisible();

    // Jalon atteint.
    await page.getByRole('tab', { name: /Jalons et livrables/ }).click();
    await page.getByRole('checkbox', { name: 'Cadrage' }).click();
    await expect(page.getByRole('checkbox', { name: 'Cadrage' })).toBeChecked();
    await expect(page.getByRole('list', { name: 'Jalons' }).getByRole('listitem').first()).toContainText('atteint le 23/12');
    await page.getByLabel('Statut du livrable « Maquette »').selectOption('en_cours');
    await expect(page.getByLabel('Statut du livrable « Maquette »')).toHaveValue('en_cours');

    // Domaine : jalon et temps enregistrés.
    const db = await inPage<{ done: string | null; minutes: number }>(page, `
      const m = await ctx.db.get("SELECT done_at AS done FROM project_milestones WHERE project_id = ? AND name = 'Cadrage'", [arg]);
      const t = await ctx.db.get('SELECT SUM(minutes) AS minutes FROM time_entries WHERE project_id = ?', [arg]);
      return { done: m.done, minutes: t.minutes };`, id);
    expect(db).toEqual({ done: '2026-12-23', minutes: 90 });
    const linked = await inPage<number>(page, 'return (await ctx.db.get("SELECT project_id FROM quotes WHERE id = ?", [arg])).project_id', ref.quoteAccepted);
    expect(linked).toBe(id);

    // Tableau et Liste : les mêmes projets.
    await page.goto('/#/projets');
    const card = page.getByRole('link', { name: /Site vitrine \(exemple\)/ });
    await expect(card).toBeVisible();
    await expect(card).toContainText('1 / 9 tâches');
    const boardCount = await page.locator('.pj-board .v-card').count();
    await page.getByRole('link', { name: 'Liste' }).click();
    await expect(page).toHaveURL(/#\/projets\/liste$/);
    const list = page.getByRole('table', { name: 'Liste des projets' });
    await expect(list.getByRole('link', { name: 'Site vitrine (exemple)' })).toBeVisible();
    await expect(list.locator('tbody tr')).toHaveCount(boardCount);
    await expect(list.getByRole('row', { name: /Site vitrine \(exemple\)/ })).toContainText('1 h 30 / 32 h');
  });

  test('minuteur : démarré à la demande, conservé en changeant d’écran, arrêté avec une durée vérifiée', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    const id = await inPage<number>(page, `
      const { createProjectFromTemplate } = await import('/src/domain/v2/projects.ts');
      return createProjectFromTemplate(ctx.db, { company_id: arg, name: 'Site du plombier (exemple)', template_key: 'site-vitrine', start_date: '2026-12-21' });`, ref.companies.plombier);
    await page.goto(`/#/projets/${id}`);
    await expect(page.getByText('arrêté')).toBeVisible();
    expect(await inPage<number>(page, "return (await ctx.db.get('SELECT COUNT(*) AS n FROM time_entries')).n")).toBe(0);
    await page.getByRole('button', { name: 'Minuteur', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Arrêter le minuteur' })).toBeVisible();
    await page.getByRole('link', { name: 'Projets', exact: true }).first().click();
    await expect(page.getByRole('status').filter({ hasText: 'Minuteur en cours' })).toContainText('Site du plombier (exemple)');
    await page.getByRole('link', { name: 'Ouvrir le projet' }).click();
    await page.getByRole('button', { name: 'Arrêter le minuteur' }).click();
    const dlg = page.getByRole('dialog', { name: 'Arrêter le minuteur' });
    await dlg.getByLabel('Durée').fill('0 h 20');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('button', { name: 'Minuteur', exact: true })).toBeVisible();
    await expect(page.locator('.v-fact').filter({ hasText: 'Temps réel / estimé' })).toContainText('0 h 20');
    await page.getByRole('tab', { name: /Temps/ }).click();
    await expect(page.getByRole('table', { name: 'Saisies de temps' })).toContainText('Minuteur');
  });

  test('modèles : « Site vitrine » intégré, duplication ; ancienne interface joignable', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/projets/modeles');
    await expect(page.getByRole('heading', { name: 'Modèles de projets' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Site vitrine', level: 2 })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Tâches du modèle Site vitrine' })).toContainText('32 h');
    await page.getByRole('button', { name: 'Dupliquer' }).click();
    const ed = page.getByRole('dialog', { name: 'Nouveau modèle' });
    await expect(ed.getByLabel('Nom du modèle')).toHaveValue('Site vitrine (copie)');
    await ed.getByLabel('Nom du modèle').fill('Site vitrine artisan');
    await ed.getByRole('button', { name: 'Enregistrer le modèle' }).click();
    await expect(page.getByRole('heading', { name: 'Site vitrine artisan', level: 2 })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Tâches du modèle Site vitrine artisan' })).toContainText('4 sous-tâches');
    await page.goto('/#/projets');
    await page.getByRole('link', { name: 'Ancienne interface' }).click();
    await expect(page).toHaveURL(/#\/projets\/ancienne$/);
    await expect(page.getByText('Ancienne interface').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Projets et tâches' })).toBeVisible();
  });
});
