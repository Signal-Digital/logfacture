/**
 * Sales Studio — présentation (V2, lot 5).
 *
 * Supports (« decks ») composés de diapositives ; chaque diapositive est un
 * bloc d'un des 12 types. Les modèles (`kind = 'modele'`) sont copiés en
 * supports de session (`kind = 'session'`) personnalisés pour un prospect.
 *
 * Règles de sécurité :
 * - les notes privées ne font JAMAIS partie de `PublicSlide` : la fenêtre
 *   publique, le mode un écran et l'export PDF ne reçoivent que ce type ;
 * - la diapositive « Réalisations vérifiées » est exclue tant qu'aucune
 *   réalisation n'est marquée vérifiée et publiable (aucune référence inventée) ;
 * - chaque projection fige une version du support (contenu + empreinte
 *   SHA-256) ; versions, projections terminées et journal sont non modifiables
 *   (déclencheurs de la migration 22).
 */
import type { Db } from '@/lib/db';
import type { Ctx } from '@/domain/context';
import { sha256Hex } from '@/lib/crypto';
import { getSetting } from '@/domain/settings';
import { BusinessError } from '@/domain/context';

// ---------------------------------------------------------------- types de blocs

export type BlockType =
  | 'couverture' | 'texte' | 'liste' | 'diagnostic' | 'chiffres' | 'citation'
  | 'image' | 'deux_colonnes' | 'etapes' | 'tarifs' | 'realisations' | 'contact';

export type Evidence = 'fait' | 'declaratif' | 'hypothese';
export interface Item { title: string; text: string }
export interface Finding { title: string; text: string; evidence: Evidence }
export interface Figure { value: string; label: string }
export interface PriceItem { label: string; amount: string; detail: string }

export interface BlockData {
  kicker?: string;
  title?: string;
  subtitle?: string;
  body?: string;
  items?: string[];
  findings?: Finding[];
  figures?: Figure[];
  quote?: string;
  author?: string;
  /** Clé d'une ressource locale (`presentations/<sha>.<ext>`), jamais une URL distante. */
  asset?: string;
  caption?: string;
  fit?: 'contain' | 'cover';
  /** Page importée d'un PDF : affichée pleine page, sans pied. */
  full_bleed?: boolean;
  left?: { title: string; items: string[] };
  right?: { title: string; items: string[] };
  steps?: Item[];
  prices?: PriceItem[];
  note?: string;
}

export const BLOCK_TYPES: { type: BlockType; label: string; help: string }[] = [
  { type: 'couverture', label: 'Couverture', help: 'Titre de la proposition, prospect et date' },
  { type: 'texte', label: 'Texte', help: 'Un titre et un paragraphe' },
  { type: 'liste', label: 'Liste', help: 'Un titre et des points' },
  { type: 'diagnostic', label: 'Diagnostic', help: 'Constats avec leur niveau de preuve' },
  { type: 'chiffres', label: 'Chiffres clés', help: 'Jusqu’à 4 valeurs' },
  { type: 'citation', label: 'Citation', help: 'Une phrase et son auteur' },
  { type: 'image', label: 'Image', help: 'Une image locale et sa légende' },
  { type: 'deux_colonnes', label: 'Deux colonnes', help: 'Comparaison avant / après, ou deux options' },
  { type: 'etapes', label: 'Étapes', help: 'Méthode ou planning' },
  { type: 'tarifs', label: 'Tarifs', help: 'Montants et modalités' },
  { type: 'realisations', label: 'Réalisations vérifiées', help: 'Uniquement les réalisations marquées vérifiées et publiables' },
  { type: 'contact', label: 'Prochaines étapes et contact', help: 'Ce qui suit le rendez-vous' },
];
export const BLOCK_LABEL = Object.fromEntries(BLOCK_TYPES.map((b) => [b.type, b.label])) as Record<BlockType, string>;
export const EVIDENCE_LABEL: Record<Evidence, string> = { fait: 'Fait vérifié', declaratif: 'Déclaratif', hypothese: 'Hypothèse' };

export function defaultData(type: BlockType): BlockData {
  switch (type) {
    case 'couverture': return { kicker: '{{societe}}', title: 'Proposition pour {{entreprise}}', subtitle: 'Préparée par {{dirigeant}} · {{date}}' };
    case 'texte': return { kicker: '', title: 'Titre', body: '' };
    case 'liste': return { kicker: '', title: 'Titre', items: ['Premier point'] };
    case 'diagnostic': return { kicker: 'Diagnostic', title: 'Ce que nous avons constaté', findings: [
      { title: 'Constat 1', text: '', evidence: 'declaratif' }, { title: 'Constat 2', text: '', evidence: 'declaratif' }, { title: 'Constat 3', text: '', evidence: 'declaratif' }] };
    case 'chiffres': return { kicker: '', title: 'Chiffres clés', figures: [{ value: '', label: '' }] };
    case 'citation': return { quote: '', author: '' };
    case 'image': return { kicker: '', title: '', caption: '', fit: 'contain' };
    case 'deux_colonnes': return { kicker: '', title: 'Titre', left: { title: 'Aujourd’hui', items: [''] }, right: { title: 'Demain', items: [''] } };
    case 'etapes': return { kicker: 'Méthode', title: 'Les étapes', steps: [{ title: 'Étape 1', text: '' }] };
    case 'tarifs': return { kicker: 'Tarifs', title: 'Votre investissement', prices: [{ label: '', amount: '', detail: '' }], note: '' };
    case 'realisations': return { kicker: 'Réalisations', title: 'Réalisations vérifiées' };
    case 'contact': return { kicker: 'Prochaines étapes', title: 'Pour démarrer', items: ['Validation de l’offre'] };
  }
}

