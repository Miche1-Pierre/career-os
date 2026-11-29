import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { addedEmailTemplates, LEGACY_TEMPLATE_SUBJECTS } from "@/lib/settings-schema";
import type { DBOrTx } from "@/server/db";
import { goals, opportunities, pipelineStages, savedViews, settings, tags, tasks } from "@/server/db/schema";
import { DEFAULT_PIPELINES, type PipelineKey } from "@/lib/constants";
import type { Locale } from "@/i18n/locales";
import { seedLocale, seedRenames, seedStageLabel, seedTags, seedViews } from "@/server/seed-defaults";
import legacy from "./legacy-fr-defaults.json";
import frServer from "../../messages/fr/server.json";

/**
 * What the first launch did. `locale`: the language the defaults were created in (missing = French, the only language
 * before the English interface), so the welcome can rename them once the person's language is known.
 */
type BootstrapState = { tags?: boolean; views?: boolean; frLabels?: boolean; messageTemplates?: boolean; locale?: Locale };

async function readState(tx: DBOrTx): Promise<BootstrapState> {
  const [flag] = await tx.select().from(settings).where(eq(settings.key, "bootstrap"));
  return (flag?.value ?? {}) as BootstrapState;
}

async function writeState(tx: DBOrTx, state: BootstrapState) {
  await tx
    .insert(settings)
    .values({ key: "bootstrap", value: state })
    .onConflictDoUpdate({ target: settings.key, set: { value: state } });
}

/** Creates the default pipelines once (labels in `locale`); afterwards the user owns them. */
export async function ensureDefaultStages(tx: DBOrTx, locale: Locale) {
  const existing = await tx.select({ pipeline: pipelineStages.pipeline, key: pipelineStages.key }).from(pipelineStages);
  const have = new Set(existing.map((e) => `${e.pipeline}:${e.key}`));
  const rows: (typeof pipelineStages.$inferInsert)[] = [];
  for (const pipeline of Object.keys(DEFAULT_PIPELINES) as PipelineKey[]) {
    const hasAny = existing.some((e) => e.pipeline === pipeline);
    DEFAULT_PIPELINES[pipeline].forEach((stage, index) => {
      if (have.has(`${pipeline}:${stage.key}`)) return;
      // Only seed a full pipeline once; afterwards, the user owns it.
      if (hasAny) return;
      rows.push({ pipeline, key: stage.key, label: seedStageLabel(stage.key, locale) ?? stage.label, category: stage.category, position: index * 10, isDefault: !!stage.isDefault });
    });
  }
  if (rows.length) await tx.insert(pipelineStages).values(rows);
  return rows.length;
}

/**
 * Idempotent first-run defaults, in the user's language (`locale`, else the saved one, else CAREER_OS_LOCALE, else
 * French). Never overwrites user customizations.
 */
export async function bootstrapDefaults(tx: DBOrTx, options: { locale?: Locale } = {}) {
  const locale = options.locale ?? (await seedLocale(tx));
  const stagesCreated = await ensureDefaultStages(tx, locale);
  const state = await readState(tx);
  let tagsCreated = 0;
  let viewsCreated = 0;
  let labelsTranslated = 0;
  // Databases from the English-only era get the French names once; a database created just now is already right.
  if (!state.frLabels && !stagesCreated && locale === "fr") labelsTranslated = await translateLegacyDefaults(tx);
  if (!state.messageTemplates) await addMessageTemplates(tx, state.locale ?? "fr");
  if (!state.tags) {
    const inserted = await tx
      .insert(tags)
      .values(seedTags(locale).map(([name, color]) => ({ name, color })))
      .onConflictDoNothing()
      .returning();
    tagsCreated = inserted.length;
  }
  if (!state.views) {
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(savedViews);
    if (count === 0) {
      const views = seedViews(locale);
      await tx.insert(savedViews).values(views.map((v, i) => ({ ...v, position: (i + 1) * 10 })));
      viewsCreated = views.length;
    }
  }
  // The language of the defaults is the one they were created in now, else the one already recorded.
  const seededNow = stagesCreated > 0 || tagsCreated > 0 || viewsCreated > 0;
  const done: BootstrapState = { tags: true, views: true, frLabels: true, messageTemplates: true, locale: seededNow ? locale : (state.locale ?? "fr") };
  await writeState(tx, done);
  return { stagesCreated, tagsCreated, viewsCreated, labelsTranslated, locale };
}

