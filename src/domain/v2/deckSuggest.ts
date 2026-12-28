/**
 * Lot 5 — suggestions IA dans l'éditeur de support (AC-SS-07).
 *
 * - La suggestion n'est rédigée qu'à partir de faits issus de la base, numérotés
 *   (F1, F2…) avec leur source : briefing Sales Studio (opportunité, découverte,
 *   historique, audit) et réalisations vérifiées.
 * - Elle est marquée « suggestion », affiche ses sources et passe par le
 *   validateur ci-dessous. Elle n'entre dans le support qu'après acceptation
 *   explicite (`applySuggestion`), refusée si le validateur signale une erreur.
 * - Sans IA (désactivée, sans clé, plafond atteint), rien n'est appelé : la
 *   raison est renvoyée et l'éditeur reste entièrement utilisable.
 * - Même chemin d'appel que l'agent (services natifs, plafond de dépense,
 *   journal d'usage) ; le moteur de prospection n'est pas modifié.
 */
import type { Ctx } from '@/domain/context';
import { BusinessError } from '@/domain/context';
import { getSetting } from '@/domain/settings';
import { budgetBlock, recordUsage } from '@/domain/prospecting/usage';
import { buildBrief } from './studio';
import { getDeck, presentableReferences, updateSlide, type BlockData, type BlockType } from './deck';

export const SUGGESTABLE: BlockType[] = ['texte', 'liste', 'etapes', 'contact'];

export interface SuggestFact { id: string; text: string; source: string }
export interface SlideSuggestion { title: string; body?: string; items?: string[]; sources: string[] }
export interface SuggestResult {
  suggestion: SlideSuggestion | null;
  /** Erreurs du validateur : une suggestion invalide ne peut pas être acceptée. */
  errors: string[];
  facts: SuggestFact[];
  skipped?: string;
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'body', 'items', 'sources'],
  properties: {
    title: { type: 'string' },
    body: { type: 'string' },
    items: { type: 'array', items: { type: 'string' } },
    sources: { type: 'array', items: { type: 'string' } },
  },
} as const;

const SYSTEM = `Tu aides un indépendant (création de sites web, développement sur mesure, référencement naturel) à rédiger une diapositive de présentation commerciale en français, sobre et factuelle.
Règles impératives :
- N'utilise QUE les faits fournis (identifiants F1, F2…). N'invente aucun chiffre, aucun client, aucune référence, aucun résultat.
- Indique dans "sources" les identifiants des faits utilisés (au moins un).
- Aucune promesse de résultat (positionnement, trafic, chiffre d'affaires), aucun ton alarmiste.
- Titre de 70 caractères au plus ; texte de 90 mots au plus ; 6 points au plus, de 15 mots au plus chacun.
- Pour un bloc "texte", remplis "body" et laisse "items" vide ; pour "liste", "etapes" ou "contact", remplis "items" et laisse "body" vide.`;

/** Faits numérotés, chacun avec sa source, pour la session du support. */
export async function suggestionFacts(ctx: Ctx, deckId: number): Promise<SuggestFact[]> {
  const d = await getDeck(ctx.db, deckId);
  if (!d) throw new BusinessError('Support introuvable.');
  if (!d.deck.session_id) throw new BusinessError('Les suggestions sont disponibles sur le support d’un rendez-vous (Sales Studio), pas sur un modèle.');
  const s = await ctx.db.get<{ opportunity_id: number }>('SELECT opportunity_id FROM sales_sessions WHERE id = ?', [d.deck.session_id]);
  if (!s) throw new BusinessError('Session Sales Studio introuvable.');
  const b = await buildBrief(ctx, s.opportunity_id);
  const raw: { text: string; source: string }[] = [
    { text: `Entreprise : ${b.company.name}`, source: 'Fiche entreprise' },
    ...(b.opportunity.need ? [{ text: `Besoin : ${b.opportunity.need}`, source: 'Fiche opportunité' }] : []),
    ...b.facts, ...b.said, ...b.history, ...b.audit.items,
  ];
  for (const r of await presentableReferences(ctx.db)) raw.push({ text: `Réalisation vérifiée : ${r.client_name}${r.result ? ` — ${r.result}` : ''}`, source: 'Réalisations vérifiées' });
  return raw.filter((x) => x.text.trim()).slice(0, 40).map((x, i) => ({ id: `F${i + 1}`, text: x.text.trim(), source: x.source }));
}

