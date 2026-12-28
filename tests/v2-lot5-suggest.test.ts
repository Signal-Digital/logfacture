/**
 * Lot 5 V2 — suggestions IA dans l'éditeur (AC-SS-07, AC-SS-30) et offre montrée
 * enregistrée avec la projection (AC-SS-36). Aucun appel réseau : services simulés.
 */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { fakeServices } from './fakeServices';
import { seedReferenceDataset } from './fixtures/reference-dataset';
import { createCompany } from '@/domain/companies';
import { createOpportunity } from '@/domain/pipeline';
import { patchSetting } from '@/domain/settings';
import { startSession } from '@/domain/v2/studio';
import { chooseOfferConfig, createOfferConfig, type OfferLine } from '@/domain/v2/studioOffer';
import { addSlide, createDeck, getDeck, startProjection } from '@/domain/v2/deck';
import { applySuggestion, checkSuggestion, suggestSlide, type SuggestFact } from '@/domain/v2/deckSuggest';

async function setup() {
  const ctx = await newCtx();
  await seedReferenceDataset(ctx.db);
  const company = await createCompany(ctx.db, { name: 'Exemple Menuiserie Valet', kind: 'prospect', city: 'Chalon-sur-Saône', email: 'contact@menuiserie-valet.invalid' } as any);
  const opp = await createOpportunity(ctx.db, { company_id: company, title: 'Refonte du site (exemple)' } as any);
  const s = await startSession(ctx.db, opp);
  const deckId = await createDeck(ctx.db, { title: 'Support RDV', kind: 'session', session_id: s.id } as any);
  const slideId = await addSlide(ctx.db, deckId, 'liste');
  return { ctx, s, deckId, slideId: typeof slideId === 'number' ? slideId : (await getDeck(ctx.db, deckId))!.slides[0].id };
}

const FACTS: SuggestFact[] = [
  { id: 'F1', text: 'Entreprise : Exemple Menuiserie Valet', source: 'Fiche entreprise' },
  { id: 'F2', text: 'Besoin : être trouvé à Chalon, 12 demandes par mois visées', source: 'Découverte' },
];

describe('suggestion IA : validateur (AC-SS-07)', () => {
  it('accepte une suggestion sourcée et sans chiffre inventé', () => {
    expect(checkSuggestion('liste', { title: 'Vos priorités', items: ['Être trouvé à Chalon', 'Viser 12 demandes par mois'], sources: ['F1', 'F2'] }, FACTS)).toEqual([]);
  });
  it('refuse : sans source, source inexistante, chiffre absent des faits, promesse, référence non vérifiée', () => {
    const e = (s: any) => checkSuggestion('liste', s, FACTS).join(' ');
    expect(e({ title: 'T', items: ['Un point'], sources: [] })).toMatch(/Aucune source/);
    expect(e({ title: 'T', items: ['Un point'], sources: ['F9'] })).toMatch(/Source inexistante : F9/);
    expect(e({ title: 'T', items: ['40 demandes par mois'], sources: ['F2'] })).toMatch(/Chiffre absent des faits : 40/);
    expect(e({ title: 'T', items: ['Première page garantie'], sources: ['F2'] })).toMatch(/Promesse/);
    expect(e({ title: 'T', items: ['Nous avons réalisé pour Boulangerie Fictive'], sources: ['F1'] })).toMatch(/Référence non vérifiée/);
  });
});

describe('suggestion IA : appel, marquage, acceptation explicite (AC-SS-07, AC-SS-30)', () => {
  it('IA désactivée : aucun appel, raison renvoyée, support inchangé', async () => {
    const { ctx, slideId, deckId } = await setup();
    const svc = fakeServices(() => { throw new Error('ne doit pas être appelé'); });
    ctx.services = svc;
    const before = JSON.stringify((await getDeck(ctx.db, deckId))!.slides);
    const r = await suggestSlide(ctx, slideId);
    expect(r.suggestion).toBeNull();
    expect(r.skipped).toBe('IA désactivée');
    expect(svc.calls).toHaveLength(0);
    expect(r.facts[0]).toEqual({ id: 'F1', text: 'Entreprise : Exemple Menuiserie Valet', source: 'Fiche entreprise' });
    expect(JSON.stringify((await getDeck(ctx.db, deckId))!.slides)).toBe(before);
  });

  it('suggestion valide : sources jointes, rien n’est écrit avant « Accepter » ; une suggestion invalide est refusée à l’acceptation', async () => {
    const { ctx, slideId, deckId } = await setup();
    let reply: any = { title: 'Ce que vous attendez', body: '', items: ['Un site clair pour Exemple Menuiserie Valet'], sources: ['F1'] };
    const svc = fakeServices((req) => {
      const prompt = JSON.stringify(req.body);
      expect(prompt).toContain('F1 — Entreprise : Exemple Menuiserie Valet');
      return { status: 200, body: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 100, output_tokens: 50 } } };
    });
    svc.secrets.set('anthropic_api_key', 'sk');
    ctx.services = svc;
    await patchSetting(ctx.db, 'ai', { enabled: true });
    const r = await suggestSlide(ctx, slideId);
    expect(r.errors).toEqual([]);
    expect(r.suggestion).toMatchObject({ title: 'Ce que vous attendez', items: ['Un site clair pour Exemple Menuiserie Valet'], sources: ['F1'] });
    // Pas encore dans le support.
    expect((await getDeck(ctx.db, deckId))!.slides[0].data.title).not.toBe('Ce que vous attendez');
    await applySuggestion(ctx, slideId, r.suggestion!, r.facts);
    expect((await getDeck(ctx.db, deckId))!.slides[0].data).toMatchObject({ title: 'Ce que vous attendez', items: ['Un site clair pour Exemple Menuiserie Valet'] });

    reply = { title: 'Résultats', body: '', items: ['+50 % de demandes garanti'], sources: ['F1'] };
    const bad = await suggestSlide(ctx, slideId);
    expect(bad.errors.length).toBeGreaterThan(0);
    await expect(applySuggestion(ctx, slideId, bad.suggestion!, bad.facts)).rejects.toThrow(/validateur/);
    expect((await getDeck(ctx.db, deckId))!.slides[0].data.title).toBe('Ce que vous attendez');
  });
});

describe('projection : offre montrée enregistrée (AC-SS-36)', () => {
  it('la proposition retenue de la session est figée dans la projection, avec son empreinte', async () => {
    const { ctx, s, deckId } = await setup();
    const line: OfferLine = { service_id: null, designation: 'Site vitrine (exemple)', description: null, unit: 'forfait', quantity_milli: 1000, unit_price_cents: 150_000, vat_rate_bp: 2000, discount_bp: 0, recurring: false };
    const cfg = await createOfferConfig(ctx.db, s.id, { label: 'Proposition A', lines: [line] });
    await chooseOfferConfig(ctx.db, cfg);
    const { projection } = await startProjection(ctx, { deckId, mode: 'un_ecran' });
    expect(projection.session_id).toBe(s.id);
    const offer = JSON.parse(projection.offer_json!);
    expect(offer).toMatchObject({ type: 'offre_sales_studio', config_id: cfg, label: 'Proposition A' });
    expect(offer.sha256).toMatch(/^[0-9a-f]{64}$/);
    await expect(ctx.db.run('UPDATE sales_projections SET offer_json = NULL WHERE id = ?', [projection.id])).rejects.toThrow();
  });
});
