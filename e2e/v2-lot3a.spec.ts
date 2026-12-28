/**
 * Lot 3a V2 — Messagerie et Accueil (parcours) : une réponse de prospect est
 * reçue (services SIMULÉS, aucune connexion), ouverte dans la Messagerie, la
 * réponse est préparée, puis le rendez-vous est créé depuis la conversation.
 * L'Accueil affiche les priorités et l'action principale ouvre la bonne conversation.
 */
import { expect, test, type Page } from '@playwright/test';
import { inPage, openWithReferenceData } from './helpers';

/** Réponse fictive de « Charpente Exemple » (piste D9, déjà contactée) lue dans la boîte simulée. */
async function receiveReply(page: Page): Promise<{ candidateId: number }> {
  return inPage(page, `
    const ref = window.__signalDeskDemoData;
    const svc = window.__signalDeskFakeServices;
    const { patchSetting } = await import('/src/domain/settings.ts');
    const { syncInbox } = await import('/src/domain/prospecting/inbox.ts');
    await patchSetting(ctx.db, 'email', { imap_enabled: true, imap_host: 'imap.exemple.invalid', smtp_user: 'contact@signal-digital.exemple' });
    const c = await ctx.db.get('SELECT email FROM prospect_candidates WHERE id = ?', [ref.pilot.ids.D9]);
    svc.inbox.push({ uid: 7, message_id: '<lot3a-7@exemple.invalid>', from: 'Hugo Exemple <' + c.email + '>', subject: 'Re: votre site', date: '2026-12-23T08:12:00',
      in_reply_to: '', references: '', auto_submitted: '', content_type: 'text/plain',
      text: 'Bonjour, oui ça m’intéresse, votre remarque sur le site est juste. Pouvez-vous m’appeler jeudi en fin de matinée ?\\n\\nHugo Exemple' });
    svc.secrets.set('smtp_password', 'fictif');
    const r = await syncInbox(ctx);
    return { candidateId: ref.pilot.ids.D9, r };
  `);
}

