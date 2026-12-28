/**
 * Lot 0 — accessibilité (axe-core) sur les écrans principaux de la 0.13.
 * Seuil d'échec : toute violation « critical » ou « serious » nouvelle par
 * rapport à la référence e2e/a11y-baseline.json (état mesuré de la 0.13).
 * La référence ne peut que baisser : les lots suivants corrigent l'existant.
 * Mise à jour volontaire : UPDATE_A11Y_BASELINE=1 npm run test:e2e -- a11y
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openWithReferenceData } from './helpers';

const BASELINE = fileURLToPath(new URL('./a11y-baseline.json', import.meta.url));
type Baseline = Record<string, Record<string, number>>;
const baseline: Baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const measured: Baseline = {};

const SCREENS: [string, (r: any) => string][] = [
  ['tableau-de-bord', () => '/#/tableau-de-bord'],
  ['entreprises', () => '/#/entreprises'],
  ['pipeline', () => '/#/pipeline'],
  ['devis', () => '/#/devis'],
  ['devis-detail', (r) => `/#/devis/${r.quoteAccepted}`],
  ['factures', () => '/#/factures'],
  ['facture-detail', (r) => `/#/factures/${r.invoicePartial}`],
  ['paiements', () => '/#/paiements'],
  ['agent-campagnes', (r) => `/#/prospection/ancienne?onglet=campagnes&campagne=${r.pilot.direct}`],
  ['agent-prospect', (r) => `/#/prospection/ancienne/pistes/${r.pilot.ids.D1}`],
  ['parametres', () => '/#/parametres'],
  // Écrans et vues de la V2 (seuil : zéro violation critique ou sérieuse).
  ['v2-accueil', () => '/#/accueil'],
  ['v2-objectifs', () => '/#/objectifs'],
  ['v2-messagerie', () => '/#/messagerie'],
  ['v2-clients', () => '/#/clients'],
  ['v2-finances-rapports', () => '/#/finances/rapports'],
  ['v2-parametres-prospection', () => '/#/parametres/prospection'],
  ['v2-parametres-diagnostics', () => '/#/parametres/diagnostics'],
  ['v2-palette', () => '/#/accueil?palette=1'],
];
const THEMES = ['clair', 'sombre'] as const;

test.describe('accessibilité (axe-core, seuil : aucune nouvelle violation critique ou sérieuse)', () => {
  for (const theme of THEMES) for (const [screen, url] of SCREENS) {
    const name = theme === 'clair' ? screen : `${screen}@sombre`;
    test(`écran ${name}`, async ({ page }) => {
      const ref = await openWithReferenceData(page, { theme });
      await page.goto(url(ref));
      await page.waitForLoadState('networkidle');
      if (screen === 'v2-palette') {
        await page.getByRole('button', { name: /Rechercher, aller à, créer/ }).click();
        await page.getByRole('combobox', { name: 'Rechercher ou lancer une commande' }).fill('exemple');
        await expect(page.getByRole('option').first()).toBeVisible();
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'sombre' ? 'dark' : 'light');
      await page.waitForTimeout(300);
      const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const counts: Record<string, number> = {};
      for (const v of res.violations) if (v.impact === 'critical' || v.impact === 'serious') counts[v.id] = v.nodes.length;
      measured[name] = counts;
      if (process.env.UPDATE_A11Y_BASELINE) return;
      const allowed = baseline[name] ?? {};
      const regressions = Object.entries(counts).filter(([id, n]) => n > (allowed[id] ?? 0)).map(([id, n]) => `${id} : ${n} élément(s), référence ${allowed[id] ?? 0}`);
      expect(regressions, `nouvelles violations sur ${name}`).toEqual([]);
    });
  }
  test.afterAll(() => {
    if (process.env.UPDATE_A11Y_BASELINE) writeFileSync(BASELINE, JSON.stringify({ ...baseline, ...measured }, null, 2) + '\n');
  });
});
