/**
 * Espace LinkedIn — accessibilité (axe-core, WCAG 2.1 A/AA) : zéro violation critique
 * ou sérieuse sur les trois vues et la saisie des actions, thèmes clair et sombre.
 */
import { expect, test, type Page } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';

async function seed(page: Page) {
  await inPage(page, `
    const li = await import('/src/domain/prospecting/linkedin.ts');
    const posts = await import('/src/domain/prospecting/linkedinPosts.ts');
    const day = li.localStamp().slice(0, 10);
    const stages = [
      ['Invitation Exemple', { invitation: day }],
      ['Acceptee Exemple', { invitation: day, acceptation: day }],
      ['Message Exemple', { invitation: day, message: day }],
    ];
    for (const [name, steps] of stages) await li.addLinkedInProspect(ctx.db, { name, url: 'https://www.linkedin.com/in/' + name.split(' ')[0].toLowerCase(), sector: 'Plomberie', steps });
    const r = await li.addLinkedInProspect(ctx.db, { name: 'Reponse Exemple', url: 'https://www.linkedin.com/in/reponse', steps: { invitation: day, message: day } });
    await li.recordLinkedIn(ctx.db, r, { kind: 'message_recu', sentiment: 'positive' });
    await li.setNeed(ctx.db, r, day);
    const n = await li.addLinkedInProspect(ctx.db, { name: 'Negatif Exemple', url: 'https://www.linkedin.com/in/negatif', steps: { invitation: day, message: day } });
    await li.recordLinkedIn(ctx.db, n, { kind: 'message_recu', sentiment: 'negative' });
    const c = await li.addLinkedInProspect(ctx.db, { name: 'Client Exemple', url: 'https://www.linkedin.com/in/client' });
    await li.recordLinkedIn(ctx.db, c, { kind: 'rdv' });
    await li.recordLinkedIn(ctx.db, c, { kind: 'client', amount_cents: 90000 });
    const p = await posts.addPost(ctx.db, { published_on: day, subject: 'Publication fictive', format: 'image' });
    await posts.addMetrics(ctx.db, p, { checkpoint: 'autre', measured_on: day, impressions: 120, reactions: 4 });
  `);
}

for (const theme of ['clair', 'sombre'] as const) {
  test(`LinkedIn : vue d’ensemble, prospects, saisie, publications (${theme})`, async ({ page }) => {
    await openWithReferenceData(page, { theme });
    await seed(page);
    await page.goto('/#/prospection/linkedin');
    await expect(page.getByTestId('linkedin-today')).toBeVisible();
    await expectNoSeriousViolations(page, `linkedin-ensemble@${theme}`);
    await page.goto('/#/prospection/linkedin?vue=prospects');
    await expect(page.getByRole('table', { name: 'Prospects suivis sur LinkedIn' })).toBeVisible();
    await expectNoSeriousViolations(page, `linkedin-prospects@${theme}`);
    await page.getByRole('row', { name: /Reponse Exemple/ }).getByRole('button', { name: 'Saisir' }).click();
    await expect(page.getByTestId('linkedin-actions')).toBeVisible();
    await expectNoSeriousViolations(page, `linkedin-saisie@${theme}`);
    await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).last().click();
    await page.getByRole('button', { name: 'Ajouter un prospect' }).click();
    await expectNoSeriousViolations(page, `linkedin-ajout@${theme}`);
    await page.keyboard.press('Escape');
    await page.goto('/#/prospection/linkedin?vue=publications');
    await expect(page.getByRole('table', { name: 'Publications LinkedIn' })).toBeVisible();
    await expectNoSeriousViolations(page, `linkedin-publications@${theme}`);
  });
}
