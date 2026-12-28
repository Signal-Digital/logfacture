/** Lot 3c V2 — Objectifs : plan, calculateur d'effort, garde-fou, suivi et accessibilité. */
import { expect, test } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';

test.describe('Objectifs', () => {
  test('plan enregistré, effort calculé, plafond jamais modifié, suivi avec provenance', async ({ page }) => {
    await openWithReferenceData(page);
    const capBefore = await inPage<number>(page, `return JSON.parse((await ctx.db.get("SELECT value FROM settings WHERE key = 'prospecting'")).value).daily_new_contacts_cap`);
    await page.goto('/#/objectifs');
    await expect(page.getByText(/Aucun objectif pour décembre 2026/)).toBeVisible();
    await page.getByRole('link', { name: 'Plan et effort' }).click();
    await expect(page.getByRole('heading', { name: 'Objectifs de décembre 2026' })).toBeVisible();
    await page.getByLabel('CA signé (€)').fill('15000');
    await page.getByLabel('Nouveaux clients').fill('3');
    const steps = page.getByRole('list', { name: 'Étapes du calcul' });
    await expect(steps).toContainText('Premiers messages');
    // Hypothèses par défaut (1 500 €, 25 %, 50 %, 3 %) et peu de jours restants : rythme au-dessus du plafond.
    await expect(page.getByText(/Non atteignable à plafond constant/)).toBeVisible();
    await page.getByRole('button', { name: 'Sans déduction' }).click();
    await expect(page.getByRole('button', { name: 'Sans déduction' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Enregistrer le plan' }).click();
    await expect(page.getByText(/Plan de décembre 2026 enregistré/)).toBeVisible();
    const capAfter = await inPage<number>(page, `return JSON.parse((await ctx.db.get("SELECT value FROM settings WHERE key = 'prospecting'")).value).daily_new_contacts_cap`);
    expect(capAfter).toBe(capBefore);
    await page.getByRole('link', { name: 'Suivi' }).click();
    const card = page.getByRole('region', { name: 'CA signé' });
    await expect(card).toContainText('15 000');
    await expect(card.getByText('Réel')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Nouveaux clients' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Objectifs quotidiens et hebdomadaires' })).toBeVisible();
  });

  for (const theme of ['clair', 'sombre'] as const) {
    test(`accessibilité des 3 vues (${theme})`, async ({ page }) => {
      await openWithReferenceData(page, { theme });
      for (const v of ['', '?vue=plan', '?vue=historique']) {
        await page.goto(`/#/objectifs${v}`);
        await expect(page.getByRole('heading', { name: 'Objectifs', level: 1 })).toBeVisible();
        await expectNoSeriousViolations(page, `objectifs${v}@${theme}`);
      }
    });
  }
});
