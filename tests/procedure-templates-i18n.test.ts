import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, useTempStorage } from "./helpers/db";
import { USER } from "@/server/context";
import { PROCEDURE_TEMPLATES, TEMPLATE_TRANSLATIONS, getTemplate, localizeTemplate, procedureTemplates, templateProcedureTitles, type TemplateText } from "@/lib/procedure-templates";
import { templatesFor, type ProcedureTemplate } from "@/lib/procedures";
import { normalizeText } from "@/lib/text";
import { createMove } from "@/server/services/moves";
import { addProceduresFromTemplates, listProcedures, procedureTemplatesFor } from "@/server/services/procedures";
import { getSettings, patchSettingsSection } from "@/server/services/settings";

/** Everything but the text: links, timings, categories, destinations, processing times, kinds of outcome. */
function facts(t: ProcedureTemplate) {
  return {
    key: t.key,
    from: t.from,
    to: t.to,
    checkedAt: t.checkedAt,
    caveats: t.caveats.length,
    procedures: t.procedures.map((p) => ({
      key: p.key,
      category: p.category,
      when: p.when ?? null,
      officialUrl: p.officialUrl ?? null,
      onlyFor: p.onlyFor ?? null,
      skipFor: p.skipFor ?? null,
      hasSummary: !!p.summary,
      hasCondition: !!p.appliesIf,
      steps: p.steps.map((s) => ({
        officialUrl: s.officialUrl ?? null,
        expectedDays: s.expectedDays ?? null,
        outcomeKinds: s.outcomeKinds ?? null,
        hasDetail: !!s.detail,
        hasOutcome: !!s.outcome,
        documents: s.requiredDocuments?.length ?? 0,
      })),
    })),
  };
}

/** Every text of a template, with where it is. */
function texts(t: ProcedureTemplate): [string, string][] {
  const out: [string, string][] = [["title", t.title], ...t.caveats.map((c, i) => [`caveats[${i}]`, c] as [string, string])];
  for (const p of t.procedures) {
    out.push([`${p.key}.title`, p.title]);
    if (p.summary) out.push([`${p.key}.summary`, p.summary]);
    if (p.appliesIf) out.push([`${p.key}.appliesIf`, p.appliesIf]);
    p.steps.forEach((s, i) => {
      out.push([`${p.key}.steps[${i}].title`, s.title]);
      if (s.detail) out.push([`${p.key}.steps[${i}].detail`, s.detail]);
      if (s.outcome) out.push([`${p.key}.steps[${i}].outcome`, s.outcome]);
      (s.requiredDocuments ?? []).forEach((d, j) => out.push([`${p.key}.steps[${i}].requiredDocuments[${j}]`, d]));
    });
  }
  return out;
}

