/**
 * Recette Mac 2.0 — non-régression des anomalies P1.1, P1.2 et P2 (mois du
 * plan d'objectifs). Données fictives (.invalid), aucun envoi.
 */
import { expect, test } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { createStudioOpportunity } from './studioHelpers';

test.describe('Recette Mac 2.0', () => {
  test('P1.1 — assistant de campagne : départements choisis dans une liste, retirables, enregistrés', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/prospection');
    await page.getByRole('button', { name: 'Nouvelle campagne' }).click();
    await page.getByLabel('Nom de la campagne').fill('Saône-et-Loire et Côte-d’Or (fictive)');
    await page.getByRole('checkbox', { name: /Couvreurs/ }).check();
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByLabel('Type de zone').selectOption('departements');
    const dep = page.getByLabel('Ajouter un département');
    await dep.selectOption('71');
    await dep.selectOption('21');
    const chosen = page.getByRole('list', { name: 'Départements choisis' });
    await expect(chosen).toContainText('71 — Saône-et-Loire');
    await expect(chosen).toContainText(/21 — Côte-d.Or/);
    await chosen.getByRole('button', { name: /Retirer 21/ }).click();
    await expect(chosen).not.toContainText('21 —');
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Suivant' }).click();
    await page.getByRole('button', { name: 'Créer la campagne (brouillon)' }).click();
    await expect(page).toHaveURL(/#\/prospection\/campagnes\/\d+$/);
    const zone = await inPage<string>(page, `const r = await ctx.db.get("SELECT zone FROM campaigns ORDER BY id DESC LIMIT 1"); return r.zone;`);
    expect(JSON.parse(zone)).toEqual({ mode: 'departements', departments: ['71'] });
  });

  test('P1.2 — planifier un rendez-vous avec heure, mode, durée et informations pratiques', async ({ page }) => {
    await openWithReferenceData(page);
    const opp = await createStudioOpportunity(page);
    await page.goto(`/#/opportunites/${opp}`);
    await page.getByRole('button', { name: 'Planifier', exact: true }).first().click();
    const dlg = page.getByRole('dialog', { name: 'Planifier une action' });
    await dlg.getByLabel('Type').selectOption('rdv');
    await dlg.getByLabel('Date').fill('2027-01-12');
    await dlg.getByLabel('Heure').fill('10:30');
    await dlg.getByLabel('Mode').selectOption('physique');
    await dlg.getByLabel('Durée').selectOption('90');
    await dlg.getByLabel('Adresse ou informations pratiques').fill('4 rue Imaginaire, 71100 (exemple)');
    await dlg.getByRole('button', { name: 'Planifier' }).click();
    await expect(dlg).toHaveCount(0);
    const a = await inPage<any>(page, `return ctx.db.get("SELECT due_at, meeting_mode, duration_min, location FROM activities WHERE opportunity_id = ? AND type = 'rdv' ORDER BY id DESC LIMIT 1", [${opp}]);`);
    expect(a).toEqual({ due_at: '2027-01-12T10:30:00', meeting_mode: 'physique', duration_min: 90, location: '4 rue Imaginaire, 71100 (exemple)' });
  });

  test('P2 — plan d’objectifs : mois proposés en toutes lettres (pas de champ « month » non pris en charge par WebKit)', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/objectifs?vue=plan');
    const month = page.getByLabel('Mois', { exact: true });
    await expect(month).toHaveJSProperty('tagName', 'SELECT');
    await expect(month.locator('option').first()).toHaveText(/^[a-zéû]+ \d{4}$/);
  });
});
