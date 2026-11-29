"use server";

import { USER } from "@/server/context";
import { runAction } from "@/server/action-utils";
import * as trusted from "@/server/services/trusted-sources";

export async function addTrustedSourceAction(input: Record<string, unknown>) {
  return runAction(async () => {
    const r = await trusted.addTrustedSource(input, USER, "USER");
    return { id: r.source.id, created: r.created, restored: r.restored, overSoftLimit: r.overSoftLimit };
  });
}

export async function updateTrustedSourceAction(id: string, patch: Record<string, unknown>) {
  return runAction(async () => {
    await trusted.updateTrustedSource(id, patch, USER);
    return null;
  });
}

export async function removeTrustedSourceAction(id: string) {
  return runAction(async () => trusted.removeTrustedSource(id, USER));
}

export async function moveTrustedSourceAction(id: string, delta: -1 | 1) {
  return runAction(async () => {
    await trusted.moveTrustedSource(id, delta, USER);
    return null;
  });
}

export async function reorderTrustedSourcesAction(country: string, ids: string[]) {
  return runAction(async () => {
    await trusted.reorderTrustedSources(country, ids, USER);
    return null;
  });
}

export async function restoreSuggestionsAction(country: string) {
  return runAction(async () => ({ restored: await trusted.restoreSuggestions(country, USER) }));
}
