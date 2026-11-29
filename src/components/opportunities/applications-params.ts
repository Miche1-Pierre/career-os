/**
 * URL ⇄ state of the Candidatures page (layout, saved view, filters) and the wording of the "next action" chips
 * (French and English). Pure: shared by the server page, the client toolbar and the tests.
 */
import { filtersToSearch, parseListFilters, type ListFilters } from "@/lib/filters";
import { dueStatus, formatISODate, type DueKind, type ISODate } from "@/lib/dates";
import type { StageCategory } from "@/lib/constants";
import type { Locale } from "@/i18n/locales";

export type ApplicationsLayout = "list" | "board";
export type SearchParamsRecord = Record<string, string | string[] | undefined>;
/** A saved view as the page needs it. */
export interface SavedViewRef {
  id: string;
  name: string;
  filters: unknown;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseLayout(sp: SearchParamsRecord): ApplicationsLayout {
  return first(sp.layout) === "board" ? "board" : "list";
}

/** Default sort per layout: freshest first in the list, most important first on the board. */
export function defaultSort(layout: ApplicationsLayout): string {
  return layout === "board" ? "priority" : "updated";
}

/** Canonical form used to compare two filter sets (array order and "closed shown" default don't matter). */
function canonical(filters: ListFilters | null | undefined): string {
  const f: ListFilters = { ...(filters ?? {}) };
  for (const key of Object.keys(f) as (keyof ListFilters)[]) {
    const value = f[key];
    if (Array.isArray(value)) (f as Record<string, unknown>)[key] = value.length ? [...value].sort() : undefined;
  }
  if (f.includeClosed === true) f.includeClosed = undefined;
  return filtersToSearch(f);
}

export function sameFilters(a: ListFilters | null | undefined, b: ListFilters | null | undefined): boolean {
  return canonical(a) === canonical(b);
}

/**
 * Filters of the page. Without a view, the URL is the whole state. With `?view=<id>` alone, the view's saved
 * filters apply; as soon as the URL carries filters (or `custom=1`, written when the user empties them), the
 * URL wins — so removing one of the view's filters really removes it.
 */
export function resolveFilters(sp: SearchParamsRecord, view: SavedViewRef | null | undefined): ListFilters {
  const fromUrl = parseListFilters(sp);
  if (!view) return fromUrl;
  const custom = first(sp.custom) === "1" || filtersToSearch(fromUrl) !== "";
  return custom ? fromUrl : { ...((view.filters ?? {}) as ListFilters) };
}

/** True when the current filters differ from what the view saved (`archived` is never saved in a view). */
export function isViewDirty(filters: ListFilters, view: SavedViewRef | null | undefined): boolean {
  if (!view) return false;
  return !sameFilters({ ...filters, archived: undefined }, view.filters as ListFilters);
}

/** Link to the Candidatures page for a given state; a view whose filters are untouched keeps a clean `?view=<id>`. */
export function applicationsHref({ filters = {}, layout = "list", view }: { filters?: ListFilters; layout?: ApplicationsLayout; view?: SavedViewRef | null }): string {
  const custom = !!view && !sameFilters(filters, view.filters as ListFilters);
  const search = filtersToSearch(view && !custom ? {} : filters, {
    view: view?.id,
    custom: custom ? "1" : undefined,
    layout: layout === "board" ? "board" : undefined,
  });
  return `/applications${search}`;
}

/** `/applications/board?…` (old URL) → `/applications?…&layout=board`, keeping every other parameter. */
export function boardRedirectHref(sp: SearchParamsRecord): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (key === "layout" || value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) params.append(key, v);
  }
  params.set("layout", "board");
  return `/applications?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// "Next action" wording
// ---------------------------------------------------------------------------

export type NextActionKind = "DEADLINE" | "FOLLOW_UP" | "ANSWER";

export interface NextAction {
  kind: NextActionKind;
  date: ISODate;
  time: string | null;
  tone: DueKind;
  /** Short text shown in the chip (may be truncated). */
  text: string;
}

export interface NextActionSource {
  stage: { category: StageCategory };
  deadline: string | null;
  deadlineTime?: string | null;
  nextFollowUpAt: string | null;
  followUpPaused: boolean;
  expectedResponseAt: string | null;
}

type Wording = {
  days: (n: number) => string;
  today: string;
  tomorrow: string;
  on: (date: string) => string;
  in: (days: string) => string;
  text: Record<NextActionKind, { when: (when: string) => string; late: (days: string) => string }>;
  relative: { today: string; tomorrow: string; yesterday: string; in: (days: string) => string; ago: (days: string) => string };
};

// The chips are built here (pure, shared with the server page and the tests), so their wording lives here too, in
// both languages of the interface.
const WORDING: Record<Locale, Wording> = {
  fr: {
    days: (n) => (n === 1 ? "1 jour" : `${n} jours`),
    today: "aujourd’hui",
    tomorrow: "demain",
    on: (date) => `le ${date}`,
    in: (days) => `dans ${days}`,
    text: {
      DEADLINE: { when: (w) => `Date limite ${w}`, late: (d) => `Date limite dépassée de ${d}` },
      FOLLOW_UP: { when: (w) => `Relance ${w}`, late: (d) => `Relance en retard de ${d}` },
      ANSWER: { when: (w) => `Réponse attendue ${w}`, late: (d) => `Réponse attendue depuis ${d}` },
    },
    relative: { today: "Aujourd’hui", tomorrow: "Demain", yesterday: "Hier", in: (d) => `Dans ${d}`, ago: (d) => `Il y a ${d}` },
  },
  en: {
    days: (n) => (n === 1 ? "1 day" : `${n} days`),
    today: "today",
    tomorrow: "tomorrow",
    on: (date) => `on ${date}`,
    in: (days) => `in ${days}`,
    text: {
      DEADLINE: { when: (w) => `Deadline ${w}`, late: (d) => `Deadline passed ${d} ago` },
      FOLLOW_UP: { when: (w) => `Follow up ${w}`, late: (d) => `Follow-up ${d} overdue` },
      ANSWER: { when: (w) => `Answer expected ${w}`, late: (d) => `Answer expected ${d} ago` },
    },
    relative: { today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday", in: (d) => `In ${d}`, ago: (d) => `${d} ago` },
  },
};

function phrase(kind: NextActionKind, date: ISODate, today: ISODate, dateLocale: string, language: Locale): { tone: DueKind; text: string } {
  const w = WORDING[language] ?? WORDING.fr;
  const status = dueStatus(date, today);
  const when =
    status.kind === "today"
      ? w.today
      : status.kind === "tomorrow"
        ? w.tomorrow
        : status.kind === "later"
          ? w.on(formatISODate(date, "dayMonth", dateLocale))
          : status.kind === "overdue"
            ? null
            : w.in(w.days(status.days));
  const text = when ? w.text[kind].when(when) : w.text[kind].late(w.days(-status.days));
  return { tone: status.kind, text };
}

/** What comes next for an application: its deadline before applying, then the follow-up, then the expected answer. */
export function nextActionOf(row: NextActionSource, today: ISODate, dateLocale: string, language: Locale = "fr"): NextAction | null {
  const closed = ["WON", "LOST"].includes(row.stage.category);
  const pre = ["BACKLOG", "TO_APPLY", "PREPARING"].includes(row.stage.category);
  let kind: NextActionKind | null = null;
  let date: string | null = null;
  if (pre && row.deadline) [kind, date] = ["DEADLINE", row.deadline];
  else if (row.nextFollowUpAt && !row.followUpPaused && !closed) [kind, date] = ["FOLLOW_UP", row.nextFollowUpAt];
  else if (row.expectedResponseAt && !closed) [kind, date] = ["ANSWER", row.expectedResponseAt];
  if (!kind || !date) return null;
  return { kind, date, time: kind === "DEADLINE" ? (row.deadlineTime ?? null) : null, ...phrase(kind, date, today, dateLocale, language) };
}

/** "Aujourd’hui", "Hier", "Il y a 3 jours", "Dans 2 jours"… ("Today", "Yesterday", "3 days ago"… in English). */
export function relativeDay(diff: number, language: Locale = "fr"): string {
  const w = WORDING[language] ?? WORDING.fr;
  if (diff === 0) return w.relative.today;
  if (diff === 1) return w.relative.tomorrow;
  if (diff === -1) return w.relative.yesterday;
  return diff > 1 ? w.relative.in(w.days(diff)) : w.relative.ago(w.days(-diff));
}
