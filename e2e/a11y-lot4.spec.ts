/** Lot 4 V2 — accessibilité des écrans Sales Studio (deux thèmes) : zéro violation critique ou sérieuse. */
import { expect, test } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';
import { createStudioOpportunity } from './studioHelpers';

const THEMES = ['clair', 'sombre'] as const;

for (const theme of THEMES) {
  test.describe(`accessibilité Sales Studio (${theme})`, () => {
    test('écran de démarrage, étapes, vue client, plein écran et historique', async ({ page }) => {
      await openWithReferenceData(page, { theme });
      const opp = await createStudioOpportunity(page);
      await page.goto(`/#/opportunites/${opp}/studio`);
      await expect(page.getByRole('button', { name: 'Préparer le rendez-vous' })).toBeVisible();
      await expectNoSeriousViolations(page, `studio-demarrage@${theme}`);

      await page.getByRole('button', { name: 'Préparer le rendez-vous' }).click();
      await expect(page.getByRole('navigation', { name: /Étapes Sales Studio/ })).toBeVisible();
      await inPage(page, `
        const st = await import('/src/domain/v2/studio.ts');
        const of = await import('/src/domain/v2/studioOffer.ts');
        const s = await st.activeSession(ctx.db, arg);
        await st.saveAnswer(ctx.db, s.id, 'fixe.need', 'Site vitrine (fictif)');
        await st.saveAnswer(ctx.db, s.id, 'presence', JSON.stringify(['Page d’attente']));
        const cat = await of.offerCatalog(ctx.db);
        const lines = [of.lineFromCatalog(cat.find((c) => !c.recurring)), of.lineFromCatalog(cat.find((c) => c.recurring))];
        lines[0].discount_bp = 1500;
        const id = await of.createOfferConfig(ctx.db, s.id, { lines });
        await of.confirmDiscount(ctx.db, id);
        await of.prepareQuoteDraft(ctx.db, s.id);
      `, opp);
      for (const step of ['preparation', 'decouverte', 'offre', 'devis', 'conclusion']) {
        await page.goto(`/#/opportunites/${opp}/studio/${step}`);
        await expect(page.getByRole('navigation', { name: /Étapes Sales Studio/ })).toBeVisible();
        await expect(page.locator('.v-skel')).toHaveCount(0);
        await expectNoSeriousViolations(page, `studio-${step}@${theme}`);
      }
      await page.goto(`/#/opportunites/${opp}/studio/offre?vue=client`);
      await expect(page.getByTestId('vue-client')).toBeVisible();
      await expectNoSeriousViolations(page, `studio-vue-client@${theme}`);
      await page.getByRole('button', { name: 'Afficher en plein écran (un écran)' }).click();
      await expect(page.getByRole('dialog', { name: /mode un écran/ })).toBeVisible();
      await expectNoSeriousViolations(page, `studio-un-ecran@${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: 'Présentation terminée' })).toBeVisible();
      await expectNoSeriousViolations(page, `studio-un-ecran-fin@${theme}`);
      await page.getByRole('button', { name: /Partage arrêté/ }).click();

      await page.goto(`/#/opportunites/${opp}/studio/historique`);
      await expect(page.getByRole('table', { name: 'Sessions Sales Studio' })).toBeVisible();
      await expectNoSeriousViolations(page, `studio-historique@${theme}`);
    });
  });
}
