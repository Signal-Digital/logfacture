/**
 * Lot 1 V2 — coquille : menu à 10 entrées, raccourcis, palette, redirections,
 * fil d'Ariane, chargement différé, Paramètres en 11 sections (AC-NAV, AC-PAR).
 */
import { expect, test } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

test.describe('coquille V2', () => {
  test('menu : 10 entrées, sans « Plus », groupées comme les maquettes', async ({ page }) => {
    await openWithReferenceData(page);
    const nav = page.getByRole('complementary', { name: 'Navigation principale' });
    const links = nav.getByRole('link');
    await expect(links).toHaveText([/Accueil/, /Objectifs/, /Prospection/, /Messagerie/, /Opportunités/, /Clients/, /Projets/, /Facturation/, /Finances/, /Paramètres/]);
    await expect(nav.getByText('Plus', { exact: true })).toHaveCount(0);
    for (const g of ['Pilotage', 'Acquisition et ventes', 'Gestion']) await expect(nav.getByText(g, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/#\/accueil$/);
    await expect(nav.getByRole('link', { name: /Accueil/ })).toHaveAttribute('aria-current', 'page');
  });

  test('raccourcis ⌘1 à ⌘9 et ⌘, ; ⌘K ouvre la palette ; ⌘N ouvre Créer', async ({ page }) => {
    await openWithReferenceData(page);
    const expected = ['accueil', 'objectifs', 'prospection', 'messagerie', 'opportunites', 'clients', 'projets', 'facturation/devis', 'finances'];
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press(`${MOD}+${i + 1}`);
      await expect(page).toHaveURL(new RegExp(`#/${expected[i]}$`));
    }
    await page.keyboard.press(`${MOD}+Comma`);
    await expect(page).toHaveURL(/#\/parametres\/general$/);
    await page.keyboard.press(`${MOD}+k`);
    await expect(page.getByRole('dialog', { name: 'Palette de commandes' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Palette de commandes' })).toHaveCount(0);
    await page.keyboard.press(`${MOD}+n`);
    await expect(page.getByRole('menu', { name: 'Créer' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Nouveau devis/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press(`${MOD}+Alt+KeyD`);
    await expect(page).toHaveURL(/#\/facturation\/devis\/nouveau$/);
  });

  test('palette : entreprise, devis, facture, piste et réglage', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    const quoteNumber = await inPage<string>(page, `return (await ctx.db.get('SELECT number FROM quotes WHERE id = ?', [arg])).number`, ref.quoteAccepted);
    const invoiceNumber = await inPage<string>(page, `return (await ctx.db.get('SELECT number FROM invoices WHERE id = ?', [arg])).number`, ref.invoicePartial);
    const piste = await inPage<string>(page, `return (await ctx.db.get('SELECT name FROM prospect_candidates WHERE company_id IS NULL ORDER BY id LIMIT 1')).name`);
    const search = async (q: string, option: RegExp) => {
      await page.keyboard.press(`${MOD}+k`);
      const box = page.getByRole('combobox', { name: 'Rechercher ou lancer une commande' });
      await box.fill(q);
      await expect(page.getByRole('option', { name: option }).first()).toBeVisible();
      await page.getByRole('option', { name: option }).first().click();
    };
    await search('Boulangerie', /Exemple Boulangerie du Port/);
    await expect(page).toHaveURL(new RegExp(`#/clients/${ref.companies.boulangerie}$`));
    await search(quoteNumber, new RegExp(`Devis ${quoteNumber}`));
    await expect(page).toHaveURL(new RegExp(`#/facturation/devis/${ref.quoteAccepted}$`));
    await search(invoiceNumber, new RegExp(`Facture ${invoiceNumber}`));
    await expect(page).toHaveURL(new RegExp(`#/facturation/factures/${ref.invoicePartial}$`));
    await search(piste.slice(0, 12), /Piste/);
    await expect(page).toHaveURL(/#\/prospection\/pistes\/\d+$/);
    await search('plafond', /Prospection et IA/);
    await expect(page).toHaveURL(/#\/parametres\/prospection$/);
  });

  test('anciennes adresses redirigées (identifiants et paramètres conservés) et fil d’Ariane du module', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    const cases: [string, RegExp, string][] = [
      [`/#/devis/${ref.quoteAccepted}`, new RegExp(`#/facturation/devis/${ref.quoteAccepted}$`), 'Facturation'],
      [`/#/factures/${ref.invoicePartial}`, new RegExp(`#/facturation/factures/${ref.invoicePartial}$`), 'Facturation'],
      [`/#/entreprises/${ref.companies.cabinet}`, new RegExp(`#/clients/${ref.companies.cabinet}$`), 'Clients'],
      ['/#/pipeline', /#\/opportunites$/, 'Opportunités'],
      ['/#/agent?onglet=messages', /#\/messagerie$/, 'Messagerie'],
      [`/#/agent?onglet=campagnes&campagne=${ref.pilot.direct}`, new RegExp(`#/prospection\\?onglet=campagnes&campagne=${ref.pilot.direct}$`), 'Prospection'],
      ['/#/paiements', /#\/finances$/, 'Finances'],
      ['/#/catalogue', /#\/parametres\/catalogue$/, 'Paramètres'],
      ['/#/parametres/tva', /#\/parametres\/facturation$/, 'Paramètres'],
      ['/#/tableau-de-bord', /#\/accueil\/tableau-de-bord$/, 'Accueil'],
    ];
    for (const [from, to, crumb] of cases) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
      await expect(page.getByRole('navigation', { name: 'Fil d\'Ariane' }).first()).toContainText(crumb);
      const nav = page.getByRole('complementary', { name: 'Navigation principale' });
      await expect(nav.getByRole('link', { name: new RegExp(crumb) })).toHaveAttribute('aria-current', 'page');
    }
    // Les anciens écrans restent accessibles, signalés comme tels.
    await page.goto('/#/facturation/devis');
    await expect(page.getByText('Ancienne interface')).toBeVisible();
  });

  test('chargement différé : un module n’est téléchargé qu’à son ouverture', async ({ page }) => {
    const loaded: string[] = [];
    page.on('request', (r) => loaded.push(r.url()));
    await openWithReferenceData(page);
    expect(loaded.some((u) => u.includes('/src/ui/pages/Reports.tsx'))).toBe(false);
    await page.goto('/#/finances/rapports');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    expect(loaded.some((u) => u.includes('/src/ui/pages/Reports.tsx'))).toBe(true);
  });

  test('Paramètres : 11 sections, recherche, avancé replié, zone de danger', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/parametres');
    const nav = page.getByRole('navigation', { name: 'Sections des paramètres' });
    await expect(nav.getByRole('link')).toHaveCount(11);
    await nav.getByRole('searchbox', { name: 'Rechercher un réglage' }).fill('TVA');
    await expect(nav.getByRole('link')).toHaveText(['Facturation']);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/parametres\/facturation$/);
    const adv = page.locator('details.v-adv-block');
    await expect(adv).not.toHaveAttribute('open', '');
    await page.goto('/#/parametres/diagnostics');
    await expect(page.getByRole('heading', { name: 'Zone de danger' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Charger les données de démonstration' })).toBeVisible();
  });

  test('thème sombre appliqué et mémorisé', async ({ page }) => {
    await openWithReferenceData(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Passer au thème sombre' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const theme = await inPage<string>(page, `return JSON.parse((await ctx.db.get("SELECT value FROM settings WHERE key = 'appearance'")).value).theme`);
    expect(theme).toBe('sombre');
  });

  test('Objectifs : une cible enregistrée et son avancement calculé sur les données', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/objectifs');
    await expect(page.getByText('Aucun objectif défini')).toBeVisible();
    await page.getByRole('button', { name: 'Définir un objectif' }).click();
    const dlg = page.getByRole('dialog', { name: 'Définir un objectif' });
    await dlg.getByLabel('Commençant le mois de').fill('2026-12');
    await dlg.getByLabel('Cible (€)').fill('4000');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    const row = page.getByRole('row', { name: /décembre 2026/ });
    await expect(row).toContainText('CA signé');
    await expect(row.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /\d+/);
  });
});
