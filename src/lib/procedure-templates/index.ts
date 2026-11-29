/**
 * Versioned procedure templates by country pair (official sources cited, `checkedAt` = date of the last check).
 * Server-side only (the JSON is not needed in the browser): pages pass the list of available templates.
 *
 * One source of truth per template: `fr-xx.json` holds the facts (official links, timings, processing times,
 * categories, destinations) and the French text. `en/fr-xx.json` holds only the English text, in the same shape
 * (procedures by key, steps in the same order). The English template is the French one with its text replaced, so a
 * link or a deadline is changed in one place only; `tests/procedure-templates-i18n.test.ts` checks that every text has
 * its translation. Adding a language = adding a folder of text files and a line in TRANSLATIONS.
 */
import { z } from "zod";
import { procedureTemplateSchema, type ProcedureTemplate } from "@/lib/procedures";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/i18n/locales";
import frGeneric from "./fr-generic.json";
import frCa from "./fr-ca.json";
import frBe from "./fr-be.json";
import frUs from "./fr-us.json";
import frLu from "./fr-lu.json";
import frNl from "./fr-nl.json";
import frDe from "./fr-de.json";
import frGb from "./fr-gb.json";
import frCh from "./fr-ch.json";
import enGeneric from "./en/fr-generic.json";
import enCa from "./en/fr-ca.json";
import enBe from "./en/fr-be.json";
import enUs from "./en/fr-us.json";
import enLu from "./en/fr-lu.json";
import enNl from "./en/fr-nl.json";
import enDe from "./en/fr-de.json";
import enGb from "./en/fr-gb.json";
import enCh from "./en/fr-ch.json";

const RAW: unknown[] = [frGeneric, frBe, frLu, frCh, frNl, frDe, frGb, frCa, frUs];

/** The templates in French, the source language (tests, scripts, callers without a language). */
export const PROCEDURE_TEMPLATES: ProcedureTemplate[] = RAW.map((t) => procedureTemplateSchema.parse(t));

// ---------------------------------------------------------------------------
// Translations (text only)
// ---------------------------------------------------------------------------

const stepTextSchema = z.strictObject({
  title: z.string().trim().min(1),
  detail: z.string().trim().min(1).optional(),
  requiredDocuments: z.array(z.string().trim().min(1)).optional(),
  outcome: z.string().trim().min(1).optional(),
});

/** The text of one template in another language: same template key, procedures by key, steps in the same order. */
export const templateTextSchema = z.strictObject({
  key: z.string(),
  title: z.string().trim().min(1),
  caveats: z.array(z.string().trim().min(1)),
  procedures: z.record(
    z.string(),
    z.strictObject({
      title: z.string().trim().min(1),
      summary: z.string().trim().min(1).optional(),
      appliesIf: z.string().trim().min(1).optional(),
      steps: z.array(stepTextSchema),
    }),
  ),
});
export type TemplateText = z.infer<typeof templateTextSchema>;

/** Text files of each language other than French. */
export const TEMPLATE_TRANSLATIONS: Partial<Record<Locale, TemplateText[]>> = {
  en: [enGeneric, enBe, enLu, enCh, enNl, enDe, enGb, enCa, enUs].map((t) => templateTextSchema.parse(t)),
};

/**
 * A template with its text replaced by a translation (links, timings and categories kept). A text missing from the
 * translation stays in French, a translation for an unknown procedure is ignored. Pure.
 */
export function localizeTemplate(template: ProcedureTemplate, text: TemplateText | null | undefined): ProcedureTemplate {
  if (!text || text.key !== template.key) return template;
  const caveats = template.caveats.map((c, i) => text.caveats[i] ?? c);
  return procedureTemplateSchema.parse({
    ...template,
    title: text.title,
    caveats,
    procedures: template.procedures.map((p) => {
      const t = text.procedures[p.key];
      if (!t) return p;
      return {
        ...p,
        title: t.title,
        summary: p.summary ? (t.summary ?? p.summary) : p.summary,
        appliesIf: p.appliesIf ? (t.appliesIf ?? p.appliesIf) : p.appliesIf,
        steps: p.steps.map((s, i) => {
          const st = t.steps[i];
          if (!st) return s;
          const docs = s.requiredDocuments ?? null;
          return {
            ...s,
            title: st.title,
            detail: s.detail ? (st.detail ?? s.detail) : s.detail,
            outcome: s.outcome ? (st.outcome ?? s.outcome) : s.outcome,
            requiredDocuments: docs ? docs.map((d, j) => st.requiredDocuments?.[j] ?? d) : docs,
          };
        }),
      };
    }),
  });
}

const byLocale = new Map<Locale, ProcedureTemplate[]>([[DEFAULT_LOCALE, PROCEDURE_TEMPLATES]]);

/** The templates written in a language (French when the language has no translation). */
export function procedureTemplates(locale: Locale = DEFAULT_LOCALE): ProcedureTemplate[] {
  let list = byLocale.get(locale);
  if (!list) {
    const texts = TEMPLATE_TRANSLATIONS[locale] ?? [];
    list = PROCEDURE_TEMPLATES.map((t) => localizeTemplate(t, texts.find((x) => x.key === t.key)));
    byLocale.set(locale, list);
  }
  return list;
}

export function getTemplate(key: string, locale: Locale = DEFAULT_LOCALE): ProcedureTemplate | null {
  return procedureTemplates(locale).find((t) => t.key === key) ?? null;
}

/**
 * Titles of a template procedure in every language, to recognize it in a move whatever the language it was added in
 * (the same procedure in a destination template and in the generic one has the same title in each language).
 */
export function templateProcedureTitles(templateKey: string, procedureKey: string): string[] {
  return LOCALES.flatMap((l) => getTemplate(templateKey, l)?.procedures.find((p) => p.key === procedureKey)?.title ?? []);
}
