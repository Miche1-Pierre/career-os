"use client";

import { useMemo } from "react";
import { useAppData } from "@/components/app/app-data";
import { money, signedMoney } from "./format";

/** `money` / `signedMoney` in the user's number format (it follows the interface language unless changed in Paramètres). */
export function useMoney() {
  const { dateLocale } = useAppData();
  return useMemo(
    () => ({
      money: (amount: number | null | undefined, currency = "EUR") => money(amount, currency, dateLocale),
      signedMoney: (amount: number, currency = "EUR") => signedMoney(amount, currency, dateLocale),
    }),
    [dateLocale],
  );
}
