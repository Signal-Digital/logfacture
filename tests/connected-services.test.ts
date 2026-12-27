import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCtx, completeSetup, allowTestSending } from './helpers';
import { getCompany } from '@/domain/companies';
import { patchSetting } from '@/domain/settings';
import { fakeServices } from './fakeServices';
import { googleError, pickPlace, placesLookup, PLACES_FIELDS } from '@/domain/prospecting/places';
import { AI_SCHEMA, buildAiRequest, validateAiTexts } from '@/domain/prospecting/ai';
import { budgetBlock, claudeCostMicroUsd, monthUsage, recordUsage } from '@/domain/prospecting/usage';
import { clearStaleGoogleData, generateDrafts, getCandidate, guardInfo, listDrafts, promoteCandidate } from '@/domain/prospecting/candidates';
import { dueFollowUps, sendDraftBySmtp, sendFollowUpBatch, sendTestEmail, smtpStatus } from '@/domain/prospecting/smtp';
import { checkEmail, diagnoseDomain } from '@/domain/prospecting/deliverability';
import { markDraftSent, releaseDueFollowUps } from '@/domain/prospecting/candidates';
import { addOptout } from '@/domain/prospecting/compliance';

const AI_OK = {
  email_subject: 'Boulangerie Martin : votre site sur mobile',
  email_body: "Bonjour Paul Martin,\n\nJe suis Giovani Zunino, développeur web à Rânes. En visitant votre site, j'ai remarqué qu'il ne s'affiche pas correctement sur téléphone.\n\nSeriez-vous disponible pour un échange de 20 minutes ? https://calendar.app.google/rdv",
  linkedin_note: 'Bonjour Paul, développeur web indépendant, j’ai noté une piste simple pour votre site. Au plaisir d’échanger !',
  linkedin_message: 'Merci pour la connexion Paul ! Votre site ne s’affiche pas bien sur mobile : 20 minutes pour en parler ? https://calendar.app.google/rdv',
  call_opening: 'Bonjour, Giovani Zunino, développeur web. Votre site ne s’affiche pas bien sur mobile. Est-ce un sujet pour vous en ce moment ?',
};

/** Texte de l'IA conforme : rien d'affirmé sur le site (non confirmé), pas de chiffre, pas de lien. */
const AI_GOOD = {
  ...AI_OK,
  email_subject: 'Boulangerie Martin à Lyon',
  email_body: "Bonjour Paul Martin,\n\nJe suis Giovani Zunino, développeur web indépendant. J'accompagne des commerces de la région de Lyon pour leur visibilité sur Internet : site, référencement local et fiche Google.\n\nSeriez-vous d'accord pour que je vous envoie deux ou trois idées simples pour Boulangerie Martin ? C'est gratuit et sans engagement.",
  linkedin_message: 'Merci pour la connexion Paul ! J’accompagne des commerces lyonnais dans leur visibilité sur Internet. Au plaisir d’échanger.',
  call_opening: 'Bonjour, Giovani Zunino, développeur web indépendant. J’accompagne des commerces de la région. Est-ce un sujet pour vous en ce moment ?',
};

afterEach(() => { vi.useRealTimers(); });

