/**
 * Phase 1 — sécurisation et fiabilité. Données fictives, services simulés :
 * aucun email réel, aucun accès réseau.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '@/lib/db';
import { nodeDriver } from '@/lib/db/nodeDriver';
import { migrations } from '@/lib/db/migrations';
import { initDatabase } from '@/domain/seed';
import { getSetting, patchSetting } from '@/domain/settings';
import type { NetClient, NetRequest, NetResponse } from '@/lib/net';
import { allowTestSending, completeSetup, newCtx } from './helpers';
import { fakeServices, mail } from './fakeServices';
import { parseHtml, jsDependence } from '@/domain/prospecting/html';
import { findWebsite, type FetchedPage } from '@/domain/prospecting/website';
import { analysePages, exploitableFindings, finding } from '@/domain/prospecting/audit';
import { buildCallScript, buildEmail, buildLinkedIn, buildRdvConfirmation, buildRdvReminder, cleanPersonName, salutationFor, softObservations, type MessageContext } from '@/domain/prospecting/messages';
import { checkMessage, messageCore, type GuardFacts } from '@/domain/prospecting/messageGuard';
import { classifyEmail, pickEmail, recentContactConflict } from '@/domain/prospecting/contacts';
import {
  analyseCandidate, confirmCandidateEmail, confirmNoSite, generateDrafts, getCandidate, guardInfo, listDrafts, markDraftSent, promoteCandidate, recordReply, releaseDueFollowUps, updateDraft,
} from '@/domain/prospecting/candidates';
import { sendDraftBySmtp, sendFollowUpBatch } from '@/domain/prospecting/smtp';
import { assertCanSend, sendingBudget } from '@/domain/prospecting/sendGuard';
import { syncInbox } from '@/domain/prospecting/inbox';
import { findOptout } from '@/domain/prospecting/compliance';
import { segmentFor } from '@/domain/prospecting/targeting';
import { DEFAULT_SETTINGS } from '@/domain/settings';

afterEach(() => { vi.useRealTimers(); });

// ---------- Outils ----------

function res(req: NetRequest, body: string, extra: Partial<NetResponse> = {}): NetResponse {
  return { status: 200, url: req.url, redirects: [], headers: { 'content-type': 'text/html; charset=utf-8' }, body, bytes: body.length, truncated: false, elapsed_ms: 200, ...extra };
}

/** Faux Internet : chaque test décrit ses sites ; tout le reste est introuvable (DNS). */
function web(sites: Record<string, (req: NetRequest, u: URL) => NetResponse>): NetClient {
  return {
    async fetch(req) {
      const u = new URL(req.url);
      if (u.hostname.startsWith('overpass')) return res(req, JSON.stringify({ elements: [] }));
      const h = sites[u.hostname];
      if (h) return h(req, u);
      throw new Error('Connexion impossible : dns error: failed to lookup address information');
    },
  };
}

function page(url: string, html: string): FetchedPage {
  return { url, res: { status: 200, url, redirects: [], headers: { 'content-type': 'text/html' }, body: html, bytes: html.length, truncated: false, elapsed_ms: 150 }, page: parseHtml(html) };
}

const IDENT = { name: 'Plomberie Alpha', enseigne: null, siren: '123456789', city: 'Lyon', postal_code: '69001', latitude: 45.7, longitude: 4.8 };

function msgCtx(over: Partial<MessageContext['candidate']> = {}, findings: MessageContext['findings'] = []): MessageContext {
  const s = DEFAULT_SETTINGS;
  return {
    candidate: { id: 1, name: 'PLOMBERIE ALPHA', enseigne: 'Plomberie Alpha', city: 'Lyon', naf_label: null, website: null, website_status: 'absent', executives: [{ first_name: 'Paul', last_name: 'Martin', role: 'Gérant' }], ...over },
    findings,
    company: { ...s.company, trade_name: 'Signal Digital', manager: 'Giovani Zunino', email: 'contact@signal-digital.fr' },
    prospecting: s.prospecting,
    signature: 'Giovani Zunino\nSignal Digital',
    slots: [],
  };
}

function facts(over: Partial<GuardFacts> = {}): GuardFacts {
  return { channel: 'email', step: 0, expectedSalutation: 'Bonjour Paul Martin,', site: 'incertain', confirmedCodes: [], allowedNumbers: [], optoutEmail: 'contact@signal-digital.fr', ...over };
}

const OPTOUT = "Message envoyé par Signal Digital à votre adresse professionnelle (sources publiques : annuaire des entreprises, votre site). Pour ne plus être contacté, répondez « STOP » ou écrivez à contact@signal-digital.fr.";
const email = (core: string) => `${core}\n\nBien cordialement,\nGiovani Zunino\n\n—\n${OPTOUT}`;
const CORE_OK = "Bonjour Paul Martin,\n\nJe suis Giovani Zunino, développeur web indépendant. J'accompagne des artisans de la région de Lyon pour leur visibilité sur Internet : site, référencement local et fiche Google.\n\nSeriez-vous d'accord pour que je vous envoie deux ou trois idées simples ? C'est gratuit et sans engagement.";

