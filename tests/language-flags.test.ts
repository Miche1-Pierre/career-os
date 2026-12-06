import { describe, expect, it } from "vitest";
import { languageFlag } from "@/lib/language-flags";

describe("languageFlag", () => {
  it("finds the flag from French or English labels, with a level or a note", () => {
    expect(languageFlag("Français (langue maternelle)")).toBe("FR");
    expect(languageFlag("Anglais (C1)")).toBe("GB");
    expect(languageFlag("English - fluent")).toBe("GB");
    expect(languageFlag("Espagnol : notions")).toBe("ES");
    expect(languageFlag("Deutsch")).toBe("DE");
    expect(languageFlag("Néerlandais B1")).toBe("NL");
    expect(languageFlag("Chinois mandarin (HSK 3)")).toBe("CN");
  });

  it("returns null when no flag is obvious", () => {
    expect(languageFlag("Arabe")).toBeNull();
    expect(languageFlag("Catalan")).toBeNull();
    expect(languageFlag("")).toBeNull();
  });

  it("ignores words inside parentheses", () => {
    expect(languageFlag("Portugais (vécu au Brésil)")).toBe("PT");
  });
});