// ---------------------------------------------------------------- lignes

export interface Deck {
  id: number; title: string; kind: 'modele' | 'session'; session_id: number | null; template_deck_id: number | null;
  snapshot_at: string | null; accent: string | null; archived_at: string | null; created_at: string; updated_at: string;
}
export interface Slide { id: number; deck_id: number; position: number; layout: BlockType; title: string | null; data: BlockData; notes: string; hidden: boolean }
interface SlideRow { id: number; deck_id: number; position: number; layout: string; title: string | null; blocks_json: string; notes: string | null; hidden: number }

export const ACCENTS = [
  { key: 'turquoise', label: 'Turquoise', color: '#2DD4BF' },
  { key: 'ardoise', label: 'Ardoise', color: '#7DD3FC' },
  { key: 'brique', label: 'Brique', color: '#FCA5A5' },
  { key: 'foret', label: 'Forêt', color: '#86EFAC' },
] as const;
export const accentColor = (k: string | null | undefined) => (ACCENTS.find((a) => a.key === k) ?? ACCENTS[0]).color;

const parse = (r: SlideRow): Slide => {
  let data: BlockData = {};
  try { const d = JSON.parse(r.blocks_json); data = Array.isArray(d) ? (d[0] ?? {}) : d; } catch { data = {}; }
  return { id: r.id, deck_id: r.deck_id, position: r.position, layout: r.layout as BlockType, title: r.title, data, notes: r.notes ?? '', hidden: !!r.hidden };
};
const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export async function listDecks(db: Db, kind: 'modele' | 'session' = 'modele'): Promise<(Deck & { slides: number; projections: number })[]> {
  return db.all(
    `SELECT d.*, (SELECT COUNT(*) FROM sales_slides s WHERE s.deck_id = d.id) AS slides,
            (SELECT COUNT(*) FROM sales_projections p WHERE p.deck_id = d.id) AS projections
       FROM sales_decks d WHERE d.kind = ? AND d.archived_at IS NULL ORDER BY d.updated_at DESC`,
    [kind],
  );
}

export async function getDeck(db: Db, id: number): Promise<{ deck: Deck; slides: Slide[] } | null> {
  const deck = await db.get<Deck>('SELECT * FROM sales_decks WHERE id = ?', [id]);
  if (!deck) return null;
  const rows = await db.all<SlideRow>('SELECT * FROM sales_slides WHERE deck_id = ? ORDER BY position, id', [id]);
  return { deck, slides: rows.map(parse) };
}

export async function deckForSession(db: Db, sessionId: number): Promise<Deck | null> {
  return (await db.get<Deck>("SELECT * FROM sales_decks WHERE kind = 'session' AND session_id = ? AND archived_at IS NULL ORDER BY id DESC LIMIT 1", [sessionId])) ?? null;
}

async function touch(db: Db, deckId: number) {
  await db.run(`UPDATE sales_decks SET updated_at = ${now} WHERE id = ?`, [deckId]);
}