const GUARANTEE = /garanti|premi[èe]re page|(1re|1ère|premi[èe]re) position|\btop ?\d|doubler|tripler|r[ée]sultats? assur[ée]s?|sans aucun risque|\+\s?\d+\s?%/i;
const ALARMIST = /urgent|urgence|catastroph|danger|amende|sanction|ill[ée]gal|pirat|faille|vous perdez|perte de clients/i;
const CLAIMED_WORK = /(nous avons|j['’]ai)\s+(r[ée]alis[ée]|accompagn[ée]|cr[ée][ée]|travaill[ée])\s+(pour|avec)\s+([^,.;\n]+)/i;

function numbersOf(s: string): string[] {
  return (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace('.', ','));
}

/** Validateur des suggestions : renvoie la liste des erreurs (vide si acceptable). */
export function checkSuggestion(t: BlockType, s: SlideSuggestion, facts: SuggestFact[]): string[] {
  const errors: string[] = [];
  const ids = new Set(facts.map((f) => f.id));
  if (!s.sources.length) errors.push('Aucune source citée.');
  const unknown = s.sources.filter((x) => !ids.has(x));
  if (unknown.length) errors.push(`Source inexistante : ${unknown.join(', ')}.`);
  const all = [s.title, s.body ?? '', ...(s.items ?? [])].join('\n');
  if (!s.title.trim()) errors.push('Titre vide.');
  if (s.title.length > 70) errors.push('Titre trop long (70 caractères au plus).');
  if (t === 'texte') {
    if (!s.body?.trim()) errors.push('Texte vide.');
    if ((s.body ?? '').split(/\s+/).filter(Boolean).length > 90) errors.push('Texte trop long (90 mots au plus).');
  } else {
    const items = (s.items ?? []).filter((x) => x.trim());
    if (!items.length) errors.push('Aucun point proposé.');
    if (items.length > 6) errors.push('Trop de points (6 au plus).');
    if (items.some((x) => x.split(/\s+/).filter(Boolean).length > 15)) errors.push('Point trop long (15 mots au plus).');
  }
  const allowed = new Set(facts.flatMap((f) => numbersOf(f.text)));
  const bad = numbersOf(all).filter((n) => !allowed.has(n));
  if (bad.length) errors.push(`Chiffre absent des faits : ${[...new Set(bad)].join(', ')}.`);
  if (GUARANTEE.test(all)) errors.push('Promesse de résultat.');
  if (ALARMIST.test(all)) errors.push('Formulation alarmiste.');
  const claim = all.match(CLAIMED_WORK);
  if (claim) {
    const refs = facts.filter((f) => f.source === 'Réalisations vérifiées').map((f) => f.text.toLowerCase());
    const who = claim[4].trim().toLowerCase();
    if (!refs.some((r) => r.includes(who))) errors.push(`Référence non vérifiée : « ${claim[4].trim()} ».`);
  }
  return errors;
}

/** Demande une suggestion pour une diapositive ; n'écrit rien dans le support. */
export async function suggestSlide(ctx: Ctx, slideId: number): Promise<SuggestResult> {
  const row = await ctx.db.get<{ deck_id: number; layout: string; blocks_json: string }>('SELECT deck_id, layout, blocks_json FROM sales_slides WHERE id = ?', [slideId]);
  if (!row) throw new BusinessError('Diapositive introuvable.');
  const t = row.layout as BlockType;
  if (!SUGGESTABLE.includes(t)) throw new BusinessError('Suggestion disponible pour les blocs Texte, Liste, Étapes et Contact.');
  const facts = await suggestionFacts(ctx, row.deck_id);
  const ai = await getSetting(ctx.db, 'ai');
  if (!ai.enabled || !ctx.services) return { suggestion: null, errors: [], facts, skipped: 'IA désactivée' };
  if (!(await ctx.services.secretHas('anthropic_api_key'))) return { suggestion: null, errors: [], facts, skipped: 'clé API Claude non configurée' };
  const block = await budgetBlock(ctx.db, 'anthropic');
  if (block) return { suggestion: null, errors: [], facts, skipped: block };
  const current = JSON.parse(row.blocks_json || '{}') as BlockData;
  const body: Record<string, unknown> = {
    model: ai.model,
    max_tokens: 2000,
    system: [{ type: 'text', text: SYSTEM }],
    messages: [{ role: 'user', content: `Type de bloc : ${t}\nTitre actuel : ${current.title ?? ''}\nFaits :\n${facts.map((f) => `${f.id} — ${f.text} (source : ${f.source})`).join('\n')}` }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
  };
  const purpose = 'Suggestion de diapositive';
  try {
    const r = await ctx.services.api({ service: 'anthropic', body });
    const usage = r.body?.usage ?? {};
    if (r.status !== 200) {
      const msg = r.body?.error?.message ?? `code ${r.status}`;
      await recordUsage(ctx.db, { service: 'anthropic', purpose, model: ai.model, ok: false, error: msg });
      return { suggestion: null, errors: [], facts, skipped: r.status === 401 ? 'clé API Claude refusée' : `API Claude : ${msg}` };
    }
    await recordUsage(ctx.db, { service: 'anthropic', purpose, model: r.body?.model ?? ai.model, input: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), output: usage.output_tokens ?? 0, ok: r.body?.stop_reason === 'end_turn' });
    if (r.body?.stop_reason === 'refusal') return { suggestion: null, errors: [], facts, skipped: 'l’IA a refusé cette demande' };
    if (r.body?.stop_reason === 'max_tokens') return { suggestion: null, errors: [], facts, skipped: 'réponse de l’IA tronquée' };
    const text = (r.body?.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    const j = JSON.parse(text);
    const s: SlideSuggestion = {
      title: String(j.title ?? '').trim(),
      body: t === 'texte' ? String(j.body ?? '').trim() : undefined,
      items: t === 'texte' ? undefined : (Array.isArray(j.items) ? j.items.map((x: unknown) => String(x).trim()).filter(Boolean) : []),
      sources: Array.isArray(j.sources) ? j.sources.map((x: unknown) => String(x).trim()) : [],
    };
    return { suggestion: s, errors: checkSuggestion(t, s, facts), facts };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordUsage(ctx.db, { service: 'anthropic', purpose, model: ai.model, ok: false, error: msg });
    return { suggestion: null, errors: [], facts, skipped: msg };
  }
}

/** Données du bloc une fois la suggestion acceptée (le surtitre et les notes ne changent pas). */
export function mergeSuggestion(t: BlockType, data: BlockData, s: SlideSuggestion): BlockData {
  if (t === 'texte') return { ...data, title: s.title, body: s.body ?? '' };
  if (t === 'etapes') return { ...data, title: s.title, steps: (s.items ?? []).map((x, i) => ({ title: `Étape ${i + 1}`, text: x })) };
  return { ...data, title: s.title, items: s.items ?? [] };
}

/** Acceptation explicite : revalide, puis écrit la suggestion dans la diapositive. */
export async function applySuggestion(ctx: Ctx, slideId: number, s: SlideSuggestion, facts: SuggestFact[]): Promise<BlockData> {
  const row = await ctx.db.get<{ layout: string; blocks_json: string }>('SELECT layout, blocks_json FROM sales_slides WHERE id = ?', [slideId]);
  if (!row) throw new BusinessError('Diapositive introuvable.');
  const t = row.layout as BlockType;
  const errors = checkSuggestion(t, s, facts);
  if (errors.length) throw new BusinessError(`Suggestion refusée par le validateur : ${errors.join(' ')}`);
  const data = mergeSuggestion(t, JSON.parse(row.blocks_json || '{}'), s);
  await updateSlide(ctx.db, slideId, { data });
  return data;
}
