/**
 * Phase 3 — conversion : deux barèmes de score, variantes A/B, fiabilité des
 * affirmations commerciales, gestion des réponses, qualification des
 * rendez-vous, tableau de bord, campagnes pilotes et délivrabilité.
 * Données fictives, services simulés : aucun email réel, aucun accès réseau.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { createDb } from '@/lib/db';
import { nodeDriver } from '@/lib/db/nodeDriver';
import { migrations } from '@/lib/db/migrations';
import { initDatabase } from '@/domain/seed';
import { getSetting, patchSetting } from '@/domain/settings';
import { allowTestSending, completeSetup, newCtx } from './helpers';
import { fakeServices, mail } from './fakeServices';
import { computeScoreV2, type V2Input, type V2Result } from '@/domain/prospecting/scoringV2';
import { partnerSignals, postingDate } from '@/domain/prospecting/partners';
import { checkMessage, messageCore, type GuardFacts } from '@/domain/prospecting/messageGuard';
import { finding } from '@/domain/prospecting/audit';
import { optoutMention } from '@/domain/prospecting/compliance';
import { buildEmail, buildCallScript, buildLinkedIn, type MessageContext } from '@/domain/prospecting/messages';
import { buildPartnerCallScript, buildPartnerLinkedIn, buildSegmentEmail, buildSegmentFollowUp } from '@/domain/prospecting/segmentMessages';
import { generateDrafts, getCandidate, guardFactsFor, listDrafts, messageContext, promoteCandidate, updateDraft } from '@/domain/prospecting/candidates';
import { campaignProspects, getCampaign, previewCampaignMessages, setCampaignStatus } from '@/domain/prospecting/campaigns';
import { classifyReply, conversationOf, prepareReplyDraft, REPLY_CATEGORIES, REPLY_STEP, setReplyCategory } from '@/domain/prospecting/replies';
import { listInbox, syncInbox } from '@/domain/prospecting/inbox';
import { sendDraftBySmtp } from '@/domain/prospecting/smtp';
import { assertCanSend, sendingBudget } from '@/domain/prospecting/sendGuard';
import { computeNotices } from '@/domain/notifications';
import {
  AB_MIN_SAMPLE, PILOT_CAMPAIGNS, approveFirstEmail, commercialDashboard, deliverabilityReport, getQualification, meetingBriefing, preparePilotCampaigns, qualificationStatus, reviewCandidate, saveQualification,
} from '@/domain/prospecting/conversion';
import { DIRECT_CASES, PARTNER_CASES, seedPilot } from './fixtures/pilot';

afterEach(() => { vi.useRealTimers(); });

const TODAY = '2026-12-23';

function input(over: Partial<V2Input> = {}): V2Input {
  return {
    family: 'direct', segment: 'couvreur', today: TODAY, nafCode: '43.91B', createdOn: '2015-01-01', etabCreatedOn: null,
    siteState: 'confirme', siteConfirmedByHuman: false, noSiteConfirmed: false, findings: [], auditPartial: false,
    headcount: '02', isIndividual: false, finances: null, rge: false, google: null,
    emailStatus: 'confirmee', hasEmail: true, hasPhone: true, hasExecutive: true, partner: null,
    optedOut: false, recentContact: null, thresholds: { priority: 70, explore: 50 }, ...over,
  };
}
const part = (r: V2Result, k: string) => r.parts.find((p) => p.key === k)!;
const conf = (code: string, url = 'https://exemple.fr/') => ({ ...finding(code), url, observed_at: '2026-12-22T09:00:00Z', confidence: 'confirme' as const });

/** Scores de la phase 2 (rapport phase 2) pour la comparaison ancien / nouveau. */
const PHASE2_SCORES: Record<string, number> = { D1: 61, D2: 80, D3: 47, D4: 58, D5: 45, D6: 32, D7: 20, D8: 35, D9: 66, D10: 64, P1: 67, P2: 42, P3: 72, P4: 35, P5: 25, P6: 38, P7: 55, P8: 47, P9: 20, P10: 51 };
const PHASE2_TIER = (n: number) => (n >= 75 ? 'prioritaire' : n >= 60 ? 'à approfondir' : 'non retenu');

async function pilotCtx() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-23T10:00:00'));
  const ctx = await newCtx();
  await completeSetup(ctx.db);
  await patchSetting(ctx.db, 'company', { trade_name: 'Signal Digital', manager: 'Giovani Zunino', email: 'contact@signal-digital.fr' });
  const seeded = await seedPilot(ctx.db);
  return { ctx, ...seeded };
}

// ---------- 1. Deux barèmes distincts ----------