/**
 * The person chose (or their browser showed) another language during the welcome: the defaults created at the first
 * launch are renamed into it, only those still exactly as created (anything renamed or added by the person stays), and
 * only while they have no application of their own yet. Returns the number of renamed items.
 */
export async function relocalizeDefaults(tx: DBOrTx, to: Locale): Promise<number> {
  const state = await readState(tx);
  const from = state.locale ?? "fr";
  if (from === to) return 0;
  const [{ own }] = await tx
    .select({ own: sql<number>`count(*)::int` })
    .from(opportunities)
    .where(and(eq(opportunities.isDemo, false), isNull(opportunities.deletedAt)));
  if (own > 0) return 0;
  const renames = seedRenames(from, to);
  let renamed = 0;
  for (const stage of renames.stages) {
    const rows = await tx
      .update(pipelineStages)
      .set({ label: stage.to })
      .where(and(eq(pipelineStages.key, stage.key), eq(pipelineStages.label, stage.from)))
      .returning({ id: pipelineStages.id });
    renamed += rows.length;
  }
  renamed += await renameTags(tx, renames.tags);
  for (const [name, next] of renames.views) {
    const rows = await tx.update(savedViews).set({ name: next }).where(eq(savedViews.name, name)).returning({ id: savedViews.id });
    renamed += rows.length;
  }
  await writeState(tx, { ...state, locale: to });
  return renamed;
}

/**
 * Saved template lists (customized by the user) get the templates added later, and the old long-dash subjects of the
 * French defaults when they were never edited. Lists never saved use the defaults directly.
 */
async function addMessageTemplates(tx: DBOrTx, locale: Locale) {
  const [row] = await tx.select().from(settings).where(eq(settings.key, "emailTemplates"));
  if (!row || !Array.isArray(row.value)) return;
  const list = row.value as { id: string; subject?: string }[];
  const next = list.map((t) => {
    const legacy = LEGACY_TEMPLATE_SUBJECTS[t.id];
    return legacy && t.subject === legacy[0] ? { ...t, subject: legacy[1] } : t;
  });
  for (const t of addedEmailTemplates(locale)) if (!next.some((x) => x.id === t.id) && next.length < 50) next.push(t);
  await tx.update(settings).set({ value: next }).where(eq(settings.key, "emailTemplates"));
}

// ---------------------------------------------------------------------------
// English → French defaults (one-shot, for databases created before the French UI)
//
// Only values still strictly equal to the old English default are renamed: anything the user renamed or created
// is left untouched. Runs once (`bootstrap.frLabels` flag), so a label set back to English later is respected.
// The former English values and their French names are data: src/server/legacy-fr-defaults.json.
// ---------------------------------------------------------------------------

export const LEGACY_TAGS: Record<string, string> = legacy.tags;

/** Checklist template items and automation tasks: former English title → French title. */
export const LEGACY_TASK_TITLES: Record<string, string> = {
  ...legacy.taskTitles,
  // Automation tasks « Prepare technical interview » → the French title the rules write today.
  ...Object.fromEntries(
    Object.entries(legacy.interviewKinds).map(([kind, label]) => [`Prepare ${label.toLowerCase()} interview`, frServer.services.rules.prepare[kind as keyof typeof frServer.services.rules.prepare]]),
  ),
};

const TAGGED_TABLES = ["opportunities", "organizations", "contacts", "documents"] as const;

/**
 * Renames tags (old name → new name) everywhere they are used: the tagged rows first, then the tag itself (safe to
 * re-run if interrupted), then the saved views and goals that filter on them. Skipped when the new name already exists,
 * so no user tag is merged.
 */
