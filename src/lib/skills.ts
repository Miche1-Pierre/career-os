/**
 * Skill categories of the profile. Pure and client-safe.
 *
 * `profile.skills` stays the flat list every consumer reads (offer matching, AI analyses, MCP). `profile.skillGroups`
 * only stores how the user arranges them. Skills that no group mentions (added by the MCP tools or a CV import) land
 * in the category guessed from their name, or in "Autres" / "Other".
 *
 * Category names are in the interface language (`locale`, French by default). A group's name is the user's data: a
 * group named in the other language (made before a language switch) is still recognized as the same category.
 */
import type { Locale } from "@/i18n/locales";
import { normalizeText } from "./text";

export interface SkillGroup {
  name: string;
  skills: string[];
}

export type SkillCategoryIcon = "ai" | "code" | "product" | "infra" | "tools" | "regulatory" | "other";

/** Default categories, in display order, with their names and the words (any language) that send a skill there. */
const CATEGORIES: { icon: Exclude<SkillCategoryIcon, "other">; name: Record<Locale, string>; keywords: string[] }[] = [
  // i18n-ignore-start: category names in each language and matching keywords (data, both languages at once)
  {
    icon: "ai",
    name: { fr: "IA & systèmes d'IA", en: "AI & AI systems" },
    keywords: ["llm", "agent", "rag", "mcp", "embedding", "ia", "ai", "ml", "dl", "machine learning", "deep learning", "nlp", "langchain", "openai", "claude", "anthropic", "prompt", "vector", "pytorch", "tensorflow", "hugging face", "mistral", "gemini"],
  },
  {
    icon: "code",
    name: { fr: "Ingénierie logicielle", en: "Software engineering" },
    keywords: [
      "java", "spring", "python", "node", "typescript", "javascript", "react", "next", "angular", "vue", "svelte", "kotlin", "swift", "go", "rust", "c#", "net", "php", "symfony", "laravel", "django", "flask", "fastapi", "express", "nestjs", "tailwind", "html", "css", "sql", "graphql", "api", "rest",
      "postgresql", "postgres", "mysql", "mongodb", "redis", "elasticsearch", "sqlite", "kafka", "spark", "pandas", "numpy",
      "ddd", "domain driven", "clean architecture", "hexagonal", "multi tenant", "microservice",
    ],
  },
  {
    icon: "product",
    name: { fr: "Product engineering", en: "Product engineering" },
    keywords: ["architecture", "produit", "product", "feature", "cadrage", "scoping", "workflow", "conception", "production", "saas", "roadmap", "mvp"],
  },
  {
    icon: "infra",
    name: { fr: "Sécurité & infrastructure", en: "Security & infrastructure" },
    keywords: ["oauth", "oauth2", "oidc", "keycloak", "rbac", "owasp", "docker", "kubernetes", "k8s", "github actions", "gitlab", "ghcr", "nginx", "ci", "cd", "aws", "azure", "gcp", "oracle cloud", "terraform", "linux", "sécurité", "security", "devops"],
  },
  {
    icon: "tools",
    name: { fr: "Qualité & outils", en: "Quality & tools" },
    keywords: ["tdd", "test", "junit", "jest", "vitest", "playwright", "cypress", "sonar", "sonarqube", "git", "gitflow", "cursor", "claude code", "vs code", "jira", "figma", "postman", "notion"],
  },
  {
    icon: "regulatory",
    name: { fr: "Réglementaire", en: "Regulatory" },
    keywords: ["cfr", "gamp", "rgpd", "gdpr", "iso", "hds", "hipaa", "gxp", "conformité", "compliance", "audit"],
  },
];

/** Name of the group of skills that fit no category. */
const OTHER: Record<Locale, string> = { fr: "Autres", en: "Other" };
// i18n-ignore-end

/** The "other" group's name in the given language. */
export function otherGroup(locale: Locale = "fr"): string {
  return OTHER[locale];
}

/** French name of the "other" group (kept for code without a language at hand). */
export const OTHER_GROUP = OTHER.fr;

