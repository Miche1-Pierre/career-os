"use server";

import { runAction } from "@/server/action-utils";
import { locateMapPlaces } from "@/server/services/map-places";

/** Places a few more cities of the dashboard map (called in the background by the map itself). */
export async function locateMapPlacesAction() {
  return runAction(() => locateMapPlaces(), { revalidate: false });
}