describe("procedure templates in English", () => {
  const en = procedureTemplates("en");

  it("has an English text file for every template, in the same shape", () => {
    const files = TEMPLATE_TRANSLATIONS.en!;
    expect(files.map((f) => f.key).sort()).toEqual(PROCEDURE_TEMPLATES.map((t) => t.key).sort());
    for (const t of PROCEDURE_TEMPLATES) {
      const text = files.find((f) => f.key === t.key)!;
      expect(Object.keys(text.procedures).sort(), t.key).toEqual(t.procedures.map((p) => p.key).sort());
      expect(text.caveats.length, `${t.key} caveats`).toBe(t.caveats.length);
      for (const p of t.procedures) {
        const tp = text.procedures[p.key];
        expect(tp.steps.length, `${t.key}.${p.key} steps`).toBe(p.steps.length);
        expect(!!tp.summary, `${t.key}.${p.key}.summary`).toBe(!!p.summary);
        expect(!!tp.appliesIf, `${t.key}.${p.key}.appliesIf`).toBe(!!p.appliesIf);
        p.steps.forEach((s, i) => {
          const ts = tp.steps[i];
          expect(!!ts.detail, `${t.key}.${p.key}.steps[${i}].detail`).toBe(!!s.detail);
          expect(!!ts.outcome, `${t.key}.${p.key}.steps[${i}].outcome`).toBe(!!s.outcome);
          expect(ts.requiredDocuments?.length ?? 0, `${t.key}.${p.key}.steps[${i}].requiredDocuments`).toBe(s.requiredDocuments?.length ?? 0);
        });
      }
    }
  });

  it("keeps the same procedures, steps, links and timings as the French template", () => {
    expect(en.map((t) => t.key)).toEqual(PROCEDURE_TEMPLATES.map((t) => t.key));
    let steps = 0;
    PROCEDURE_TEMPLATES.forEach((fr, i) => {
      expect(facts(en[i])).toEqual(facts(fr));
      steps += fr.procedures.reduce((n, p) => n + p.steps.length, 0);
    });
    expect(steps).toBeGreaterThan(400);
    // The destination still picks the same templates.
    for (const t of PROCEDURE_TEMPLATES) if (t.to !== "*") expect(templatesFor(en, "FR", t.to).map((x) => x.key)).toEqual([t.key, "FR-GENERIC"]);
  });

  it("translates every text (only short names stay the same)", () => {
    PROCEDURE_TEMPLATES.forEach((fr, i) => {
      const frTexts = texts(fr);
      const enTexts = texts(en[i]);
      expect(enTexts.map(([where]) => where)).toEqual(frTexts.map(([where]) => where));
      enTexts.forEach(([where, value], j) => {
        expect(value.trim().length, `${fr.key} ${where}`).toBeGreaterThan(0);
        expect(value, `${fr.key} ${where}`).not.toMatch(/—/);
        if (value === frTexts[j][1]) expect(value.split(/\s+/).length, `${fr.key} ${where} left in French: ${value}`).toBeLessThanOrEqual(2);
      });
    });
    expect(getTemplate("FR-BE", "en")?.title).toBe("France → Belgium (internship or job)");
    expect(getTemplate("FR-BE", "fr")?.title).toBe("France → Belgique (stage ou emploi)");
  });

  it("gives the same English title to a procedure shared by a destination and the generic template", () => {
    // A move recognizes a procedure already there by its title: what is one procedure in French stays one in English.
    const pairs = new Map<string, Set<string>>();
    PROCEDURE_TEMPLATES.forEach((fr, i) =>
      fr.procedures.forEach((p, j) => {
        const titles = pairs.get(normalizeText(p.title)) ?? new Set<string>();
        titles.add(en[i].procedures[j].title);
        pairs.set(normalizeText(p.title), titles);
      }),
    );
    for (const [french, english] of pairs) expect([...english], french).toHaveLength(1);
    expect(templateProcedureTitles("FR-BE", "ceam")).toEqual([getTemplate("FR-BE", "fr")!.procedures.find((p) => p.key === "ceam")!.title, "Order your European Health Insurance Card (CEAM)"]);
    expect(templateProcedureTitles("FR-BE", "nope")).toEqual([]);
  });

  it("falls back to French for a missing text and ignores unknown procedures", () => {
    const fr = PROCEDURE_TEMPLATES.find((t) => t.key === "FR-BE")!;
    const [first, second] = fr.procedures;
    const partial: TemplateText = {
      key: fr.key,
      title: "Partial",
      caveats: [],
      procedures: { [first.key]: { title: "First, in English", steps: [{ title: "Step one" }] }, unknown: { title: "Nothing", steps: [] } },
    };
    const out = localizeTemplate(fr, partial);
    expect(out.title).toBe("Partial");
    expect(out.caveats).toEqual(fr.caveats);
    expect(out.procedures[0].title).toBe("First, in English");
    expect(out.procedures[0].summary).toBe(first.summary);
    expect(out.procedures[0].steps[0].title).toBe("Step one");
    expect(out.procedures[0].steps[0].detail).toBe(first.steps[0].detail);
    expect(out.procedures[0].steps[1]).toEqual(first.steps[1]);
    expect(out.procedures[1]).toEqual(second);
    expect(out.procedures).toHaveLength(fr.procedures.length);
    // Another template's text is not applied; French stays the default language.
    expect(localizeTemplate(fr, { ...partial, key: "FR-NL" })).toBe(fr);
    expect(procedureTemplates()).toBe(PROCEDURE_TEMPLATES);
    expect(procedureTemplates("fr")).toBe(PROCEDURE_TEMPLATES);
  });
});

describe("templates applied in the user's language (database)", () => {
  beforeAll(async () => {
    useTempStorage();
    await createTestDb();
  });

  const setLanguage = async (language: "fr" | "en") => patchSettingsSection("general", { ...(await getSettings()).general, language }, USER);

  it("adds the English text when the app is in English, and keeps what is already there", async () => {
    await setLanguage("en");
    const move = await createMove({ title: "Internship in Brussels", city: "Brussels", country: "Belgium", arrivalDate: "2027-03-01" }, USER);
    const offered = await procedureTemplatesFor(move.id);
    expect(offered.suggested).toEqual(["FR-BE", "FR-GENERIC"]);
    expect(offered.all.find((t) => t.key === "FR-BE")).toMatchObject({ title: "France → Belgium (internship or job)" });

    const first = await addProceduresFromTemplates(move.id, ["FR-BE"], USER);
    expect(first.added).toBeGreaterThan(5);
    const english = await listProcedures(move.id);
    const ceam = english.find((p) => p.key === "ceam")!;
    const expected = getTemplate("FR-BE", "en")!.procedures.find((p) => p.key === "ceam")!;
    expect(ceam.title).toBe(expected.title);
    expect(ceam.steps.map((s) => s.title)).toEqual(expected.steps.map((s) => s.title));
    expect(ceam.officialUrl).toBe(PROCEDURE_TEMPLATES.find((t) => t.key === "FR-BE")!.procedures.find((p) => p.key === "ceam")!.officialUrl);

    // Back in French: the procedures already added stay in English and are not added twice; new ones come in French.
    await setLanguage("fr");
    const again = await addProceduresFromTemplates(move.id, null, USER);
    const after = await listProcedures(move.id);
    expect(after.find((p) => p.id === ceam.id)?.title).toBe(expected.title);
    expect(after.filter((p) => p.templateKey === "FR-BE")).toHaveLength(english.length);
    const generic = after.filter((p) => p.templateKey === "FR-GENERIC");
    expect(generic.length).toBe(again.added);
    expect(generic.map((p) => p.title)).toContain(getTemplate("FR-GENERIC", "fr")!.procedures.find((p) => p.key === "identity-documents")!.title);
    // The health card and the consular register, already there in English, are not added again in French.
    expect(generic.map((p) => p.key)).not.toContain("ceam");
    expect(generic.map((p) => p.key)).not.toContain("consular-registry");
    expect(after).toHaveLength(english.length + again.added);
  });
});
