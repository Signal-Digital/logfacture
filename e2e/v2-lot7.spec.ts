/**
 * Lot 7 — Facturation et Finances sur les nouveaux écrans (données fictives,
 * aucun envoi) : devis → facture → paiement partiel, relance préparée,
 * dépense, trésorerie et projection.
 */
import { expect, test } from '@playwright/test';
import { closeCelebration, inPage, openWithReferenceData } from './helpers';

const euro = (s: string) => new RegExp(s.replace(/ /g, '\\s?').replace(',', ','));

test.describe('lot 7 — facturation et finances', () => {
  test('devis accepté → facture (montant du moteur) → émission → paiement partiel', async ({ page }) => {
    const ref = await openWithReferenceData(page);
    await page.goto('/#/facturation/devis');
    await page.getByRole('group', { name: 'Filtrer par statut' }).getByRole('button', { name: /^Accepté/ }).click();
    const number = await inPage<string>(page, `const { getQuote } = await import('/src/domain/quotes.ts'); return (await getQuote(ctx.db, arg)).number;`, ref.quoteAccepted);
    await page.getByRole('link', { name: number }).click();
    await expect(page).toHaveURL(new RegExp(`#/facturation/devis/${ref.quoteAccepted}$`));
    await page.getByRole('button', { name: 'Facturer' }).click();
    const dialog = page.getByRole('dialog', { name: /Transformer le devis/ });
    await expect(dialog.getByText(/Rien n’est émis ni envoyé/)).toBeVisible();
    await expect(dialog.getByText(euro('Facture : 2 220,00'))).toBeVisible();
    await dialog.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.waitForURL(/facturation\/factures\/\d+$/);
    const invoiceId = Number(new URL(page.url()).hash.split('/').pop());
    await page.getByRole('button', { name: 'Émettre' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Émettre' }).click();
    await expect(page.getByRole('button', { name: 'Enregistrer un paiement' })).toBeVisible();
    await closeCelebration(page);
    await page.getByRole('button', { name: 'Enregistrer un paiement' }).click();
    const pay = page.getByRole('dialog', { name: /Paiement/ });
    await pay.getByLabel('Montant reçu (€)').fill('1000');
    await expect(pay.getByText(/Paiement partiel : il restera/)).toContainText(euro('1 220,00'));
    await pay.getByRole('button', { name: 'Enregistrer' }).click();
    await closeCelebration(page);
    await expect(page.getByTestId('reste-du')).toHaveText(euro('1 220,00 €'));
    const inv = await inPage<{ status: string; due: number; ttc: number; number: string }>(page, `
      const { getInvoice } = await import('/src/domain/invoices.ts');
      const i = await getInvoice(ctx.db, arg);
      return { status: i.status, due: i.balance.due_cents, ttc: i.total_ttc_cents, number: i.number };
    `, invoiceId);
    expect(inv).toMatchObject({ status: 'partiellement_payee', due: 122000, ttc: 222000 });
    expect(inv.number).toMatch(/^F-2026-\d{4}$/);
    // Le devis affiche la facture liée.
    await page.goto(`/#/facturation/devis/${ref.quoteAccepted}`);
    await expect(page.getByRole('link', { name: inv.number })).toBeVisible();
  });

  test('relance préparée pour une facture en retard : texte copié par la personne, jamais envoyé', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const ref = await openWithReferenceData(page);
    const id = await inPage<number>(page, `
      const { createInvoiceDraft, issueInvoice } = await import('/src/domain/invoices.ts');
      const id = await createInvoiceDraft(ctx.db, { company_id: arg, lines: [{ kind: 'item', designation: 'Maintenance fictive', quantity_milli: 1000, unit_price_cents: 40000, discount_type: 'none', discount_value: 0, vat_rate_bp: 2000, unit: 'forfait' }] });
      await issueInvoice(ctx.db, id, { issueDate: '2026-12-23', dueDate: '2027-01-22' });
      return id;
    `, ref.companies.cabinet);
    // Trois semaines après l'échéance (la page n'est pas rechargée : la base en mémoire est conservée).
    await page.clock.setFixedTime(new Date('2027-02-12T10:00:00'));
    await page.goto('/#/facturation/factures');
    const todo = page.getByRole('region', { name: 'À relancer' });
    await expect(todo).toContainText('21 j');
    const number = await inPage<string>(page, `const { getInvoice } = await import('/src/domain/invoices.ts'); return (await getInvoice(ctx.db, arg)).number;`, id);
    await todo.getByRole('link', { name: `Relire la relance de ${number}` }).click();
    await expect(page).toHaveURL(new RegExp(`#/facturation/factures/${id}$`));
    const body = page.getByLabel('Message');
    await expect(body).toHaveValue(/480,00/);
    await expect(page.getByText('Préparée automatiquement, jamais envoyée sans votre clic', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Copier le texte' }).click();
    await expect(page.getByText(/texte copié/).first()).toBeVisible();
    const rows = await inPage<{ channel: string }[]>(page, `return ctx.db.all('SELECT channel FROM payment_reminders WHERE invoice_id = ?', [arg]);`, id);
    expect(rows).toEqual([{ channel: 'copie' }]);
    const sent = await inPage<number>(page, `return (await ctx.db.get("SELECT COUNT(*) AS n FROM payment_reminders WHERE channel = 'smtp'")).n;`);
    expect(sent).toBe(0);
  });

  test('dépense ajoutée, solde saisi, projection de trésorerie calculée', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/finances');
    await expect(page.getByRole('heading', { level: 1, name: 'Finances' })).toBeVisible();
    await expect(page.getByTestId('kpi-encaisse')).toHaveText(euro('200,00 €'));
    await page.getByRole('button', { name: 'Ajouter une dépense' }).first().click();
    const d = page.getByRole('dialog', { name: 'Ajouter une dépense' });
    await d.getByLabel('Libellé').fill('Abonnement logiciel fictif');
    await d.getByLabel('Montant payé (€)').fill('97');
    await d.getByLabel('Date').fill('2026-12-10');
    await d.getByLabel('Catégorie').selectOption('Hébergement et logiciels');
    await d.getByLabel('Récurrence').selectOption('mensuel');
    await d.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('table', { name: 'Dépenses' })).toContainText('Abonnement logiciel fictif');

    await page.getByRole('link', { name: 'Trésorerie' }).click();
    await expect(page.getByText('Aucun solde saisi')).toBeVisible();
    await page.getByRole('button', { name: 'Saisir le solde du jour' }).first().click();
    const s = page.getByRole('dialog', { name: 'Saisir le solde du jour' });
    await s.getByLabel('Solde (€)').fill('4312,50');
    await s.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByTestId('solde')).toHaveText(euro('4 312,50 €'));
    const p = await inPage<{ last: number; movements: number }>(page, `
      const { cashProjection } = await import('/src/domain/v2/finances.ts');
      const p = await cashProjection(ctx.db);
      return { last: p.points[p.points.length - 1].cents, movements: p.movements.filter((m) => m.source === 'depense').length };
    `);
    expect(p.movements).toBe(3);
    const shown = (await page.getByTestId('projection').textContent())!.replace(/[^\d,-]/g, '').replace(',', '.');
    expect(Math.round(Number(shown) * 100)).toBe(p.last);
    await expect(page.getByRole('table', { name: 'Mouvements projetés' })).toContainText('Abonnement logiciel fictif');
    await expect(page.getByText('Cotisations sociales et impôt')).toBeVisible();
  });

  test('micro-entreprise : cotisations non estimées tant que le type d’activité est inconnu', async ({ page }) => {
    await openWithReferenceData(page);
    await inPage(page, `const { patchSetting } = await import('/src/domain/settings.ts'); await patchSetting(ctx.db, 'micro', { activity: '' });`);
    await page.goto('/#/finances/micro-entreprise');
    await expect(page.getByText('Type d’activité non renseigné.')).toBeVisible();
    await expect(page.getByText('Non estimées', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Renseigner' }).click();
    await page.getByRole('dialog').getByLabel('Activité principale').selectOption('bnc');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Type d’activité non renseigné.')).toHaveCount(0);
    await expect(page.getByText(/taux 26,3 %/)).toBeVisible();
  });
});
