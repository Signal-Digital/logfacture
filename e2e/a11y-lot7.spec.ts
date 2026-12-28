/** Lot 7 — accessibilité des écrans Facturation et Finances (zéro violation critique ou sérieuse, thèmes clair et sombre). */
import { expect, test } from '@playwright/test';
import { expectNoSeriousViolations } from './a11yCheck';
import { inPage, openWithReferenceData } from './helpers';

for (const theme of ['clair', 'sombre'] as const) {
  test.describe(`accessibilité lot 7 — thème ${theme}`, () => {
    test('listes, fiches, transformation, paiement', async ({ page }) => {
      const ref = await openWithReferenceData(page, { theme });
      for (const [name, url] of [
        ['devis', '/#/facturation/devis'],
        ['fiche devis', `/#/facturation/devis/${ref.quoteAccepted}`],
        ['factures', '/#/facturation/factures'],
        ['fiche facture', `/#/facturation/factures/${ref.invoicePartial}`],
      ] as const) {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expectNoSeriousViolations(page, `${name} (${theme})`);
      }
      await page.goto(`/#/facturation/devis/${ref.quoteAccepted}`);
      await page.getByRole('button', { name: 'Facturer' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoSeriousViolations(page, `transformation (${theme})`);
      await page.keyboard.press('Escape');
      await page.goto(`/#/facturation/factures/${ref.invoicePartial}`);
      await page.getByRole('button', { name: 'Enregistrer un paiement' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoSeriousViolations(page, `paiement (${theme})`);
    });

    test('relance préparée, finances, trésorerie, micro-entreprise', async ({ page }) => {
      await openWithReferenceData(page, { theme });
      await inPage(page, `
        const { saveExpense, addCashSnapshot } = await import('/src/domain/v2/finances.ts');
        await saveExpense(ctx.db, { date: '2026-12-05', label: 'Logiciel fictif', amount_cents: 9700, category: 'Hébergement et logiciels', recurring: 'mensuel' });
        await addCashSnapshot(ctx.db, { date: '2026-11-30', balance_cents: 310690 });
        await addCashSnapshot(ctx.db, { date: '2026-12-22', balance_cents: 431250 });
      `);
      for (const [name, url] of [['finances', '/#/finances'], ['trésorerie', '/#/finances/tresorerie'], ['micro-entreprise', '/#/finances/micro-entreprise']] as const) {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expectNoSeriousViolations(page, `${name} (${theme})`);
      }
      await page.goto('/#/finances');
      await page.getByRole('button', { name: 'Ajouter une dépense' }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoSeriousViolations(page, `dépense (${theme})`);
      await page.keyboard.press('Escape');
      // Relance : facture échue (horloge avancée après l'échéance).
      await page.clock.setFixedTime(new Date('2027-02-12T10:00:00'));
      await page.goto('/#/facturation/factures');
      await expect(page.getByRole('region', { name: 'À relancer' })).toBeVisible();
      await expectNoSeriousViolations(page, `factures à relancer (${theme})`);
      await page.getByRole('region', { name: 'À relancer' }).getByRole('link').first().click();
      await expect(page.getByLabel('Message')).toBeVisible();
      await expectNoSeriousViolations(page, `relance préparée (${theme})`);
    });
  });
}
