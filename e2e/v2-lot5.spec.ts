/** Lot 5 V2 — Sales Studio, présentation : éditeur, deux écrans, un écran sécurisé, notes jamais publiques, PDF, accessibilité. */
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { inPage, openWithReferenceData } from './helpers';
import { expectNoSeriousViolations } from './a11yCheck';

const NOTE = 'NOTE-PRIVEE-jamais-publique';

async function openTemplate(page: Page) {
  await page.goto('/#/opportunites/presentations');
  await page.getByRole('link', { name: 'Site vitrine — modèle' }).click();
  await expect(page.getByRole('navigation', { name: 'Diapositives' })).toBeVisible();
  // Une note privée sur chaque diapositive présentée.
  const ids = await inPage<number[]>(page, `return (await ctx.db.all("SELECT id FROM sales_slides ORDER BY position")).map((r) => r.id)`);
  await inPage(page, `for (const id of ${JSON.stringify(ids)}) await ctx.db.run("UPDATE sales_slides SET notes = ? WHERE id = ?", ['${NOTE} ' + id, id]); return true`);
  const deckId = Number(page.url().split('/').pop());
  return deckId;
}

test.describe('Présentation', () => {
  test('éditeur : 12 types de blocs, ajout, réalisations exclues, note privée enregistrée', async ({ page }) => {
    await openWithReferenceData(page);
    await openTemplate(page);
    const thumbs = page.getByRole('navigation', { name: 'Diapositives' });
    await expect(thumbs.getByRole('button', { name: /Réalisations vérifiées.*exclue \(aucune réalisation vérifiée\)/ })).toBeVisible();
    await thumbs.getByRole('button', { name: 'Ajouter un bloc' }).click();
    await expect(page.getByRole('menuitem')).toHaveCount(12);
    await page.getByRole('menuitem', { name: 'Citation' }).click();
    await page.getByLabel('Citation', { exact: true }).fill('Un site simple, enfin.');
    await page.getByLabel('Auteur').fill('Client fictif');
    await page.getByLabel('Notes privées').fill('Ne pas citer de nom.');
    await page.getByLabel('Auteur').click();
    await expect(page.getByRole('region', { name: 'Aperçu de la diapositive' })).toContainText('Un site simple, enfin.');
    const saved = await inPage<string>(page, `return (await ctx.db.get("SELECT notes FROM sales_slides WHERE layout = 'citation'")).notes`);
    expect(saved).toBe('Ne pas citer de nom.');
  });

  test('un écran sécurisé : aucune note dans le DOM, navigation clavier, sortie neutre, version figée', async ({ page }) => {
    await openWithReferenceData(page);
    const deckId = await openTemplate(page);
    await page.goto(`/#/projeter/${deckId}?mode=un_ecran`);
    const mono = page.getByTestId('mono');
    await expect(mono).toBeVisible();
    await expect(mono).toContainText('1 / 8');
    expect(await page.content()).not.toContain(NOTE);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press(' ');
    await expect(mono).toContainText('3 / 8');
    await page.keyboard.press('6');
    await page.keyboard.press('Enter');
    await expect(mono).toContainText('6 / 8');
    await page.keyboard.press('ArrowLeft');
    await expect(mono).toContainText('5 / 8');
    expect(await page.content()).not.toContain(NOTE);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Présentation en pause' })).toBeVisible();
    expect(await page.content()).not.toContain(NOTE);
    await page.getByRole('button', { name: /Partage arrêté/ }).click();
    await expect(page.getByRole('navigation', { name: 'Diapositives' })).toBeVisible();
    const rows = await inPage<any[]>(page, `return ctx.db.all("SELECT p.mode, p.ended_at, v.version, v.sha256 FROM sales_projections p JOIN sales_deck_versions v ON v.id = p.deck_version_id")`);
    expect(rows).toHaveLength(1);
    expect(rows[0].mode).toBe('un_ecran');
    expect(rows[0].ended_at).toBeTruthy();
    expect(rows[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    await page.getByRole('button', { name: 'Versions présentées' }).click();
    await expect(page.getByRole('table', { name: 'Versions présentées' })).toContainText('v1');
  });

  test('deux écrans : fenêtre publique sans notes, présentateur avec notes, clavier synchronisé dans les deux fenêtres', async ({ page, context }) => {
    // Journal de tous les messages reçus par la fenêtre publique (AC-SS-09).
    await context.addInitScript(() => {
      const Orig = window.BroadcastChannel;
      (window as any).__received = [];
      (window as any).BroadcastChannel = class extends Orig {
        constructor(name: string) {
          super(name);
          this.addEventListener('message', (e) => (window as any).__received.push(JSON.stringify((e as MessageEvent).data)));
        }
      };
    });
    await openWithReferenceData(page);
    const deckId = await openTemplate(page);
    const popupP = context.waitForEvent('page');
    await page.goto(`/#/projeter/${deckId}?mode=deux_ecrans`);
    const pub = await popupP;
    await pub.waitForLoadState();
    const presenter = page.getByTestId('presenter');
    await expect(presenter).toBeVisible();
    await expect(page.getByRole('region', { name: 'Notes privées' })).toContainText(NOTE);
    await expect(page.getByText('Protection contre la capture : non vérifiée')).toBeVisible();
    await expect(pub.getByRole('main', { name: 'Présentation' })).toContainText('Proposition pour');
    await expect(page.getByText(/Fenêtre publique synchronisée · 1 \/ 8/)).toBeVisible();
    // Clavier dans le présentateur…
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/synchronisée · 2 \/ 8/)).toBeVisible();
    await expect(pub.getByRole('main', { name: 'Présentation' })).toContainText('Qui je suis');
    // …et dans la fenêtre publique.
    await pub.keyboard.press('ArrowRight');
    await expect(page.getByText(/synchronisée · 3 \/ 8/)).toBeVisible();
    await pub.keyboard.press('b');
    await expect(pub.getByRole('main', { name: 'Présentation' })).not.toContainText('Votre entreprise');
    await pub.keyboard.press('b');
    expect(await pub.content()).not.toContain(NOTE);
    const received: string[] = await pub.evaluate(() => (window as any).__received);
    expect(received.length).toBeGreaterThan(2);
    expect(received.join('\n')).not.toContain(NOTE);
    await page.getByRole('button', { name: 'Terminer' }).click();
    await page.getByRole('button', { name: /Partage arrêté/ }).click();
    await expect(page.getByRole('navigation', { name: 'Diapositives' })).toBeVisible();
  });

  test('reprise après interruption : même support, même diapositive', async ({ page }) => {
    await openWithReferenceData(page);
    const deckId = await openTemplate(page);
    await page.goto(`/#/projeter/${deckId}?mode=un_ecran`);
    await expect(page.getByTestId('mono')).toContainText('1 / 8');
    await page.keyboard.press('4');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('mono')).toContainText('4 / 8');
    // Interruption sans « Terminer » (fermeture forcée simulée : on quitte la vue).
    await page.goto(`/#/opportunites/presentations/${deckId}`);
    await page.goto(`/#/projeter/${deckId}?mode=un_ecran`);
    await expect(page.getByTestId('mono')).toContainText('4 / 8');
    const kinds = await inPage<string[]>(page, `return (await ctx.db.all("SELECT kind FROM sales_projection_events ORDER BY id")).map((r) => r.kind)`);
    expect(kinds).toContain('reprise');
  });

  test('import PDF (une page = une diapositive) et export PDF sans notes', async ({ page }) => {
    await openWithReferenceData(page);
    await openTemplate(page);
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const t of ['Page A', 'Page B', 'Page C']) doc.addPage([960, 540]).drawText(t, { x: 100, y: 270, size: 48, font });
    const bytes = Buffer.from(await doc.save());
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Importer un PDF' }).click();
    await (await chooser).setFiles({ name: 'support-fictif.pdf', mimeType: 'application/pdf', buffer: bytes });
    await expect(page.getByText('3 pages importées')).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('navigation', { name: 'Diapositives' }).getByRole('button', { name: /support-fictif · page 3/ })).toBeVisible();
    await page.getByRole('button', { name: 'Contrôle hors ligne' }).click();
    await expect(page.getByText(/Prêt hors ligne/)).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exporter' }).click();
    await page.getByRole('menuitem', { name: 'Support PDF (sans les notes)' }).click();
    const file = await (await dl).path();
    const fs = await import('node:fs');
    const out = await PDFDocument.load(fs.readFileSync(file!));
    expect(out.getPageCount()).toBe(11); // 8 diapositives présentées + 3 pages importées
  });

  for (const theme of ['clair', 'sombre'] as const) {
    test(`accessibilité des supports, de l’éditeur et des modes de projection (${theme})`, async ({ page, context }) => {
      await openWithReferenceData(page, { theme });
      const deckId = await openTemplate(page);
      await expectNoSeriousViolations(page, `editeur@${theme}`);
      await page.goto('/#/opportunites/presentations');
      await expect(page.getByRole('table', { name: 'Modèles de présentation' })).toBeVisible();
      await expectNoSeriousViolations(page, `supports@${theme}`);
      await page.goto('/#/parametres/entreprise');
      await expect(page.getByRole('heading', { name: 'Réalisations vérifiées' })).toBeVisible();
      await expectNoSeriousViolations(page, `realisations@${theme}`);
      await page.goto(`/#/projeter/${deckId}?mode=un_ecran`);
      await expect(page.getByTestId('mono')).toBeVisible();
      await expectNoSeriousViolations(page, `un-ecran@${theme}`);
      await page.keyboard.press('Escape');
      await expectNoSeriousViolations(page, `sortie@${theme}`);
      await page.getByRole('button', { name: /Partage arrêté/ }).click();
      await expect(page.getByRole('navigation', { name: 'Diapositives' })).toBeVisible();
      const popupP = context.waitForEvent('page');
      await page.goto(`/#/projeter/${deckId}?mode=deux_ecrans`);
      const pub = await popupP;
      await expect(page.getByTestId('presenter')).toBeVisible();
      await expectNoSeriousViolations(page, `presentateur@${theme}`);
      await expect(pub.getByRole('main', { name: 'Présentation' })).toContainText('Proposition pour');
      await expectNoSeriousViolations(pub, `publique@${theme}`);
    });
  }
});