/** True when a group name is the "other" group, in any language. */
export function isOtherGroup(name: string): boolean {
  return Object.values(OTHER).some((n) => key(n) === key(name));
}

/** Default categories in the given language, in display order. */
export function skillCategories(locale: Locale = "fr"): { name: string; icon: SkillCategoryIcon; keywords: string[] }[] {
  return CATEGORIES.map((c) => ({ name: c.name[locale], icon: c.icon, keywords: c.keywords }));
}

/** French default categories (kept for code without a language at hand). */
export const SKILL_CATEGORIES = skillCategories("fr");

const key = (s: string) => normalizeText(s).trim();

function words(s: string): string[] {
  return key(s)
    .split(/[^a-z0-9#+]+/)
    .filter(Boolean);
}

/** True when `needle` appears in `tokens` as consecutive whole words (a trailing plural "s" is tolerated). */
function containsWords(tokens: string[], needle: string[]): boolean {
  if (!needle.length) return false;
  for (let i = 0; i + needle.length <= tokens.length; i++) {
    if (needle.every((w, j) => tokens[i + j] === w || tokens[i + j] === `${w}s`)) return true;
  }
  return false;
}

/** The default category a group name stands for, in any language (null for a category of the user's own). */
function categoryOf(name: string) {
  const k = key(name);
  return CATEGORIES.find((c) => Object.values(c.name).some((n) => key(n) === k)) ?? null;
}

/**
 * Category guessed from a skill's name (in the given language), or null. Whole words only ("ia" must not match
 * "Keycloak"); the longest keyword wins ("Claude Code" is a tool, "Claude" alone is AI).
 */
export function guessSkillCategory(skill: string, locale: Locale = "fr"): string | null {
  const tokens = words(skill);
  let best: { name: string; length: number } | null = null;
  for (const category of CATEGORIES) {
    for (const k of category.keywords) {
      const needle = words(k);
      const length = needle.join(" ").length;
      if (containsWords(tokens, needle) && (!best || length > best.length)) best = { name: category.name[locale], length };
    }
  }
  return best?.name ?? null;
}

/** Icon of a group, whatever the language of its name. */
export function categoryIcon(name: string): SkillCategoryIcon {
  return categoryOf(name)?.icon ?? "other";
}

/** Same group: same name, or the same default category / "other" group named in another language. */
export function sameSkillGroup(a: string, b: string): boolean {
  if (key(a) === key(b)) return true;
  if (isOtherGroup(a) && isOtherGroup(b)) return true;
  const ca = categoryOf(a);
  return !!ca && ca === categoryOf(b);
}

/**
 * Groups to display: the user's groups restricted to the skills still in `skills`, then every other skill in its
 * guessed category (an existing group for that category, else a new one named in `locale`), then "Autres" / "Other".
 * Empty groups are dropped unless `keepEmpty` (editor: a category just created).
 */
export function groupSkills(skills: string[], groups: SkillGroup[] = [], options: { keepEmpty?: boolean; locale?: Locale } = {}): SkillGroup[] {
  const locale = options.locale ?? "fr";
  const present = new Map(skills.map((s) => [key(s), s]));
  const placed = new Set<string>();
  const result: SkillGroup[] = [];
  for (const g of groups) {
    const items: string[] = [];
    for (const s of g.skills) {
      const k = key(s);
      if (present.has(k) && !placed.has(k)) {
        items.push(present.get(k)!);
        placed.add(k);
      }
    }
    result.push({ name: g.name, skills: items });
  }
  for (const s of skills) {
    const k = key(s);
    if (placed.has(k)) continue;
    placed.add(k);
    const name = guessSkillCategory(s, locale) ?? OTHER[locale];
    let group = result.find((g) => sameSkillGroup(g.name, name));
    if (!group) {
      group = { name, skills: [] };
      result.push(group);
    }
    group.skills.push(s);
  }
  return options.keepEmpty ? result : result.filter((g) => g.skills.length > 0);
}

/** Flat skill list of a layout (first occurrence wins). */
export function flattenSkillGroups(groups: SkillGroup[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of groups) {
    for (const s of g.skills) {
      const k = key(s);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(s.trim());
    }
  }
  return out;
}
