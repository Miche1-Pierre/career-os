import { describe, expect, it } from "vitest";
import {
  TEMPLATE_VARIABLES,
  TOKEN_END,
  TOKEN_START,
  editorSegments,
  fromEditorText,
  insertVariable,
  normalizeEditorText,
  previewTemplate,
  selectionForEdit,
  snapCaret,
  toEditorText,
  tokenRanges,
} from "@/lib/template-tokens";
import { DEFAULT_EMAIL_TEMPLATES, ADDED_EMAIL_TEMPLATES } from "@/lib/settings-schema";
import { renderTemplate } from "@/lib/text";
import { describeViewFilters } from "@/lib/view-filters";
import { filtersToSearch, parseListFilters } from "@/lib/filters";
import { stageKeyFromLabel, stageTone, STAGE_COLORS } from "@/lib/stage-colors";
import { STAGE_CATEGORY_META } from "@/lib/constants";
import { goalTitle } from "@/lib/goal-labels";

const chip = (label: string) => `${TOKEN_START}${label}${TOKEN_END}`;

describe("email template chips", () => {
  it("round-trips every default template", () => {
    for (const t of [...DEFAULT_EMAIL_TEMPLATES, ...ADDED_EMAIL_TEMPLATES]) {
      for (const text of [t.subject, t.body]) {
        const editor = toEditorText(text);
        expect(editor).not.toMatch(/\{\{/);
        expect(fromEditorText(editor)).toBe(text);
      }
    }
  });

  it("shows known variables as human labels and keeps unknown ones as typed", () => {
    const editor = toEditorText("Bonjour {{contactFirstName}}, {{ organization }} {{mystery}}");
    expect(editor).toBe(`Bonjour ${chip("Prénom du contact")}, ${chip("Nom de l’entreprise")} {{mystery}}`);
    expect(fromEditorText(editor)).toBe("Bonjour {{contactFirstName}}, {{organization}} {{mystery}}");
    expect(editorSegments(editor).filter((s) => s.type === "token").map((s) => (s.type === "token" ? s.key : ""))).toEqual(["contactFirstName", "organization"]);
  });

  it("labels are unique so a chip always maps back to one variable", () => {
    expect(new Set(TEMPLATE_VARIABLES.map((v) => v.label)).size).toBe(TEMPLATE_VARIABLES.length);
    expect(new Set(TEMPLATE_VARIABLES.map((v) => v.key)).size).toBe(TEMPLATE_VARIABLES.length);
  });

  it("turns a typed or pasted {{key}} into a chip and repairs damaged chips", () => {
    expect(normalizeEditorText("Merci {{title}} !")).toBe(`Merci ${chip("Intitulé du poste")} !`);
    // Part of a label deleted: the chip becomes plain text, stray marks disappear.
    expect(normalizeEditorText(`Poste ${TOKEN_START}Intitulé du${TOKEN_END} ok`)).toBe("Poste Intitulé du ok");
    expect(normalizeEditorText(`a${TOKEN_START}b${TOKEN_END}${TOKEN_END}c${TOKEN_START}`)).toBe("abc");
    expect(normalizeEditorText(`${chip("Ton nom")}${chip("Date du jour")}`)).toBe(`${chip("Ton nom")}${chip("Date du jour")}`);
  });

  it("keeps the caret out of chips and deletes a chip whole", () => {
    const text = `Bonjour ${chip("Prénom du contact")},`;
    const [r] = tokenRanges(text);
    expect(r).toMatchObject({ start: 8, key: "contactFirstName" });
    expect(snapCaret(text, r.start + 2)).toBe(r.start);
    expect(snapCaret(text, r.end - 2)).toBe(r.end);
    expect(snapCaret(text, 3)).toBe(3);
    expect(selectionForEdit(text, r.end, r.end, "Backspace")).toEqual([r.start, r.end]);
    expect(selectionForEdit(text, r.start, r.start, "Delete")).toEqual([r.start, r.end]);
    expect(selectionForEdit(text, 3, 3, "Backspace")).toBeNull();
    // A selection that cuts into a chip grows to cover it.
    expect(selectionForEdit(text, 2, r.start + 3, "insert")).toEqual([2, r.end]);
    // Deleting the selected chip leaves clean text that saves without any variable.
    const removed = text.slice(0, r.start) + text.slice(r.end);
    expect(fromEditorText(removed)).toBe("Bonjour ,");
  });

  it("inserts a chip at the caret, never inside another chip", () => {
    const text = `A ${chip("Ton nom")} B`;
    const [r] = tokenRanges(text);
    const inserted = insertVariable(text, r.start + 1, r.start + 1, "today");
    expect(fromEditorText(inserted.text)).toBe("A {{today}}{{userName}} B");
    expect(inserted.caret).toBe(r.start + chip("Date du jour").length);
    expect(fromEditorText(insertVariable("Objet : ", 8, 8, "title").text)).toBe("Objet : {{title}}");
  });

  it("stored text still renders like before", () => {
    const stored = fromEditorText(toEditorText(DEFAULT_EMAIL_TEMPLATES[0].body));
    expect(renderTemplate(stored, { contactFirstName: "Camille", title: "PM", organization: "Zefir", appliedDate: "1er décembre", userName: "Alex" })).toContain("Bonjour Camille");
    expect(previewTemplate("Bonjour {{contactFirstName}} de {{organization}}", { contactFirstName: "Léa" })).toBe("Bonjour Léa de Zefir");
  });
});

describe("saved view filters in words", () => {
  const stages = [
    { key: "REJECTED", label: "Refusé" },
    { key: "HR_INTERVIEW", label: "Entretien RH" },
  ];

  it("reads every filter as a human chip, never a raw key", () => {
    const chips = describeViewFilters(
      {
        q: " data ",
        family: "EDUCATION",
        categories: ["APPLIED"],
        stages: ["REJECTED", "GONE_STAGE"],
        types: ["INTERNSHIP"],
        tags: ["International"],
        sources: ["LINKEDIN", "custom-board"],
        priorities: ["HIGH"],
        countries: ["Suisse"],
        cities: ["Genève"],
        includeClosed: false,
        sort: "deadline",
      },
      stages,
    ).map((c) => c.label);
    expect(chips).toEqual([
      "Recherche : « data »",
      "Études",
      "Statut : Postulé",
      "Étape : Refusé",
      "Étape : Gone stage",
      "Type : Stage",
      "Tag : International",
      "Source : LinkedIn",
      "Source : custom-board",
      "Priorité : Haute",
      "Pays : Suisse",
      "Ville : Genève",
      "Sans les clôturées",
      "Tri : Date limite",
    ]);
    for (const label of chips) expect(label).not.toMatch(/^[a-z]+:[A-Za-z_]/);
  });

  it("an empty view has no chips", () => {
    expect(describeViewFilters({})).toEqual([]);
    expect(describeViewFilters(null)).toEqual([]);
  });

  it("the city filter survives the URL round trip", () => {
    const search = filtersToSearch({ cities: ["Genève", "Bruxelles"] });
    expect(parseListFilters(new URLSearchParams(search.slice(1)))).toMatchObject({ cities: ["Genève", "Bruxelles"] });
  });
});

describe("statuses", () => {
  it("derive a hidden key from the name, unique in the pipeline", () => {
    expect(stageKeyFromLabel("Étude de cas", [])).toBe("ETUDE_DE_CAS");
    expect(stageKeyFromLabel("Étude de cas", ["ETUDE_DE_CAS", "ETUDE_DE_CAS_2"])).toBe("ETUDE_DE_CAS_3");
    expect(stageKeyFromLabel("!!!", [])).toBe("ETAPE");
  });

  it("wear their own colour or the colour of their moment", () => {
    expect(stageTone({ category: "APPLIED", color: "pink" })).toBe(STAGE_COLORS.pink);
    expect(stageTone({ category: "APPLIED", color: null }).dot).toBe(STAGE_CATEGORY_META.APPLIED.dot);
    expect(stageTone({ category: "OFFER", color: "#ff0000" }).badge).toBe(STAGE_CATEGORY_META.OFFER.badge);
  });
});

describe("goals", () => {
  it("get a readable title when none is typed", () => {
    expect(goalTitle("APPLICATIONS_SENT", 20, "MONTH")).toBe("20 candidatures envoyées par mois");
    expect(goalTitle("INTERVIEWS", 1, "WEEK")).toBe("1 entretien par semaine");
  });
});
