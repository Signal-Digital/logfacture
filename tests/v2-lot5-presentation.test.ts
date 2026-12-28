/** Lot 5 V2 — Sales Studio, présentation : blocs, exclusions, notes jamais publiques, PDF, versions et projections non modifiables. */
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { newCtx } from './helpers';
import type { Ctx } from '@/domain/context';
import {
  BLOCK_TYPES, addImageSlides, addSlide, buildPublicDeck, createDeck, deleteSlide, duplicateSlide, endProjection, ensureDefaultTemplate, fillVars, getDeck,
  listProjections, listVersions, moveSlide, offlineCheck, presenterNotes, projectionEvents, recordSlide, resumableProjection, saveReference, startProjection, updateSlide,
} from '@/domain/v2/deck';
import { deckPdf, presenterSheetPdf } from '@/pdf/deck';

const NOTE = 'NOTE-PRIVEE-ne-jamais-montrer';
// PNG 1×1 transparent.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

async function deckWithNotes(ctx: Ctx) {
  const tpl = await ensureDefaultTemplate(ctx.db);
  const id = await createDeck(ctx.db, { title: 'Support Exemple', kind: 'session', from_deck_id: tpl, vars: { entreprise: 'Exemple SARL', societe: 'Signal Digital', dirigeant: 'G. Z.', date: '31/12/2026', ville_sep: ' · Beaune' } });
  const d = (await getDeck(ctx.db, id))!;
  for (const s of d.slides) await updateSlide(ctx.db, s.id, { notes: `${NOTE} ${s.position}` });
  return id;
}

describe('éditeur (AC-SS-05)', () => {
  it('12 types de blocs ; ajout, duplication, suppression, réordonnancement', async () => {
    const ctx = await newCtx();
    expect(BLOCK_TYPES).toHaveLength(12);
    const id = await createDeck(ctx.db, { title: 'Vide' });
    for (const b of BLOCK_TYPES) await addSlide(ctx.db, id, b.type);
    let d = (await getDeck(ctx.db, id))!;
    expect(d.slides.map((s) => s.layout)).toEqual(BLOCK_TYPES.map((b) => b.type));
    const dup = await duplicateSlide(ctx.db, d.slides[0].id);
    d = (await getDeck(ctx.db, id))!;
    expect(d.slides[1].id).toBe(dup);
    await moveSlide(ctx.db, dup, 5);
    await deleteSlide(ctx.db, d.slides[2].id);
    d = (await getDeck(ctx.db, id))!;
    expect(d.slides).toHaveLength(12);
    expect(d.slides.map((s) => s.position)).toEqual([...Array(12).keys()]);
    expect(d.slides[4].id).toBe(dup); // la suppression d’une diapositive placée avant décale la copie
  });

  it('copie d’un modèle personnalisée pour le prospect (variables remplacées)', async () => {
    const ctx = await newCtx();
    const id = await deckWithNotes(ctx);
    const d = (await getDeck(ctx.db, id))!;
    expect(d.slides[0].data.title).toBe('Proposition pour Exemple SARL');
    expect(d.slides[2].data.title).toBe('Exemple SARL · Beaune');
    expect(fillVars({ title: '{{inconnue}}' }, {})).toEqual({ title: '{{inconnue}}' });
  });
});

describe('contenu public', () => {
  it('AC-SS-06 : « Réalisations vérifiées » exclue sans réalisation vérifiée et publiable', async () => {
    const ctx = await newCtx();
    const id = await deckWithNotes(ctx);
    let p = await buildPublicDeck(ctx, id);
    expect(p.deck.slides.some((s) => s.type === 'realisations')).toBe(false);
    expect(p.excluded.map((e) => e.reason)).toContain('aucune réalisation vérifiée');
    await expect(saveReference(ctx.db, { client_name: 'Client fictif', verified: true })).rejects.toThrow(/preuve/);
    await saveReference(ctx.db, { client_name: 'Client fictif', proof: 'Accord écrit du 01/12', verified: true, publishable: false });
    p = await buildPublicDeck(ctx, id);
    expect(p.deck.slides.some((s) => s.type === 'realisations')).toBe(false);
    await saveReference(ctx.db, { client_name: 'Client publiable', proof: 'https://exemple.invalid', verified: true, publishable: true });
    p = await buildPublicDeck(ctx, id);
    const r = p.deck.slides.find((s) => s.type === 'realisations')!;
    expect(r.data.references!.map((x) => x.client)).toEqual(['Client publiable']);
  });

  it('AC-SS-09 / 34 / 39 : le contenu public ne contient aucune note privée ; diapositive masquée exclue', async () => {
    const ctx = await newCtx();
    const id = await deckWithNotes(ctx);
    const d = (await getDeck(ctx.db, id))!;
    await updateSlide(ctx.db, d.slides[1].id, { hidden: true });
    const p = await buildPublicDeck(ctx, id);
    expect(JSON.stringify(p.deck)).not.toContain(NOTE);
    expect(p.deck.slides.some((s) => s.key === `s${d.slides[1].id}`)).toBe(false);
    const notes = await presenterNotes(ctx.db, p.slideIds);
    expect(notes).toHaveLength(p.deck.slides.length);
    expect(notes[0]).toContain(NOTE);
  });

  it('AC-SS-33 : contrôle hors ligne (image distante ou manquante signalée), images intégrées en local', async () => {
    const ctx = await newCtx();
    const id = await createDeck(ctx.db, { title: 'Images' });
    const sid = await addSlide(ctx.db, id, 'image');
    expect((await offlineCheck(ctx, id)).ok).toBe(false);
    await updateSlide(ctx.db, sid, { data: { title: 'x', caption: 'voir https://exemple.invalid/photo.jpg' } });
    expect((await offlineCheck(ctx, id)).problems.join(' ')).toMatch(/distante/);
    await deleteSlide(ctx.db, sid);
    expect(await addImageSlides(ctx, id, [{ bytes: PNG, mime: 'image/png' }, { bytes: PNG, mime: 'image/png' }], 'import.pdf')).toBe(2);
    expect(await offlineCheck(ctx, id)).toEqual({ ok: true, problems: [] });
    const p = await buildPublicDeck(ctx, id);
    expect(p.deck.slides[0].data.image).toMatch(/^data:image\/png;base64,/);
  });
});