async function renameTags(tx: DBOrTx, map: Map<string, string>): Promise<number> {
  let renamed = 0;
  const existingTags = await tx.select({ id: tags.id, name: tags.name }).from(tags);
  const taken = new Set(existingTags.map((t) => t.name.toLowerCase()));
  const tagMap = new Map<string, string>();
  for (const tag of existingTags) {
    const target = map.get(tag.name);
    if (!target || taken.has(target.toLowerCase())) continue;
    for (const table of TAGGED_TABLES) {
      await tx.execute(sql`update ${sql.identifier(table)} set tags = array_replace(tags, ${tag.name}, ${target}) where ${tag.name} = any(tags)`);
    }
    await tx.update(tags).set({ name: target }).where(eq(tags.id, tag.id));
    taken.add(target.toLowerCase());
    tagMap.set(tag.name, target);
    renamed++;
  }
  if (tagMap.size) {
    const rename = (list: string[]) => list.map((name) => tagMap.get(name) ?? name);
    for (const view of await tx.select().from(savedViews)) {
      if (!view.filters?.tags?.some((name) => tagMap.has(name))) continue;
      await tx.update(savedViews).set({ filters: { ...view.filters, tags: rename(view.filters.tags) } }).where(eq(savedViews.id, view.id));
    }
    for (const goal of await tx.select().from(goals)) {
      if (!goal.filters?.tags?.some((name) => tagMap.has(name))) continue;
      await tx.update(goals).set({ filters: { ...goal.filters, tags: rename(goal.filters.tags) } }).where(eq(goals.id, goal.id));
    }
  }
  return renamed;
}

async function translateLegacyDefaults(tx: DBOrTx): Promise<number> {
  let renamed = 0;

  // Pipeline stages: matched by (pipeline, key) and the untouched English label.
  for (const pipeline of Object.keys(DEFAULT_PIPELINES) as PipelineKey[]) {
    for (const stage of DEFAULT_PIPELINES[pipeline]) {
      const former = (legacy.stages as Record<string, string>)[stage.key];
      const label = seedStageLabel(stage.key, "fr") ?? stage.label;
      if (!former || former === label) continue;
      const rows = await tx
        .update(pipelineStages)
        .set({ label })
        .where(and(eq(pipelineStages.pipeline, pipeline), eq(pipelineStages.key, stage.key), eq(pipelineStages.label, former)))
        .returning({ id: pipelineStages.id });
      renamed += rows.length;
    }
  }

  renamed += await renameTags(tx, new Map(Object.entries(LEGACY_TAGS)));

  // Saved views.
  for (const [former, name] of Object.entries(legacy.views)) {
    const rows = await tx.update(savedViews).set({ name }).where(eq(savedViews.name, former)).returning({ id: savedViews.id });
    renamed += rows.length;
  }

  // Checklist / automation tasks created from the English templates (user-written tasks are never touched).
  for (const [former, title] of Object.entries(LEGACY_TASK_TITLES)) {
    const rows = await tx
      .update(tasks)
      .set({ title })
      .where(and(eq(tasks.title, former), inArray(tasks.origin, ["TEMPLATE", "RULE"])))
      .returning({ id: tasks.id });
    renamed += rows.length;
  }

  // Stored settings that still hold the former defaults.
  const emailNames = legacy.emailTemplateNames as Record<string, string>;
  const stored = await tx.select().from(settings).where(inArray(settings.key, ["general", "templates", "emailTemplates"]));
  for (const row of stored) {
    let value: unknown = row.value;
    if (row.key === "general") {
      const general = row.value as { dateLocale?: string } | null;
      if (general?.dateLocale === "en-GB") value = { ...general, dateLocale: "fr-FR" };
    } else if (row.key === "templates" && row.value && typeof row.value === "object") {
      value = Object.fromEntries(
        Object.entries(row.value as Record<string, unknown>).map(([type, items]) => [
          type,
          Array.isArray(items) ? items.map((item: { title?: string }) => (item?.title && LEGACY_TASK_TITLES[item.title] ? { ...item, title: LEGACY_TASK_TITLES[item.title] } : item)) : items,
        ]),
      );
    } else if (row.key === "emailTemplates" && Array.isArray(row.value)) {
      value = row.value.map((t: { id?: string; name?: string }) => (t?.id === "follow-up-en" && t.name && emailNames[t.name] ? { ...t, name: emailNames[t.name] } : t));
    }
    if (JSON.stringify(value) === JSON.stringify(row.value)) continue;
    await tx.update(settings).set({ value }).where(eq(settings.key, row.key));
    renamed++;
  }

  return renamed;
}