describe('recalibrage du score : deux barèmes distincts', () => {
  it('seuils par défaut 70 / 50, configurables', async () => {
    const ctx = await newCtx();
    const com = await getSetting(ctx.db, 'commercial');
    expect([com.score_priority_min, com.score_eligible_min]).toEqual([70, 50]);
    const r = computeScoreV2(input({ siteState: 'parking', website: undefined } as Partial<V2Input>));
    expect(computeScoreV2({ ...input({ siteState: 'parking' }), thresholds: { priority: r.total, explore: 10 } }).tier).toBe('prioritaire');
    expect(computeScoreV2({ ...input({ siteState: 'parking' }), thresholds: { priority: 100, explore: r.total } }).tier).toBe('eligible');
    expect(computeScoreV2({ ...input({ siteState: 'parking' }), thresholds: { priority: 100, explore: 99 } }).tier).toBe('non_retenu');
  });

  it("un même signal n'est compté qu'une fois : page d'attente et dysfonctionnement en « besoin », jamais aussi en « timing »", () => {
    const parking = computeScoreV2(input({ siteState: 'parking' }));
    expect(part(parking, 'besoin').points).toBe(24);
    expect(part(parking, 'timing').points).toBe(0);
    const broken = computeScoreV2(input({ findings: [conf('site_down'), conf('psi_perf_low')] }));
    expect(part(broken, 'timing').points).toBe(0);
    expect(part(broken, 'besoin').points).toBeGreaterThan(0);
  });

  it('comptes non publiés : valeur neutre, sans pénaliser un indépendant ni inventer de budget', () => {
    const solo = computeScoreV2(input({ isIndividual: true, headcount: '00', finances: null }));
    const smallCa = computeScoreV2(input({ isIndividual: true, headcount: '00', finances: { year: '2024', ca: 40000, resultat_net: 5000 } }));
    const cap = part(solo, 'capacite');
    expect(cap.items[0]).toMatchObject({ kind: 'inconnu', points: 4 });
    expect(cap.items[0].label).toMatch(/valeur neutre/);
    // Un indépendant sans comptes publiés n'est pas moins bien noté qu'un petit CA publié.
    expect(cap.points).toBeGreaterThanOrEqual(part(smallCa, 'capacite').points);
    expect(JSON.stringify(solo)).not.toMatch(/budget estimé|CA estimé|\d+ ?€ estimé/i);
    // Partenaire : capacité limitée à 5 points.
    const p = computeScoreV2(input({ family: 'partenaire', segment: 'consultant_seo', nafCode: '73.11Z', isIndividual: true, headcount: '00', finances: null }));
    expect(part(p, 'capacite').max).toBe(5);
    expect(part(p, 'capacite').items[0].kind).toBe('inconnu');
  });

  it("intention d'achat explicite (réponse du prospect) distinguée d'un simple indice d'opportunité", () => {
    const recent = computeScoreV2(input({ createdOn: '2026-08-10' }));
    expect(recent.intent.level).toBe('indice');
    expect(part(recent, 'timing').items.find((i) => i.points > 0)!.signal).toBe('opportunite');
    const replied = computeScoreV2(input({ explicitIntent: 'demande de tarif (réponse du 20/12/2026)' }));
    expect(replied.intent.level).toBe('explicite');
    expect(part(replied, 'timing').items.find((i) => i.signal === 'intention')!.points).toBe(25);
    expect(computeScoreV2(input()).intent.level).toBe('aucun');
  });

  it('partenaires : complémentarité 30, renfort 30, sous-traitance 20, fiabilité 15, capacité 5', () => {
    const sig = partnerSignals([
      { url: 'https://agence.example/', text: 'Agence de communication : identité visuelle, print, réseaux sociaux.' },
      { url: 'https://agence.example/recrutement', text: 'Nous recrutons un développeur web. Offre publiée le 02/12/2026.' },
      { url: 'https://agence.example/partenaires', text: 'Nous travaillons en marque blanche pour d’autres agences.' },
    ], '2026-12-22T09:00:00Z');
    const r = computeScoreV2(input({ family: 'partenaire', segment: 'agence_com', nafCode: '73.11Z', partner: sig }));
    expect(r.parts.map((p) => p.max)).toEqual([30, 30, 20, 15, 5]);
    expect(part(r, 'renfort').items.find((i) => /publiée le 02\/12\/2026/.test(i.label))).toMatchObject({ points: 24, kind: 'fait', source: 'https://agence.example/recrutement' });
    expect(part(r, 'soustraitance').items.some((i) => /marque blanche/i.test(i.label) && i.points === 14)).toBe(true);
  });

  it('blocages indépendants du score : un score élevé reste bloqué', () => {
    const strong = input({ siteState: 'parking', createdOn: '2026-08-10', finances: { year: '2024', ca: 900000, resultat_net: 1 } });
    expect(computeScoreV2(strong).tier).toBe('prioritaire');
    for (const over of [{ optedOut: true }, { emailStatus: 'incertaine' }, { recentContact: 'Déjà contacté : premier email envoyé le 13/11/2026.' }, { hasEmail: false }] as Partial<V2Input>[]) {
      const r = computeScoreV2({ ...strong, ...over });
      expect(r.tier).toBe('prioritaire');
      expect(r.blockers.length).toBeGreaterThan(0);
    }
  });
});

// ---------- 2. Fiabilité des affirmations commerciales (non-régression) ----------

