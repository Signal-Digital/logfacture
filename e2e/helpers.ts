import { expect, type Page } from '@playwright/test';
import type { ReferenceDataset } from '../tests/fixtures/reference-dataset';

/** Mercredi 23/12/2026, 10 h (jour et heure ouvrés) : même horloge que les tests unitaires du pilote. */
export const REFERENCE_NOW = new Date('2026-12-23T10:00:00');

/**
 * Ouvre Signal Desk en mode démonstration avec le jeu de données fictif de
 * référence. Option `fakeServices` : services connectés SIMULÉS (aucune connexion).
 */
export async function openWithReferenceData(page: Page, opts: { fakeServices?: boolean } = {}): Promise<ReferenceDataset> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Aucune requête hors du serveur local de développement.
  await page.route(/^(?!http:\/\/127\.0\.0\.1:1420\/)(?!data:)(?!blob:).*/, (route) => route.abort());
  await page.clock.setFixedTime(REFERENCE_NOW);
  await page.addInitScript((fake) => {
    (window as any).__signalDeskDemoSeed = async (ctx: any) => {
      const { seedReferenceDataset } = await import('/tests/fixtures/reference-dataset.ts' as string);
      const ref = await seedReferenceDataset(ctx.db);
      if (fake) {
        const { fakeServices } = await import('/tests/fakeServices.ts' as string);
        const svc = fakeServices();
        ctx.services = svc;
        (window as any).__signalDeskFakeServices = svc;
      }
      return ref;
    };
  }, !!opts.fakeServices);
  await page.goto('/#/');
  await expect(page.locator('.topbar')).toBeVisible({ timeout: 30_000 });
  expect(errors, 'erreurs JavaScript').toEqual([]);
  return page.evaluate(() => (window as any).__signalDeskDemoData);
}

/** Exécute une fonction métier dans la page, sur la base de démonstration. */
export async function inPage<T>(page: Page, fn: string, arg?: unknown): Promise<T> {
  return page.evaluate(async ({ fn, arg }) => {
    const ctx = (window as any).__signalDeskDemo.ctx;
    // eslint-disable-next-line no-new-func
    const f = new Function('ctx', 'arg', `return (async () => { ${fn} })()`);
    return f(ctx, arg);
  }, { fn, arg });
}

export async function closeCelebration(page: Page): Promise<void> {
  const c = page.getByRole('dialog', { name: 'Félicitations' });
  if (await c.isVisible().catch(() => false)) await page.keyboard.press('Escape');
}