/** Base de test prête à envoyer (services simulés). */
async function sendingSetup(opts: { imap?: boolean } = {}) {
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  const svc = fakeServices();
  ctx.services = svc;
  await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr' });
  svc.secrets.set('smtp_password', 'x');
  await allowTestSending(ctx.db, { imap: opts.imap });
  let n = 0;
  const add = async (email: string, over: Record<string, unknown> = {}) => {
    n += 1;
    svc.dns.set(`MX ${email.split('@')[1]}`, { records: ['10 mx.'], status: 'ok' });
    const base: Record<string, unknown> = {
      name: `Entreprise ${n}`, siren: `8${String(n).padStart(8, '0')}`, city: 'Lyon', source: 'sirene', status: 'qualifie', score: 70, email, naf_code: '43.22A',
      website_status: 'absent', site_state: 'non_trouve', no_site_confirmed_at: '2026-12-01T10:00:00Z', email_status: 'manuelle',
      executives: JSON.stringify([{ first_name: 'Anne', last_name: 'Durand', role: 'Gérante' }]), ...over,
    };
    const keys = Object.keys(base);
    const id = (await ctx.db.run(`INSERT INTO prospect_candidates (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => base[k] as any))).lastInsertId as number;
    await generateDrafts(ctx.db, id);
    await promoteCandidate(ctx, id, { force: true });
    const first = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.channel === 'email' && d.step === 0)!;
    return { id, first };
  };
  return { ctx, svc, add };
}

// ---------- 2. Détection des sites ----------

async function agentCtx() {
  const ctx = await newCtx();
  await patchSetting(ctx.db, 'prospecting', { enabled: true, crawl_delay_ms: 0 });
  return ctx;
}

describe('détection des sites', () => {
  it('site existant mais inaccessible : « inaccessible », jamais « aucun site »', async () => {
    const ctx = await agentCtx();
    ctx.net = web({ 'www.plomberie-alpha.fr': (req) => res(req, 'Erreur serveur', { status: 500 }) });
    const r = await findWebsite(ctx, { ...IDENT, website: 'https://www.plomberie-alpha.fr', websiteSource: 'google' });
    expect(r).toMatchObject({ state: 'inaccessible', status: 'hors_ligne', source: 'google', confidence: 'moyenne' });
    expect(r.url).toMatch(/^https:\/\/www\.plomberie-alpha\.fr/);
    // Message : rien n'est affirmé sur le site (ni présence, ni absence).
    const e = buildEmail(msgCtx({ website: r.url, website_status: r.status, site_state: r.state }));
    expect(messageCore(e.body)).not.toMatch(/pas trouvé de site|pas de site|votre site/i);
    expect(checkMessage(e, facts({ expectedSalutation: 'Bonjour Paul Martin,' })).ok).toBe(true);
  });

  it('aucun site retrouvé : « non trouvé », qui n’est pas une preuve d’absence', async () => {
    const ctx = await agentCtx();
    ctx.net = web({});
    const r = await findWebsite(ctx, IDENT);
    expect(r).toMatchObject({ state: 'non_trouve', status: 'absent', source: 'aucune', confidence: 'faible' });
    expect(r.how).toMatch(/pas la preuve/);
    // Sans confirmation humaine : jamais « je n'ai pas trouvé de site ».
    const unconfirmed = buildEmail(msgCtx({ site_state: 'non_trouve' }));
    expect(unconfirmed.body).not.toMatch(/pas trouvé de site/);
    const claim = { subject: 'Plomberie Alpha', body: email(CORE_OK.replace("J'accompagne", "Je n'ai pas trouvé de site Internet pour Plomberie Alpha. J'accompagne")) };
    expect(checkMessage(claim, facts()).errors.join(' ')).toMatch(/absence de site sans confirmation humaine/);
    // Après « Confirmer l'absence de site » : la mention devient possible.
    const confirmed = buildEmail(msgCtx({ site_state: 'non_trouve', no_site_confirmed_at: '2026-12-20T10:00:00Z' }));
    expect(confirmed.body).toMatch(/pas trouvé de site Internet/);
    expect(checkMessage(confirmed, facts({ site: 'absence_confirmee' })).ok).toBe(true);
  });

  it('domaine en attente (parking) et site protégé contre les robots', async () => {
    const ctx = await agentCtx();
    ctx.net = web({ 'www.plomberie-alpha.fr': (req) => res(req, '<html><title>plomberie-alpha.fr</title><body>Ce nom de domaine a été réservé</body></html>') });
    expect(await findWebsite(ctx, { ...IDENT, website: 'www.plomberie-alpha.fr' })).toMatchObject({ state: 'parking', source: 'manuel' });
    ctx.net = web({ 'www.plomberie-alpha.fr': (req) => res(req, 'Forbidden', { status: 403 }) });
    expect(await findWebsite(ctx, IDENT)).toMatchObject({ state: 'protege', status: 'a_verifier' });
  });

  it('homonymie : site au même nom dans un autre département → informations contradictoires', async () => {
    const ctx = await agentCtx();
    ctx.net = web({ 'www.plomberie-alpha.fr': (req) => res(req, '<html><title>Plomberie Alpha</title><body><h1>Plomberie Alpha</h1><p>12 rue des Lilas, 31000 Toulouse</p></body></html>') });
    const r = await findWebsite(ctx, { ...IDENT, website: 'https://www.plomberie-alpha.fr' });
    expect(r).toMatchObject({ state: 'contradictoire', status: 'a_verifier', source: 'manuel' });
    expect(r.how).toMatch(/homonyme/);
  });

  it('site confirmé (SIREN) puis analyse : état, source, confiance et date enregistrés ; données historiques inchangées', async () => {
    const ctx = await agentCtx();
    await completeSetup(ctx.db);
    ctx.net = web({
      'www.plomberie-alpha.fr': (req, u) => u.pathname === '/'
        ? res(req, `<html lang="fr"><head><meta name="viewport" content="width=device-width"><title>Plomberie Alpha — Lyon</title></head><body><h1>Plomberie Alpha</h1><p>Plombier à Lyon 69001. ${'Dépannage rapide. '.repeat(60)}</p><p>SIREN 123 456 789</p><a href="mailto:contact@plomberie-alpha.fr">écrire</a><a href="mailto:support@agence-web-exemple.fr">site réalisé par</a></body></html>`)
        : res(req, '', { status: 404 }),
    });
    const id = (await ctx.db.run(
      "INSERT INTO prospect_candidates (name, siren, city, postal_code, source, status, naf_code, website, executives) VALUES ('PLOMBERIE ALPHA', '123456789', 'Lyon', '69001', 'sirene', 'nouveau', '43.22A', 'https://www.plomberie-alpha.fr', '[]')",
    )).lastInsertId;
    await analyseCandidate(ctx, id, { pagespeed: false });
    const c = (await getCandidate(ctx.db, id))!;
    expect(c).toMatchObject({ site_state: 'confirme', site_source: 'manuel', site_confidence: 'haute', website_status: 'verifie', email: 'contact@plomberie-alpha.fr', email_status: 'confirmee', email_source: 'site', segment: 'batiment' });
    expect(c.site_checked_at).toBeTruthy();
    // Adresse du prestataire (autre domaine) écartée et conservée pour information.
    expect(JSON.parse(c.extra).rejected_emails).toEqual(['support@agence-web-exemple.fr']);
  });
});

// ---------- 3. Fiabilité des audits ----------

describe('fiabilité des audits', () => {
  it('site dépendant de JavaScript : audit partiel, constats de contenu non confirmés et inexploitables', () => {
    const html = '<!doctype html><html><head><title>Garage</title><script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script></head><body><div id="root"></div><noscript>Activez JavaScript pour afficher ce site.</noscript></body></html>';
    const home = page('https://www.garage-x.fr/', html);
    expect(jsDependence(home.page)).toMatch(/JavaScript/);
    const r = analysePages(home, [], { city: 'Lyon', todayYear: 2026, httpsRedirect: true, sitemap: true, now: '2026-12-23T10:00:00.000Z' });
    expect(r.partial).toMatch(/JavaScript/);
    expect(r.data.partial ?? r.partial).toBeTruthy();
    const content = r.findings.filter((f) => ['thin_content', 'no_h1', 'no_contact', 'no_legal'].includes(f.code));
    expect(content.length).toBeGreaterThan(0);
    expect(content.every((f) => f.confidence === 'non_confirme')).toBe(true);
    // Chaque constat porte une preuve d'origine : URL, date, niveau de confiance.
    expect(r.findings.every((f) => f.url === 'https://www.garage-x.fr/' && f.observed_at === '2026-12-23T10:00:00.000Z' && !!f.confidence)).toBe(true);
    expect(exploitableFindings(r.findings, 'confirme').some((f) => ['thin_content', 'no_h1', 'no_contact'].includes(f.code))).toBe(false);
  });

  it('lenteur sans mesure mobile et copyright ancien : jamais utilisés commercialement', () => {
    const slow = { ...finding('slow_server', '2,4 s'), confidence: 'non_confirme' as const };
    const copy = { ...finding('old_copyright', '© 2015'), confidence: 'non_confirme' as const };
    const usable = exploitableFindings([slow, copy], 'confirme');
    expect(usable).toEqual([]);
    expect(softObservations([{ ...copy, confidence: 'confirme' }], 'Lyon')).toEqual([]); // l'année n'est jamais une preuve d'abandon
    const body = email(CORE_OK.replace("J'accompagne", 'Votre site met du temps à s’ouvrir sur téléphone. J’accompagne'));
    expect(checkMessage({ subject: 'Plomberie Alpha', body }, facts({ site: 'confirme' })).errors.join(' ')).toMatch(/lenteur sans mesure mobile/);
    // Avec une mesure mobile PageSpeed confirmée : autorisé.
    expect(checkMessage({ subject: 'Plomberie Alpha', body }, facts({ site: 'confirme', confirmedCodes: ['psi_perf_low'] })).errors.join(' ')).not.toMatch(/lenteur/);
    expect(checkMessage({ subject: 'X', body: email(CORE_OK.replace("J'accompagne", 'Votre site semble abandonné. J’accompagne')) }, facts({ site: 'confirme' })).errors.join(' ')).toMatch(/abandonné/);
  });

  it('constats historiques sans niveau de confiance : inexploitables ; site non confirmé : aucun constat utilisé', () => {
    const legacy = finding('no_meta_description');
    expect(exploitableFindings([legacy], 'confirme')).toEqual([]);
    const ok = { ...finding('no_meta_description'), confidence: 'confirme' as const };
    expect(exploitableFindings([ok], 'probable')).toEqual([]);
    expect(exploitableFindings([ok], 'confirme')).toHaveLength(1);
    // Script d'appel : pas de constat brut ni de site affirmé quand il n'est pas confirmé.
    const call = buildCallScript(msgCtx({ website: 'https://x.fr', website_status: 'trouve', site_state: 'probable' }, [ok]));
    expect(call.body).not.toMatch(/J'ai regardé le site/);
  });
});

// ---------- 4. Fiabilité des contacts ----------

describe('fiabilité des contacts', () => {
  it('adresse d’un tiers écartée ; adresse grand public ou site seulement probable : à vérifier', () => {
    const site = { url: 'https://www.plomberie-alpha.fr/', state: 'confirme' };
    expect(classifyEmail('contact@plomberie-alpha.fr', site, 'site')).toBe('confirmee');
    expect(classifyEmail('devis@lyon.plomberie-alpha.fr', site, 'site')).toBe('confirmee');
    expect(classifyEmail('contact@agence-web-exemple.fr', site, 'site')).toBe('tiers');
    expect(classifyEmail('plomberie.alpha@gmail.com', site, 'site')).toBe('incertaine');
    expect(classifyEmail('contact@plomberie-alpha.fr', { ...site, state: 'probable' }, 'site')).toBe('incertaine');
    expect(classifyEmail('contact@commerce.fr', { url: null, state: 'non_trouve' }, 'openstreetmap')).toBe('incertaine');
    expect(pickEmail(['webmaster@agence-web-exemple.fr'], site)).toEqual({ email: null, status: null, rejected: ['webmaster@agence-web-exemple.fr'] });
    expect(pickEmail(['jean@plomberie-alpha.fr', 'contact@plomberie-alpha.fr', 'x@hebergeur.fr'], site)).toMatchObject({ email: 'contact@plomberie-alpha.fr', status: 'confirmee', rejected: ['x@hebergeur.fr'] });
  });

  it('adresse incertaine : envoi bloqué jusqu’à « Confirmer l’adresse »', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { id, first } = await add('plombier.alpha@gmail.com', { email_status: 'incertaine' });
    await expect(sendDraftBySmtp(ctx, first.id)).rejects.toThrow(/Adresse à vérifier/);
    expect(svc.mails).toHaveLength(0);
    await confirmCandidateEmail(ctx.db, id, 'page Contact du site');
    await sendDraftBySmtp(ctx, first.id);
    expect(svc.mails).toHaveLength(1);
  });

  it('doublons sur 90 jours : même adresse, même domaine professionnel ; messageries grand public distinguées', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const a = await add('contact@bm.fr');
    await sendDraftBySmtp(ctx, a.first.id);
    const b = await add('devis@bm.fr');
    await expect(sendDraftBySmtp(ctx, b.first.id)).rejects.toThrow(/Doublon : le domaine bm\.fr/);
    const g1 = await add('anne.durand@gmail.com');
    await sendDraftBySmtp(ctx, g1.first.id);
    const g2 = await add('luc.martin@gmail.com');
    await sendDraftBySmtp(ctx, g2.first.id); // autre personne sur gmail.com : autorisé
    const g3 = await add('anne.durand@gmail.com');
    await expect(sendDraftBySmtp(ctx, g3.first.id)).rejects.toThrow(/Doublon : cette adresse/);
    expect(svc.mails).toHaveLength(3);
    // Au-delà de 90 jours : plus de conflit.
    await ctx.db.run("UPDATE outreach_drafts SET sent_at = '2026-08-01T10:00:00.000Z' WHERE status = 'envoye'");
    expect(await recentContactConflict(ctx.db, 'devis@bm.fr', b.id)).toBeNull();
  });

  it('listes d’opposition préservées : STOP reçu → opposition, relances annulées, aucun envoi', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { id, first } = await add('contact@bm.fr');
    await sendDraftBySmtp(ctx, first.id);
    svc.inbox.push(mail({ uid: 9, message_id: '<9@x>', from: 'contact@bm.fr', subject: 'Re: Entreprise 1', text: 'STOP, merci de ne plus me contacter.' }));
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE candidate_id = ? AND step = 1", [id]);
    const follow = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.step === 1)!;
    await expect(sendDraftBySmtp(ctx, follow.id)).rejects.toThrow(/opposition|bloquée|annulé/i);
    expect(svc.mails).toHaveLength(1);
    expect(await findOptout(ctx.db, { email: 'contact@bm.fr' })).toBeTruthy();
    const sent = (await ctx.db.get<any>('SELECT opted_out_at, replied_at, reply_sentiment FROM outreach_drafts WHERE id = ?', [first.id]))!;
    expect(sent.opted_out_at).toBeTruthy();
    expect(sent.reply_sentiment).toBe('negatif');
  });
});

// ---------- 5. Validateur des messages ----------

describe('validateur des messages', () => {
  it('salutation mal formatée ou incertaine : « Bonjour, »', () => {
    expect(salutationFor([{ first_name: 'Paul', last_name: 'Martin' }])).toBe('Bonjour Paul Martin,');
    expect(salutationFor([{ first_name: '', last_name: 'Martin' }])).toBe('Bonjour,');
    expect(salutationFor([{ first_name: 'PAUL', last_name: 'MARTIN' }])).toBe('Bonjour,');
    expect(salutationFor([{ first_name: 'Paul', last_name: 'Martin2' }])).toBe('Bonjour,');
    expect(salutationFor([{ first_name: 'null', last_name: 'Martin' }])).toBe('Bonjour,');
    expect(salutationFor([])).toBe('Bonjour,');
    expect(cleanPersonName('Jean-Pierre', "D'Arcy")).toBe("Jean-Pierre D'Arcy");
    const e = buildEmail(msgCtx({ executives: [{ first_name: 'M', last_name: 'DUPONT SARL 2', role: '' }] }));
    expect(e.body.startsWith('Bonjour,\n')).toBe(true);
    const bad = { subject: 'Plomberie Alpha', body: email(CORE_OK.replace('Bonjour Paul Martin,', 'Bonjour Monsieur DUPONT,')) };
    expect(checkMessage(bad, facts()).errors.join(' ')).toMatch(/Salutation incohérente/);
  });

  it('affirmations non étayées, chiffres inventés, promesses, alarmisme, faux « Re: », lien, mention RGPD', () => {
    const f = facts({ allowedNumbers: ['4,1', '12'] });
    const check = (core: string, subject = 'Plomberie Alpha', fx = f) => checkMessage({ subject, body: email(core) }, fx).errors.join(' | ');
    expect(checkMessage({ subject: 'Plomberie Alpha', body: email(CORE_OK) }, f).ok).toBe(true);
    expect(check(CORE_OK.replace("J'accompagne", 'Vous avez 87 avis Google. J’accompagne'))).toMatch(/Chiffre\(s\) absent\(s\) des faits fournis : 87/);
    expect(check(CORE_OK.replace("J'accompagne", 'Vous avez 12 avis Google. J’accompagne'))).not.toMatch(/Chiffre/);
    expect(check(CORE_OK.replace("C'est gratuit", 'Première page de Google garantie. C’est gratuit'))).toMatch(/Promesse de résultat/);
    expect(check(CORE_OK.replace("C'est gratuit", 'Vous pourriez doubler vos demandes. C’est gratuit'))).toMatch(/Promesse de résultat/);
    expect(check(CORE_OK.replace("J'accompagne", 'Vos concurrents vous prennent des clients. J’accompagne'))).toMatch(/alarmiste/);
    expect(check(CORE_OK.replace("J'accompagne", 'Votre site n’est pas conforme : risque d’amende CNIL. J’accompagne'))).toMatch(/alarmiste \((CNIL|risque juridique)\)/);
    expect(check(CORE_OK, 'Re: votre demande')).toMatch(/Faux objet de réponse/);
    expect(check(CORE_OK.replace("C'est gratuit", 'Réservez ici : https://calendar.app.google/x. C’est gratuit'))).toMatch(/Lien dans un premier email/);
    expect(check('Bonjour Paul Martin,\n\nUn mot rapide.')).toMatch(/Longueur hors limites/);
    expect(check(`${CORE_OK}\n\n${'Encore une phrase assez longue pour rien. '.repeat(20)}`)).toMatch(/Longueur hors limites/);
    expect(checkMessage({ subject: 'Plomberie Alpha', body: `${CORE_OK}\n\nBien cordialement,\nGiovani` }, f).errors.join(' ')).toMatch(/Mention d'information et d'opposition/);
    // Relance : « Re: » légitime (même conversation) et lien autorisé.
    expect(checkMessage({ subject: 'Re: Plomberie Alpha', body: email('Bonjour Paul Martin,\n\nJe me permets de revenir vers vous, au cas où mon message serait passé inaperçu. Si le sujet vous intéresse : https://calendar.app.google/x') }, facts({ step: 1 })).ok).toBe(true);
  });

  it('modèles intégrés : chaque variante passe le validateur', () => {
    const okF = { ...finding('no_meta_description'), confidence: 'confirme' as const };
    const variants: [Partial<MessageContext['candidate']>, GuardFacts['site'], MessageContext['findings']][] = [
      [{ site_state: 'non_trouve' }, 'incertain', []],
      [{ site_state: 'inaccessible', website: 'https://x.fr' }, 'incertain', []],
      [{ site_state: 'non_trouve', no_site_confirmed_at: '2026-12-01' }, 'absence_confirmee', []],
      [{ site_state: 'confirme', website: 'https://x.fr', website_status: 'verifie' }, 'confirme', [okF]],
      [{ site_state: 'confirme', website: 'https://x.fr', website_status: 'verifie' }, 'confirme', []],
    ];
    for (const [cand, site, fs] of variants) {
      const m = msgCtx(cand, fs);
      const e = buildEmail(m);
      const r = checkMessage(e, facts({ site, confirmedCodes: fs.map((x) => x.code) }));
      expect(r.errors, `${JSON.stringify(cand)} → ${e.body}`).toEqual([]);
      expect(checkMessage(buildLinkedIn(m), facts({ channel: 'linkedin', site })).errors).toEqual([]);
      expect(checkMessage(buildCallScript(m), facts({ channel: 'appel', site })).errors).toEqual([]);
      expect(checkMessage(buildRdvConfirmation(m, '2027-01-06T14:30:00'), facts({ step: 20, site })).errors).toEqual([]);
      expect(checkMessage(buildRdvReminder(m, '2027-01-06T14:30:00'), facts({ step: 21, site })).errors).toEqual([]);
    }
  });

  it('message modifié à la main : nouvelle vérification ; envoi bloqué avec la raison', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { first } = await add('contact@bm.fr');
    await updateDraft(ctx.db, first.id, { body: first.body.replace('Bonjour Anne Durand,', 'Bonjour Anne Durand,\n\nVos concurrents sont mieux référencés que vous.') });
    const d = (await listDrafts(ctx.db, { candidateId: first.candidate_id! })).find((x) => x.id === first.id)!;
    expect(guardInfo(d).errors.join(' ')).toMatch(/alarmiste/);
    await expect(sendDraftBySmtp(ctx, first.id)).rejects.toThrow(/Message refusé par le validateur/);
    expect(svc.mails).toHaveLength(0);
  });
});

// ---------- 6. Sécurisation des envois ----------

describe('sécurisation des envois', () => {
  it('suspension par défaut : aucun envoi, ni relance dans la file', async () => {
    const ctx = await newCtx();
    expect((await getSetting(ctx.db, 'prospecting')).sending_paused).toBe(true);
    expect((await getSetting(ctx.db, 'prospecting')).daily_new_contacts_cap).toBe(20);
    const { ctx: c2, svc, add } = await sendingSetup();
    const { first } = await add('contact@bm.fr');
    await patchSetting(c2.db, 'prospecting', { sending_paused: true });
    await expect(sendDraftBySmtp(c2, first.id)).rejects.toThrow(/suspendus/);
    await expect(assertCanSend(c2, first.id)).rejects.toThrow(/suspendus/); // même contrôle avant « Ouvrir dans ma messagerie »
    expect(svc.mails).toHaveLength(0);
  });

  it('dépassement du plafond : nouveaux contacts puis total quotidien ; week-end', async () => {
    const { ctx, svc, add } = await sendingSetup();
    await patchSetting(ctx.db, 'prospecting', { daily_new_contacts_cap: 2, daily_send_cap: 3 });
    const a = await add('a@a-exemple.fr');
    const b = await add('b@b-exemple.fr');
    const c = await add('c@c-exemple.fr');
    await sendDraftBySmtp(ctx, a.first.id);
    await sendDraftBySmtp(ctx, b.first.id);
    await expect(sendDraftBySmtp(ctx, c.first.id)).rejects.toThrow(/Plafond de nouveaux contacts atteint : 2/);
    expect(await sendingBudget(ctx)).toMatchObject({ newToday: 2, totalToday: 2 });
    // Relance : comptée dans le plafond global.
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE candidate_id IN (?, ?) AND step = 1", [a.id, b.id]);
    const fa = (await listDrafts(ctx.db, { candidateId: a.id })).find((d) => d.step === 1)!;
    const fb = (await listDrafts(ctx.db, { candidateId: b.id })).find((d) => d.step === 1)!;
    await sendDraftBySmtp(ctx, fa.id);
    await expect(sendDraftBySmtp(ctx, fb.id)).rejects.toThrow(/Plafond quotidien atteint/);
    expect(svc.mails).toHaveLength(3);
    // Le lendemain (samedi) : pas d'envoi le week-end.
    vi.setSystemTime(new Date('2026-12-26T10:00:00'));
    await expect(sendDraftBySmtp(ctx, c.first.id)).rejects.toThrow(/week-end/);
  });

  it('espacement des envois', async () => {
    const { ctx, add } = await sendingSetup();
    await patchSetting(ctx.db, 'prospecting', { send_spacing_seconds: 60 });
    const a = await add('a@a-exemple.fr');
    const b = await add('b@b-exemple.fr');
    await sendDraftBySmtp(ctx, a.first.id);
    await expect(sendDraftBySmtp(ctx, b.first.id)).rejects.toThrow(/patientez encore 60 s/);
    vi.setSystemTime(new Date(Date.now() + 61_000));
    await sendDraftBySmtp(ctx, b.first.id);
  });

  it('réponse reçue avant la relance : boîte lue juste avant, relance bloquée et annulée', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { id, first } = await add('contact@bm.fr');
    await sendDraftBySmtp(ctx, first.id);
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE candidate_id = ? AND step = 1", [id]);
    const follow = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.step === 1)!;
    svc.inbox.push(mail({ uid: 5, message_id: '<r@x>', from: 'Anne Durand <contact@bm.fr>', subject: 'Re: Entreprise 1', text: 'Bonjour, oui, appelez-moi jeudi.' }));
    const before = svc.inboxQueries.length;
    await expect(sendDraftBySmtp(ctx, follow.id)).rejects.toThrow(/répondu|annulée|bloquée/);
    expect(svc.inboxQueries.length).toBe(before + 1); // lecture faite au moment de la relance
    expect(svc.mails).toHaveLength(1);
    expect((await listDrafts(ctx.db, { candidateId: id })).find((d) => d.id === follow.id)!.status).toBe('annule');
    const sent = (await ctx.db.get<any>('SELECT replied_at, reply_sentiment FROM outreach_drafts WHERE id = ?', [first.id]))!;
    expect(sent.replied_at).toBeTruthy();
    expect(sent.reply_sentiment).toBe('a_qualifier');
    // Réponse enregistrée : plus aucune relance ne repasse dans la file.
    await ctx.db.run("UPDATE outreach_drafts SET status = 'planifie', scheduled_for = '2000-01-01' WHERE id = ?", [follow.id]);
    expect(await releaseDueFollowUps(ctx.db, '2026-12-23')).toBe(0);
  });

  it('échec de la synchronisation IMAP (ou boîte non configurée) : relance bloquée', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { id, first } = await add('contact@bm.fr');
    await sendDraftBySmtp(ctx, first.id);
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE candidate_id = ? AND step = 1", [id]);
    const follow = (await listDrafts(ctx.db, { candidateId: id })).find((d) => d.step === 1)!;
    svc.inboxFetch = async () => { throw new Error('Connexion IMAP refusée'); };
    await expect(sendDraftBySmtp(ctx, follow.id)).rejects.toThrow(/Relance bloquée : la vérification des réponses a échoué \(Connexion IMAP refusée\)/);
    await expect(sendFollowUpBatch(ctx, [follow.id], { pauseMs: 0 })).rejects.toThrow(/Relance bloquée/);
    await patchSetting(ctx.db, 'email', { imap_enabled: false });
    await expect(sendDraftBySmtp(ctx, follow.id)).rejects.toThrow(/lecture de la boîte mail n'est pas possible/);
    expect(svc.mails).toHaveLength(1);
  });

  it('premier email sans pièce jointe, Message-ID conservé, relances les jours ouvrés', async () => {
    const { ctx, svc, add } = await sendingSetup();
    const { id, first } = await add('contact@bm.fr');
    await sendDraftBySmtp(ctx, first.id, { attachments: [{ filename: 'audit.pdf', content_b64: 'JVBERg==', mime: 'application/pdf' }] });
    expect(svc.mails[0].attachments).toEqual([]);
    expect(svc.mails[0].message_id).toMatch(/@signal-digital\.fr>$/);
    const planned = (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).filter((d) => d.channel === 'email');
    for (const p of planned) expect([0, 6]).not.toContain(new Date(`${p.scheduled_for}T12:00:00`).getDay());
    await ctx.db.run("UPDATE outreach_drafts SET status = 'brouillon' WHERE id = ?", [planned[0].id]);
    await sendDraftBySmtp(ctx, planned[0].id);
    expect(svc.mails[1].in_reply_to).toBe(svc.mails[0].message_id);
  });
});

// ---------- 7. Instrumentation commerciale ----------

describe('instrumentation commerciale', () => {
  it('segment, campagne, variante, générateur, version, envoi, statut SMTP, réponse, rendez-vous, rebond', async () => {
    const { ctx, svc, add } = await sendingSetup();
    await patchSetting(ctx.db, 'prospecting', { campaign: 'artisans-69-test' });
    const { id, first } = await add('contact@bm.fr');
    expect(first).toMatchObject({ segment: 'batiment', generator: 'modele', prompt_version: expect.stringMatching(/^modeles-/), variant: expect.stringMatching(/^sans-site-objet\d$/) });
    expect(segmentFor('56.10A')).toBe('restauration');
    expect(segmentFor(null)).toBe('inconnu');
    // Échec SMTP : enregistré, le message reste à envoyer.
    const realSend = svc.smtpSend;
    svc.smtpSend = async () => { throw new Error('535 Authentication failed'); };
    await expect(sendDraftBySmtp(ctx, first.id)).rejects.toThrow(/535/);
    let d = (await ctx.db.get<any>('SELECT * FROM outreach_drafts WHERE id = ?', [first.id]))!;
    expect(d).toMatchObject({ status: 'brouillon', smtp_status: 'echec', smtp_error: '535 Authentication failed' });
    svc.smtpSend = realSend;
    await sendDraftBySmtp(ctx, first.id);
    d = (await ctx.db.get<any>('SELECT * FROM outreach_drafts WHERE id = ?', [first.id]))!;
    expect(d).toMatchObject({ status: 'envoye', sent_via: 'smtp', smtp_status: 'accepte', smtp_error: null, campaign: 'artisans-69-test', segment: 'batiment' });
    expect(new Date(d.sent_at).toISOString()).toBe(new Date('2026-12-23T10:00:00').toISOString()); // date d'envoi (horloge de l'application)
    await recordReply(ctx, id, 'rdv', { rdvAt: '2027-01-06T14:30' });
    d = (await ctx.db.get<any>('SELECT * FROM outreach_drafts WHERE id = ?', [first.id]))!;
    expect(d).toMatchObject({ reply_sentiment: 'positif', meeting_at: '2027-01-06T14:30' });
    expect(d.replied_at).toBeTruthy();
    // Envoi confirmé à la main (messagerie) : « manuel », sans statut SMTP.
    const other = await add('contact@autre-exemple.fr');
    await markDraftSent(ctx, other.first.id);
    expect((await ctx.db.get<any>('SELECT sent_via, smtp_status FROM outreach_drafts WHERE id = ?', [other.first.id]))).toEqual({ sent_via: 'manuel', smtp_status: null });
    // Rebond.
    svc.inbox.push(mail({ uid: 3, message_id: '<b@x>', from: 'MAILER-DAEMON@ionos.fr', subject: 'Mail delivery failed', text: 'contact@autre-exemple.fr\n 550 user unknown' }));
    await syncInbox(ctx);
    expect((await ctx.db.get<any>('SELECT bounced_at FROM outreach_drafts WHERE id = ?', [other.first.id]))!.bounced_at).toBeTruthy();
  });

  it('absence de site confirmée à la main : l’audit le reflète', async () => {
    const { ctx, add } = await sendingSetup();
    const { id } = await add('contact@bm.fr', { no_site_confirmed_at: null });
    await ctx.db.run("INSERT INTO site_audits (candidate_id, url, data) VALUES (?, '', '{}')", [id]);
    await ctx.db.run("INSERT INTO audit_findings (audit_id, code, category, severity, message, service, confidence) VALUES ((SELECT id FROM site_audits WHERE candidate_id = ?), 'no_website', 'contenu', 'critique', 'Aucun site', 'Création de site', 'non_confirme')", [id]);
    await confirmNoSite(ctx.db, id);
    expect((await getCandidate(ctx.db, id))!.no_site_confirmed_at).toBeTruthy();
    expect((await ctx.db.get<any>("SELECT confidence FROM audit_findings WHERE code = 'no_website'"))!.confidence).toBe('confirme');
  });
});

// ---------- 8. Migration d'une base existante ----------

describe("migration d'une base existante", () => {
  it('base en version 11 avec données : sauvegarde demandée avant, rien de perdu, historique inconnu = NULL, envois suspendus', async () => {
    const driver = nodeDriver(':memory:');
    const db = createDb(driver);
    await db.batch(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    for (const m of migrations.filter((x) => x.version <= 11)) {
      await db.tx(async (t) => {
        await t.batch(m.sql);
        await t.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [m.version, m.name]);
      });
    }
    // Données d'une installation existante (fictives).
    await db.run("INSERT INTO settings (key, value) VALUES ('_seeded', '\"1\"')");
    await db.run("INSERT INTO settings (key, value) VALUES ('prospecting', ?)", [JSON.stringify({ enabled: true, min_score: 55, followup_days: [5, 12] })]);
    const cid = (await db.run("INSERT INTO prospect_candidates (name, siren, city, source, status, score, email, website, website_status) VALUES ('Boulangerie Ancienne', '811234567', 'Lyon', 'sirene', 'ajoute_crm', 72, 'contact@ancienne.fr', 'https://ancienne.fr', 'verifie')")).lastInsertId;
    const did = (await db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, recipient, subject, body, status, sent_at, message_id) VALUES (?, 'email', 0, 'contact@ancienne.fr', 'Objet', 'Texte envoyé', 'envoye', '2026-11-02T09:00:00Z', '<1@signal-digital.fr>')", [cid])).lastInsertId;
    const aid = (await db.run("INSERT INTO site_audits (candidate_id, url, data) VALUES (?, 'https://ancienne.fr', '{}')", [cid])).lastInsertId;
    await db.run("INSERT INTO audit_findings (audit_id, code, category, severity, message, service) VALUES (?, 'no_meta_description', 'seo', 'mineur', 'Pas de description', 'SEO')", [aid]);
    await db.run("INSERT INTO prospecting_optout (kind, value, reason) VALUES ('email', 'stop@exemple.fr', 'Réponse STOP')");
    const counts = async () => Object.fromEntries(await Promise.all(['prospect_candidates', 'outreach_drafts', 'site_audits', 'audit_findings', 'prospecting_optout', 'companies', 'invoices'].map(async (t) => [t, (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n])));
    const before = await counts();

    // Sauvegarde exigée avant la migration ; si elle échoue, rien n'est modifié.
    await expect(initDatabase(db, { beforeMigrate: async () => { throw new Error('disque plein'); } })).rejects.toThrow(/disque plein/);
    expect((await db.get<{ v: number }>('SELECT MAX(version) AS v FROM schema_migrations'))!.v).toBe(11);
    const calls: [number, number][] = [];
    await initDatabase(db, { beforeMigrate: async (from, to) => { calls.push([from, to]); } });
    expect(calls).toEqual([[11, migrations.at(-1)!.version]]);
    expect(await counts()).toEqual(before);

    const c = (await db.get<any>('SELECT * FROM prospect_candidates WHERE id = ?', [cid]))!;
    expect(c).toMatchObject({ name: 'Boulangerie Ancienne', email: 'contact@ancienne.fr', website_status: 'verifie', score: 72, site_state: null, site_source: null, email_status: null, segment: null });
    const d = (await db.get<any>('SELECT * FROM outreach_drafts WHERE id = ?', [did]))!;
    expect(d).toMatchObject({ body: 'Texte envoyé', status: 'envoye', message_id: '<1@signal-digital.fr>', sent_at: '2026-11-02T09:00:00Z', sent_via: null, smtp_status: null, segment: null, campaign: null, replied_at: null, reply_sentiment: null, meeting_at: null });
    expect((await db.get<any>("SELECT confidence, url FROM audit_findings WHERE audit_id = ?", [aid]))).toEqual({ confidence: null, url: null });
    expect(await findOptout(db, { email: 'stop@exemple.fr' })).toBeTruthy();
    const s = await getSetting(db, 'prospecting');
    // Autres réglages conservés ; agent désactivé par le garde-fou de bascule 2.0, valeur d'avant gardée.
    expect(s).toMatchObject({ enabled: false, min_score: 55, followup_days: [5, 12], sending_paused: true, daily_new_contacts_cap: 20 });
    expect(JSON.parse((await db.get<any>("SELECT value FROM settings WHERE key = '_migration_v2'")).value).previous.enabled).toBe(true);
    // Deuxième ouverture : rien à migrer, pas de nouvelle sauvegarde.
    await initDatabase(db, { beforeMigrate: async (from, to) => { calls.push([from, to]); } });
    expect(calls).toHaveLength(1);
    driver.close();
  });
});