describe('fiabilité des affirmations commerciales', () => {
  const facts = (over: Partial<GuardFacts> = {}): GuardFacts => ({ channel: 'email', step: 0, expectedSalutation: 'Bonjour,', site: 'confirme', confirmedCodes: [], allowedNumbers: [], optoutEmail: 'contact@signal-digital.fr', ...over });
  const body = (core: string) => `Bonjour,\n\nJe suis Giovani Zunino, développeur web indépendant en Bourgogne. ${core} Je travaille avec les artisans du bâtiment sur leur site et leur visibilité locale, avec un devis clair et sans engagement.\n\nSeriez-vous d'accord pour en parler ?\n\nBien cordialement,\nGiovani Zunino\n\n—\n${optoutMention('Signal Digital', 'contact@signal-digital.fr', 'site')}`;

  it("absence de viewport ≠ « s'affiche mal sur mobile » : jamais écrit, toujours refusé", async () => {
    // Même avec la balise viewport confirmée absente, l'affirmation est refusée.
    const t = { subject: 'Votre site', body: body("J'ai remarqué que votre site s'affiche mal sur téléphone.") };
    expect(checkMessage(t, facts({ confirmedCodes: ['no_viewport'] })).errors.join()).toMatch(/affichage sur téléphone/);
    // Les modèles intégrés citent le fait technique, sans conséquence supposée.
    const { ctx, ids } = await pilotCtx();
    const m = await messageContext(ctx.db, (await getCandidate(ctx.db, ids.D2))!);
    for (const t2 of [buildSegmentEmail(m, TODAY, { variant: 'A' }), buildSegmentEmail(m, TODAY, { variant: 'B' }), buildEmail(m), buildLinkedIn(m), buildCallScript(m)]) {
      expect(t2.body).not.toMatch(/s'affiche mal|mal sur (téléphone|mobile)|illisible/i);
    }
  });

  it("mention de marque blanche ≠ « travaille avec des indépendants »", async () => {
    const wl = partnerSignals([{ url: 'https://ag.example/', text: 'Nous travaillons aussi en marque blanche pour d’autres agences.' }], '2026-12-22T09:00:00Z');
    expect(wl.signals.map((s) => s.code)).toContain('marque_blanche');
    expect(wl.signals.map((s) => s.code)).not.toContain('freelances');
    const fr = partnerSignals([{ url: 'https://ag.example/equipe', text: 'Nous travaillons avec un réseau de freelances pour le développement.' }], '2026-12-22T09:00:00Z');
    expect(fr.signals.map((s) => s.code)).toContain('freelances');
    const claim = { subject: 'Collaboration', body: body('Je sais que vous travaillez avec des indépendants.') };
    expect(checkMessage(claim, facts({ family: 'partenaire', site: 'incertain' })).errors.join()).toMatch(/indépendants sans page/);
    expect(checkMessage(claim, facts({ family: 'partenaire', site: 'incertain', freelanceEvidence: true })).errors.join()).not.toMatch(/indépendants sans page/);
    // P4 (marque blanche seulement) : l'email ne prétend pas qu'il travaille avec des indépendants.
    const { ctx, ids } = await pilotCtx();
    const m = await messageContext(ctx.db, (await getCandidate(ctx.db, ids.P4))!);
    for (const v of ['A', 'B'] as const) expect(messageCore(buildSegmentEmail(m, TODAY, { variant: v }).body)).not.toMatch(/travaill\w+ avec des (indépendants|freelances)/i);
  });

  it("meta description absente ≠ promesse d'amélioration du référencement Google", async () => {
    for (const s of ['Ajouter une description aidera votre site à mieux ressortir sur Google.', 'Je peux améliorer votre classement sur Google.', 'Quelques réglages vous permettraient de remonter dans les résultats.']) {
      expect(checkMessage({ subject: 'Votre site', body: body(s) }, facts({ confirmedCodes: ['no_meta_description'] })).errors.join(), s).toMatch(/classement Google/);
    }
    const { ctx, ids } = await pilotCtx();
    const c = (await getCandidate(ctx.db, ids.D2))!;
    const m = await messageContext(ctx.db, c);
    const withMeta: MessageContext = { ...m, findings: [conf('no_meta_description')] };
    for (const t of [buildSegmentEmail(withMeta, TODAY, { variant: 'A' }), buildEmail(withMeta), buildLinkedIn(withMeta), buildCallScript(withMeta)]) {
      expect(t.body).not.toMatch(/mieux (ressortir|référenc|class)|remonter|améliorer votre (classement|positionnement)/i);
    }
  });

  it('WordPress (ou toute autre technologie) cité seulement s’il est validé dans les réglages', async () => {
    const t = { subject: 'Collaboration', body: body('Je développe des sites WordPress et Shopify.') };
    const errs = checkMessage(t, facts({ family: 'partenaire', site: 'incertain' })).errors.join();
    expect(errs).toMatch(/Technologie non validée.*WordPress/);
    expect(errs).toMatch(/Shopify/);
    expect(checkMessage(t, facts({ family: 'partenaire', site: 'incertain', validatedTech: ['WordPress', 'Shopify'] })).errors.join()).not.toMatch(/Technologie non validée/);
    // Par défaut aucune technologie n'est validée et aucun modèle n'en cite.
    const { ctx, ids } = await pilotCtx();
    expect((await getSetting(ctx.db, 'commercial')).technologies.every((x) => !x.validated)).toBe(true);
    for (const k of PARTNER_CASES) {
      const m = await messageContext(ctx.db, (await getCandidate(ctx.db, ids[k.key]))!);
      for (const x of [buildSegmentEmail(m, TODAY, { variant: 'A' }), buildSegmentEmail(m, TODAY, { variant: 'B' }), buildPartnerLinkedIn(m), buildPartnerCallScript(m)]) expect(x.body, k.key).not.toMatch(/WordPress|Shopify|PrestaShop/i);
    }
  });

  it('recrutement : daté quand possible, source conservée ; une offre ancienne ne compte plus et n’est pas citée', async () => {
    expect(postingDate('Offre publiée le 02/12/2026 — CDI')).toBe('2026-12-02');
    expect(postingDate('Mise en ligne le 5 novembre 2026')).toBe('2026-11-05');
    expect(postingDate('{"@type":"JobPosting","datePosted":"2026-10-01T00:00"}')).toBe('2026-10-01');
    expect(postingDate('Nous recrutons un développeur.')).toBeNull();
    const old = partnerSignals([{ url: 'https://ag.example/jobs', text: 'Nous recrutons un développeur web. Publiée le 10/01/2025.' }], '2026-12-22T09:00:00Z');
    const s = old.signals.find((x) => x.code === 'recrutement_tech')!;
    expect(s).toMatchObject({ url: 'https://ag.example/jobs', date: '2025-01-10' });
    const r = computeScoreV2(input({ family: 'partenaire', segment: 'agence_web', nafCode: '62.01Z', partner: old }));
    expect(part(r, 'renfort').items.find((i) => /ancienne/.test(i.label))!.points).toBe(6);
    const undated = partnerSignals([{ url: 'https://ag.example/jobs', text: 'Nous recrutons un développeur web.' }], '2026-12-22T09:00:00Z');
    expect(part(computeScoreV2(input({ family: 'partenaire', segment: 'agence_web', nafCode: '62.01Z', partner: undated })), 'renfort').items[0].label).toMatch(/non datée/);
    // P3 : l'email cite la date de l'offre.
    const { ctx, ids } = await pilotCtx();
    const m = await messageContext(ctx.db, (await getCandidate(ctx.db, ids.P3))!);
    expect(buildSegmentEmail(m, TODAY, { variant: 'A' }).body).toMatch(/offre publiée le 02\/12\/2026/);
  });
});

// ---------- 3. Variantes A / B ----------

describe('emails : deux variantes par famille', () => {
  it('20 prospects × 2 variantes : 45 à 90 mots, une seule question, validateur OK, aucune référence inventée', async () => {
    const { ctx, ids } = await pilotCtx();
    for (const k of [...DIRECT_CASES, ...PARTNER_CASES]) {
      const c = (await getCandidate(ctx.db, ids[k.key]))!;
      const m = await messageContext(ctx.db, c);
      for (const v of ['A', 'B'] as const) {
        const t = buildSegmentEmail(m, TODAY, { offerKey: c.family === 'partenaire' ? 'marque_blanche' : 'site_artisan', variant: v });
        expect(t.variant).toMatch(new RegExp(`^${v}-`));
        const errs = checkMessage(t, guardFactsFor(m, c, 'email', 0)).errors;
        expect(errs, `${k.key}${v} ${t.body}`).toEqual([]);
        const core = messageCore(t.body);
        expect(core.match(/\?/g)?.length, `${k.key}${v}`).toBe(1);
        expect(core).not.toMatch(/nos clients|mes clients|j'ai (déjà )?réalisé|garanti|\d+ ?%/i);
        // A : question simple, sans proposition de rendez-vous. B : proposition concrète + court échange.
        if (v === 'A') expect(core).not.toMatch(/quart d'heure|quinze minutes/);
        else expect(core).toMatch(/Je propose .+\.\n[\s\S]*(quart d'heure|quinze minutes)/);
      }
    }
  });

  it("le contexte vérifié du prospect ouvre l'email ; pas de généralité sur son métier", async () => {
    const { ctx, ids } = await pilotCtx();
    const first = async (key: string) => messageCore(buildSegmentEmail(await messageContext(ctx.db, (await getCandidate(ctx.db, ids[key]))!), TODAY, { variant: 'A' }).body).split('\n')[2];
    expect(await first('D1')).toMatch(/^J'ai découvert votre entreprise de couverture à Dijon et remarqué que votre nom de domaine .+ affichait encore une page d'attente\.$/);
    expect(await first('D4')).toMatch(/^J'ai découvert votre entreprise de piscines à Auxerre et je n'ai pas trouvé de site internet/);
    expect(await first('P3')).toMatch(/^J'ai vu sur le site .+ que votre agence web recherchait un développeur \(offre publiée le 02\/12\/2026\)\.$/);
    for (const k of ['D1', 'D2', 'D4', 'D9']) {
      const body = buildSegmentEmail(await messageContext(ctx.db, (await getCandidate(ctx.db, ids[k]))!), TODAY, { variant: 'B' }).body;
      expect(body, k).not.toMatch(/vos clients vous cherchent|les particuliers comparent|un toit|vos chantiers parlent/i);
    }
  });

  it('aucune prestation sans offre validée : la variante B et l’envoi sont bloqués', async () => {
    const { ctx, ids } = await pilotCtx();
    const com = await getSetting(ctx.db, 'commercial');
    await patchSetting(ctx.db, 'commercial', { offers: com.offers.map((o) => ({ ...o, validated: false })) });
    const c = (await getCandidate(ctx.db, ids.D1))!;
    const m = await messageContext(ctx.db, c);
    const b = buildSegmentEmail(m, TODAY, { variant: 'B' });
    expect(b.body).not.toMatch(/Je propose/);
    expect(checkMessage(b, guardFactsFor(m, c, 'email', 0)).errors.join()).toMatch(/Aucune offre validée/);
  });

  it('répartition A/B équilibrée dans une campagne ; la variante reste attachée au prospect', async () => {
    const { ctx, ids, direct } = await pilotCtx();
    const keys = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6'];
    for (const k of keys) await generateDrafts(ctx.db, ids[k]);
    const rows = await ctx.db.all<{ candidate_id: number; ab_variant: string }>("SELECT candidate_id, ab_variant FROM outreach_drafts WHERE campaign_id = ? AND channel = 'email' AND step = 0", [direct]);
    const n = (v: string) => rows.filter((r) => r.ab_variant === v).length;
    expect(n('A') + n('B')).toBe(rows.length);
    expect(Math.abs(n('A') - n('B'))).toBeLessThanOrEqual(1);
    const p = await previewCampaignMessages(ctx.db, ids.D2);
    expect(p.variant).toBe(rows.find((r) => r.candidate_id === ids.D2)!.ab_variant);
    expect(p.other.variant).not.toMatch(new RegExp(`^${p.variant}-`));
  });
});

// ---------- 4. Gestion des réponses ----------

describe('gestion intelligente des réponses', () => {
  it('classement en 12 catégories', () => {
    const c = (text: string, over: Parameters<typeof mail>[0] = {}) => classifyReply(mail({ from: 'a@b.fr', subject: 'Re: votre site', text, ...over })).category;
    expect(Object.keys(REPLY_CATEGORIES)).toHaveLength(12);
    expect(c('Oui, ça m’intéresse, appelez-moi jeudi.')).toBe('interet');
    expect(c('Pouvez-vous m’expliquer comment vous fonctionnez ?')).toBe('renseignements');
    expect(c('Combien coûte un site comme ça ?')).toBe('tarif');
    expect(c('Avez-vous des exemples de sites que vous avez faits ?')).toBe('references');
    expect(c("C'est trop cher pour nous, le bouche-à-oreille suffit.")).toBe('objection');
    expect(c('Pas pour le moment, mais recontactez-moi au printemps.')).toBe('projet_futur');
    expect(c('Nous avons déjà un prestataire pour notre site.')).toBe('deja_accompagne');
    expect(c('Non merci, pas intéressé.')).toBe('refus');
    expect(c('Merci de ne plus me contacter.')).toBe('opposition');
    expect(c('Je suis absent', { subject: 'Réponse automatique', auto_submitted: 'auto-replied' })).toBe('auto');
    expect(c('550 user unknown', { from: 'MAILER-DAEMON@ionos.fr', subject: 'Mail delivery failed' })).toBe('rebond');
    expect(c('Bien reçu.')).toBe('ambigue');
    // Le texte cité (votre propre email) n'est jamais analysé.
    expect(c("Bien reçu.\n\nLe 3 déc., Giovani a écrit :\n> combien coûte un site ? STOP")).toBe('ambigue');
  });

  async function sentPilot() {
    const { ctx, ids, direct, partner } = await pilotCtx();
    const svc = fakeServices();
    ctx.services = svc;
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr', imap_enabled: true });
    svc.secrets.set('smtp_password', 'x');
    await allowTestSending(ctx.db);
    for (const id of [direct, partner]) await setCampaignStatus(ctx.db, id, 'active');
    const send = async (key: string) => {
      const c = (await getCandidate(ctx.db, ids[key]))!;
      svc.dns.set(`MX ${c.email!.split('@')[1]}`, { records: ['10 mx.'], status: 'ok' });
      await generateDrafts(ctx.db, c.id);
      await reviewCandidate(ctx.db, c.id);
      await promoteCandidate(ctx, c.id, { force: true });
      const d = (await listDrafts(ctx.db, { candidateId: c.id })).find((x) => x.channel === 'email' && x.step === 0)!;
      await approveFirstEmail(ctx.db, d.id);
      await sendDraftBySmtp(ctx, d.id, { skipSpacing: true });
      return c;
    };
    return { ctx, svc, ids, send };
  }

  it('toute réponse interrompt les relances ; une réponse est préparée mais jamais envoyée ; notification visible', async () => {
    const { ctx, svc, send } = await sentPilot();
    const d1 = await send('D1');
    const d4 = await send('D4');
    const p3 = await send('P3');
    const planned = async (id: number) => (await listDrafts(ctx.db, { candidateId: id, status: 'planifie' })).length;
    expect(await planned(d1.id)).toBeGreaterThan(0); // relances email (et appel) planifiées
    const mailsBefore = svc.mails.length;
    svc.inbox.push(
      mail({ uid: 1, message_id: '<r1@x>', from: `Julien <${d1.email}>`, subject: 'Re: Question', date: '2026-12-23T11:00:00', text: 'Bonjour, combien coûterait un site vitrine ?\n\nLe 23 déc., Giovani a écrit :\n> ...' }),
      mail({ uid: 2, message_id: '<r2@x>', from: d4.email!, subject: 'Réponse automatique', auto_submitted: 'auto-replied', text: 'Absent jusqu’au 5 janvier.' }),
      mail({ uid: 3, message_id: '<r3@x>', from: p3.email!, subject: 'Re: Question', text: 'Merci de ne plus me contacter.' }),
    );
    const r = await syncInbox(ctx);
    expect(r).toMatchObject({ matched: 3, replies: 1, absences: 1, stops: 1, interesting: 1, drafts: 1 });
    for (const c of [d1, d4, p3]) expect(await planned(c.id)).toBe(0);
    const rows = await listInbox(ctx, { status: 'tous' });
    const tarif = rows.find((x) => x.from_email === d1.email)!;
    expect(tarif.category).toBe('tarif');
    expect(tarif.reply_draft_id).toBeTruthy();
    const reply = (await listDrafts(ctx.db, { candidateId: d1.id })).find((x) => x.step === REPLY_STEP)!;
    expect(reply).toMatchObject({ status: 'brouillon', recipient: d1.email, subject: 'Re: Question' });
    // Prix non validé : passage à compléter, l'envoi est refusé tant qu'il reste.
    expect(reply.body).toMatch(/\[À compléter avant envoi/);
    await expect(sendDraftBySmtp(ctx, reply.id)).rejects.toThrow(/À compléter/);
    expect(svc.mails.length).toBe(mailsBefore);
    // Opposition : aucune réponse commerciale préparée.
    expect(rows.find((x) => x.from_email === p3.email)!.reply_draft_id).toBeNull();
    // Notification « réponse intéressante ».
    await patchSetting(ctx.db, 'prospecting', { enabled: true });
    const notices = await computeNotices(ctx.db);
    expect(notices.find((n) => n.key === 'replies')?.title).toMatch(/1 réponse\(s\) intéressante/);
    // Après correction par vous du passage à compléter, l'envoi devient possible (après votre action).
    await updateDraft(ctx.db, reply.id, { body: reply.body.replace(/\[À compléter avant envoi[^\]]*\]/, 'Un site vitrine simple commence en général autour de quelques centaines d’euros ; le prix exact dépend du contenu.') });
    await expect(assertCanSend(ctx, reply.id)).resolves.toBeUndefined();
  });

  it("brouillon rédigé par l'IA avec l'historique et les offres validées ; texte refusé par le validateur → modèle intégré", async () => {
    const { ctx, svc, send } = await sentPilot();
    const d1 = await send('D1');
    await patchSetting(ctx.db, 'ai', { enabled: true });
    svc.secrets.set('anthropic_api_key', 'k');
    let answer = 'Bonjour Julien Exemple,\n\nMerci pour votre retour. Je vous propose d’en parler un quart d’heure cette semaine pour comprendre votre projet. Quel moment vous arrange ?\n\nBien cordialement,';
    const calls: any[] = [];
    svc.api = async (req) => { calls.push(req); return { status: 200, body: { stop_reason: 'end_turn', model: 'm', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ body: answer }) }] } }; };
    svc.inbox.push(mail({ uid: 1, message_id: '<r1@x>', from: d1.email!, subject: 'Re: Question', date: '2026-12-23T11:00:00', text: 'Oui pourquoi pas, appelez-moi.' }));
    await syncInbox(ctx);
    const prompt = calls[0].body.messages[0].content as string;
    const firstSent = (await listDrafts(ctx.db, { candidateId: d1.id })).find((x) => x.step === 0)!;
    expect(prompt).toContain(firstSent.body.split('\n')[2]); // historique : votre premier email
    expect(prompt).toContain('Oui pourquoi pas, appelez-moi.');
    expect(prompt).toContain('offres_validees');
    let reply = (await listDrafts(ctx.db, { candidateId: d1.id })).find((x) => x.step === REPLY_STEP)!;
    expect(reply).toMatchObject({ generator: 'ia', status: 'brouillon' });
    expect(reply.body).toContain('Je vous propose d’en parler');
    // Nouvelle préparation après correction de catégorie : l'IA promet un résultat → refusée, modèle intégré.
    answer = 'Bonjour,\n\nAvec moi, votre site va remonter en tête de Google, résultats garantis. On s’appelle ?\n\nBien cordialement,';
    const inboxId = (await listInbox(ctx, { status: 'tous' }))[0].id;
    await setReplyCategory(ctx, inboxId, 'interet');
    await prepareReplyDraft(ctx, inboxId);
    reply = (await listDrafts(ctx.db, { candidateId: d1.id })).filter((x) => x.step === REPLY_STEP && x.status === 'brouillon')[0];
    expect(reply.generator).toBe('modele_secours');
    expect(reply.body).not.toMatch(/garanti|tête de Google/);
    const history = await conversationOf(ctx, d1.id);
    expect(history.map((h) => h.direction)).toEqual(['envoye', 'recu']);
  });
});

// ---------- 5. Qualification des rendez-vous ----------

describe('qualification des rendez-vous', () => {
  it("un RDV pris n'est pas qualifié si les informations manquent ; budget « inconnu » accepté", async () => {
    const { ctx, ids } = await pilotCtx();
    const id = ids.D1;
    expect(qualificationStatus(await getQualification(ctx.db, id)).qualified).toBe(false);
    await saveQualification(ctx.db, id, { meeting_at: '2027-01-06T14:30' });
    let st = qualificationStatus(await getQualification(ctx.db, id));
    expect(st.qualified).toBe(false);
    expect(st.missing).toEqual(['Besoin exprimé', 'Type de prestation', 'Échéance', 'Décisionnaire : inconnu']);
    await saveQualification(ctx.db, id, { need: 'Être trouvé pour les réparations de toiture', service_type: 'Site vitrine', deadline: 'Avant mars', decision_maker: 'non' });
    expect(qualificationStatus(await getQualification(ctx.db, id)).missing).toEqual(['Décisionnaire : non (identifier le décideur)']);
    await saveQualification(ctx.db, id, { decision_maker: 'oui' });
    st = qualificationStatus(await getQualification(ctx.db, id));
    expect(st).toMatchObject({ qualified: true, budget: 'Inconnu (non annoncé)' });
    await saveQualification(ctx.db, id, { budget: '1 500 € environ' });
    expect(qualificationStatus(await getQualification(ctx.db, id)).budget).toBe('Annoncé : 1 500 € environ');
  });

  it('briefing : faits vérifiés avec source, inconnues, questions à poser', async () => {
    const { ctx, ids } = await pilotCtx();
    const b = await meetingBriefing(ctx, ids.D1);
    expect(b.verified.join('\n')).toMatch(/page d'attente/);
    expect(b.questions.length).toBeGreaterThan(3);
    expect(b.questions.join(' ')).toMatch(/échéance/);
    expect(b.qualification.qualified).toBe(false);
    const p = await meetingBriefing(ctx, ids.P3);
    expect(p.verified.join('\n')).toMatch(/publiée le 02\/12\/2026.*source : https:\/\/exemple-web-agency\.fr\/recrutement/);
    expect(p.questions.join(' ')).toMatch(/prestataires/);
  });
});

// ---------- 6. Tableau de bord ----------

describe('tableau de bord commercial', () => {
  it('global et par campagne : taux avec numérateur et dénominateur, A/B prudent, « accepté par le serveur ≠ reçu »', async () => {
    const { ctx, svc, ids, direct, send } = await (async () => {
      const x = await pilotCtx();
      const svc = fakeServices();
      x.ctx.services = svc;
      await patchSetting(x.ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr', imap_enabled: true });
      svc.secrets.set('smtp_password', 'x');
      await allowTestSending(x.ctx.db);
      await setCampaignStatus(x.ctx.db, x.direct, 'active');
      const send = async (key: string) => {
        const c = (await getCandidate(x.ctx.db, x.ids[key]))!;
        svc.dns.set(`MX ${c.email!.split('@')[1]}`, { records: ['10 mx.'], status: 'ok' });
        await generateDrafts(x.ctx.db, c.id);
        await reviewCandidate(x.ctx.db, c.id);
        await promoteCandidate(x.ctx, c.id, { force: true });
        const d = (await listDrafts(x.ctx.db, { candidateId: c.id })).find((y) => y.channel === 'email' && y.step === 0)!;
        await approveFirstEmail(x.ctx.db, d.id);
        await sendDraftBySmtp(x.ctx, d.id, { skipSpacing: true });
        return c;
      };
      return { ...x, svc, send };
    })();
    const empty = await commercialDashboard(ctx.db, { campaignId: direct });
    // D9 (fictif) a déjà reçu un premier email il y a 40 jours : 1 contacté, 0 réponse.
    expect(empty.counts.contacted).toBe(1);
    expect(empty.rates.find((r) => r.label.startsWith('Réponses humaines'))).toMatchObject({ num: 0, den: 1, pct: 0 });
    expect(empty.rates.find((r) => r.label.startsWith('Devis signés'))).toMatchObject({ num: 0, den: 0, pct: null });
    const d1 = await send('D1');
    await send('D2');
    svc.inbox.push(mail({ uid: 1, message_id: '<r1@x>', from: d1.email!, subject: 'Re: Q', text: 'Oui, ça m’intéresse, appelez-moi.' }));
    await syncInbox(ctx);
    await saveQualification(ctx.db, d1.id, { meeting_at: '2027-01-06T14:30', need: 'Site', service_type: 'Site vitrine', deadline: 'Mars', decision_maker: 'oui' });
    const dash = await commercialDashboard(ctx.db, { campaignId: direct });
    expect(dash.counts).toMatchObject({ analysed: 10, contacted: 3, emailsSent: 3, humanReplies: 1, positive: 1, meetings: 1, qualifiedMeetings: 1 });
    expect(dash.rates.find((r) => r.label === 'Réponses humaines / nouveaux contactés')).toMatchObject({ num: 1, den: 3, pct: 33.3 });
    expect(dash.ab.conclusive).toBe(false);
    expect(dash.ab.note).toMatch(new RegExp(`au moins ${AB_MIN_SAMPLE}`));
    expect(dash.ab.variants.reduce((a, v) => a + v.contacted, 0)).toBe(2);
    expect(dash.notes.join(' ')).toMatch(/ne prouve pas qu'ils soient arrivés en boîte de réception principale/);
    const global = await commercialDashboard(ctx.db);
    expect(global.counts.analysed).toBe(20);
    // Données d'avant la phase 3 : prospect noté avec l'ancien score seulement, réponse sans catégorie.
    await ctx.db.run("UPDATE prospect_candidates SET score_v2 = NULL, score_v2_tier = NULL, score = 55 WHERE id = ?", [ids.D3]);
    await ctx.db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, subject, snippet, kind, status) VALUES ('old1', ?, 'x@y.fr', 'Re', 'Ok', 'reponse', 'traite'), ('old2', ?, 'x@y.fr', 'Re', 'Stop', 'stop', 'traite'), ('old3', ?, 'x@y.fr', 'Absent', '', 'absence', 'traite')", [ids.D3, ids.D5, ids.D6]);
    const legacy = await commercialDashboard(ctx.db);
    expect(legacy.counts.analysed).toBe(20);
    expect(legacy.counts.humanReplies).toBe(3);
    expect(legacy.rates.find((r) => r.label.startsWith('Éligibles'))!.den).toBe(19);
  });
});

// ---------- 7. Campagnes pilotes ----------

describe('campagnes pilotes', () => {
  it('deux campagnes en brouillon, 10 / jour chacune, plafonds globaux 20 / 40 inchangés ; création idempotente', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const ids = await preparePilotCampaigns(ctx.db);
    expect(await preparePilotCampaigns(ctx.db)).toEqual(ids);
    const [p1, p2] = await Promise.all(ids.map((id) => getCampaign(ctx.db, id)));
    expect(p1).toMatchObject({ family: 'partenaire', status: 'brouillon', daily_new_cap: 10, manual_review: 1, zone: { mode: 'france' } });
    expect(p1!.segments.sort()).toEqual(['agence_com', 'agence_web', 'consultant_seo', 'studio']);
    expect(p2).toMatchObject({ family: 'direct', status: 'brouillon', daily_new_cap: 10, manual_review: 1, zone: { mode: 'region', region: 'bourgogne' } });
    expect(p2!.segments.sort()).toEqual(['couvreur', 'pisciniste', 'renovation']);
    expect(PILOT_CAMPAIGNS).toHaveLength(2);
    const p = await getSetting(ctx.db, 'prospecting');
    expect(p.sending_paused).toBe(true);
    ctx.services = fakeServices();
    const b = await sendingBudget(ctx);
    expect([b.newCap, b.totalCap]).toEqual([20, 40]);
  });

  it('validation manuelle : ni prospect non validé, ni premier email non approuvé ne partent', async () => {
    const { ctx, ids, direct } = await pilotCtx();
    const svc = fakeServices();
    ctx.services = svc;
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr' });
    svc.secrets.set('smtp_password', 'x');
    await allowTestSending(ctx.db);
    await setCampaignStatus(ctx.db, direct, 'active');
    const c = (await getCandidate(ctx.db, ids.D1))!;
    svc.dns.set(`MX ${c.email!.split('@')[1]}`, { records: ['10 mx.'], status: 'ok' });
    await generateDrafts(ctx.db, c.id);
    await promoteCandidate(ctx, c.id, { force: true });
    const d = (await listDrafts(ctx.db, { candidateId: c.id })).find((x) => x.channel === 'email' && x.step === 0)!;
    await expect(sendDraftBySmtp(ctx, d.id, { skipSpacing: true })).rejects.toThrow(/validez d’abord ce prospect/);
    await reviewCandidate(ctx.db, c.id);
    await expect(sendDraftBySmtp(ctx, d.id, { skipSpacing: true })).rejects.toThrow(/approuvez ce premier email/);
    expect(svc.mails).toHaveLength(0);
    await approveFirstEmail(ctx.db, d.id);
    await sendDraftBySmtp(ctx, d.id, { skipSpacing: true });
    expect(svc.mails).toHaveLength(1);
    // Un prospect en opposition ne peut pas être validé.
    await expect(reviewCandidate(ctx.db, ids.D10)).rejects.toThrow(/Opposition/);
    const pr = await campaignProspects(ctx.db, direct);
    expect(pr.retained.find((x) => x.id === c.id)!.reviewed_at).toBeTruthy();
  });
});

// ---------- 8. Délivrabilité ----------

describe('délivrabilité (lecture seule)', () => {
  it('SPF, DKIM, DMARC, configuration, cohérence des domaines, historique et procédure de test ; aucun envoi', async () => {
    const ctx = await newCtx();
    await completeSetup(ctx.db);
    const svc = fakeServices();
    ctx.services = svc;
    await patchSetting(ctx.db, 'email', { smtp_enabled: true, smtp_host: 'smtp.ionos.fr', smtp_user: 'contact@signal-digital.fr', smtp_from: 'contact@signal-digital.fr', imap_enabled: false });
    await patchSetting(ctx.db, 'company', { email: 'contact@autre-domaine.fr' });
    svc.dns.set('TXT signal-digital.fr', { records: ['v=spf1 include:_spf-eu.ionos.com ~all'], status: 'ok' });
    svc.dns.set('TXT _dmarc.signal-digital.fr', { records: ['v=DMARC1; p=none'], status: 'ok' });
    svc.dns.set('MX signal-digital.fr', { records: ['10 mx00.ionos.fr.'], status: 'ok' });
    const r = await deliverabilityReport(ctx);
    expect(r.domain).toBe('signal-digital.fr');
    expect(r.dns!.map((d) => d.key).sort()).toEqual(['dkim', 'dmarc', 'mx', 'spf']);
    expect(r.checks.find((c) => c.label.startsWith('Lecture des réponses'))!.level).toBe('warn');
    expect(r.checks.find((c) => c.label === 'Mot de passe de la boîte')!.level).toBe('bad');
    expect(r.checks.find((c) => c.label === 'Adresse de l’entreprise')!.detail).toMatch(/autre-domaine\.fr/);
    expect(r.testProcedure.join(' ')).toMatch(/Gmail.*Outlook/s);
    expect(r.notes.join(' ')).toMatch(/n’est pas un email reçu en boîte de réception principale/);
    expect(svc.mails).toHaveLength(0);
    // Aucune écriture DNS possible : seules des lectures ont été faites.
    expect(svc.calls).toHaveLength(0);
  });
});

// ---------- 9. Migration 14 ----------

describe('migration 14', () => {
  it('base en version 13 : ajouts seulement, rien de perdu', async () => {
    const driver = nodeDriver(':memory:');
    const db = createDb(driver);
    await db.batch(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    for (const m of migrations.filter((x) => x.version <= 13)) {
      await db.tx(async (t) => {
        await t.batch(m.sql);
        await t.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [m.version, m.name]);
      });
    }
    await db.run("INSERT INTO settings (key, value) VALUES ('_seeded', '\"1\"')");
    const camp = (await db.run("INSERT INTO campaigns (name, family, status) VALUES ('Ancienne', 'direct', 'active')")).lastInsertId;
    const cid = (await db.run("INSERT INTO prospect_candidates (name, siren, source, status, score, score_v2, campaign_id) VALUES ('Ancien', '811234567', 'sirene', 'qualifie', 72, 64, ?)", [camp])).lastInsertId;
    await db.run("INSERT INTO inbox_messages (message_key, candidate_id, from_email, subject, snippet, kind, status) VALUES ('k1', ?, 'a@b.fr', 'Re', 'Oui', 'reponse', 'a_traiter')", [cid]);
    const calls: [number, number][] = [];
    await initDatabase(db, { beforeMigrate: async (from, to) => { calls.push([from, to]); } });
    expect(calls).toEqual([[13, migrations[migrations.length - 1].version]]); // V2 : cible = dernière migration (14 en 0.13)
    expect(await db.get<any>('SELECT name, score, score_v2, reviewed_at FROM prospect_candidates WHERE id = ?', [cid])).toEqual({ name: 'Ancien', score: 72, score_v2: 64, reviewed_at: null });
    expect(await db.get<any>('SELECT kind, category, snippet FROM inbox_messages')).toEqual({ kind: 'reponse', category: null, snippet: 'Oui' });
    expect(await db.get<any>('SELECT status, manual_review FROM campaigns')).toEqual({ status: 'active', manual_review: 1 });
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM meeting_qualifications'))!.n).toBe(0);
    driver.close();
  });
});

// ---------- 10. Recalcul des 20 prospects fictifs (comparaison ancien / nouveau) ----------

describe('pilote : recalcul des 20 prospects fictifs', () => {
  it('ancien score (phase 2) / nouveau score (phase 3), niveaux et variantes', async () => {
    const { ctx, ids } = await pilotCtx();
    const lines: string[] = [
      '# Pilote fictif — scores phase 2 / phase 3', '',
      'Prospects **inventés** (SIREN 9000000xx). Date de référence : mercredi 23/12/2026. Seuils phase 2 : 75 / 60 ; phase 3 : 70 / 50.', '',
      '| Cas | Entreprise | Ancien score | Ancien niveau | Nouveau score | Nouveau niveau | Intention | Blocage |', '|---|---|---|---|---|---|---|---|',
    ];
    const tiers: Record<string, number> = {};
    for (const k of [...DIRECT_CASES, ...PARTNER_CASES]) {
      const c = (await getCandidate(ctx.db, ids[k.key]))!;
      const v2 = JSON.parse(c.score_v2_detail!) as V2Result;
      expect(v2.version).toBe('v3-2027-01');
      expect(v2.total).toBe(c.score_v2);
      tiers[v2.tier] = (tiers[v2.tier] ?? 0) + 1;
      lines.push(`| ${k.key} | ${k.name} | ${PHASE2_SCORES[k.key]} | ${PHASE2_TIER(PHASE2_SCORES[k.key])} | ${v2.total} | ${v2.tier === 'eligible' ? 'éligible' : v2.tier.replace('_', ' ')} | ${v2.intent.level} | ${v2.blockers[0] ?? '—'} |`);
    }
    expect(tiers.prioritaire).toBeGreaterThanOrEqual(2);
    expect((tiers.prioritaire ?? 0) + (tiers.eligible ?? 0)).toBeGreaterThanOrEqual(8);
    if (process.env.PILOT3_OUT) {
      lines.push('', '## Détail', '');
      for (const k of [...DIRECT_CASES, ...PARTNER_CASES]) {
        const c = (await getCandidate(ctx.db, ids[k.key]))!;
        const v2 = JSON.parse(c.score_v2_detail!) as V2Result;
        const m = await messageContext(ctx.db, c);
        lines.push(`### ${k.key} — ${k.name} (${c.city})`, '', `*Cas illustré :* ${k.note}`, '', `**${v2.summary}**`, '');
        for (const pt of v2.parts) {
          lines.push(`- **${pt.label} : ${pt.points}/${pt.max}**`);
          for (const i of pt.items) lines.push(`  - [${i.kind}] ${i.label}${i.points ? ` (${i.points > 0 ? '+' : ''}${i.points})` : ''}`);
        }
        if (v2.blockers.length) lines.push('', `**Envoi bloqué :** ${v2.blockers.join(' ; ')}`);
        for (const v of ['A', 'B'] as const) {
          const t = buildSegmentEmail(m, TODAY, { offerKey: c.family === 'partenaire' ? 'marque_blanche' : 'site_artisan', variant: v });
          lines.push('', `**Variante ${v}** — objet : *${t.subject}*`, '', '```', messageCore(t.body), '```');
        }
        const f1 = buildSegmentFollowUp(m, 1, 'Question');
        lines.push('', '**Relance 1**', '', '```', messageCore(f1.body), '```', '');
      }
      writeFileSync(process.env.PILOT3_OUT, lines.join('\n'));
    }
  });
});
