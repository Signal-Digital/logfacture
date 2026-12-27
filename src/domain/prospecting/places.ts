/**
 * Google Places (facultatif, payant à l'usage) : retrouve la fiche Google
 * d'une entreprise pour récupérer son téléphone, son site, sa note et son
 * nombre d'avis. Les données issues de Google sont marquées comme telles et
 * effacées des prospects non retenus après 30 jours (conditions de Google).
 */
import type { Ctx } from '../context';
import { getSetting } from '../settings';
import { fold } from './html';
import { budgetBlock, recordUsage } from './usage';

export const PLACES_FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber', 'places.websiteUri',
  'places.location', 'places.rating', 'places.userRatingCount', 'places.businessStatus', 'places.googleMapsUri',
].join(',');

export interface PlaceMatch {
  place_id: string;
  name: string;
  address: string;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviews: number | null;
  maps_uri: string | null;
  /**
   * « nom » : nom (ou nom du dirigeant) et lieu concordent ; « adresse » : seule l'adresse concorde
   * (immeuble, galerie…) — confiance faible : ni téléphone, ni note, ni site ne sont repris d'office.
   */
  matched_by: 'nom' | 'adresse';
}

export interface PlacesIdentity {
  name: string;
  enseigne: string | null;
  address?: string | null;
  naf_label?: string | null;
  /** Dirigeants (JSON de l'annuaire) : leur nom de famille suffit à reconnaître la fiche d'un entrepreneur individuel. */
  executives?: string | null;
  city: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
}

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const r = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(x));
}

const IGNORE = new Set(['sarl', 'sas', 'sasu', 'eurl', 'sa', 'sci', 'ets', 'entreprise', 'societe', 'de', 'du', 'des', 'la', 'le', 'les', 'et']);

/** Choisit la fiche Google qui correspond vraiment à l'entreprise (nom, ville ou proximité). */
export function pickPlace(places: any[], c: PlacesIdentity, opts: { byAddress?: boolean } = {}): PlaceMatch | null {
  const names = [c.enseigne, c.name].filter(Boolean).map((n) => fold(n!).split(' ').filter((t) => t.length >= 3 && !IGNORE.has(t)));
  const surnames = surnamesOf(c.executives);
  for (const p of places ?? []) {
    if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') continue;
    const label = fold(`${p.displayName?.text ?? ''}`);
    // Nom : tous les mots significatifs, ou le nom de famille d'un dirigeant (entrepreneur individuel : « Plomberie Dupont »).
    const nameOk = names.some((t) => t.length > 0 && t.every((x) => label.includes(x))) || surnames.some((x) => new RegExp(`\\b${x}\\b`).test(label));
    const addr = fold(p.formattedAddress ?? '');
    const dist = c.latitude != null && c.longitude != null && p.location ? distanceKm({ latitude: c.latitude, longitude: c.longitude }, p.location) : null;
    const near = dist != null && dist <= 3;
    const sameCp = !!c.postal_code && (p.formattedAddress ?? '').includes(c.postal_code);
    const placeOk = near || sameCp || (!!c.city && addr.includes(fold(c.city)));
    // Recherche par activité + adresse : fiche à la même adresse (moins de 150 m, même code postal), même si le nom diffère.
    const sameAddress = !!opts.byAddress && dist != null && dist <= 0.15 && sameCp;
    if (!((nameOk && placeOk) || sameAddress)) continue;
    return {
      matched_by: nameOk && placeOk ? 'nom' : 'adresse',
      place_id: p.id,
      name: p.displayName?.text ?? '',
      address: p.formattedAddress ?? '',
      phone: p.nationalPhoneNumber ?? null,
      website: p.websiteUri ?? null,
      rating: typeof p.rating === 'number' ? p.rating : null,
      reviews: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
      maps_uri: p.googleMapsUri ?? null,
    };
  }
  return null;
}

