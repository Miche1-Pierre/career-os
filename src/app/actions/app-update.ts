"use server";

import { runAction } from "@/server/action-utils";
import { checkAppUpdate, startAppUpdate } from "@/server/services/app-update";
import { userLocale } from "@/server/i18n";

/** Is a newer version published on the Microsoft Store? (Store version only; asked at most every 6 hours.) */
export async function appUpdateStatusAction() {
  return runAction(() => checkAppUpdate(), { revalidate: false });
}

/** Opens the update window, then Career OS stops; it reopens by itself once updated. */
export async function installAppUpdateAction() {
  return runAction(async () => startAppUpdate(await userLocale()), { revalidate: false });
}