async function insertSlide(db: Db, deckId: number, position: number, type: BlockType, data: BlockData, notes = '', hidden = false): Promise<number> {
  return (await db.run('INSERT INTO sales_slides (deck_id, position, layout, title, blocks_json, notes, hidden) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [deckId, position, type, data.title ?? null, JSON.stringify(data), notes, hidden ? 1 : 0])).lastInsertId;
}

export async function createDeck(db: Db, input: { title: string; kind?: 'modele' | 'session'; session_id?: number | null; from_deck_id?: number | null; vars?: Record<string, string> }): Promise<number> {
  const title = input.title.trim();
  if (!title) throw new BusinessError('Donnez un titre au support.');
  return db.tx(async (t) => {
    const src = input.from_deck_id ? await getDeck(t, input.from_deck_id) : null;
    const id = (await t.run('INSERT INTO sales_decks (title, kind, session_id, template_deck_id, accent) VALUES (?, ?, ?, ?, ?)',
      [title, input.kind ?? 'modele', input.session_id ?? null, src?.deck.id ?? null, src?.deck.accent ?? null])).lastInsertId;
    for (const s of src?.slides ?? []) {
      await insertSlide(t, id, s.position, s.layout, input.vars ? fillVars(s.data, input.vars) : s.data, s.notes, s.hidden);
    }
    return id;
  });
}

/** Remplace les variables {{nom}} d'un bloc (copie d'un modèle pour un prospect). */
export function fillVars(data: BlockData, vars: Record<string, string>): BlockData {
  const rep = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
  return JSON.parse(JSON.stringify(data), (_k, v) => (typeof v === 'string' ? rep(v) : v));
}

export async function updateDeck(db: Db, id: number, patch: { title?: string; accent?: string }): Promise<void> {
  if (patch.title !== undefined && !patch.title.trim()) throw new BusinessError('Le titre ne peut pas être vide.');
  await db.run(`UPDATE sales_decks SET title = COALESCE(?, title), accent = COALESCE(?, accent), updated_at = ${now} WHERE id = ?`, [patch.title?.trim() ?? null, patch.accent ?? null, id]);
}

/** Archive (jamais de suppression d'un support présenté : son historique est conservé). */
export async function archiveDeck(db: Db, id: number): Promise<void> {
  await db.run(`UPDATE sales_decks SET archived_at = ${now} WHERE id = ?`, [id]);
}

export async function addSlide(db: Db, deckId: number, type: BlockType, afterPosition?: number): Promise<number> {
  return db.tx(async (t) => {
    const max = (await t.get<{ m: number | null }>('SELECT MAX(position) AS m FROM sales_slides WHERE deck_id = ?', [deckId]))?.m ?? -1;
    const pos = afterPosition == null ? max + 1 : afterPosition + 1;
    await t.run('UPDATE sales_slides SET position = position + 1 WHERE deck_id = ? AND position >= ?', [deckId, pos]);
    const id = await insertSlide(t, deckId, pos, type, defaultData(type));
    await touch(t, deckId);
    return id;
  });
}

export async function updateSlide(db: Db, id: number, patch: { data?: BlockData; notes?: string; hidden?: boolean; layout?: BlockType }): Promise<void> {
  const cur = await db.get<SlideRow>('SELECT * FROM sales_slides WHERE id = ?', [id]);
  if (!cur) throw new BusinessError('Diapositive introuvable.');
  const s = parse(cur);
  const data = patch.data ?? s.data;
  await db.run(`UPDATE sales_slides SET layout = ?, title = ?, blocks_json = ?, notes = ?, hidden = ?, updated_at = ${now} WHERE id = ?`,
    [patch.layout ?? s.layout, data.title ?? null, JSON.stringify(data), patch.notes ?? s.notes, (patch.hidden ?? s.hidden) ? 1 : 0, id]);
  await touch(db, s.deck_id);
}

export async function duplicateSlide(db: Db, id: number): Promise<number> {
  return db.tx(async (t) => {
    const r = await t.get<SlideRow>('SELECT * FROM sales_slides WHERE id = ?', [id]);
    if (!r) throw new BusinessError('Diapositive introuvable.');
    const s = parse(r);
    await t.run('UPDATE sales_slides SET position = position + 1 WHERE deck_id = ? AND position > ?', [s.deck_id, s.position]);
    const nid = await insertSlide(t, s.deck_id, s.position + 1, s.layout, s.data, s.notes, s.hidden);
    await touch(t, s.deck_id);
    return nid;
  });
}

export async function deleteSlide(db: Db, id: number): Promise<void> {
  await db.tx(async (t) => {
    const r = await t.get<SlideRow>('SELECT * FROM sales_slides WHERE id = ?', [id]);
    if (!r) return;
    await t.run('DELETE FROM sales_slides WHERE id = ?', [id]);
    await t.run('UPDATE sales_slides SET position = position - 1 WHERE deck_id = ? AND position > ?', [r.deck_id, r.position]);
    await touch(t, r.deck_id);
  });
}

/** Déplace une diapositive vers la position `to` (0 = première). */
export async function moveSlide(db: Db, id: number, to: number): Promise<void> {
  await db.tx(async (t) => {
    const r = await t.get<SlideRow>('SELECT * FROM sales_slides WHERE id = ?', [id]);
    if (!r) return;
    const ids = (await t.all<{ id: number }>('SELECT id FROM sales_slides WHERE deck_id = ? ORDER BY position, id', [r.deck_id])).map((x) => x.id).filter((x) => x !== id);
    const target = Math.max(0, Math.min(to, ids.length));
    ids.splice(target, 0, id);
    for (let i = 0; i < ids.length; i++) await t.run('UPDATE sales_slides SET position = ? WHERE id = ?', [i, ids[i]]);
    await touch(t, r.deck_id);
  });
}

// ---------------------------------------------------------------- réalisations vérifiées

export interface VerifiedReference { id: number; client_name: string; sector: string | null; description: string | null; url: string | null; result: string | null; proof: string | null; publishable: number; verified_at: string | null }

export async function listReferences(db: Db): Promise<VerifiedReference[]> {
  return db.all('SELECT * FROM references_verified ORDER BY created_at DESC');
}
/** Réalisations présentables : vérifiées (preuve + date) ET publiables (accord du client). */
export async function presentableReferences(db: Db): Promise<VerifiedReference[]> {
  return db.all("SELECT * FROM references_verified WHERE publishable = 1 AND verified_at IS NOT NULL AND COALESCE(TRIM(proof), '') <> '' ORDER BY verified_at DESC");
}
export async function saveReference(db: Db, r: { id?: number; client_name: string; sector?: string; description?: string; url?: string; result?: string; proof?: string; publishable?: boolean; verified?: boolean }): Promise<number> {
  if (!r.client_name.trim()) throw new BusinessError('Indiquez le nom du client.');
  if (r.verified && !(r.proof ?? '').trim()) throw new BusinessError('Une réalisation ne peut être marquée vérifiée qu’avec une preuve (adresse du site, accord écrit du client…).');
  const verifiedAt = r.verified ? new Date().toISOString() : null;
  const vals = [r.client_name.trim(), r.sector ?? null, r.description ?? null, r.url ?? null, r.result ?? null, r.proof ?? null, r.publishable ? 1 : 0];
  if (r.id) {
    await db.run(`UPDATE references_verified SET client_name = ?, sector = ?, description = ?, url = ?, result = ?, proof = ?, publishable = ?,
                  verified_at = CASE WHEN ? THEN COALESCE(verified_at, ?) ELSE NULL END WHERE id = ?`, [...vals, r.verified ? 1 : 0, verifiedAt, r.id]);
    return r.id;
  }
  return (await db.run('INSERT INTO references_verified (client_name, sector, description, url, result, proof, publishable, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [...vals, verifiedAt])).lastInsertId;
}
export async function deleteReference(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM references_verified WHERE id = ?', [id]);
}

// ---------------------------------------------------------------- ressources locales

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

/** Enregistre une image dans le dossier local (nom = empreinte : contenu immuable). */
export async function saveAsset(ctx: Ctx, bytes: Uint8Array, mime: string): Promise<string> {
  const ext = EXT[mime];
  if (!ext) throw new BusinessError('Format d’image non pris en charge (JPEG, PNG, WebP ou SVG).');
  const key = `presentations/${await sha256Hex(bytes)}.${ext}`;
  if (!(await ctx.files.exists(key))) await ctx.files.write(key, bytes);
  return key;
}
const mimeOf = (key: string) => Object.entries(EXT).find(([, e]) => key.endsWith('.' + e))?.[0] ?? 'application/octet-stream';
function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export async function assetDataUrl(ctx: Ctx, key: string): Promise<string | null> {
  if (!key.startsWith('presentations/') || key.includes('..')) return null;
  if (!(await ctx.files.exists(key))) return null;
  return `data:${mimeOf(key)};base64,${b64(await ctx.files.read(key))}`;
}

/** Ajoute une diapositive pleine page par image (import d'un PDF : une page = une diapositive). */
export async function addImageSlides(ctx: Ctx, deckId: number, pages: { bytes: Uint8Array; mime: string }[], sourceName: string): Promise<number> {
  if (!pages.length) throw new BusinessError('Le PDF ne contient aucune page.');
  const keys: string[] = [];
  for (const p of pages) keys.push(await saveAsset(ctx, p.bytes, p.mime));
  await ctx.db.tx(async (t) => {
    let pos = ((await t.get<{ m: number | null }>('SELECT MAX(position) AS m FROM sales_slides WHERE deck_id = ?', [deckId]))?.m ?? -1) + 1;
    for (let i = 0; i < keys.length; i++) {
      await insertSlide(t, deckId, pos++, 'image', { title: `${sourceName} · page ${i + 1}`, asset: keys[i], fit: 'contain', full_bleed: true });
    }
    await touch(t, deckId);
  });
  return keys.length;
}

// ---------------------------------------------------------------- contenu public (sans notes)

/** Diapositive telle que la voit le prospect. Ne contient AUCUNE note privée (par construction). */
export interface PublicSlide {
  key: string;
  type: BlockType;
  title: string;
  data: Omit<BlockData, 'asset'> & { image?: string | null; references?: { client: string; sector: string; text: string; result: string; url: string }[] };
}
export interface PublicDeck { title: string; accent: string; footer: string; slides: PublicSlide[] }
export interface Excluded { slide_id: number; title: string; reason: string }

/** Construit le contenu public : diapositives masquées et réalisations non vérifiées exclues, images résolues en local. */
export async function buildPublicDeck(ctx: Ctx, deckId: number, opts: { resolveImages?: boolean } = {}): Promise<{ deck: PublicDeck; slideIds: number[]; excluded: Excluded[] }> {
  const d = await getDeck(ctx.db, deckId);
  if (!d) throw new BusinessError('Support introuvable.');
  const company = await getSetting(ctx.db, 'company');
  const refs = await presentableReferences(ctx.db);
  const slides: PublicSlide[] = [];
  const slideIds: number[] = [];
  const excluded: Excluded[] = [];
  for (const s of d.slides) {
    const title = s.data.title || BLOCK_LABEL[s.layout];
    if (s.hidden) { excluded.push({ slide_id: s.id, title, reason: 'masquée' }); continue; }
    if (s.layout === 'realisations' && refs.length === 0) { excluded.push({ slide_id: s.id, title, reason: 'aucune réalisation vérifiée' }); continue; }
    const { asset, ...rest } = s.data;
    const data: PublicSlide['data'] = { ...rest };
    if (asset) data.image = opts.resolveImages === false ? asset : await assetDataUrl(ctx, asset);
    if (s.layout === 'realisations') {
      data.references = refs.map((r) => ({ client: r.client_name, sector: r.sector ?? '', text: r.description ?? '', result: r.result ?? '', url: r.url ?? '' }));
    }
    slides.push({ key: `s${s.id}`, type: s.layout, title, data });
    slideIds.push(s.id);
  }
  const footer = [company.trade_name || company.legal_name, company.website].filter(Boolean).join(' · ');
  return { deck: { title: d.deck.title, accent: accentColor(d.deck.accent), footer, slides }, slideIds, excluded };
}

/** Notes privées alignées sur les diapositives publiques (fenêtre présentateur uniquement). */
export async function presenterNotes(db: Db, slideIds: number[]): Promise<string[]> {
  if (!slideIds.length) return [];
  const rows = await db.all<{ id: number; notes: string | null }>(`SELECT id, notes FROM sales_slides WHERE id IN (${slideIds.map(() => '?').join(',')})`, slideIds);
  const m = new Map(rows.map((r) => [r.id, r.notes ?? '']));
  return slideIds.map((id) => m.get(id) ?? '');
}

/** Contrôle hors ligne : aucune ressource distante, toutes les images locales présentes. */
export async function offlineCheck(ctx: Ctx, deckId: number): Promise<{ ok: boolean; problems: string[] }> {
  const d = await getDeck(ctx.db, deckId);
  if (!d) return { ok: false, problems: ['Support introuvable.'] };
  const problems: string[] = [];
  d.slides.forEach((s, i) => {
    if (s.hidden) return;
    const txt = JSON.stringify(s.data);
    if (/(https?:)?\/\/[^"\s]+\.(png|jpe?g|gif|webp|svg)/i.test(txt)) problems.push(`Diapositive ${i + 1} : image distante, elle ne s’afficherait pas hors ligne.`);
  });
  for (const [i, s] of d.slides.entries()) {
    if (!s.hidden && s.data.asset && !(await ctx.files.exists(s.data.asset))) problems.push(`Diapositive ${i + 1} : image introuvable dans le dossier local.`);
    if (!s.hidden && s.layout === 'image' && !s.data.asset) problems.push(`Diapositive ${i + 1} : aucune image choisie.`);
  }
  return { ok: problems.length === 0, problems };
}

// ---------------------------------------------------------------- versions et projections

export type ProjectionMode = 'deux_ecrans' | 'un_ecran';
export interface DeckVersion { id: number; deck_id: number; version: number; sha256: string; created_at: string }

/** Contenu figé d'une version : diapositives (images par clé d'empreinte) et notes, pour l'historique local. */
async function versionContent(ctx: Ctx, deckId: number): Promise<{ json: string; sha: string }> {
  const pub = await buildPublicDeck(ctx, deckId, { resolveImages: false });
  const notes = await presenterNotes(ctx.db, pub.slideIds);
  const json = JSON.stringify({ deck: pub.deck, notes });
  return { json, sha: await sha256Hex(json) };
}

/** Version courante du support : réutilisée si le contenu n'a pas changé, sinon nouvelle version. */
export async function snapshotDeck(ctx: Ctx, deckId: number): Promise<DeckVersion> {
  const { json, sha } = await versionContent(ctx, deckId);
  return ctx.db.tx(async (t) => {
    const last = await t.get<DeckVersion>('SELECT id, deck_id, version, sha256, created_at FROM sales_deck_versions WHERE deck_id = ? ORDER BY version DESC LIMIT 1', [deckId]);
    if (last && last.sha256 === sha) return last;
    const version = (last?.version ?? 0) + 1;
    const id = (await t.run('INSERT INTO sales_deck_versions (deck_id, version, content_json, sha256) VALUES (?, ?, ?, ?)', [deckId, version, json, sha])).lastInsertId;
    await t.run(`UPDATE sales_decks SET snapshot_at = COALESCE(snapshot_at, ${now}) WHERE id = ?`, [deckId]);
    return (await t.get<DeckVersion>('SELECT id, deck_id, version, sha256, created_at FROM sales_deck_versions WHERE id = ?', [id]))!;
  });
}

export interface Projection { id: number; deck_id: number; deck_version_id: number; session_id: number | null; mode: ProjectionMode; offer_json: string | null; current_index: number; started_at: string; ended_at: string | null }

export async function startProjection(ctx: Ctx, input: { deckId: number; sessionId?: number | null; mode: ProjectionMode; offer?: unknown }): Promise<{ projection: Projection; version: DeckVersion }> {
  const pub = await buildPublicDeck(ctx, input.deckId, { resolveImages: false });
  if (!pub.deck.slides.length) throw new BusinessError('Le support ne contient aucune diapositive présentable.');
  const version = await snapshotDeck(ctx, input.deckId);
  const sessionId = input.sessionId ?? (await ctx.db.get<{ session_id: number | null }>('SELECT session_id FROM sales_decks WHERE id = ?', [input.deckId]))?.session_id ?? null;
  const offer = input.offer ?? (sessionId ? await shownOffer(ctx.db, sessionId) : null);
  const id = (await ctx.db.run('INSERT INTO sales_projections (deck_id, deck_version_id, session_id, mode, offer_json) VALUES (?, ?, ?, ?, ?)',
    [input.deckId, version.id, sessionId, input.mode, offer == null ? null : JSON.stringify(offer)])).lastInsertId;
  await recordEvent(ctx.db, id, 'diapositive', 0, pub.deck.slides[0].title);
  return { projection: (await ctx.db.get<Projection>('SELECT * FROM sales_projections WHERE id = ?', [id]))!, version };
}

/**
 * Offre montrée (AC-SS-36) : la proposition retenue de la session au début de la
 * projection, avec la synthèse du moteur de devis et son empreinte SHA-256.
 * Null si la session n'a pas encore de proposition retenue.
 */
export async function shownOffer(db: Db, sessionId: number): Promise<Record<string, unknown> | null> {
  const { chosenOfferConfig, computeOffer, discountLimitBp } = await import('./studioOffer');
  const c = await chosenOfferConfig(db, sessionId);
  if (!c) return null;
  const { totals, ...rest } = computeOffer(c.lines, c.settings, await discountLimitBp(db));
  const content = { type: 'offre_sales_studio', session_id: sessionId, config_id: c.id, label: c.label, lines: c.lines, settings: c.settings, summary: { ...rest, vat: totals.vat } };
  return { ...content, sha256: await sha256Hex(JSON.stringify(content)) };
}

export async function recordEvent(db: Db, projectionId: number, kind: 'diapositive' | 'ecran_noir' | 'mode' | 'incident' | 'reprise' | 'fin', index?: number | null, title?: string | null, detail?: string | null): Promise<void> {
  await db.run('INSERT INTO sales_projection_events (projection_id, kind, slide_index, slide_title, detail) VALUES (?, ?, ?, ?, ?)', [projectionId, kind, index ?? null, title ?? null, detail ?? null]);
}

/** Changement de diapositive : position courante (reprise) et journal horodaté. */
export async function recordSlide(db: Db, projectionId: number, index: number, title: string): Promise<void> {
  await db.run('UPDATE sales_projections SET current_index = ? WHERE id = ? AND ended_at IS NULL', [index, projectionId]);
  await recordEvent(db, projectionId, 'diapositive', index, title);
}

export async function endProjection(db: Db, projectionId: number): Promise<void> {
  const p = await db.get<Projection>('SELECT * FROM sales_projections WHERE id = ?', [projectionId]);
  if (!p || p.ended_at) return;
  await recordEvent(db, projectionId, 'fin', p.current_index);
  await db.run(`UPDATE sales_projections SET ended_at = ${now} WHERE id = ?`, [projectionId]);
}

/** Projection interrompue (fermeture forcée) à reprendre : même support, même diapositive. */
export async function resumableProjection(db: Db, deckId: number): Promise<Projection | null> {
  return (await db.get<Projection>('SELECT * FROM sales_projections WHERE deck_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1', [deckId])) ?? null;
}

export interface ProjectionSummary extends Projection {
  deck_title: string; version: number; sha256: string; slides_shown: number; slides_total: number; incidents: number; duration_s: number | null;
}
export async function listProjections(db: Db, filter: { deckId?: number; sessionId?: number } = {}): Promise<ProjectionSummary[]> {
  const where: string[] = []; const args: number[] = [];
  if (filter.deckId) { where.push('p.deck_id = ?'); args.push(filter.deckId); }
  if (filter.sessionId) { where.push('p.session_id = ?'); args.push(filter.sessionId); }
  const rows = await db.all<ProjectionSummary & { content_json: string }>(
    `SELECT p.*, d.title AS deck_title, v.version, v.sha256, v.content_json,
            (SELECT COUNT(DISTINCT e.slide_index) FROM sales_projection_events e WHERE e.projection_id = p.id AND e.kind = 'diapositive') AS slides_shown,
            (SELECT COUNT(*) FROM sales_projection_events e WHERE e.projection_id = p.id AND e.kind = 'incident') AS incidents,
            CAST((julianday(COALESCE(p.ended_at, (SELECT MAX(at) FROM sales_projection_events e WHERE e.projection_id = p.id))) - julianday(p.started_at)) * 86400 AS INTEGER) AS duration_s
       FROM sales_projections p JOIN sales_decks d ON d.id = p.deck_id JOIN sales_deck_versions v ON v.id = p.deck_version_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.started_at DESC, p.id DESC`,
    args,
  );
  return rows.map(({ content_json, ...r }) => ({ ...r, slides_total: (JSON.parse(content_json).deck?.slides ?? []).length }));
}

export async function projectionEvents(db: Db, projectionId: number) {
  return db.all<{ id: number; kind: string; slide_index: number | null; slide_title: string | null; detail: string | null; at: string }>(
    'SELECT * FROM sales_projection_events WHERE projection_id = ? ORDER BY id', [projectionId]);
}

export async function listVersions(db: Db, deckId: number): Promise<(DeckVersion & { projections: number })[]> {
  return db.all(`SELECT v.id, v.deck_id, v.version, v.sha256, v.created_at, (SELECT COUNT(*) FROM sales_projections p WHERE p.deck_version_id = v.id) AS projections
                   FROM sales_deck_versions v WHERE v.deck_id = ? ORDER BY v.version DESC`, [deckId]);
}

/** Contenu public d'une version figée (sans les notes), pour le relevé ou l'export de ce qui a été montré. */
export async function versionPublicDeck(db: Db, versionId: number): Promise<PublicDeck | null> {
  const r = await db.get<{ content_json: string }>('SELECT content_json FROM sales_deck_versions WHERE id = ?', [versionId]);
  return r ? (JSON.parse(r.content_json).deck as PublicDeck) : null;
}

// ---------------------------------------------------------------- modèle par défaut

/** Variables de personnalisation d'un modèle pour un prospect. */
export async function templateVars(db: Db, prospect: { name: string; city?: string | null }): Promise<Record<string, string>> {
  const c = await getSetting(db, 'company');
  const d = new Date();
  return {
    entreprise: prospect.name, ville: prospect.city ?? '', ville_sep: prospect.city ? ` · ${prospect.city}` : '', societe: c.trade_name || c.legal_name || 'Signal Digital',
    dirigeant: c.manager || '', site: c.website || '', email: c.email || '', telephone: c.phone || '',
    date: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`,
  };
}

/**
 * Crée le modèle « Site vitrine » s'il n'existe aucun modèle. Contenu générique,
 * à compléter : aucune référence client, aucun chiffre inventé.
 */
export async function ensureDefaultTemplate(db: Db): Promise<number> {
  const existing = await db.get<{ id: number }>("SELECT id FROM sales_decks WHERE kind = 'modele' AND archived_at IS NULL ORDER BY id LIMIT 1");
  if (existing) return existing.id;
  return db.tx(async (t) => {
    const id = (await t.run("INSERT INTO sales_decks (title, kind, accent) VALUES ('Site vitrine — modèle', 'modele', 'turquoise')")).lastInsertId;
    const slides: [BlockType, BlockData, string][] = [
      ['couverture', defaultData('couverture'), 'Se présenter en une phrase, rappeler l’objet du rendez-vous.'],
      ['liste', { kicker: '{{societe}}', title: 'Qui je suis', items: ['Création de sites pour artisans et commerces', 'Un seul interlocuteur, du devis à la mise en ligne'] }, ''],
      ['liste', { kicker: 'Votre entreprise', title: '{{entreprise}}{{ville_sep}}', items: ['Activité', 'Clientèle', 'Zone d’intervention'] }, 'Compléter avec les réponses de la découverte.'],
      ['diagnostic', defaultData('diagnostic'), 'Ne présenter comme « fait vérifié » que ce qui a été constaté.'],
      ['deux_colonnes', { kicker: 'Solution proposée', title: 'Ce qui change pour vous', left: { title: 'Aujourd’hui', items: [''] }, right: { title: 'Avec le site', items: [''] } }, ''],
      ['etapes', { kicker: 'Méthode', title: 'Quatre étapes, un point à chaque étape', steps: [
        { title: 'Contenus et photos', text: '' }, { title: 'Maquette validée par vous', text: '' }, { title: 'Réalisation', text: '' }, { title: 'Mise en ligne et prise en main', text: '' }] }, ''],
      ['realisations', defaultData('realisations'), 'Exclue automatiquement tant qu’aucune réalisation n’est vérifiée.'],
      ['tarifs', defaultData('tarifs'), 'Montants repris de l’offre de la session.'],
      ['contact', { kicker: 'Prochaines étapes', title: 'Pour démarrer', items: ['Validation de l’offre', 'Acompte à la signature', 'Premier atelier contenus'] }, ''],
    ];
    let pos = 0;
    for (const [type, data, notes] of slides) await insertSlide(t, id, pos++, type, data, notes);
    return id;
  });
}

// ---------------------------------------------------------------- préremplissage et contrôle (recette P1.6)

const GENERIC_ITEMS = new Set(['Activité', 'Clientèle', 'Zone d’intervention', 'Premier point', '']);
const blank = (s: string | undefined | null) => !String(s ?? '').trim();

/** Ce qui reste à compléter sur une diapositive (vide : prête). Rien n'est inventé pour la compléter. */
export function slideIssues(s: Pick<Slide, 'layout' | 'data'>): string[] {
  const d = s.data;
  const out: string[] = [];
  if (d.title === 'Titre') out.push('titre générique');
  if (s.layout === 'liste' || s.layout === 'contact') {
    const items = d.items ?? [];
    if (!items.length || items.every((i) => GENERIC_ITEMS.has(i.trim()))) out.push('points génériques à remplacer');
  }
  if (s.layout === 'diagnostic') {
    const f = d.findings ?? [];
    if (!f.length || f.some((x) => blank(x.text))) out.push(f.some((x) => /^Constat \d+$/.test(x.title) && blank(x.text)) ? 'constats génériques sans texte (« Constat 1 »…)' : 'constat sans texte');
  }
  if (s.layout === 'deux_colonnes' && ((d.left?.items ?? []).every(blank) || (d.right?.items ?? []).every(blank))) out.push('colonne vide');
  if (s.layout === 'etapes' && (d.steps ?? []).some((x) => /^Étape \d+$/.test(x.title))) out.push('étape générique');
  if (s.layout === 'tarifs' && !(d.prices ?? []).some((p) => !blank(p.label) && !blank(p.amount))) out.push('aucun montant');
  if (s.layout === 'chiffres' && !(d.figures ?? []).some((x) => !blank(x.value))) out.push('aucun chiffre');
  if (s.layout === 'texte' && blank(d.body)) out.push('texte vide');
  if (s.layout === 'citation' && blank(d.quote)) out.push('citation vide');
  return out;
}

/** Diapositives visibles encore incomplètes (masquées et réalisations auto-exclues non comptées). */
export async function incompleteSlides(db: Db, deckId: number): Promise<{ slide_id: number; position: number; title: string; issues: string[] }[]> {
  const d = await getDeck(db, deckId);
  if (!d) return [];
  return d.slides
    .filter((s) => !s.hidden && s.layout !== 'realisations' && s.layout !== 'image' && s.layout !== 'couverture')
    .map((s) => ({ slide_id: s.id, position: s.position, title: s.data.title || BLOCK_LABEL[s.layout], issues: slideIssues(s) }))
    .filter((x) => x.issues.length > 0);
}

const answerText = (v: string | undefined | null): string => {
  const t = String(v ?? '').trim();
  if (!t) return '';
  try { const a = JSON.parse(t); if (Array.isArray(a)) return a.map(String).filter(Boolean).join(', '); } catch { /* texte libre */ }
  return t;
};

/**
 * Reprend dans le support de la session ce qui est réellement connu : réponses
 * de la découverte (activité, clientèle, objectif, situation), besoin déclaré,
 * lignes et montants de l'offre retenue. Ne remplit que les champs encore
 * génériques ; ce qui n'est pas renseigné reste signalé comme incomplet.
 * Aucun constat, audit ou référence n'est inventé : un constat repris est
 * marqué « Déclaratif » (dit par le prospect).
 */
export async function prefillSessionDeck(db: Db, deckId: number, sessionId: number): Promise<number> {
  const d = await getDeck(db, deckId);
  if (!d) return 0;
  const { getDiscovery } = await import('./studio');
  const { chosenOfferConfig, computeOffer } = await import('./studioOffer');
  const disc = await getDiscovery(db, sessionId).catch(() => null);
  const a = (k: string) => answerText(disc?.answers?.[k]);
  const f = (k: string) => answerText((disc?.fixed as Record<string, string> | undefined)?.[k]);
  const vat = (await getSetting(db, 'vat')).regime;
  const offer = await chosenOfferConfig(db, sessionId);
  const sum = offer && offer.lines.length ? computeOffer(offer.lines, offer.settings, undefined, vat) : null;
  const euro = (c: number) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
  const tax = vat === 'franchise' ? 'TVA non applicable' : 'HT';
  let changed = 0;
  for (const s of d.slides) {
    const data: BlockData = JSON.parse(JSON.stringify(s.data));
    let touched = false;
    if (s.layout === 'liste' && (data.items ?? []).length && (data.items ?? []).every((i) => GENERIC_ITEMS.has(i.trim()))) {
      const items = [
        a('activite') && `Activité et clientèle : ${a('activite')}`,
        a('origine') && `Origine des clients : ${a('origine')}`,
        (a('objectif') || f('need')) && `Objectif : ${a('objectif') || f('need')}`,
        a('presence') && `Présence en ligne : ${a('presence')}`,
      ].filter(Boolean) as string[];
      if (items.length) { data.items = items; touched = true; }
    }
    if (s.layout === 'diagnostic' && (data.findings ?? []).every((x) => blank(x.text))) {
      const found = [
        f('need') && { title: 'Besoin exprimé', text: f('need'), evidence: 'declaratif' as Evidence },
        (f('current_situation') || a('presence')) && { title: 'Situation actuelle', text: f('current_situation') || a('presence'), evidence: 'declaratif' as Evidence },
        a('contraintes') && { title: 'Contraintes', text: a('contraintes'), evidence: 'declaratif' as Evidence },
      ].filter(Boolean) as Finding[];
      if (found.length) { data.findings = found; touched = true; }
    }
    if (s.layout === 'deux_colonnes') {
      if ((data.left?.items ?? []).every(blank) && (f('current_situation') || a('presence'))) {
        data.left = { title: data.left?.title ?? 'Aujourd’hui', items: (f('current_situation') || a('presence')).split(/\n+/).map((x) => x.trim()).filter(Boolean) };
        touched = true;
      }
      if ((data.right?.items ?? []).every(blank) && offer?.lines.length) {
        data.right = { title: data.right?.title ?? 'Demain', items: offer.lines.map((l) => l.designation) };
        touched = true;
      }
    }
    if (s.layout === 'tarifs' && sum && !(data.prices ?? []).some((p) => !blank(p.amount))) {
      const prices: PriceItem[] = offer!.lines.filter((l) => !l.recurring).map((l) => ({ label: l.designation, amount: euro(computeOffer([{ ...l, recurring: false }], undefined, undefined, vat).ht_cents), detail: tax }));
      for (const l of offer!.lines.filter((x) => x.recurring)) prices.push({ label: l.designation, amount: `${euro(computeOffer([{ ...l, recurring: false }], undefined, undefined, vat).ht_cents)} / mois`, detail: `${tax}${sum.recurring.months ? ` · durée initiale ${sum.recurring.months} mois` : ''} · abonnement distinct` });
      data.prices = prices;
      data.note = sum.deposit_bp > 0 ? `Acompte ${sum.deposit_bp / 100} % à la signature : ${euro(sum.deposit_ttc_cents)}, solde ${euro(sum.balance_ttc_cents)}.` : data.note;
      touched = true;
    }
    if (touched) { await updateSlide(db, s.id, { data }); changed++; }
  }
  return changed;
}
