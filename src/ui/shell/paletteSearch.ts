/** Recherche de la palette ⌘K : données, pistes de prospection, paramètres. */
import type { Db } from '@/lib/db';
import { globalSearch, type SearchHit } from '@/domain/search';
import { legacyTarget } from './modules';
import { searchSettings } from './settingsSections';

export type PaletteKind = SearchHit['type'] | 'piste' | 'parametre';
export interface PaletteHit { kind: PaletteKind; key: string; title: string; subtitle: string; route: string }

export const KIND_LABEL: Record<PaletteKind, string> = {
  entreprise: 'Entreprise', contact: 'Contact', devis: 'Devis', facture: 'Facture', projet: 'Projet', document: 'Document',
  prestation: 'Prestation', opportunite: 'Opportunité', piste: 'Piste', parametre: 'Paramètre',
};

/** Adresse V2 d'une adresse 0.13 (les résultats de recherche historiques). */
export function v2Route(route: string): string {
  const [path, search = ''] = route.split('?');
  return legacyTarget(path, search ? `?${search}` : '') ?? route;
}

export async function paletteSearch(db: Db, q: string): Promise<PaletteHit[]> {
  const t = q.trim();
  if (t.length < 2) return [];
  const base = (await globalSearch(db, t, 6)).map<PaletteHit>((h) => ({ kind: h.type, key: `${h.type}-${h.id}`, title: h.title, subtitle: h.subtitle, route: v2Route(h.route) }));
  const like = `%${t.toLowerCase()}%`;
  const pistes = await db.all<{ id: number; name: string; city: string | null; status: string; score: number | null }>(
    `SELECT id, name, city, status, score FROM prospect_candidates
      WHERE company_id IS NULL AND (lower(name) LIKE ? OR COALESCE(siren,'') LIKE ? OR lower(COALESCE(city,'')) LIKE ?)
      ORDER BY score DESC LIMIT 6`,
    [like, `%${t}%`, like],
  );
  const pisteHits = pistes.map<PaletteHit>((p) => ({ kind: 'piste', key: `piste-${p.id}`, title: p.name, subtitle: ['Piste', p.city, p.score != null ? `score ${p.score}` : null].filter(Boolean).join(' · '), route: `/prospection/pistes/${p.id}` }));
  const settings = searchSettings(t).map<PaletteHit>((s) => ({ kind: 'parametre', key: `set-${s.id}`, title: s.label, subtitle: 'Paramètres', route: `/parametres/${s.id}` }));
  return [...base, ...pisteHits, ...settings];
}
