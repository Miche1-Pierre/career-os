/**
 * Places that matter, for the world map of the dashboard: cities where an application became concrete and where an
 * installation project is planned, grouped per city with counts. Pure and client-safe (server service, map, tests).
 *
 * "Concrete" = the application was sent and is still alive or won: Envoyée, Entretiens, Offre, Acceptée. Ideas not
 * yet sent (Repérée, À postuler, En préparation) would crowd the map with places that may never matter, and closed
 * ones (refused, withdrawn, no answer) no longer do.
 */
import { SUBMITTED_CATEGORIES, type StageCategory } from "./constants";
import { countryInfo } from "./countries";
import { filtersToSearch } from "./filters";
import { normalizeText } from "./text";

export const MAP_CATEGORIES: StageCategory[] = SUBMITTED_CATEGORIES;

export interface MapOpportunityInput {
  city: string | null;
  country: string | null;
  category: StageCategory;
}

export interface MapMoveInput {
  id: string;
  title: string;
  city: string | null;
  country: string | null;
  workLat: number | null;
  workLng: number | null;
}

export interface LatLng {
  lat: number;
  lng: number;
}

/** Known coordinates per place key; null = looked up, not found. A missing key = not looked up yet. */
export type GeoCache = Record<string, LatLng | null>;

export interface MapPlace {
  key: string;
  city: string;
  country: string | null;
  /** Applications sent and waiting (Envoyée). */
  applied: number;
  interviews: number;
  /** Offers and admissions, accepted ones included. */
  offers: number;
  opportunities: number;
  moves: { id: string; title: string }[];
  lat: number | null;
  lng: number | null;
  /** True while the coordinates have never been looked up. */
  pending: boolean;
}

/** Same spelling of a country whatever was typed ("CH", "Switzerland", "Suisse" → "Suisse"). */
export function canonicalCountry(country: string | null | undefined): string | null {
  const c = country?.trim();
  if (!c) return null;
  return countryInfo(c)?.name ?? c;
}

/** Grouping and cache key of a city: accents, case and spacing don't matter. */
export function placeKey(city: string, country: string | null | undefined): string {
  return `${normalizeText(city)}|${normalizeText(canonicalCountry(country))}`;
}

export function groupMapPlaces(opportunities: readonly MapOpportunityInput[], moves: readonly MapMoveInput[], cache: GeoCache = {}): MapPlace[] {
  const groups = new Map<string, MapPlace & { spellings: Map<string, number>; work: LatLng[] }>();
  const groupFor = (city: string, country: string | null) => {
    const key = placeKey(city, country);
    let g = groups.get(key);
    if (!g) {
      g = { key, city, country: canonicalCountry(country), applied: 0, interviews: 0, offers: 0, opportunities: 0, moves: [], lat: null, lng: null, pending: false, spellings: new Map(), work: [] };
      groups.set(key, g);
    }
    g.spellings.set(city, (g.spellings.get(city) ?? 0) + 1);
    if (!g.country) g.country = canonicalCountry(country);
    return g;
  };

  for (const o of opportunities) {
    const city = o.city?.trim();
    if (!city || !MAP_CATEGORIES.includes(o.category)) continue;
    const g = groupFor(city, o.country);
    g.opportunities++;
    if (o.category === "APPLIED") g.applied++;
    else if (o.category === "INTERVIEW") g.interviews++;
    else g.offers++;
  }
  for (const m of moves) {
    const city = m.city?.trim();
    if (!city) continue;
    const g = groupFor(city, m.country);
    g.moves.push({ id: m.id, title: m.title });
    if (m.workLat !== null && m.workLng !== null) g.work.push({ lat: m.workLat, lng: m.workLng });
  }

  return [...groups.values()]
    .map(({ spellings, work, ...g }) => {
      // The spelling used most often names the place.
      const city = [...spellings.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const cached = cache[g.key];
      const fromWork = work.length ? { lat: work.reduce((s, p) => s + p.lat, 0) / work.length, lng: work.reduce((s, p) => s + p.lng, 0) / work.length } : null;
      const coords = cached ?? fromWork;
      return { ...g, city, lat: coords?.lat ?? null, lng: coords?.lng ?? null, pending: !coords && !(g.key in cache) };
    })
    .sort((a, b) => b.opportunities + b.moves.length - (a.opportunities + a.moves.length) || a.city.localeCompare(b.city, "fr"));
}

/** The applications of a place, in the Candidatures list (concrete ones only, like the map). */
export function placeApplicationsHref(place: Pick<MapPlace, "city">): string {
  return `/applications${filtersToSearch({ cities: [place.city], categories: MAP_CATEGORIES })}`;
}

/** Where a click on the place leads: its applications, its installation, or the list of installations. */
export function placeHref(place: Pick<MapPlace, "city" | "opportunities" | "moves">): string {
  if (place.opportunities > 0) return placeApplicationsHref(place);
  return place.moves.length === 1 ? `/moves/${place.moves[0].id}` : "/moves";
}

/** « 3 candidatures · 1 entretien · 1 offre · 1 installation » */
export function placeSummary(place: Pick<MapPlace, "applied" | "interviews" | "offers" | "moves">): string {
  const parts: string[] = [];
  if (place.applied) parts.push(place.applied === 1 ? "1 candidature envoyée" : `${place.applied} candidatures envoyées`);
  if (place.interviews) parts.push(place.interviews === 1 ? "1 en entretien" : `${place.interviews} en entretien`);
  if (place.offers) parts.push(place.offers === 1 ? "1 offre" : `${place.offers} offres`);
  if (place.moves.length) parts.push(place.moves.length === 1 ? "1 installation" : `${place.moves.length} installations`);
  return parts.join(" · ");
}
