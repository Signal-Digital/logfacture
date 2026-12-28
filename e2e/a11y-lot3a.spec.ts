/**
 * Lot 3a V2 — accessibilité de la Messagerie et de l'Accueil (axe-core, WCAG 2.1 A/AA) :
 * zéro violation critique ou sérieuse, thèmes clair et sombre, avec des
 * données (réponse reçue, message à approuver, appel, rendez-vous du jour).
 */
import { expect, test, type Page } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';

async function seed(page: Page): Promise<{ reply: number; draft: number }> {
  return inPage(page, `
    const ref = window.__signalDeskDemoData;
    const svc = window.__signalDeskFakeServices;
    const { patchSetting } = await import('/src/domain/settings.ts');
    const { syncInbox } = await import('/src/domain/prospecting/inbox.ts');
    const { generateDrafts } = await import('/src/domain/prospecting/candidates.ts');
    await patchSetting(ctx.db, 'email', { imap_enabled: true, imap_host: 'imap.exemple.invalid', smtp_user: 'contact@signal-digital.exemple' });
    svc.secrets.set('smtp_password', 'fictif');
    const c = await ctx.db.get('SELECT email FROM prospect_candidates WHERE id = ?', [ref.pilot.ids.D9]);
    svc.inbox.push({ uid: 9, message_id: '<a11y-9@exemple.invalid>', from: c.email, subject: 'Re: votre site', date: '2026-12-23T08:12:00',
      in_reply_to: '', references: '', auto_submitted: '', content_type: 'text/plain', text: 'Bonjour, oui ça m’intéresse. Pouvez-vous m’appeler jeudi en fin de matinée ?' });
    await syncInbox(ctx);
    await generateDrafts(ctx.db, ref.pilot.ids.D1);
    return { reply: ref.pilot.ids.D9, draft: ref.pilot.ids.D1 };
  `);
}

const THEMES = ['clair', 'sombre'] as const;

test.describe('Lot 3a — accessibilité (aucune violation critique ou sérieuse)', () => {
  for (const theme of THEMES) {
    test(`Accueil et Messagerie (${theme})`, async ({ page }) => {
      await openWithReferenceData(page, { fakeServices: true, theme });
      const ids = await seed(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'sombre' ? 'dark' : 'light');

      await page.goto('/#/messagerie');
      // La Messagerie doit être affichée avant de revenir à l'Accueil : sur un serveur de développement
      // à froid, son module se charge lentement et l'Accueil, resté monté, n'aurait pas relu ses données.
      await expect(page.getByRole('heading', { level: 1, name: 'Messagerie' })).toBeVisible({ timeout: 30_000 });
      await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Accueil' }).click();
      await expect(page.getByTestId('accueil-priorites')).toBeVisible({ timeout: 30_000 }); // premier chargement des modules (serveur de développement)
      await expectNoSeriousViolations(page, `accueil@${theme}`);

      await page.goto(`/#/messagerie?file=reponses&fil=p${ids.reply}`);
      await expect(page.getByRole('region', { name: 'Conversation', exact: true }).getByRole('heading', { name: 'Charpente Exemple' })).toBeVisible();
      await expectNoSeriousViolations(page, `messagerie-reponse@${theme}`);

      // Formulaire de rendez-vous et menu « Reporter » ouverts.
      await page.getByRole('button', { name: 'Créer le rendez-vous' }).click();
      await expect(page.getByRole('form', { name: 'Créer le rendez-vous' })).toBeVisible();
      await expectNoSeriousViolations(page, `messagerie-rdv@${theme}`);
      await page.getByRole('button', { name: /^Reporter/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expectNoSeriousViolations(page, `messagerie-reporter@${theme}`);
      await page.keyboard.press('Escape');

      await page.goto(`/#/messagerie?file=a_approuver&fil=p${ids.draft}`);
      await expect(page.getByRole('region', { name: 'Message préparé' })).toBeVisible();
      await expectNoSeriousViolations(page, `messagerie-a-approuver@${theme}`);

      await page.goto(`/#/messagerie?file=appels&fil=p${ids.draft}`);
      await expect(page.getByRole('region', { name: 'Appel à passer' })).toBeVisible();
      await expectNoSeriousViolations(page, `messagerie-appels@${theme}`);
    });
  }
});
