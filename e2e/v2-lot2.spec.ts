/**
 * Lot 2 — Prospection (V2) : parcours sur les nouveaux écrans, données
 * fictives, services SIMULÉS (aucune connexion, aucun email réel).
 */
import { expect, test, type Page } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';

/** SMTP configuré (services SIMULÉS), MX fictif, campagne pilote active. */
async function prepareSimulatedSending(page: Page, opts: { lift: boolean }) {
  await inPage(page, `
    const ref = window.__signalDeskDemoData;
    const svc = window.__signalDeskFakeServices;
    const { patchSetting } = await import('/src/domain/settings.ts');
    const { setCampaignStatus } = await import('/src/domain/prospecting/campaigns.ts');
    const { getCandidate } = await import('/src/domain/prospecting/candidates.ts');
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.exemple.invalid', smtp_user: 'contact@signal-digital.invalid', smtp_from: 'contact@signal-digital.invalid' });
    svc.secrets.set('smtp_password', 'fictif');
    if (arg.lift) await patchSetting(ctx.db, 'prospecting', { sending_paused: false, send_spacing_seconds: 0 });
    await setCampaignStatus(ctx.db, ref.pilot.direct, 'active');
    const c = await getCandidate(ctx.db, ref.pilot.ids.D1);
    svc.dns.set('MX ' + c.email.split('@')[1], { records: ['10 mx.'], status: 'ok' });
  `, opts);
}

const mails = (page: Page) => inPage<number>(page, 'return window.__signalDeskFakeServices ? window.__signalDeskFakeServices.mails.length : 0;');
const nameOf = (page: Page, id: number) => inPage<string>(page, `const { getCandidate } = await import('/src/domain/prospecting/candidates.ts'); const { displayName } = await import('/src/domain/prospecting/sirene.ts'); return displayName(await getCandidate(ctx.db, arg));`, id);