/** Recherche Google Places ; renvoie null si désactivé, non configuré, plafond atteint ou rien trouvé. */
export async function placesLookup(ctx: Ctx, c: PlacesIdentity): Promise<{ match: PlaceMatch | null; skipped?: string }> {
  const s = await getSetting(ctx.db, 'places');
  if (!s.enabled || !ctx.services) return { match: null, skipped: 'désactivé' };
  if (!(await ctx.services.secretHas('google_places_api_key'))) return { match: null, skipped: 'clé non configurée' };
  const block = await budgetBlock(ctx.db, 'places');
  if (block) return { match: null, skipped: block };
  const street = streetOnly(c.address ?? null, c.postal_code);
  const search = async (textQuery: string, byAddress: boolean): Promise<{ match: PlaceMatch | null; error?: string }> => {
    const body: Record<string, unknown> = { textQuery, languageCode: 'fr', regionCode: 'FR', maxResultCount: 5 };
    if (c.latitude != null && c.longitude != null) body.locationBias = { circle: { center: { latitude: c.latitude, longitude: c.longitude }, radius: 3000 } };
    try {
      const r = await ctx.services!.api({ service: 'places', body, field_mask: PLACES_FIELDS });
      const ok = r.status === 200;
      const detail = ok ? undefined : googleError(r.status, r.body);
      await recordUsage(ctx.db, { service: 'places', purpose: 'Recherche de la fiche Google', ok, error: detail });
      if (!ok) return { match: null, error: detail };
      return { match: pickPlace(r.body?.places ?? [], c, { byAddress }) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await recordUsage(ctx.db, { service: 'places', purpose: 'Recherche de la fiche Google', ok: false, error: msg });
      return { match: null, error: msg };
    }
  };
  const first = await search([c.enseigne || c.name, street, c.postal_code, c.city].filter(Boolean).join(' '), false);
  if (first.error) return { match: null, skipped: first.error };
  if (first.match) return first;
  // Deuxième essai (entrepreneur individuel, nom commercial différent) : activité + adresse.
  if (c.naf_label && street && !(await budgetBlock(ctx.db, 'places'))) {
    const second = await search([shortActivity(c.naf_label), street, c.postal_code, c.city].filter(Boolean).join(' '), true);
    if (second.error) return { match: null, skipped: second.error };
    if (second.match) return second;
  }
  return { match: null, skipped: 'aucune fiche Google correspondante' };
}

/** Message d'erreur Google lisible (clé refusée, API non activée, facturation…). */
export function googleError(status: number, body: any): string {
  const m = String(body?.error?.message ?? '');
  if (/billing/i.test(m)) return 'Google : facturation non activée sur le projet (Google Cloud → Facturation)';
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(m) || /SERVICE_DISABLED/.test(JSON.stringify(body ?? ''))) return 'Google : « Places API (New) » n\'est pas activée dans le projet (Bibliothèque d\'API → Activer)';
  if (/API key not valid|API_KEY_INVALID/i.test(m + JSON.stringify(body ?? ''))) return 'Google : clé API invalide (recopiez-la)';
  if (/blocked|API_KEY_SERVICE_BLOCKED|referer|ip address/i.test(m + JSON.stringify(body ?? ''))) return 'Google : clé restreinte à une autre API ou à une application (restrictions de la clé)';
  if (status === 429) return 'Google : quota dépassé';
  return `Google : erreur ${status}${m ? ` — ${m.slice(0, 150)}` : ''}`;
}

function streetOnly(address: string | null, cp: string | null): string {
  if (!address) return '';
  let a = address;
  if (cp && a.includes(cp)) a = a.slice(0, a.indexOf(cp));
  return a.trim();
}

function shortActivity(label: string): string {
  const w = label.split(/[,(]/)[0].trim().split(/\s+/).slice(0, 4);
  while (w.length > 1 && /^(et|de|du|des|en|la|le|les|a|à|au|aux|d'|l')$/i.test(w[w.length - 1])) w.pop();
  return w.join(' ');
}

function surnamesOf(json: string | null | undefined): string[] {
  try {
    const list = JSON.parse(json ?? '[]');
    return (Array.isArray(list) ? list : []).flatMap((e: any) => fold(String(e?.last_name ?? '')).split(' ')).filter((x: string) => x.length >= 3 && !IGNORE.has(x));
  } catch {
    return [];
  }
}
