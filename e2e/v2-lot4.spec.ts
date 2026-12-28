/**
 * Lot 4 V2 — Sales Studio : préparation → découverte → offre → brouillon de
 * devis → conclusion, sur données fictives (base en mémoire, aucun envoi).
 */
import { expect, test } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';
import { createStudioOpportunity } from './studioHelpers';

test.describe('Sales Studio (lot 4)', () => {
  test('parcours complet : préparation, découverte, offre, devis, conclusion', async ({ page }) => {
    await openWithReferenceData(page);
    const opp = await createStudioOpportunity(page);
    await page.goto(`/#/opportunites/${opp}/studio`);
    await expect(page.getByRole('heading', { name: 'Site vitrine (exemple)', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Préparer le rendez-vous' }).click();
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${opp}/studio/preparation$`));

    // 1. Préparation : briefing sourcé, liste de préparation.
    await expect(page.getByRole('heading', { name: 'Faits enregistrés' })).toBeVisible();
    await expect(page.getByText('Interlocuteur : Jeanne Exemple (Gérante)')).toBeVisible();
    await expect(page.getByText('— contacts')).toBeVisible();
    await page.getByRole('checkbox', { name: /Briefing relu/ }).check();
    const bar = page.getByRole('navigation', { name: /Étapes Sales Studio/ });
    await expect(bar.getByRole('link', { name: /Préparation/ })).toHaveAttribute('aria-current', 'step');
    await expect(bar.getByText('Présentation')).toBeVisible();

    // 2. Découverte : sauvegarde automatique.
    await bar.getByRole('link', { name: /Découverte/ }).click();
    await page.getByLabel('Besoin exprimé').fill('Être trouvé sur Google à Chalon');
    await page.getByLabel('Interlocuteur décisionnaire').selectOption('oui');
    await page.getByLabel('Échéance').fill('Mars');
    await page.getByLabel('Type de prestation').fill('Site vitrine');
    await page.getByLabel('Budget annoncé par le prospect').fill('1 500 à 2 000 € HT');
    await page.getByRole('button', { name: 'Page d’attente' }).click();
    await expect(page.getByRole('button', { name: 'Page d’attente' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Activité et clientèle cible').fill('Couverture, particuliers (fictif)');
    await expect(bar.getByRole('status')).toHaveText(/Enregistré localement/);
    // Quitter l'étape puis revenir : aucune réponse perdue.
    await bar.getByRole('link', { name: /Préparation/ }).click();
    await bar.getByRole('link', { name: /Découverte/ }).click();
    await expect(page.getByLabel('Besoin exprimé')).toHaveValue('Être trouvé sur Google à Chalon');
    await expect(page.getByLabel('Activité et clientèle cible')).toHaveValue('Couverture, particuliers (fictif)');
    await expect(page.getByRole('button', { name: 'Page d’attente' })).toHaveAttribute('aria-pressed', 'true');
    const saved = await inPage<number>(page, "return (await ctx.db.get('SELECT COUNT(*) AS n FROM sales_discovery_answers')).n");
    expect(saved).toBeGreaterThanOrEqual(7);

    // 3. Offre : catalogue, remise au-delà de la limite (confirmation), mensualité.
    await bar.getByRole('link', { name: /Offre/ }).click();
    await page.getByRole('button', { name: 'Composer une proposition' }).click();
    await page.getByRole('button', { name: /^Ajouter Création de site Internet/ }).first().click();
    await page.getByRole('button', { name: /^Ajouter Maintenance/ }).first().click();
    await page.getByLabel('Remise en pourcentage, Création de site Internet').fill('15');
    await expect(page.getByText(/au-delà de votre limite de 10\s%/)).toBeVisible();
    const sum = page.locator('.v-sum');
    await expect(sum.getByText('Total ponctuel HT')).toBeVisible();
    await expect(sum).toContainText('1\u202f530,00\u00a0€');
    await expect(sum).toContainText('69,00\u00a0€ / mois');
    await page.getByRole('button', { name: 'Confirmer la remise' }).click();
    await page.getByRole('dialog', { name: 'Confirmer la remise ?' }).getByRole('button', { name: 'Confirmer la remise' }).click();
    await expect(page.getByText(/au-delà de votre limite/)).toHaveCount(0);

    // Vue client : aucune information interne ; plein écran un écran.
    await page.getByRole('button', { name: 'Vue client' }).click();
    const client = page.getByTestId('vue-client');
    await expect(client).toContainText('Création de site Internet');
    await expect(client).not.toContainText('limite');
    await expect(client).not.toContainText('Catalogue');
    await page.getByRole('button', { name: 'Afficher en plein écran (un écran)' }).click();
    const mono = page.getByRole('dialog', { name: /mode un écran/ });
    await expect(mono).toBeVisible();
    await expect(page.locator('.ss-mono')).not.toContainText('Notes');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Présentation terminée' })).toBeVisible();
    await page.getByRole('button', { name: /Partage arrêté/ }).click();
    await page.getByRole('button', { name: 'Vue interne' }).click();

    // 4. Brouillon de devis : moteur existant, lié à la session.
    await page.getByRole('button', { name: 'Préparer le devis (brouillon)' }).click();
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${opp}/studio/devis$`));
    const lines = page.getByRole('table', { name: 'Lignes du devis' });
    await expect(lines).toContainText('Création de site Internet');
    await expect(lines).toContainText('15\u00a0%');
    await expect(lines).not.toContainText('Maintenance');
    await expect(page.getByRole('heading', { name: 'Contrôles avant finalisation' })).toBeVisible();
    const q = await inPage<any>(page, "return ctx.db.get('SELECT q.status, q.total_ht_cents, q.sales_session_id, q.opportunity_id FROM quotes q WHERE q.sales_session_id IS NOT NULL')");
    expect(q).toMatchObject({ status: 'brouillon', total_ht_cents: 153000, opportunity_id: opp });

    // 5. Conclusion : relance datée, session terminée puis consultable.
    await page.getByRole('navigation', { name: /Étapes Sales Studio/ }).getByRole('link', { name: /Conclusion/ }).click();
    await expect(page.getByRole('textbox', { name: 'Compte rendu' })).toHaveValue(/Besoin exprimé : Être trouvé sur Google à Chalon\./);
    await page.getByRole('textbox', { name: 'Objections' }).fill('Prix de la maintenance (fictif)');
    await page.getByRole('button', { name: 'Ajouter une relance' }).click();
    await page.getByLabel('Date', { exact: true }).fill('2027-01-07');
    await expect(page.getByText('· 4 critères sur 4')).toBeVisible();
    await page.getByRole('button', { name: 'Terminer la session' }).click();
    await page.getByRole('dialog', { name: 'Terminer la session ?' }).getByRole('button', { name: 'Terminer la session' }).click();
    // Recette P1.3 : un montant proposé non confirmé est demandé explicitement avant la clôture.
    await page.getByRole('dialog', { name: 'Mettre à jour le montant de l’opportunité ?' }).getByRole('button', { name: 'Mettre à jour le montant' }).click();
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${opp}/studio/historique$`));
    expect(await inPage<number>(page, `return (await ctx.db.get('SELECT amount_cents FROM opportunities WHERE id = ?', [${opp}])).amount_cents`)).toBe(153000);
    await expect(page.getByRole('table', { name: 'Sessions Sales Studio' })).toContainText('Terminée');
    await expect(page.getByText('Prix de la maintenance (fictif)')).toBeVisible();
    const act = await inPage<any>(page, "return ctx.db.get(\"SELECT type, due_at, opportunity_id FROM activities WHERE title = 'Relancer'\")");
    expect(act).toEqual({ type: 'relance', due_at: '2027-01-07T09:00:00', opportunity_id: opp });
  });

  test('étapes libres : « Préparer le devis » sans ligne d’offre affiche ce qui manque', async ({ page }) => {
    await openWithReferenceData(page);
    const opp = await createStudioOpportunity(page);
    await inPage(page, "const { startSession } = await import('/src/domain/v2/studio.ts'); await startSession(ctx.db, arg);", opp);
    await page.goto(`/#/opportunites/${opp}/studio/devis`);
    await expect(page.getByText(/Pour préparer le devis, il manque/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Préparer le devis (brouillon)' })).toBeDisabled();
    // Reprise : l'adresse de la session rouvre la dernière étape visitée.
    await page.goto(`/#/opportunites/${opp}/studio`);
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${opp}/studio/devis$`));
  });
});
