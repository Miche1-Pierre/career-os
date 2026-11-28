/**
 * World map of the dashboard: concrete applications and installation projects, grouped per city (`@/lib/map-places`).
 * City coordinates come from OpenStreetMap once, then live in the settings table (key "geoCities", like "fxRates"):
 * the page never waits for them. The map asks for the missing ones in the background (`locateMapPlaces`), a few at a
 * time to respect Nominatim's one-request-per-second rule; offline, places simply stay in the list under the map.
 */
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { moves, opportunities, pipelineStages, settings } from "@/server/db/schema";
import { MAP_CATEGORIES, groupMapPlaces, type GeoCache, type MapPlace } from "@/lib/map-places";
import { geocodeCity, geocodingEnabled } from "./geocode";

const KEY = "geoCities";
/** Keep the cache small: a person tracks a few dozen cities at most. */
const MAX_ENTRIES = 500;

async function readCache(): Promise<GeoCache> {
  try {
    const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
    const value = row?.value;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as GeoCache) : {};
  } catch {
    return {};
  }
}

async function writeCache(cache: GeoCache) {
  const entries = Object.entries(cache);
  const value = Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_ENTRIES)));
  await db
    .insert(settings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

export interface MapPlacesResult {
  places: MapPlace[];
  /** Places still waiting for their coordinates. */
  pending: number;
  /** False when the app is set not to look places up (GEOCODING=off, tests). */
  canLocate: boolean;
}

async function loadInputs() {
  const [opps, moveRows] = await Promise.all([
    db
      .select({ city: opportunities.locationCity, country: opportunities.locationCountry, category: pipelineStages.category })
      .from(opportunities)
      .innerJoin(pipelineStages, eq(pipelineStages.id, opportunities.stageId))
      .where(and(isNull(opportunities.deletedAt), isNull(opportunities.archivedAt), isNotNull(opportunities.locationCity), inArray(pipelineStages.category, MAP_CATEGORIES))),
    db
      .select({ id: moves.id, title: moves.title, city: moves.city, country: moves.country, workLat: moves.workLat, workLng: moves.workLng })
      .from(moves)
      .where(and(isNull(moves.deletedAt), isNull(moves.archivedAt))),
  ]);
  return { opps, moveRows };
}

export async function getMapPlaces(): Promise<MapPlacesResult> {
  const [{ opps, moveRows }, cache] = await Promise.all([loadInputs(), readCache()]);
  const places = groupMapPlaces(opps, moveRows, cache);
  return { places, pending: places.filter((p) => p.pending).length, canLocate: geocodingEnabled() };
}

/**
 * Looks up to `limit` missing cities (about one per second), saves what was learned and returns the updated places.
 * A place that could not be asked (offline) stays pending for a later visit.
 */
export async function locateMapPlaces(limit = 4): Promise<MapPlacesResult & { progressed: boolean; located: number }> {
  const [{ opps, moveRows }, cache] = await Promise.all([loadInputs(), readCache()]);
  const missing = groupMapPlaces(opps, moveRows, cache).filter((p) => p.pending);
  let located = 0;
  let changed = false;
  for (const place of missing.slice(0, Math.max(1, Math.min(limit, 8)))) {
    const hit = await geocodeCity(place.city, place.country);
    if (hit === undefined) break; // offline or refused: stop for now
    cache[place.key] = hit;
    changed = true;
    if (hit) located++;
  }
  if (changed) await writeCache(cache);
  const places = groupMapPlaces(opps, moveRows, cache);
  return { places, pending: places.filter((p) => p.pending).length, canLocate: geocodingEnabled(), progressed: changed, located };
}
