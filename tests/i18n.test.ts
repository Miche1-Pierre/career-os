import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import fr from "../messages/fr/index";
import en from "../messages/en/index";
import { negotiateLocale } from "@/i18n/locales";

type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of leaves(value, path)) out.set(k, v);
  }
  return out;
}

const frKeys = leaves(fr as unknown as Tree);
const enKeys = leaves(en as unknown as Tree);

describe("messages", () => {
  it("English has exactly the French keys (French is the source language)", () => {
    const missing = [...frKeys.keys()].filter((k) => !enKeys.has(k));
    const extra = [...enKeys.keys()].filter((k) => !frKeys.has(k));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it("no message is empty", () => {
    const empty = [...frKeys, ...enKeys].filter(([, v]) => !v.trim()).map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it("every message is valid ICU and uses the same placeholders in both languages", () => {
    const placeholders = (s: string) => [...s.matchAll(/\{\s*([a-zA-Z0-9_]+)/g)].map((m) => m[1]).sort().join(",");
    const problems: string[] = [];
    for (const [locale, messages, keys] of [["fr", fr, frKeys], ["en", en, enKeys]] as const) {
      const t = createTranslator({ locale, messages: messages as never, onError: (e) => problems.push(`${locale}: ${e.message}`) });
      for (const key of keys.keys()) {
        // Rich text and plural messages are compiled with dummy values; a syntax error shows up through onError.
        const values = Object.fromEntries(placeholders(keys.get(key)!).split(",").filter(Boolean).map((p) => [p, 1]));
        try {
          t.markup(key as never, { ...values, b: (c: string) => c, strong: (c: string) => c, em: (c: string) => c, link: (c: string) => c } as never);
        } catch (e) {
          problems.push(`${locale}:${key}: ${(e as Error).message}`);
        }
      }
    }
    for (const [key, value] of frKeys) {
      const other = enKeys.get(key);
      if (other !== undefined && placeholders(value) !== placeholders(other)) problems.push(`${key}: {${placeholders(value)}} vs {${placeholders(other)}}`);
    }
    expect(problems).toEqual([]);
  });
});

describe("negotiateLocale", () => {
  it("picks the first supported language by preference", () => {
    expect(negotiateLocale("en-US,en;q=0.9,fr;q=0.8")).toBe("en");
    expect(negotiateLocale("fr-CH, fr;q=0.9, en;q=0.8")).toBe("fr");
    expect(negotiateLocale("de-DE,de;q=0.9,en;q=0.5")).toBe("en");
    expect(negotiateLocale("en;q=0.2,fr;q=0.9")).toBe("fr");
  });
  it("returns null when nothing matches", () => {
    expect(negotiateLocale("de-DE,es;q=0.9")).toBeNull();
    expect(negotiateLocale("")).toBeNull();
    expect(negotiateLocale(null)).toBeNull();
  });
});
