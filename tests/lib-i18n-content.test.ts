import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import messagesEn from "../messages/en/index";
import messagesFr from "../messages/fr/index";
import { ADDED_EMAIL_TEMPLATES, addedEmailTemplates, DEFAULT_CHECKLISTS, DEFAULT_EMAIL_TEMPLATES, defaultChecklists, defaultEmailTemplates } from "@/lib/settings-schema";
import { fromEditorText, previewTemplate, templateVariables, TOKEN_END, TOKEN_START, toEditorText, tokenRanges } from "@/lib/template-tokens";
import { categoryIcon, groupSkills, guessSkillCategory, isOtherGroup, otherGroup, skillCategories } from "@/lib/skills";
import { findDuplicateMatches } from "@/lib/duplicates";
import { OPPORTUNITY_TYPES } from "@/lib/constants";

const chip = (label: string) => `${TOKEN_START}${label}${TOKEN_END}`;

describe("defaults created in the user's language", () => {
  it("checklists: same steps in both languages, English titles", () => {
    const en = defaultChecklists("en");
    expect(defaultChecklists("fr")).toBe(DEFAULT_CHECKLISTS);
    for (const type of OPPORTUNITY_TYPES) {
      const strip = (items: typeof en.JOB) => items.map(({ kind, autoRule, when }) => ({ kind, autoRule, when }));
      expect(strip(en[type])).toEqual(strip(DEFAULT_CHECKLISTS[type]));
      for (const item of en[type]) expect(item.title).not.toMatch(/[àâçéèêëîïôûù]/i);
    }
    expect(en.JOB.map((i) => i.title)).toEqual(["Read the job posting", "Look into the company", "Choose the CV", "Write the cover letter", "Send the application", "Send a follow-up", "Prepare for the interview"]);
  });

  it("email templates: French users keep both languages, English users get English ones", () => {
    expect(defaultEmailTemplates("fr")).toEqual([...DEFAULT_EMAIL_TEMPLATES, ...ADDED_EMAIL_TEMPLATES]);
    expect(addedEmailTemplates("fr")).toBe(ADDED_EMAIL_TEMPLATES);
    const en = defaultEmailTemplates("en");
    expect(en.map((t) => t.id)).toEqual(["follow-up-en", "thank-you-en", "program-follow-up-en", "application-en", "linkedin-en", "spontaneous-en"]);
    expect(new Set(en.map((t) => t.id)).size).toBe(en.length);
    for (const t of en) {
      expect(t.language).toBe("en");
      expect(t.name).not.toMatch(/[àâçéèêëîïôûù]|\(EN\)/i);
      expect(`${t.subject} ${t.body}`).not.toMatch(/—/);
    }
    expect(addedEmailTemplates("en").map((t) => t.id)).toEqual(["application-en", "linkedin-en", "spontaneous-en"]);
    // The same id holds the same text in both lists (only the name follows the interface).
    const frById = new Map(defaultEmailTemplates("fr").map((t) => [t.id, t]));
    for (const t of en) {
      const fr = frById.get(t.id);
      if (fr) expect({ subject: fr.subject, body: fr.body, purpose: fr.purpose }).toEqual({ subject: t.subject, body: t.body, purpose: t.purpose });
    }
  });

  it("every default template round-trips through the editor in both languages", () => {
    for (const locale of ["fr", "en"] as const) {
      for (const t of defaultEmailTemplates(locale)) {
        for (const text of [t.subject, t.body]) {
          const editor = toEditorText(text, locale);
          expect(editor).not.toMatch(/\{\{/);
          expect(fromEditorText(editor)).toBe(text);
        }
      }
    }
  });
});

describe("template variables", () => {
  it("are labelled in the interface language, and a chip of either language reads back", () => {
    const en = templateVariables("en");
    expect(en.find((v) => v.key === "organization")?.label).toBe("Company name");
    const labels = [...templateVariables("fr"), ...en].map((v) => v.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(toEditorText("Hello {{contactFirstName}} at {{organization}}", "en")).toBe(`Hello ${chip("Contact's first name")} at ${chip("Company name")}`);
    // Text kept from before a language switch: French chips still map back.
    const mixed = `${chip("Prénom du contact")} / ${chip("Job title")}`;
    expect(fromEditorText(mixed)).toBe("{{contactFirstName}} / {{title}}");
    expect(tokenRanges(mixed).map((r) => r.key)).toEqual(["contactFirstName", "title"]);
  });

  it("preview uses the examples of the given language", () => {
    expect(previewTemplate("Hi {{contactFirstName}}, {{appliedDate}}", {}, "en")).toBe("Hi Jamie, Monday 23 November 2026");
    expect(previewTemplate("Bonjour {{contactFirstName}}", {})).toBe("Bonjour Camille");
  });
});

describe("skill categories", () => {
  it("are named in the interface language", () => {
    expect(skillCategories("en").map((c) => c.name)).toEqual(["AI & AI systems", "Software engineering", "Product engineering", "Security & infrastructure", "Quality & tools", "Regulatory"]);
    expect(guessSkillCategory("Docker", "en")).toBe("Security & infrastructure");
    expect(guessSkillCategory("Docker")).toBe("Sécurité & infrastructure");
    expect(otherGroup("en")).toBe("Other");
    expect(categoryIcon("Software engineering")).toBe("code");
    expect(categoryIcon("Ingénierie logicielle")).toBe("code");
  });

  it("new English groups for an English user", () => {
    expect(groupSkills(["TypeScript", "Négociation"], [], { locale: "en" })).toEqual([
      { name: "Software engineering", skills: ["TypeScript"] },
      { name: "Other", skills: ["Négociation"] },
    ]);
  });

  it("a group named in the other language is still the same category (user data is kept)", () => {
    const groups = [
      { name: "Ingénierie logicielle", skills: ["Java"] },
      { name: "Autres", skills: ["Négociation"] },
    ];
    expect(groupSkills(["Java", "Négociation", "TypeScript", "Origami"], groups, { locale: "en" })).toEqual([
      { name: "Ingénierie logicielle", skills: ["Java", "TypeScript"] },
      { name: "Autres", skills: ["Négociation", "Origami"] },
    ]);
    expect(isOtherGroup("Other") && isOtherGroup("autres")).toBe(true);
  });
});

describe("duplicate reasons", () => {
  it("carry a code worded in each language, and the English reason for the assistant", () => {
    const [m] = findDuplicateMatches({ url: "https://jobs.example.com/1" }, [{ id: "a", title: "PM", organizationName: "Zefir", url: "https://jobs.example.com/1" }]);
    expect(m).toMatchObject({ reasonCode: "SAME_URL", reason: "Same posting URL", score: 1 });
    const fr = createTranslator({ locale: "fr", messages: messagesFr, namespace: "server.lib.duplicates" });
    const en = createTranslator({ locale: "en", messages: messagesEn as typeof messagesFr, namespace: "server.lib.duplicates" });
    expect(fr(m.reasonCode)).toBe("Même lien d'offre");
    expect(en(m.reasonCode)).toBe("Same posting link");
  });
});
