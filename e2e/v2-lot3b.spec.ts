/**
 * Lot 3b V2 — Opportunités et Clients (données fictives, base en mémoire) :
 * déplacement d'une carte au clavier avec confirmation (AC-OPP-15), fiche
 * opportunité, « Gagnée » → projet créé (AC-OPP-08), « Perdue » avec motif
 * (AC-OPP-07), liste et prévisions honnêtes (AC-OPP-02, 05), liste unique des
 * relations et fiche à 5 onglets (AC-CLI-01, 02).
 */
import { expect, test, type Page } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';

async function seedDeals(page: Page, companyId: number) {
  return inPage<{ known: number; unknown: number }>(page, `
    const m = await import('/src/domain/v2/opportunities.ts');
    const { listStages } = await import('/src/domain/pipeline.ts');
    const st = await listStages(ctx.db);
    const contact = st.find((s) => s.status_key === 'contacte').id;
    const known = await m.createDeal(ctx.db, { company_id: arg, title: 'Refonte vitrine (exemple)', amount_cents: 149000, stage_id: contact, expected_close_date: '2027-01-15' });
    const unknown = await m.createDeal(ctx.db, { company_id: arg, title: 'Fiche Google (exemple)', amount_cents: null, stage_id: contact });
    return { known, unknown };
  `, companyId);
}

test.describe('Opportunités (V2)', () => {
  test('aucune opportunité automatique ; une carte change d’étape au clavier, avec confirmation, et c’est historisé', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    // Le jeu de référence crée un prospect : aucune opportunité n'en résulte (AC-OPP-01).
    expect(await inPage<number>(page, 'return (await ctx.db.get("SELECT COUNT(*) AS n FROM opportunities")).n')).toBe(0);
    const ids = await seedDeals(page, ref.companies.plombier);
    await page.goto('/#/opportunites');
    await expect(page.getByRole('heading', { level: 1, name: 'Opportunités' })).toBeVisible();
    await expect(page.getByText('1 sans montant').first()).toBeVisible();
    const card = page.getByRole('link', { name: /Refonte vitrine \(exemple\)/ });
    await card.focus();
    await page.keyboard.press('ArrowRight');
    const dlg = page.getByRole('dialog', { name: 'Changer d’étape ?' });
    await expect(dlg).toContainText('Refonte vitrine (exemple)');
    await dlg.getByRole('button', { name: 'Déplacer' }).click();
    await expect(page.getByText(/déplacée vers/)).toBeVisible();
    const stage = await inPage<{ status_key: string }>(page, 'return ctx.db.get("SELECT s.status_key FROM opportunities o JOIN pipeline_stages s ON s.id = o.stage_id WHERE o.id = ?", [arg])', ids.known);
    expect(stage.status_key).toBe('rdv');
    const col = page.locator('section', { has: page.getByRole('heading', { name: 'RDV planifié' }) });
    await expect(col.getByRole('link', { name: /Refonte vitrine/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Refonte vitrine/ })).toBeFocused();
    const hist = await inPage<number>(page, "return (await ctx.db.get(\"SELECT COUNT(*) AS n FROM audit_log WHERE entity_type = 'opportunite' AND entity_id = ? AND action = 'changement_etape'\", [arg])).n", ids.known);
    expect(hist).toBe(1);
    // « Déplacer vers… » au clavier (M) : menu des étapes.
    await page.getByRole('link', { name: /Refonte vitrine/ }).focus();
    await page.keyboard.press('m');
    await expect(page.getByRole('menu', { name: /Déplacer « Refonte vitrine \(exemple\) » vers/ })).toBeVisible();
    await page.keyboard.press('Escape');
    // Supprimer du pipeline (avec confirmation) : la carte disparaît, l'opportunité reste en base.
    await page.getByRole('button', { name: 'Déplacer « Fiche Google (exemple) » vers…' }).click();
    await page.getByRole('menuitem', { name: /Supprimer du pipeline/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByRole('link', { name: /Fiche Google \(exemple\)/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Refonte vitrine/ })).toBeVisible();
    expect(await inPage<number>(page, 'return (await ctx.db.get("SELECT COUNT(*) AS n FROM opportunities WHERE id = ? AND archived_at IS NOT NULL", [arg])).n', ids.unknown)).toBe(1);
  });

  test('fiche opportunité : « Gagnée » crée le projet pré-rempli ; « Perdue » exige un motif', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    const ids = await seedDeals(page, ref.companies.plombier);
    await page.goto('/#/opportunites');
    await page.getByRole('link', { name: /Refonte vitrine \(exemple\)/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${ids.known}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Refonte vitrine (exemple)' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Fil d\'Ariane' }).first()).toContainText('Fiche opportunité');
    await expect(page.getByRole('list', { name: 'Étapes de l’affaire' })).toBeVisible();
    await expect(page.getByText('pondéré 298,00 €')).toBeVisible(); // 1 490 € × 20 %
    await page.getByRole('tab', { name: /Historique/ }).click();
    await expect(page.getByRole('list', { name: 'Historique de l’opportunité' })).toContainText('Opportunité créée');
    await page.getByRole('button', { name: 'Marquer gagnée' }).click();
    const won = page.getByRole('dialog', { name: 'Marquer gagnée' });
    await expect(won.getByLabel('Nom du projet')).toHaveValue('Refonte vitrine (exemple)');
    await won.getByRole('button', { name: 'Confirmer le gain' }).click();
    await expect(page.getByRole('link', { name: 'Ouvrir le projet' })).toBeVisible();
    // Célébration existante (0.13) affichée après un gain : on la ferme.
    await expect(page.getByRole('dialog', { name: 'Félicitations' })).toBeVisible();
    await page.getByRole('dialog', { name: 'Félicitations' }).getByRole('button', { name: /on continue/ }).click();
    await expect(page.getByRole('dialog', { name: 'Félicitations' })).toHaveCount(0);
    const p = await inPage<any>(page, 'return ctx.db.get("SELECT company_id, name, contract_amount_cents FROM projects WHERE opportunity_id = ?", [arg])', ids.known);
    expect(p).toEqual({ company_id: ref.companies.plombier, name: 'Refonte vitrine (exemple)', contract_amount_cents: 149000 });
    const c = await inPage<any>(page, 'return ctx.db.get("SELECT kind FROM companies WHERE id = ?", [arg])', ref.companies.plombier);
    expect(c.kind).toBe('client');

    await page.goto(`/#/opportunites/${ids.unknown}`);
    await expect(page.getByText('Montant inconnu').first()).toBeVisible();
    await page.getByRole('button', { name: 'Marquer perdue' }).click();
    const lost = page.getByRole('dialog', { name: 'Marquer perdue' });
    await expect(lost.getByRole('button', { name: 'Marquer perdue' })).toBeDisabled();
    await lost.getByLabel('A choisi un concurrent').check();
    await lost.getByRole('button', { name: 'Marquer perdue' }).click();
    await expect(page.getByText(/Perdue · A choisi un concurrent/)).toBeVisible();
  });

  test('liste et prévisions : montants inconnus comptés à part', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    await seedDeals(page, ref.companies.plombier);
    await page.goto('/#/opportunites/liste');
    await expect(page.getByRole('table', { name: 'Opportunités' }).getByRole('row')).toHaveCount(3);
    await page.getByRole('button', { name: 'Montant HT' }).click();
    await expect(page.getByRole('columnheader', { name: 'Montant HT' })).toHaveAttribute('aria-sort', 'ascending');
    await page.goto('/#/opportunites/previsions');
    const t = page.getByRole('table', { name: 'Prévisions par mois' });
    await expect(t.getByRole('row', { name: /Janvier 2027/ })).toContainText('298,00');
    await expect(t.getByRole('row', { name: /Sans date de signature/ })).toContainText('1 sans montant');
    await expect(page.getByText('Prévisionnel, non garanti.')).toBeVisible();
  });

  test('ancienne interface du pipeline toujours joignable', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/opportunites');
    await page.getByRole('link', { name: 'Ancienne interface' }).click();
    await expect(page).toHaveURL(/#\/opportunites\/ancienne$/);
    await expect(page.getByText('Ancienne interface').first()).toBeVisible();
  });
});

