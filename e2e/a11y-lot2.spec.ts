/** Lot 2 — accessibilité des nouveaux écrans Prospection (thèmes clair et sombre). */
import { expect, test, type Page } from '@playwright/test';
import { expectNoSeriousViolations } from './a11yCheck';
import { inPage, openWithReferenceData } from './helpers';
import type { ReferenceDataset } from '../tests/fixtures/reference-dataset';

type Screen = [string, (r: ReferenceDataset) => string, ((p: Page) => Promise<void>)?];

const SCREENS: Screen[] = [
  ['S-20 campagnes', () => '/#/prospection'],
  ['S-21 assistant (étape 1)', () => '/#/prospection/campagnes/nouvelle'],
  ['S-21 assistant (récapitulatif)', () => '/#/prospection/campagnes/nouvelle', async (p) => {
    await p.getByLabel('Nom de la campagne').fill('Campagne fictive');
    await p.getByRole('checkbox', { name: /Couvreurs/ }).check();
    for (let i = 0; i < 4; i++) await p.getByRole('button', { name: 'Suivant' }).click();
  }],
  ['S-22 fiche campagne', (r) => `/#/prospection/campagnes/${r.pilot.direct}`],
  ['S-23 pistes', () => '/#/prospection/pistes'],
  ['S-24 panneau piste (analyse)', (r) => `/#/prospection/pistes/${r.pilot.ids.D1}`],
  ['S-24 panneau piste (doublon, blocage)', (r) => `/#/prospection/pistes/${r.pilot.ids.D8}`],
  ['S-24 panneau piste (premier message)', (r) => `/#/prospection/pistes/${r.pilot.ids.D1}`, async (p) => {
    await p.getByTestId('piste-panel').getByRole('button', { name: 'Valider la piste' }).click();
    await expect(p.getByTestId('message-state')).toHaveText('À approuver');
  }],
  ['S-25 performances', () => '/#/prospection/performances'],
  ['S-B1 paramètres prospection', () => '/#/parametres/prospection'],
  ['S-B4 diagnostics', () => '/#/parametres/diagnostics'],
];

for (const theme of ['clair', 'sombre'] as const) {
  test.describe(`accessibilité Lot 2 — thème ${theme}`, () => {
    for (const [name, url, prepare] of SCREENS) {
      test(name, async ({ page }) => {
        const ref = await openWithReferenceData(page, { theme });
        if (name.includes('doublon')) {
          await inPage(page, `const { createCompany } = await import('/src/domain/companies.ts'); const { getCandidate } = await import('/src/domain/prospecting/candidates.ts'); const c = await getCandidate(ctx.db, arg); await createCompany(ctx.db, { name: 'Homonyme Exemple', kind: 'prospect', siren: c.siren });`, ref.pilot.ids.D8);
          await page.goto(url(ref));
          await expect(page.getByTestId('dup-box')).toBeVisible();
        }
        await page.goto(url(ref));
        await expect(page.locator('h1').first()).toBeVisible();
        if (prepare) await prepare(page);
        await expectNoSeriousViolations(page, `${name} (${theme})`);
      });
    }
  });
}