test.describe('Sales Studio — étape Présentation (intégration lots 3b, 4 et 5)', () => {
  test('fiche opportunité → Préparer le rendez-vous → Présentation : support personnalisé depuis le modèle, modèle intact', async ({ page }) => {
    const { createStudioOpportunity } = await import('./studioHelpers');
    await openWithReferenceData(page);
    const opp = await createStudioOpportunity(page);
    const company = await inPage<string>(page, `return (await ctx.db.get("SELECT c.name FROM opportunities o JOIN companies c ON c.id = o.company_id WHERE o.id = ${opp}")).name`);
    await page.goto(`/#/opportunites/${opp}`);
    await page.getByRole('button', { name: 'Préparer le rendez-vous' }).click();
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${opp}/studio/preparation$`));
    const bar = page.getByRole('navigation', { name: /Étapes Sales Studio/ });
    await bar.getByRole('link', { name: /Présentation/ }).click();
    await expect(page).toHaveURL(new RegExp(`#/opportunites/${opp}/studio/presentation$`));
    await page.getByRole('button', { name: /Partir de « Site vitrine — modèle »/ }).click();
    await expect(page.getByRole('navigation', { name: 'Diapositives' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Aperçu de la diapositive' })).toContainText(`Proposition pour ${company}`);
    const tpl = await inPage<number>(page, `return (await ctx.db.get("SELECT COUNT(*) AS n FROM sales_slides s JOIN sales_decks d ON d.id = s.deck_id WHERE d.kind = 'modele' AND s.blocks_json LIKE '%{{entreprise}}%'")).n`);
    expect(tpl).toBeGreaterThan(0);
    await page.goto(`/#/opportunites/${opp}`);
    await expect(page.getByRole('link', { name: 'Reprendre la session' })).toBeVisible();
    await expectNoSeriousViolations(page, 'fiche-opportunite-studio');
  });
});

test.describe('Présentation — compléments (AC-SS-07, 33, 35)', () => {
  test('protection inopérante : un écran sécurisé par défaut, avertissement bloquant en deux écrans, sans note affichée', async ({ page, context }) => {
    await openWithReferenceData(page);
    const deckId = await openTemplate(page);
    await page.getByRole('button', { name: 'Mode…' }).click();
    await page.getByRole('menuitem', { name: 'Protection contre la capture…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Protection contre la capture' });
    await expect(dlg.getByRole('radio', { name: /Non vérifiée/ })).toBeChecked();
    await dlg.getByRole('radio', { name: /Inopérante/ }).check();
    await dlg.getByRole('button', { name: 'Enregistrer le constat' }).click();
    await expect(page.getByRole('button', { name: /Présenter \(un écran sécurisé\)/ })).toBeVisible();
    const popupP = context.waitForEvent('page');
    await page.goto(`/#/projeter/${deckId}?mode=deux_ecrans`);
    await popupP;
    const warn = page.getByRole('alertdialog', { name: 'Protection contre la capture inopérante' });
    await expect(warn).toBeVisible();
    expect(await page.content()).not.toContain(NOTE);
    await expectNoSeriousViolations(page, 'protection-inoperante');
    await warn.getByRole('button', { name: 'Passer en mode un écran sécurisé' }).click();
    await expect(page.getByTestId('mono')).toBeVisible();
    expect(await page.content()).not.toContain(NOTE);
  });

  test('aucune requête réseau hors de l’application pendant une projection (deux écrans puis un écran)', async ({ page, context }) => {
    await openWithReferenceData(page);
    const deckId = await openTemplate(page);
    const external: string[] = [];
    const watch = (p: import('@playwright/test').Page) => p.on('request', (r) => { const u = r.url(); if (!/^(http:\/\/127\.0\.0\.1:\d+\/|data:|blob:)/.test(u)) external.push(u); });
    watch(page);
    context.on('page', watch);
    const popupP = context.waitForEvent('page');
    await page.goto(`/#/projeter/${deckId}?mode=deux_ecrans`);
    const pub = await popupP;
    await expect(pub.getByRole('main', { name: 'Présentation' })).toContainText('Proposition pour');
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    await page.getByRole('button', { name: 'Mode un écran sécurisé' }).click();
    await expect(page.getByTestId('mono')).toBeVisible();
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
    expect(external).toEqual([]);
  });

  test('suggestion IA : marquée « suggestion », sources affichées, validateur, intégrée seulement après « Accepter »', async ({ page }) => {
    const { createStudioOpportunity } = await import('./studioHelpers');
    await openWithReferenceData(page, { fakeServices: true });
    const opp = await createStudioOpportunity(page);
    await page.goto(`/#/opportunites/${opp}`);
    await page.getByRole('button', { name: 'Préparer le rendez-vous' }).click();
    await page.getByRole('navigation', { name: /Étapes Sales Studio/ }).getByRole('link', { name: /Présentation/ }).click();
    await page.getByRole('button', { name: /Partir de « Site vitrine — modèle »/ }).click();
    await page.getByRole('navigation', { name: 'Diapositives' }).getByRole('button', { name: /Diapositive 2 :/ }).click();
    // Sans IA : aucune suggestion, l'éditeur reste utilisable.
    await page.getByRole('button', { name: 'Proposer une suggestion IA' }).click();
    await expect(page.getByText(/Aucune suggestion : IA désactivée/)).toBeVisible();
    // IA simulée (aucun appel réseau) : une suggestion sourcée.
    await inPage(page, `
      const { patchSetting } = await import('/src/domain/settings.ts');
      await patchSetting(ctx.db, 'ai', { enabled: true });
      ctx.services.secrets.set('anthropic_api_key', 'fictive');
      ctx.services.api = async () => ({ status: 200, body: { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 },
        content: [{ type: 'text', text: JSON.stringify({ title: 'Votre projet en bref', body: '', items: ['Un site clair et à jour'], sources: ['F1'] }) }] } });
      return true;`);
    await page.getByRole('button', { name: 'Proposer une suggestion IA' }).click();
    const box = page.getByRole('region', { name: 'Suggestion de l’IA' });
    await expect(box.getByText('Suggestion', { exact: true })).toBeVisible();
    await expect(box.getByRole('list', { name: 'Sources de la suggestion' })).toContainText('F1 — Entreprise :');
    await expect(box).toContainText('Validateur : aucun problème détecté.');
    await expect(page.getByRole('region', { name: 'Aperçu de la diapositive' })).not.toContainText('Votre projet en bref');
    await expectNoSeriousViolations(page, 'suggestion-ia');
    await box.getByRole('button', { name: 'Accepter la suggestion' }).click();
    await expect(page.getByRole('region', { name: 'Aperçu de la diapositive' })).toContainText('Votre projet en bref');
  });
});
