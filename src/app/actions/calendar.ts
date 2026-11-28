"use server";

import { USER } from "@/server/context";
import { runAction } from "@/server/action-utils";
import * as cal from "@/server/services/calendar-sources";

// Adding a calendar goes through POST /api/v1/calendars: a Server Action's arguments are written to the development
// server's log, and a calendar address is a secret.

export async function updateCalendarSourceAction(id: string, patch: { name?: string | null; color?: string | null; visible?: boolean }) {
  return runAction(() => cal.updateCalendarSource(id, patch, USER));
}

export async function removeCalendarSourceAction(id: string) {
  return runAction(() => cal.removeCalendarSource(id, USER));
}

export async function refreshCalendarSourceAction(id: string) {
  return runAction(() => cal.refreshCalendarSource(id));
}

/** Career OS categories hidden on the Calendar page (remembered). */
export async function setHiddenCalendarKindsAction(kinds: string[]) {
  return runAction(() => cal.setHiddenCalendarKinds(kinds, USER), { revalidate: false });
}