async function seedCandidate(db: any, over: Record<string, unknown> = {}) {
  const base = { name: 'Boulangerie Martin', siren: '811234567', city: 'Lyon', postal_code: '69001', latitude: 45.76, longitude: 4.83, source: 'sirene', status: 'qualifie', score: 70, email: 'contact@bm.fr', executives: JSON.stringify([{ first_name: 'Paul', last_name: 'Martin', role: 'Gérant' }]), website: 'https://www.bm.fr', website_status: 'verifie', email_status: 'confirmee', ...over };
  const keys = Object.keys(base);
  return (await db.run(`INSERT INTO prospect_candidates (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => (base as any)[k]))).lastInsertId as number;
}

describe('services connectés', () => {
  it('Google Places : bonne fiche choisie (nom + ville/proximité), plafond mensuel', async () => {
    const places = [
      { id: 'p1', displayName: { text: 'Boulangerie Dupont' }, formattedAddress: '1 rue X, 69001 Lyon', nationalPhoneNumber: '04 00 00 00 00' },
      { id: 'p2', displayName: { text: 'Boulangerie Martin' }, formattedAddress: '3 Pl. du Marché, 69001 Lyon, France', nationalPhoneNumber: '04 78 00 00 00', websiteUri: 'https://www.bm.fr/', rating: 4.6, userRatingCount: 7, businessStatus: 'OPERATIONAL', location: { latitude: 45.761, longitude: 4.831 } },
    ];
    const id = { name: 'Boulangerie Martin', enseigne: null, city: 'Lyon', postal_code: '69001', latitude: 45.76, longitude: 4.83 };
    expect(pickPlace(places, id)).toMatchObject({ place_id: 'p2', phone: '04 78 00 00 00', website: 'https://www.bm.fr/', rating: 4.6, reviews: 7 });
    expect(pickPlace([{ ...places[1], formattedAddress: 'Paris', location: { latitude: 48.85, longitude: 2.35 } }], id)).toBeNull();
    expect(pickPlace([{ ...places[1], businessStatus: 'CLOSED_PERMANENTLY' }], id)).toBeNull();

    const ctx = await newCtx();
    const svc = fakeServices(() => ({ status: 200, body: { places } }));
    ctx.services = svc;
    expect((await placesLookup(ctx, id)).skipped).toBe('désactivé');
    await patchSetting(ctx.db, 'places', { enabled: true, monthly_requests: 2 });
    expect((await placesLookup(ctx, id)).skipped).toBe('clé non configurée');
    svc.secrets.set('google_places_api_key', 'k');
    expect((await placesLookup(ctx, id)).match?.place_id).toBe('p2');
    expect(svc.calls[0]).toMatchObject({ service: 'places', field_mask: PLACES_FIELDS });
    expect((svc.calls[0].body as any).textQuery).toBe('Boulangerie Martin 69001 Lyon');
    await placesLookup(ctx, id);
    expect((await placesLookup(ctx, id)).skipped).toMatch(/Plafond Google Places/);
    expect(svc.calls).toHaveLength(2);
    expect((await monthUsage(ctx.db)).placesRequests).toBe(2);
  });

  it('IA : requête conforme (modèle, format JSON, effort, repli), coût, plafond', async () => {
    const r = buildAiRequest('claude-opus-5-5', { entreprise: 'X' });
    expect(r.beta).toBe('server-side-fallback-2026-07-01');
    expect(r.body).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', output_config: { effort: 'low', format: { type: 'json_schema', schema: AI_SCHEMA } } });
    expect(r.body).not.toHaveProperty('thinking');
    expect(r.body).not.toHaveProperty('temperature');
    const h = buildAiRequest('claude-haiku-5-5', {});
    expect(h.beta).toBeUndefined();
    expect(h.body).not.toHaveProperty('fallbacks');
    expect(claudeCostMicroUsd('claude-opus-5-5', 3000, 1000)).toBe(3000 * 4 + 1000 * 20); // 0,032 $
    expect(() => validateAiTexts({ ...AI_OK, email_body: '' })).toThrow(/incomplète/);
    expect(validateAiTexts({ ...AI_OK, linkedin_note: 'x'.repeat(400) }).linkedin_note.length).toBeLessThanOrEqual(300);

    const ctx = await newCtx();
    await patchSetting(ctx.db, 'ai', { enabled: true, monthly_budget_usd: 0.05 });
    expect(await budgetBlock(ctx.db, 'anthropic')).toBeNull();
    await recordUsage(ctx.db, { service: 'anthropic', purpose: 't', model: 'claude-opus-5-5', input: 5000, output: 2000, ok: true });
    expect(await budgetBlock(ctx.db, 'anthropic')).toMatch(/Plafond IA/);
  });

  it('messages rédigés par l’IA (signature et mention RGPD ajoutées par Signal Desk), repli sur les modèles intégrés', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    await patchSetting(ctx.db, 'ai', { enabled: true });
    let fail = false;
    let reply: typeof AI_OK = AI_GOOD;
    const svc = fakeServices((req) => {
      if (fail) return { status: 529, body: { error: { message: 'Overloaded' } } };
      expect(req.service).toBe('anthropic');
      const facts = (req.body as any).messages[0].content as string;
      expect(facts).toContain('"salutation": "Bonjour Paul Martin,"');
      expect(facts).not.toContain('<html');
      // Données inutiles ou trompeuses retirées : créneaux, Google brut, site non confirmé.
      expect(facts).not.toContain('creneaux');
      expect(facts).toContain('"site_situation": "inconnu"');
      expect(facts).toContain('"site": null');
      return { status: 200, body: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 2500, output_tokens: 900 } } };
    });
    svc.secrets.set('anthropic_api_key', 'sk');
    ctx.services = svc;
    const id = await seedCandidate(ctx.db);
    expect(await generateDrafts(ctx.db, id, { ctx })).toBe(2);
    const drafts = await listDrafts(ctx.db, { candidateId: id });
    const email = drafts.find((d) => d.channel === 'email')!;
    expect(email.subject).toBe(AI_GOOD.email_subject);
    expect(email.body.startsWith(AI_GOOD.email_body)).toBe(true);
    expect(email.body).toContain('Bien cordialement,');
    expect(email.body).toContain('STOP');
    expect(email).toMatchObject({ generator: 'ia', prompt_version: expect.stringMatching(/^ia-/), variant: 'ia', guard_errors: null });
    expect(drafts.find((d) => d.channel === 'linkedin')!.body).toContain(AI_GOOD.linkedin_note);
    expect((await monthUsage(ctx.db)).claudeUsd).toBeCloseTo((2500 * 4 + 900 * 20) / 1e6);

    // Affirmations non justifiées de l'IA (site « mal affiché sur téléphone » non confirmé, lien, chiffre) :
    // texte refusé par le validateur, modèle intégré à la place, raison conservée.
    reply = AI_OK;
    const refused: string[] = [];
    await generateDrafts(ctx.db, id, { ctx, replace: true, onAiSkip: (w) => refused.push(w) });
    const fb = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.status === 'brouillon')!;
    expect(fb.generator).toBe('modele_secours');
    expect(fb.subject).not.toBe(AI_OK.email_subject);
    expect(fb.body).not.toMatch(/téléphone|https?:/);
    const why = guardInfo(fb);
    expect(why.errors).toEqual([]);
    expect(why.fallback.join(' ')).toMatch(/site du prospect alors qu'il n'est pas confirmé/);
    expect(why.fallback.join(' ')).toMatch(/Lien dans un premier email/);
    expect(why.fallback.join(' ')).toMatch(/Chiffre\(s\) absent\(s\) des faits fournis : 20/);
    expect(refused.join(' ')).toMatch(/refusé par le validateur/);
    await ctx.db.run("DELETE FROM outreach_drafts WHERE candidate_id = ? AND status = 'brouillon'", [id]);

    fail = true;
    const skips: string[] = [];
    await generateDrafts(ctx.db, id, { ctx, replace: true, onAiSkip: (w) => skips.push(w) });
    expect(skips[0]).toMatch(/Overloaded/);
    expect((await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.status === 'brouillon')!.body).toMatch(/^Bonjour Paul Martin,/); // modèle intégré
  });

  it('envoi SMTP : prêt seulement si configuré, prospect validé exigé, opposition respectée, relances planifiées', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const svc = fakeServices(() => ({ status: 200, body: {} }));
    ctx.services = svc;
    expect((await smtpStatus(ctx)).ready).toBe(false);
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_port: 465, smtp_security: 'tls', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr' });
    expect((await smtpStatus(ctx)).reason).toMatch(/Mot de passe/);
    svc.secrets.set('smtp_password', 'secret');
    svc.dns.set('MX bm.fr', { records: ['10 mx.bm.fr.'], status: 'ok' });
    expect((await smtpStatus(ctx)).ready).toBe(true);
    await allowTestSending(ctx.db, { imap: false });
    expect(await sendTestEmail(ctx)).toEqual({ to: 'contact@signal-digital.fr', sentCopy: 'Éléments envoyés', warning: null });
    // Copie dans « Envoyés » via le serveur IMAP (par défaut imap.ionos.fr:993), désactivable.
    expect(svc.mails.at(-1)!.sent_copy).toEqual({ host: 'imap.ionos.fr', port: 993 });
    const id = await seedCandidate(ctx.db);
    await generateDrafts(ctx.db, id);
    const email = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email')!;
    await expect(sendDraftBySmtp(ctx, email.id)).rejects.toThrow(/Ajoutez d'abord/);
    const companyId = await promoteCandidate(ctx, id);
    svc.sentCopyError = 'Dossier « Envoyés » introuvable dans la boîte mail.';
    const sent = await sendDraftBySmtp(ctx, email.id);
    expect(sent.warning).toMatch(/Email bien envoyé, mais copie non rangée/);
    svc.sentCopyError = null;
    expect(svc.mails.at(-1)).toMatchObject({ host: 'smtp.ionos.fr', port: 465, security: 'tls', to: 'contact@bm.fr', subject: email.subject, from_email: 'contact@signal-digital.fr' });
    expect(svc.mails.at(-1)!.from_name).toContain('Signal Digital');
    expect((await getCompany(ctx.db, companyId))!.commercial_status).toBe('contacte');
    expect((await listDrafts(ctx.db, { status: 'planifie', candidateId: id })).length).toBe(2);
    await patchSetting(ctx.db, 'email', { save_sent_copy: false });
    await sendTestEmail(ctx);
    expect(svc.mails.at(-1)!.sent_copy).toBeNull();
    // Opposition : envoi bloqué
    const id2 = await seedCandidate(ctx.db, { siren: '822345678', name: 'Garage', email: 'garage@g.fr' });
    await generateDrafts(ctx.db, id2);
    await promoteCandidate(ctx, id2, { force: true });
    const e2 = (await listDrafts(ctx.db, { candidateId: id2 })).find((d) => d.channel === 'email')!;
    await addOptout(ctx.db, 'email', 'garage@g.fr');
    await expect(sendDraftBySmtp(ctx, e2.id)).rejects.toThrow(/annulé|opposition/);
  });

  it('données Google effacées après 30 jours pour les prospects non retenus', async () => {
    const ctx = await newCtx();
    const old = new Date(Date.now() - 31 * 86400000).toISOString();
    const g = (fetched: string) => JSON.stringify({ google: { place_id: 'p', fetched_at: fetched, rating: 4.2, reviews: 3, phone_from_google: true, website_from_google: true } });
    const a = await seedCandidate(ctx.db, { phone: '04 78 00 00 00', extra: g(old), status: 'analyse' });
    const b = await seedCandidate(ctx.db, { siren: '822345678', phone: '04 11 11 11 11', extra: g(new Date().toISOString()), status: 'analyse' });
    const c = await seedCandidate(ctx.db, { siren: '833456789', phone: '04 22 22 22 22', extra: g(old), status: 'ajoute_crm' });
    expect(await clearStaleGoogleData(ctx.db)).toBe(1);
    const ca = (await getCandidate(ctx.db, a))!;
    expect(ca.phone).toBeNull();
    expect(ca.website).toBeNull();
    expect(JSON.parse(ca.extra).google).toEqual({ place_id: 'p', fetched_at: old, cleared: true });
    expect((await getCandidate(ctx.db, b))!.phone).toBe('04 11 11 11 11');
    expect((await getCandidate(ctx.db, c))!.phone).toBe('04 22 22 22 22');
    expect(await clearStaleGoogleData(ctx.db)).toBe(0);
  });

  it('vérification des adresses : syntaxe, jetable, domaine sans messagerie ; envoi bloqué', async () => {
    const ctx = await newCtx();
    const svc = fakeServices();
    ctx.services = svc;
    svc.dns.set('MX ok.fr', { records: ['10 mx.ok.fr.'], status: 'ok' });
    svc.dns.set('A amx.fr', { records: ['1.2.3.4'], status: 'ok' });
    expect((await checkEmail(ctx, 'contact@ok.fr')).level).toBe('ok');
    expect((await checkEmail(ctx, 'contact@@ok.fr')).level).toBe('bad');
    expect((await checkEmail(ctx, 'x@yopmail.com')).level).toBe('bad');
    expect((await checkEmail(ctx, 'x@amx.fr')).level).toBe('warn');
    expect((await checkEmail(ctx, 'x@mort-domaine.fr')).reasons[0]).toMatch(/ne reçoit pas/);
    expect((await checkEmail(ctx, 'noreply@ok.fr')).level).toBe('bad');
  });

  it('diagnostic du domaine : SPF, DKIM, DMARC avec conseils IONOS', async () => {
    const ctx = await newCtx();
    const svc = fakeServices();
    ctx.services = svc;
    svc.dns.set('MX signal-digital.fr', { records: ['10 mx00.ionos.fr.'], status: 'ok' });
    svc.dns.set('TXT signal-digital.fr', { records: ['v=spf1 include:_spf-eu.ionos.com ~all'], status: 'ok' });
    let d = await diagnoseDomain(ctx, 'contact@signal-digital.fr', { provider: 'ionos' });
    expect(d.map((i) => [i.key, i.level])).toEqual([['mx', 'ok'], ['spf', 'ok'], ['dkim', 'warn'], ['dmarc', 'warn']]);
    expect(d[3].advice).toMatch(/_dmarc/);
    svc.dns.set('TXT s1-ionos._domainkey.signal-digital.fr', { records: ['v=DKIM1; k=rsa; p=MIIB'], status: 'ok' });
    svc.dns.set('TXT _dmarc.signal-digital.fr', { records: ['v=DMARC1; p=none;'], status: 'ok' });
    svc.dns.set('TXT signal-digital.fr', { records: ['v=spf1 +all', 'v=spf1 -all'], status: 'ok' });
    d = await diagnoseDomain(ctx, 'signal-digital.fr', { provider: 'ionos' });
    expect(d.map((i) => i.level)).toEqual(['ok', 'bad', 'ok', 'ok']);
  });

  it('relances du jour envoyées en lot (adresse invalide écartée)', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const svc = fakeServices();
    ctx.services = svc;
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr' });
    svc.secrets.set('smtp_password', 'x');
    svc.dns.set('MX bm.fr', { records: ['10 mx.bm.fr.'], status: 'ok' });
    await allowTestSending(ctx.db);
    const ids: number[] = [];
    for (const [siren, email] of [['811234567', 'contact@bm.fr'], ['822345678', 'contact@inexistant-zz.fr']] as const) {
      const id = await seedCandidate(ctx.db, { siren, name: `Entreprise ${siren}`, email });
      await generateDrafts(ctx.db, id);
      await promoteCandidate(ctx, id, { force: true });
      const e = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email')!;
      await ctx.db.run("UPDATE outreach_drafts SET recipient = ? WHERE id = ?", [email, e.id]);
      if (email.endsWith('bm.fr')) await sendDraftBySmtp(ctx, e.id);
      else await markDraftSent(ctx, e.id);
      // relances : rendues dues
      await ctx.db.run("UPDATE outreach_drafts SET scheduled_for = '2000-01-01', recipient = ? WHERE candidate_id = ? AND step > 0", [email, id]);
      ids.push(id);
    }
    await releaseDueFollowUps(ctx.db);
    const due = await dueFollowUps(ctx);
    expect(due.length).toBeGreaterThanOrEqual(2);
    const before = svc.mails.length;
    const r = await sendFollowUpBatch(ctx, due.map((d) => d.id), { pauseMs: 0 });
    expect(r.failed.every((f) => /ne reçoit pas/.test(f.error))).toBe(true);
    expect(r.failed.length).toBeGreaterThan(0);
    expect(svc.mails.length - before).toBe(r.sent);
    expect(r.sent).toBeGreaterThan(0);
  });

  it('Google Places : entrepreneur individuel (nom de famille, puis activité + adresse) et erreurs explicites', async () => {
    const exec = JSON.stringify([{ first_name: 'Jean', last_name: 'Dupont', role: '' }]);
    const sole = { name: 'DUPONT JEAN', enseigne: null, city: 'Alençon', postal_code: '61000', latitude: 48.43, longitude: 0.09, address: '12 RUE DES LILAS 61000 ALENCON', naf_label: 'Travaux d\'installation d\'eau et de gaz en tous locaux', executives: exec };
    const near = { latitude: 48.4301, longitude: 0.0901 };
    // Nom de famille dans le nom commercial
    expect(pickPlace([{ id: 'a', displayName: { text: 'Plomberie Dupont' }, formattedAddress: '12 Rue des Lilas, 61000 Alençon', location: near }], sole)?.place_id).toBe('a');
    // Mot générique seul : refusé
    expect(pickPlace([{ id: 'b', displayName: { text: 'Boulangerie Durand' }, formattedAddress: '1 rue X, 69001 Lyon' }], { name: 'Boulangerie Martin', enseigne: null, city: 'Lyon', postal_code: '69001', latitude: null, longitude: null })).toBeNull();
    // Nom sans rapport : seulement par l'adresse, à moins de 150 m et même code postal
    const other = { id: 'c', displayName: { text: 'Aqua Services 61' }, formattedAddress: '12 Rue des Lilas, 61000 Alençon', location: near, nationalPhoneNumber: '02 33 00 00 00' };
    expect(pickPlace([other], sole)).toBeNull();
    expect(pickPlace([other], sole, { byAddress: true })?.phone).toBe('02 33 00 00 00');
    expect(pickPlace([{ ...other, location: { latitude: 48.44, longitude: 0.09 } }], sole, { byAddress: true })).toBeNull();

    const ctx = await newCtx();
    let n = 0;
    const svc = fakeServices(() => ({ status: 200, body: { places: n++ === 0 ? [] : [other] } }));
    ctx.services = svc;
    svc.secrets.set('google_places_api_key', 'k');
    await patchSetting(ctx.db, 'places', { enabled: true, monthly_requests: 50 });
    const r = await placesLookup(ctx, sole);
    expect(r.match?.place_id).toBe('c');
    expect((svc.calls[0].body as any).textQuery).toBe('DUPONT JEAN 12 RUE DES LILAS 61000 Alençon');
    expect((svc.calls[1].body as any).textQuery).toBe("Travaux d'installation d'eau 12 RUE DES LILAS 61000 Alençon");

    const bad = fakeServices(() => ({ status: 403, body: { error: { message: 'Places API (New) has not been used in project 123 before or it is disabled.' } } }));
    ctx.services = bad;
    bad.secrets.set('google_places_api_key', 'k');
    expect((await placesLookup(ctx, sole)).skipped).toMatch(/n'est pas activée/);
    expect(googleError(400, { error: { message: 'API key not valid. Please pass a valid API key.' } })).toMatch(/clé API invalide/);
    expect(googleError(403, { error: { message: 'This API method requires billing to be enabled.' } })).toMatch(/facturation/);
    expect(googleError(403, { error: { message: 'Requests to this API places.googleapis.com method are blocked.' } })).toMatch(/restreinte/);
  });
});