describe('PDF (AC-SS-13)', () => {
  it('export : une page par diapositive publique, sans les notes ; fiche présentateur séparée', async () => {
    const ctx = await newCtx();
    const id = await deckWithNotes(ctx);
    await addImageSlides(ctx, id, [{ bytes: PNG, mime: 'image/png' }], 'import.pdf');
    const p = await buildPublicDeck(ctx, id);
    const bytes = await deckPdf(p.deck);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(p.deck.slides.length);
    // L'exporteur ne reçoit que le contenu public : aucune note n'est dans ses entrées.
    expect(JSON.stringify(p.deck)).not.toContain(NOTE);
    const sheet = await presenterSheetPdf(p.deck, await presenterNotes(ctx.db, p.slideIds));
    expect((await PDFDocument.load(sheet)).getPageCount()).toBeGreaterThan(0);
  });
});

describe('versions et projections (AC-SS-14, 31, 36)', () => {
  it('première projection : instantané + empreinte, non modifiable ; modification ⇒ nouvelle version', async () => {
    const ctx = await newCtx();
    const id = await deckWithNotes(ctx);
    const a = await startProjection(ctx, { deckId: id, mode: 'deux_ecrans', offer: { total: '1 490 €' } });
    expect(a.version.version).toBe(1);
    expect(a.version.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await getDeck(ctx.db, id))!.deck.snapshot_at).toBeTruthy();
    await expect(ctx.db.run("UPDATE sales_deck_versions SET content_json = '{}' WHERE id = ?", [a.version.id])).rejects.toThrow(/plus modifiable/);
    await expect(ctx.db.run("UPDATE sales_projections SET mode = 'un_ecran' WHERE id = ?", [a.projection.id])).rejects.toThrow();
    await recordSlide(ctx.db, a.projection.id, 3, 'Diagnostic');
    expect((await resumableProjection(ctx.db, id))!.current_index).toBe(3);
    await endProjection(ctx.db, a.projection.id);
    expect(await resumableProjection(ctx.db, id)).toBeNull();
    await expect(ctx.db.run('UPDATE sales_projections SET current_index = 0 WHERE id = ?', [a.projection.id])).rejects.toThrow(/terminée/);
    const ev = await projectionEvents(ctx.db, a.projection.id);
    expect(ev.map((e) => e.kind)).toEqual(['diapositive', 'diapositive', 'fin']);
    await expect(ctx.db.run('DELETE FROM sales_projection_events WHERE id = ?', [ev[0].id])).rejects.toThrow();

    // Même contenu : même version. Contenu modifié : nouvelle version.
    const b = await startProjection(ctx, { deckId: id, mode: 'un_ecran' });
    expect(b.version.id).toBe(a.version.id);
    const d = (await getDeck(ctx.db, id))!;
    await updateSlide(ctx.db, d.slides[0].id, { data: { ...d.slides[0].data, title: 'Titre modifié' } });
    const c = await startProjection(ctx, { deckId: id, mode: 'un_ecran' });
    expect(c.version.version).toBe(2);
    expect((await listVersions(ctx.db, id)).map((v) => v.version)).toEqual([2, 1]);
    const hist = await listProjections(ctx.db, { deckId: id });
    expect(hist).toHaveLength(3);
    expect(hist.find((h) => h.id === a.projection.id)!.slides_shown).toBe(2);
  });

  it('un support présenté ne peut pas être supprimé (historique conservé)', async () => {
    const ctx = await newCtx();
    const id = await deckWithNotes(ctx);
    await startProjection(ctx, { deckId: id, mode: 'un_ecran' });
    await expect(ctx.db.run('DELETE FROM sales_decks WHERE id = ?', [id])).rejects.toThrow();
  });
});
