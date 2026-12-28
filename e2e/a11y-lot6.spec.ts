/** Lot 6 V2 — accessibilité des écrans Projets (deux thèmes) : zéro violation critique ou sérieuse. */
import { expect, test } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';

const THEMES = ['clair', 'sombre'] as const;

for (const theme of THEMES) {
  test.describe(`accessibilité Projets (${theme})`, () => {
    test('tableau, liste, modèles, fiche projet et dialogue de saisie du temps', async ({ page }) => {
      const ref = await openWithReferenceData(page, { theme });
      const id = await inPage<number>(page, `
        const { createProjectFromTemplate } = await import('/src/domain/v2/projects.ts');
        const { addTimeEntry } = await import('/src/domain/v2/time.ts');
        const id = await createProjectFromTemplate(ctx.db, { company_id: arg.c, name: 'Site vitrine (exemple)', template_key: 'site-vitrine', quote_id: arg.q, start_date: '2026-12-01' });
        await addTimeEntry(ctx.db, { project_id: id, minutes: 90, date: '2026-12-02' });
        return id;`, { c: ref.companies.boulangerie, q: ref.quoteAccepted });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'sombre' ? 'dark' : 'light');
      for (const [name, url] of [['tableau', '/#/projets'], ['liste', '/#/projets/liste'], ['modeles', '/#/projets/modeles'], ['fiche', `/#/projets/${id}`]] as const) {
        await page.goto(url);
        await expect(page.locator('h1')).toBeVisible();
        await expectNoSeriousViolations(page, `projets-${name}@${theme}`);
      }
      await page.getByRole('tab', { name: /Jalons et livrables/ }).click();
      await expectNoSeriousViolations(page, `projets-jalons@${theme}`);
      await page.getByRole('tab', { name: /Temps/ }).click();
      await expect(page.getByRole('table', { name: 'Saisies de temps' })).toBeVisible();
      await expectNoSeriousViolations(page, `projets-temps@${theme}`);
      await page.getByRole('button', { name: 'Saisir du temps' }).first().click();
      await expect(page.getByRole('dialog', { name: 'Saisir du temps' })).toBeVisible();
      await expectNoSeriousViolations(page, `projets-saisie@${theme}`);
      await page.keyboard.press('Escape');
      await page.goto('/#/projets?nouveau=1');
      await expect(page.getByRole('dialog', { name: 'Nouveau projet' })).toBeVisible();
      await expectNoSeriousViolations(page, `projets-nouveau@${theme}`);
    });
  });
}
