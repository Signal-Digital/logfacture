/**
 * Lot 3b V2 — accessibilité (axe-core, WCAG 2.1 A/AA) : zéro violation critique
 * ou sérieuse sur les écrans Opportunités et Clients, thèmes clair et sombre.
 */
import { expect, test, type Page } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';

async function seed(page: Page, companyId: number): Promise<number> {
  return inPage<number>(page, `
    const m = await import('/src/domain/v2/opportunities.ts');
    await m.createDeal(ctx.db, { company_id: arg, title: 'Fiche Google (exemple)', amount_cents: null });
    await m.createDeal(ctx.db, { company_id: arg, title: 'Partenariat (exemple)', amount_cents: 0, expected_close_date: '2027-02-01' });
    return m.createDeal(ctx.db, { company_id: arg, title: 'Refonte vitrine (exemple)', amount_cents: 149000, expected_close_date: '2027-01-15', need: 'Être trouvé sur Google (déclaratif).' });
  `, companyId);
}

for (const theme of ['clair', 'sombre'] as const) {
  test.describe(`accessibilité lot 3b (${theme})`, () => {
    test(`Opportunités : pipeline, menu, liste, prévisions, fiche et dialogues (${theme})`, async ({ page }) => {
      const ref = await openWithReferenceData(page, { theme });
      const id = await seed(page, ref.companies.plombier);
      await page.goto('/#/opportunites');
      await expect(page.getByRole('link', { name: /Refonte vitrine/ })).toBeVisible();
      await expectNoSeriousViolations(page, `pipeline@${theme}`);
      await page.getByRole('button', { name: /Déplacer « Refonte vitrine \(exemple\) » vers/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expectNoSeriousViolations(page, `pipeline-menu@${theme}`);
      await page.keyboard.press('Escape');
      await page.goto('/#/opportunites/liste');
      await expect(page.getByRole('table', { name: 'Opportunités' })).toBeVisible();
      await expectNoSeriousViolations(page, `liste@${theme}`);
      await page.goto('/#/opportunites/previsions');
      await expect(page.getByRole('table', { name: 'Prévisions par mois' })).toBeVisible();
      await expectNoSeriousViolations(page, `previsions@${theme}`);
      await page.goto(`/#/opportunites/${id}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Refonte vitrine (exemple)' })).toBeVisible();
      await expectNoSeriousViolations(page, `fiche@${theme}`);
      await page.getByRole('tab', { name: /Devis et documents/ }).click();
      await expectNoSeriousViolations(page, `fiche-devis@${theme}`);
      await page.getByRole('button', { name: 'Marquer gagnée' }).click();
      await expect(page.getByRole('dialog', { name: 'Marquer gagnée' })).toBeVisible();
      await expectNoSeriousViolations(page, `gagnee@${theme}`);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Marquer perdue' }).click();
      await expect(page.getByRole('dialog', { name: 'Marquer perdue' })).toBeVisible();
      await expectNoSeriousViolations(page, `perdue@${theme}`);
    });

    test(`Clients : liste, contacts et fiche relation (5 onglets) (${theme})`, async ({ page }) => {
      const ref = await openWithReferenceData(page, { theme });
      await seed(page, ref.companies.cabinet);
      await page.goto('/#/clients');
      await expect(page.getByRole('table', { name: 'Entreprises' })).toBeVisible();
      await expectNoSeriousViolations(page, `clients@${theme}`);
      await page.goto('/#/clients/contacts');
      await expect(page.getByRole('searchbox', { name: 'Rechercher un contact' })).toBeVisible();
      await expectNoSeriousViolations(page, `contacts@${theme}`);
      await page.goto(`/#/clients/${ref.companies.cabinet}`);
      const tabs = page.getByRole('tablist', { name: 'Sections de la fiche' }).getByRole('tab');
      await expect(tabs).toHaveCount(5);
      for (let i = 0; i < 5; i++) {
        await tabs.nth(i).click();
        await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
        await expectNoSeriousViolations(page, `fiche-relation-${i}@${theme}`);
      }
    });
  });
}
