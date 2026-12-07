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
}

export interface PlacesIdentity {
  name: string;
  enseigne: string | null;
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
export function pickPlace(places: any[], c: PlacesIdentity): PlaceMatch | null {
  const names = [c.enseigne, c.name].filter(Boolean).map((n) => fold(n!).split(' ').filter((t) => t.length >= 3 && !IGNORE.has(t)));
  for (const p of places ?? []) {
    if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') continue;
    const label = fold(`${p.displayName?.text ?? ''}`);
    const nameOk = names.some((t) => t.length > 0 && t.every((x) => label.includes(x)));
    if (!nameOk) continue;
    const addr = fold(p.formattedAddress ?? '');
    const near = c.latitude != null && c.longitude != null && p.location ? distanceKm({ latitude: c.latitude, longitude: c.longitude }, p.location) <= 3 : false;
    const placeOk = near || (c.postal_code && (p.formattedAddress ?? '').includes(c.postal_code)) || (c.city && addr.includes(fold(c.city)));
    if (!placeOk) continue;
    return {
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
  const body: Record<string, unknown> = {
    textQuery: [c.enseigne || c.name, c.postal_code, c.city].filter(Boolean).join(' '),
    languageCode: 'fr',
    regionCode: 'FR',
    maxResultCount: 5,
  };
  if (c.latitude != null && c.longitude != null) body.locationBias = { circle: { center: { latitude: c.latitude, longitude: c.longitude }, radius: 3000 } };
  try {
    const r = await ctx.services.api({ service: 'places', body, field_mask: PLACES_FIELDS });
    const ok = r.status === 200;
    await recordUsage(ctx.db, { service: 'places', purpose: 'Recherche de la fiche Google', ok, error: ok ? undefined : `code ${r.status} ${JSON.stringify(r.body).slice(0, 200)}` });
    if (!ok) return { match: null, skipped: r.status === 403 ? 'clé Google refusée (API Places non activée ?)' : `erreur Google (code ${r.status})` };
    return { match: pickPlace(r.body?.places ?? [], c) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordUsage(ctx.db, { service: 'places', purpose: 'Recherche de la fiche Google', ok: false, error: msg });
    return { match: null, skipped: msg };
  }
}