test.describe('Lot 2 — Prospection', () => {
  test('trois vues, bandeau de suspension, ancienne interface accessible', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/prospection');
    const tabs = page.getByRole('navigation', { name: 'Vues du module Prospection' });
    await expect(tabs.getByRole('link')).toHaveText(['Campagnes', 'Pistes', 'Performances']);
    await expect(page.getByTestId('suspension-banner')).toContainText('Envois de prospection suspendus');
    await expect(page.locator('body')).not.toContainText(/tourn[ée]e/i);
    await page.getByRole('link', { name: 'Ancienne interface' }).click();
    await expect(page).toHaveURL(/#\/prospection\/ancienne$/);
    await expect(page.locator('.v-legacy')).toContainText('Ancienne interface');
    await page.goto('/#/agent?onglet=prospects');
    await expect(page).toHaveURL(/#\/prospection\/pistes$/);
  });

  test('création d’une campagne (brouillon) puis activation confirmée qui rappelle la suspension', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/prospection');
    await page.getByRole('button', { name: 'Nouvelle campagne' }).click();
    await page.getByLabel('Nom de la campagne').fill('Couvreurs Côte-d’Or (fictive)');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.getByRole('alert')).toContainText('Choisissez au moins un segment');
    await page.getByRole('checkbox', { name: /Couvreurs/ }).check();
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.getByText('Brouillon (rien n’est recherché ni envoyé)')).toBeVisible();
    await page.getByRole('button', { name: 'Créer la campagne (brouillon)' }).click();
    await expect(page).toHaveURL(/#\/prospection\/campagnes\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Couvreurs Côte-d’Or (fictive)');
    await expect(page.locator('.v-ph .v-pill').first()).toHaveText('Brouillon');
    await page.getByRole('button', { name: 'Activer', exact: true }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('SUSPENDUS');
    await dlg.getByRole('button', { name: 'Activer la campagne' }).click();
    await expect(page.locator('.v-ph .v-pill').first()).toHaveText('Active');
    // Suspension de la campagne : un clic, sans confirmation.
    await page.getByRole('button', { name: 'Suspendre' }).click();
    await expect(page.locator('.v-ph .v-pill').first()).toHaveText('Suspendue');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Entonnoir : chaque taux avec son dénominateur, jamais « Délivrés ».
    await expect(page.getByTestId('funnel-acceptes')).toContainText('Acceptés par le serveur');
    await expect(page.locator('main, body').first()).not.toContainText(/Délivrés\s*\d/);
  });

  test('campagne « Autre activité » : codes NAF saisis librement, contrôlés puis enregistrés', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/prospection/campagnes/nouvelle');
    await page.getByLabel('Nom de la campagne').fill('Photographes (fictive)');
    await page.getByRole('checkbox', { name: /Autre activité/ }).check();
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.getByRole('alert')).toContainText('donnez-lui un nom');
    await page.getByLabel('Nom de l’activité').fill('Photographes');
    await page.getByLabel('Codes d’activité (NAF)').fill('7420z');
    await page.getByLabel(/Mot du nom/).fill('photo');
    await page.screenshot({ path: test.info().outputPath('autre-activite.png'), fullPage: true });
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.getByText('Autre : Photographes')).toBeVisible();
    await page.getByRole('button', { name: 'Créer la campagne (brouillon)' }).click();
    await expect(page).toHaveURL(/#\/prospection\/campagnes\/\d+$/);
    const saved = await inPage<{ codes: string[]; keyword: string }>(page, `const { listCampaigns } = await import('/src/domain/prospecting/campaigns.ts'); return (await listCampaigns(ctx.db)).find((c) => c.name === 'Photographes (fictive)').custom_segment;`);
    expect(saved).toMatchObject({ codes: ['74.20Z'], keyword: 'photo' });
  });

  test('revue d’une piste dans le panneau, validation et approbation du premier message (envoi bloqué)', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    const name = await nameOf(page, ref.pilot.ids.D1);
    await page.goto('/#/prospection/pistes');
    await expect(page.getByTestId('pistes-count')).toContainText('à valider');
    await page.getByRole('link', { name }).click();
    await expect(page).toHaveURL(new RegExp(`#/prospection/pistes/${ref.pilot.ids.D1}$`));
    const panel = page.getByTestId('piste-panel');
    await expect(panel.getByRole('heading', { level: 2, name })).toBeVisible();
    await expect(panel.locator('.v-tag-ev.fact').first()).toHaveText('Fait vérifié');
    await expect(panel.getByText('Vitesse du site : aucune mesure disponible')).toBeVisible();
    await expect(panel).not.toContainText('Score V1');
    // La liste reste visible : aucune navigation hors de l'écran Pistes.
    await expect(page.getByRole('table', { name: 'Pistes' })).toBeVisible();
    await panel.getByRole('button', { name: 'Valider la piste' }).click();
    await expect(panel.getByTestId('message-state')).toHaveText('À approuver');
    await expect(panel.getByTestId('guard-ok')).toBeVisible();
    // La piste suivante n'est proposée qu'après approbation ou report.
    await expect(panel.getByRole('button', { name: 'Passer à la suivante' })).toBeDisabled();
    await panel.getByRole('button', { name: /^Approuver/ }).click();
    await expect(page.getByText('Message approuvé · placé dans la file d’envoi, non envoyé').first()).toBeVisible();
    await expect(page).not.toHaveURL(new RegExp(`#/prospection/pistes/${ref.pilot.ids.D1}$`));
    // Retour sur la piste : en file, envoi bloqué par la suspension.
    await page.goto(`/#/prospection/pistes/${ref.pilot.ids.D1}?statut=validees`);
    await panel.getByRole('tab', { name: 'Premier message' }).click();
    await expect(panel.getByTestId('message-state')).toHaveText('En file d’envoi');
    await expect(panel.getByTestId('send-blocked')).toContainText('suspendus');
    await expect(panel.getByRole('button', { name: 'Envoyer…' })).toHaveCount(0);
    expect(await mails(page)).toBe(0);
  });

  test('suspension ⇒ aucun envoi ; levée : l’envoi reste déclenché par vous (services simulés)', async ({ page }) => {
    const ref = await openWithReferenceData(page, { fakeServices: true });
    await prepareSimulatedSending(page, { lift: false });
    await page.goto(`/#/prospection/pistes/${ref.pilot.ids.D1}`);
    const panel = page.getByTestId('piste-panel');
    await panel.getByRole('button', { name: 'Valider la piste' }).click();
    await panel.getByRole('button', { name: /^Approuver/ }).click();
    await expect(page.getByText('Message approuvé').first()).toBeVisible();
    await page.goto(`/#/prospection/pistes/${ref.pilot.ids.D1}?statut=validees`);
    await panel.getByRole('tab', { name: 'Premier message' }).click();
    await expect(panel.getByTestId('send-blocked')).toContainText('suspendus');
    await expect(panel.getByRole('button', { name: 'Envoyer…' })).toHaveCount(0);
    const err = await inPage<string>(page, `
      const { firstEmailOf } = await import('/src/domain/v2/prospection.ts');
      const { sendDraftBySmtp } = await import('/src/domain/prospecting/smtp.ts');
      const d = await firstEmailOf(ctx.db, arg);
      try { await sendDraftBySmtp(ctx, d.id, { skipSpacing: true }); return 'envoyé'; } catch (e) { return String(e && e.message || e); }
    `, ref.pilot.ids.D1);
    expect(err).toMatch(/suspendu/i);
    expect(await mails(page)).toBe(0);
    // Levée de la suspension (Paramètres, confirmation) puis envoi explicite.
    await page.goto('/#/parametres/prospection');
    // Seuil, exclusions et statistiques affichés ; aucune adresse bloquée dans les données fictives.
    await expect(page.getByTestId('distribution-card')).toContainText('Règle de suspension automatique');
    await expect(page.getByTestId('distribution-card')).toContainText('Aucune adresse exclue ni en quarantaine');
    await page.getByTestId('toggle-suspension').click();
    await expect(page.getByRole('dialog')).toContainText('Le seuil d’échecs repart de zéro');
    await page.getByRole('dialog').getByRole('button', { name: 'Lever la suspension' }).click();
    await expect(page.getByTestId('suspension-banner')).toHaveCount(0);
    await inPage(page, `const { patchSetting } = await import('/src/domain/settings.ts'); await patchSetting(ctx.db, 'prospecting', { send_spacing_seconds: 0 });`);
    await page.goto(`/#/prospection/pistes/${ref.pilot.ids.D1}?statut=validees`);
    await panel.getByRole('tab', { name: 'Premier message' }).click();
    // Adresse saisie sans source : « Non vérifiée » ; confirmation avec la source avant tout envoi.
    await expect(panel.getByTestId('send-blocked')).toContainText('Adresse non vérifiée');
    await panel.getByRole('button', { name: 'Confirmer l’adresse' }).first().click();
    await page.getByRole('dialog').getByLabel('Où avez-vous trouvé cette adresse ?').fill('page Contact du site (fictif)');
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmer' }).click();
    await expect(panel.getByText('Confirmée par vous').first()).toBeVisible();
    await panel.getByRole('button', { name: 'Envoyer…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByText('Email accepté par le serveur d’envoi').first()).toBeVisible();
    expect(await mails(page)).toBe(1);
  });

  test('doublon : validation refusée tant qu’il n’est pas résolu, « Rattacher » ne crée aucune entreprise ; exclusion avec motif', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    const companyId = await inPage<number>(page, `const { createCompany } = await import('/src/domain/companies.ts'); return createCompany(ctx.db, { name: 'Homonyme Exemple', kind: 'prospect', siren: '900000001' });`);
    const count = () => inPage<number>(page, `return (await ctx.db.get('SELECT COUNT(*) AS n FROM companies')).n;`);
    const before = await count();
    await page.goto(`/#/prospection/pistes/${ref.pilot.ids.D1}`);
    const panel = page.getByTestId('piste-panel');
    await expect(panel.getByTestId('dup-box')).toContainText('Doublon possible : à résoudre avant validation');
    await expect(panel.getByRole('button', { name: 'Valider la piste' })).toBeDisabled();
    await panel.getByRole('button', { name: 'Rattacher à Homonyme Exemple' }).click();
    await panel.getByRole('button', { name: 'Valider la piste' }).click();
    await expect(page.getByText(/rattachée à l’entreprise existante/).first()).toBeVisible();
    expect(await count()).toBe(before);
    expect(await inPage<number>(page, `const { getCandidate } = await import('/src/domain/prospecting/candidates.ts'); return (await getCandidate(ctx.db, arg)).company_id;`, ref.pilot.ids.D1)).toBe(companyId);

    // Exclure : motif obligatoire.
    const d2 = await nameOf(page, ref.pilot.ids.D2);
    await page.goto(`/#/prospection/pistes/${ref.pilot.ids.D2}`);
    await panel.getByRole('button', { name: 'Exclure…' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('button', { name: 'Exclure' })).toBeDisabled();
    await dlg.getByRole('textbox').fill('Hors zone (exemple)');
    await dlg.getByRole('button', { name: 'Exclure' }).click();
    await expect(page.getByText('Piste exclue').first()).toBeVisible();
    await page.goto('/#/prospection/pistes');
    await expect(page.getByRole('table', { name: 'Pistes' })).not.toContainText(d2);
  });

  test('sélection et validation par lot : seules les pistes éligibles, filtres respectés', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    await page.goto(`/#/prospection/pistes?campagne=${ref.pilot.direct}`);
    const count = page.getByTestId('pistes-count');
    await expect(count).toContainText('Pilote — artisans Bourgogne');
    await page.getByRole('checkbox', { name: 'Sélectionner toutes les pistes validables affichées' }).check();
    const bulk = page.getByRole('region', { name: 'Sélection' });
    await expect(bulk).toContainText('validable');
    await bulk.getByRole('button', { name: /^Valider \d+ piste/ }).click();
    await expect(page.getByText(/piste\(s\) validée\(s\)/).first()).toBeVisible();
    const blockedStillOpen = await inPage<number>(page, `return (await ctx.db.get("SELECT COUNT(*) AS n FROM prospect_candidates WHERE id = ? AND company_id IS NULL", [arg])).n;`, ref.pilot.ids.D8);
    expect(blockedStillOpen).toBe(1);
    // Filtre « Sans campagne (historique) ».
    await page.getByLabel('Campagne').selectOption('sans');
    await expect(count).toContainText('Sans campagne (historique)');
  });

  test('performances : taux avec dénominateur et période, registre des oppositions', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/prospection/performances');
    await expect(page.getByTestId('funnel-validees')).toContainText('/');
    await expect(page.getByText(/^Période : du \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
    await page.getByLabel('Valeur').fill('contact@opposition-exemple.invalid');
    await page.getByRole('button', { name: 'Ajouter l’opposition' }).click();
    await expect(page.getByRole('table', { name: 'Oppositions enregistrées' })).toContainText('contact@opposition-exemple.invalid');
  });
});