test.describe('Lot 3a — Messagerie et Accueil', () => {
  test('réponse reçue → réponse préparée → rendez-vous créé depuis la conversation', async ({ page }) => {
    await openWithReferenceData(page, { fakeServices: true });
    const { candidateId } = await receiveReply(page);
    await page.goto('/#/messagerie?file=reponses');
    const list = page.getByRole('region', { name: 'Conversations' });
    await expect(page.getByRole('navigation', { name: 'Files de travail' }).getByRole('link', { name: 'Réponses reçues : 1' })).toHaveAttribute('aria-current', 'page');
    const thread = list.getByRole('button', { name: /Charpente Exemple/ });
    await thread.click();
    await expect(page).toHaveURL(new RegExp(`fil=p${candidateId}`));
    const conv = page.getByRole('region', { name: 'Conversation', exact: true });
    await expect(conv.getByRole('heading', { name: 'Charpente Exemple' })).toBeVisible();
    await expect(conv.getByText(/fin de matinée/).first()).toBeVisible();

    // Préparer la réponse (modèle, sans IA) : rien n'est envoyé.
    const composer = conv.getByRole('region', { name: 'Réponse' });
    const prep = composer.getByRole('button', { name: /Préparer la réponse|Repartir du modèle/ });
    await prep.click();
    await expect(page.getByText(/Réponse préparée/).first()).toBeVisible();
    await expect(composer.getByRole('textbox', { name: 'Texte de la réponse' })).toHaveValue(/Bonjour/);
    expect(await inPage<number>(page, 'return window.__signalDeskFakeServices.mails.length;')).toBe(0);

    // Créer le rendez-vous détecté (jeudi, fin de matinée), opportunité choisie explicitement.
    await expect(composer.getByText('(détecté, à confirmer)')).toBeVisible();
    await composer.getByRole('button', { name: 'Créer le rendez-vous' }).click();
    const form = composer.getByRole('form', { name: 'Créer le rendez-vous' });
    await expect(form.getByLabel('Date')).toHaveValue('2026-12-24');
    await expect(form.getByLabel('Heure')).toHaveValue('11:00');
    await form.getByLabel('Mode').selectOption('telephone');
    await form.getByLabel('Opportunité').selectOption('nouvelle');
    await form.getByRole('button', { name: 'Créer le rendez-vous' }).click();
    await expect(page.getByText(/Rendez-vous créé/).first()).toBeVisible();

    const db = await inPage<{ rdv: any; opp: any; inbox: string; pending: number; mails: number }>(page, `
      const c = await ctx.db.get('SELECT company_id, status FROM prospect_candidates WHERE id = ?', [arg]);
      const rdv = await ctx.db.get("SELECT due_at, meeting_mode, duration_min, opportunity_id FROM activities WHERE company_id = ? AND type = 'rdv'", [c.company_id]);
      const opp = await ctx.db.get('SELECT id, candidate_id FROM opportunities WHERE id = ?', [rdv.opportunity_id]);
      const inbox = (await ctx.db.get('SELECT status FROM inbox_messages WHERE candidate_id = ?', [arg])).status;
      const pending = (await ctx.db.get("SELECT COUNT(*) AS n FROM outreach_drafts WHERE candidate_id = ? AND step BETWEEN 1 AND 9 AND status IN ('planifie','brouillon','approuve')", [arg])).n;
      return { rdv, opp, inbox, pending, mails: window.__signalDeskFakeServices.mails.length };
    `, candidateId);
    expect(db.rdv).toMatchObject({ due_at: '2026-12-24T11:00:00', meeting_mode: 'telephone', duration_min: 30 });
    expect(db.opp.candidate_id).toBe(candidateId);
    expect(db.inbox).toBe('traite');
    expect(db.pending).toBe(0);
    expect(db.mails).toBe(0); // confirmation et rappel préparés, jamais envoyés seuls
    // La conversation a quitté « Réponses reçues ».
    await expect(page.getByRole('navigation', { name: 'Files de travail' }).getByRole('link', { name: 'Réponses reçues', exact: true })).toBeVisible();
  });

  test('Accueil : priorités selon la règle unique, l’action principale ouvre la conversation', async ({ page }) => {
    await openWithReferenceData(page, { fakeServices: true });
    const { candidateId } = await receiveReply(page);
    // L'Accueil relit ses données à chaque affichage.
    await page.goto('/#/messagerie');
    await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Accueil' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /^Bonjour/ })).toBeVisible();
    const prios = page.getByTestId('accueil-priorites');
    await expect(prios.getByRole('link').first()).toContainText('Répondre à Charpente Exemple');
    await expect(page.getByRole('region', { name: 'Indicateurs principaux' })).toBeVisible();
    // Une seule action principale sur la page.
    await expect(page.locator('main .v-btn-primary')).toHaveCount(1);
    await page.getByTestId('accueil-commencer').click();
    await expect(page).toHaveURL(new RegExp(`#/messagerie\\?fil=p${candidateId}$`));
    await expect(page.getByRole('region', { name: 'Conversation', exact: true }).getByRole('heading', { name: 'Charpente Exemple' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Files de travail' }).getByRole('link', { name: /^Prioritaires/ })).toHaveAttribute('aria-current', 'page');
  });

  test('anciennes adresses : messages, appels et activités ouvrent la nouvelle Messagerie ; l’ancienne interface reste accessible', async ({ page }) => {
    await openWithReferenceData(page);
    await page.goto('/#/agent?onglet=appels');
    await expect(page).toHaveURL(/#\/messagerie\/appels$/);
    await expect(page.getByRole('navigation', { name: 'Files de travail' }).getByRole('link', { name: /^Appels/ })).toHaveAttribute('aria-current', 'page');
    await page.goto('/#/activites');
    await expect(page.getByRole('navigation', { name: 'Files de travail' }).getByRole('link', { name: /^Relances/ })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('navigation', { name: 'Files de travail' }).getByRole('link', { name: 'Interface précédente' }).click();
    await expect(page).toHaveURL(/#\/messagerie\/ancienne$/);
    await expect(page.locator('.v-legacy')).toContainText('Ancienne interface');
    await page.goto('/#/accueil/ancienne');
    await expect(page.locator('.v-legacy')).toBeVisible();
  });
});