test.describe('Clients (V2)', () => {
  test('liste unique avec 5 vues, puis fiche relation à 5 onglets', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    await page.goto('/#/clients');
    const views = page.getByRole('navigation', { name: 'Vues enregistrées' });
    await expect(views.getByRole('link')).toHaveText([/Toutes/, /Prospects validés/, /Clients actifs/, /Anciens clients/, /Partenaires/]);
    const table = page.getByRole('table', { name: 'Entreprises' });
    await expect(table.getByRole('link', { name: 'Exemple Plomberie Durand' })).toBeVisible();
    await views.getByRole('link', { name: /Clients actifs/ }).click();
    await expect(page).toHaveURL(/#\/clients\?vue=clients$/);
    await expect(table.getByRole('link', { name: 'Exemple Plomberie Durand' })).toHaveCount(0);
    await table.getByRole('link', { name: 'Exemple Cabinet Lemoine' }).click();
    await expect(page).toHaveURL(new RegExp(`#/clients/${ref.companies.cabinet}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Exemple Cabinet Lemoine' })).toBeVisible();
    const tabs = page.getByRole('tablist', { name: 'Sections de la fiche' }).getByRole('tab');
    await expect(tabs).toHaveText([/Vue d’ensemble/, /Activité/, /Opportunités et projets/, /Documents/, /Facturation/]);
    await expect(page.getByText('200,00 €').first()).toBeVisible(); // encaissé (paiement fictif de 200 €)
    await tabs.nth(1).click();
    await expect(page.getByRole('list', { name: 'Historique de l’entreprise' })).toBeVisible();
    await tabs.nth(2).click();
    await expect(page.getByRole('heading', { name: 'Opportunités' })).toBeVisible();
    await tabs.nth(3).click();
    await expect(page.getByRole('table', { name: 'Documents de l’entreprise' })).toBeVisible();
    await tabs.nth(4).click();
    await expect(page.getByRole('table', { name: 'Paiements de l’entreprise' })).toContainText('200,00');
    // « Nouvelle opportunité » depuis la fiche : montant inconnu par défaut.
    await page.getByRole('button', { name: 'Nouvelle opportunité' }).click();
    const dlg = page.getByRole('dialog', { name: 'Nouvelle opportunité' });
    await dlg.getByLabel('Intitulé').fill('Maintenance 2027 (exemple)');
    await dlg.getByRole('button', { name: 'Créer' }).click();
    await expect(page).toHaveURL(/#\/opportunites\/\d+$/);
    await expect(page.getByText('Montant inconnu').first()).toBeVisible();
  });

  test('prospects : filtre par avancement et changement de statut depuis la liste', async ({ page }) => {
    await openWithReferenceData(page);
    await inPage(page, `const { createCompany } = await import('/src/domain/companies.ts'); await createCompany(ctx.db, { name: 'Prospect Avancement (fictif)', kind: 'prospect' });`);
    await page.goto('/#/clients?vue=prospects');
    const chips = page.getByRole('group', { name: 'Filtrer par avancement' });
    await expect(chips.getByRole('button', { name: /En cours/ })).toHaveAttribute('aria-pressed', 'true');
    const row = page.getByRole('row', { name: /Prospect Avancement/ });
    await row.getByRole('combobox', { name: /Avancement de/ }).selectOption('contacte');
    await expect(page.getByText(/Prospect Avancement \(fictif\) : Contacté/)).toBeVisible();
    await chips.getByRole('button', { name: /^Contacté/ }).click();
    await expect(page.getByRole('row', { name: /Prospect Avancement/ })).toBeVisible();
    await expect(chips.getByRole('button', { name: /En cours/ })).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({ path: test.info().outputPath('avancement.png'), fullPage: true });
    // « Perdu » demande un motif avant d'être appliqué.
    await page.getByRole('row', { name: /Prospect Avancement/ }).getByRole('combobox', { name: /Avancement de/ }).selectOption('perdu');
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('comme perdu');
    await dlg.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByRole('row', { name: /Prospect Avancement/ })).toHaveCount(0);
    await chips.getByRole('button', { name: /^Perdu/ }).click();
    await expect(page.getByRole('row', { name: /Prospect Avancement/ })).toBeVisible();
  });

  test('fiche : modifier les informations et les contacts sans l’ancienne interface', async ({ page }) => {
    await openWithReferenceData(page);
    const id = await inPage<number>(page, `const { createCompany } = await import('/src/domain/companies.ts'); return createCompany(ctx.db, { name: 'Fiche Modifiable (fictive)', kind: 'partenaire' });`);
    await page.goto(`/#/clients/${id}`);
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    let dlg = page.getByRole('dialog', { name: 'Modifier la fiche' });
    await dlg.getByLabel('Site Internet').fill('www.fiche-modifiable.invalid');
    await dlg.getByLabel('Email').fill('pas-un-email');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(dlg.getByRole('alert')).toContainText('Adresse email invalide');
    await dlg.getByLabel('Email').fill('contact@fiche-modifiable.invalid');
    await dlg.getByLabel('Ville', { exact: true }).fill('Dijon');
    await page.screenshot({ path: test.info().outputPath('modifier-fiche.png'), fullPage: true });
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'www.fiche-modifiable.invalid' })).toBeVisible();
    await expect(page.getByText('contact@fiche-modifiable.invalid')).toBeVisible();
    // Contacts : ajout puis modification.
    await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
    dlg = page.getByRole('dialog', { name: 'Ajouter un contact' });
    await dlg.getByLabel('Prénom').fill('Camille');
    await dlg.getByLabel('Nom', { exact: true }).fill('Exemple');
    await dlg.getByLabel('Fonction').fill('Gérante');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Camille Exemple')).toBeVisible();
    await page.getByRole('button', { name: 'Modifier Camille Exemple' }).click();
    dlg = page.getByRole('dialog', { name: 'Modifier le contact' });
    await dlg.getByLabel('Email').fill('camille@fiche-modifiable.invalid');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText(/camille@fiche-modifiable\.invalid/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('fiche-modifiee.png'), fullPage: true });
  });

  test('anciennes adresses : /prospects, /contacts et fiche historique', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    await page.goto('/#/prospects');
    await expect(page).toHaveURL(/#\/clients\?vue=prospects$/);
    await page.goto('/#/contacts');
    await expect(page).toHaveURL(/#\/clients\/contacts$/);
    await expect(page.getByRole('navigation', { name: 'Vues du module Clients' }).getByRole('link', { name: 'Contacts' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('searchbox', { name: 'Rechercher un contact' })).toBeVisible();
    await page.goto(`/#/clients/${ref.companies.boulangerie}/ancienne`);
    await expect(page.getByText('Ancienne interface').first()).toBeVisible();
  });
});
