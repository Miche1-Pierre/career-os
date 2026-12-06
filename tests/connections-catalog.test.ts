import * as simpleIcons from "simple-icons";
import { describe, expect, it } from "vitest";
import {
  CONNECT_TARGETS,
  connector,
  CONNECTOR_CATEGORIES,
  connectorForPrefix,
  CONNECTORS,
  isAllowedRemoteTool,
  mailProvider,
  mailProviderForAddress,
  MAIL_PROVIDERS,
  matchesConnectorSearch,
  visibleConnectors,
} from "@/lib/connections";
import { BRAND_PATHS } from "@/components/connections/brand-paths";
import fr from "../messages/fr/connections.json";
import en from "../messages/en/connections.json";

/**
 * Tool lists as the services published them (checked live on 2026-12-06: Google Workspace's servers and Product Hunt
 * answer tools/list without a sign-in; Notion and Linear from their published lists). Annotations as published.
 */
const ro = { readOnlyHint: true, destructiveHint: false };
const rw = { readOnlyHint: false, destructiveHint: false };
const destructive = { readOnlyHint: false, destructiveHint: true };
const GMAIL_V1SELF = [
  ["create_draft", rw], ["update_draft", rw], ["list_drafts", ro], ["get_draft", ro], ["get_thread", ro], ["get_message", ro], ["search_threads", ro],
  ["label_thread", rw], ["unlabel_thread", destructive], ["trash_thread", destructive], ["untrash_thread", rw], ["mark_thread_spam", destructive],
  ["unmark_thread_spam", rw], ["list_labels", ro], ["label_message", rw], ["update_message_labels", rw], ["unlabel_message", destructive],
  ["trash_message", destructive], ["untrash_message", rw], ["mark_message_spam", destructive], ["unmark_message_spam", rw], ["create_label", rw],
  ["create_filter", rw], ["update_label", rw], ["list_filters", ro],
] as const;
const PRODUCT_HUNT = [
  ["get_my_account", ro], ["get_launch_context", ro], ["list_my_launches", ro], ["get_launch", ro], ["open_launch_editor", ro], ["get_launch_preview_view", ro],
  ["start_launch", rw], ["update_launch", destructive], ["submit_launch", destructive], ["prepare_launch_asset", rw], ["submit_feedback", destructive],
  ["get_categories", ro], ["get_product_profile", ro], ["get_launch_day_timeline", ro], ["find_investable_startups", ro], ["list_comments", ro],
  ["get_comment_thread", ro], ["search_products", ro], ["get_product_leaderboard", ro], ["get_alternatives", ro], ["search_mcp_servers", ro],
  ["suggest_launch_days", ro], ["ads_get_context", ro], ["ads_list_campaigns", ro], ["ads_get_campaign", ro], ["ads_get_performance", ro], ["ads_get_draft", ro],
  ["ads_create_account", destructive], ["ads_start_draft", rw], ["ads_update_draft", destructive], ["ads_prepare_image", rw], ["ads_update_campaign", destructive],
  ["ads_submit_campaign", destructive], ["ads_prepare_checkout", ro],
] as const;
const NOTION = [
  "notion-search", "notion-fetch", "notion-create-pages", "notion-update-page", "notion-move-pages", "notion-duplicate-page", "notion-create-database",
  "notion-update-data-source", "notion-create-comment", "notion-get-comments", "notion-get-teams", "notion-get-users", "notion-delete-pages",
  "notion-query-data-sources", "notion-list-recent-pages", "notion-download-attachment",
];
const LINEAR = ["list_issues", "get_issue", "save_issue", "list_comments", "save_comment", "delete_comment", "list_projects", "get_project", "save_project", "list_documents", "get_document", "list_cycles", "list_teams", "get_user", "merge_diff"];

const kept = (tools: readonly (readonly [string, object])[], prefix: string) => tools.filter(([name, annotations]) => isAllowedRemoteTool({ name, annotations }, prefix)).map(([name]) => name);

describe("the catalog", () => {
  it("lists one-click services only, each with a unique id, prefix and a secure address", () => {
    const ids = CONNECTORS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(CONNECTORS.map((c) => c.prefix)).size).toBe(ids.length);
    for (const c of CONNECTORS) {
      expect(c.url).toMatch(/^https:\/\//);
      expect(CONNECTOR_CATEGORIES).toContain(c.category);
      expect(c.color).toMatch(/^[0-9A-F]{6}$/);
      expect(c.prefix).toMatch(/^[a-z0-9]+$/);
      expect(CONNECT_TARGETS).toContain(c.id);
      expect(c.gives.length).toBeGreaterThan(10);
    }
    // Checked live: Dropbox, Box, Asana, HubSpot and GitHub refuse an app that registers itself.
    for (const missing of ["dropbox", "box", "asana", "hubspot", "github", "outlook", "googlecalendar"]) expect(connector(missing)).toBeNull();
    expect(connectorForPrefix("notion2")?.id).toBe("notion");
    expect(connectorForPrefix("example")).toBeNull();
  });

  it("hides what this installation cannot offer (Gmail without a Google access of its own), never shows a broken card", () => {
    const without = visibleConnectors({ google: false }).map((c) => c.id);
    expect(without).not.toContain("gmail");
    expect(without).toEqual(expect.arrayContaining(["notion", "todoist", "clickup", "airtable", "linear", "canva", "granola", "fireflies", "otter", "producthunt"]));
    expect(visibleConnectors({ google: true }).map((c) => c.id)).toContain("gmail");
    // Every other service needs nothing from the installation.
    expect(CONNECTORS.filter((c) => c.requires).map((c) => c.id)).toEqual(["gmail"]);
  });

  it("has a plain sentence and what it reads, in French and in English, for every service", () => {
    for (const messages of [fr, en]) {
      const catalog = messages.catalog as Record<string, { description?: string; reads?: string }>;
      for (const c of CONNECTORS) {
        expect(catalog[c.id]?.description, c.id).toBeTruthy();
        expect(catalog[c.id]?.reads, c.id).toBeTruthy();
      }
      for (const category of CONNECTOR_CATEGORIES) expect((messages.settings.categories as Record<string, string>)[category]).toBeTruthy();
    }
    // No jargon in what the user reads.
    const visible = JSON.stringify({ settings: fr.settings, catalog: fr.catalog, chat: fr.chat.card, mail: { ...fr.mailDialog, hostPlaceholder: "" } });
    expect(visible).not.toMatch(/\b(MCP|OAuth|token|IMAP|client)\b/i);
    expect(visible).not.toMatch(/—/);
  });

  it("searches by name and by words of the sentence, without accents or case", () => {
    expect(matchesConnectorSearch("notion", "Notion", "Cherche et lit tes pages")).toBe(true);
    expect(matchesConnectorSearch("reunion", "Granola", "Retrouve tes notes de réunion")).toBe(true);
    expect(matchesConnectorSearch("notes reunion", "Granola", "Retrouve tes notes de réunion")).toBe(true);
    expect(matchesConnectorSearch("tableur", "Airtable", "Lit tes bases Airtable")).toBe(false);
  });

  it("draws the brand marks exactly as simple-icons does", () => {
    const icons = simpleIcons as unknown as Record<string, { slug: string; path: string }>;
    const bySlug = new Map(Object.values(icons).filter((i) => i?.slug).map((i) => [i.slug, i.path]));
    for (const [slug, path] of Object.entries(BRAND_PATHS)) expect(path, slug).toBe(bySlug.get(slug));
  });
});

describe("read and draft only, on the services' real tool lists", () => {
  it("Gmail: reading and drafts, never sending, labelling, trashing or filters", () => {
    expect(kept(GMAIL_V1SELF, "gmail").sort()).toEqual(["create_draft", "get_draft", "get_message", "get_thread", "list_drafts", "list_filters", "list_labels", "search_threads"]);
  });

  it("Product Hunt: research tools, never launches, ads, payments or feedback", () => {
    const allowed = kept(PRODUCT_HUNT, "producthunt");
    expect(allowed).toEqual(expect.arrayContaining(["search_products", "get_product_profile", "get_alternatives", "get_product_leaderboard", "get_my_account"]));
    for (const denied of ["start_launch", "update_launch", "submit_launch", "submit_feedback", "open_launch_editor", "ads_prepare_checkout", "ads_create_account", "ads_update_draft"]) expect(allowed).not.toContain(denied);
  });

  it("Notion and Linear: search and read, never write, move, delete, comment or download", () => {
    const notion = NOTION.filter((name) => isAllowedRemoteTool({ name }, "notion"));
    expect(notion.sort()).toEqual(["notion-fetch", "notion-get-comments", "notion-get-teams", "notion-get-users", "notion-list-recent-pages", "notion-query-data-sources", "notion-search"]);
    const linear = LINEAR.filter((name) => isAllowedRemoteTool({ name }, "linear"));
    expect(linear.sort()).toEqual(["get_document", "get_issue", "get_project", "get_user", "list_comments", "list_cycles", "list_documents", "list_issues", "list_projects", "list_teams"]);
  });
});

describe("mail services", () => {
  it("each service that needs a password for apps has its official page to make it", () => {
    for (const p of MAIL_PROVIDERS.filter((m) => m.password === "app")) {
      expect(p.createUrl, p.id).toMatch(/^https:\/\//);
      expect(p.helpUrl, p.id).toMatch(/^https:\/\//);
    }
    expect(mailProvider("gmail").twoStepUrl).toBe("https://myaccount.google.com/signinoptions/twosv");
  });

  it("recognizes Outlook.com, Hotmail and Live, which cannot be connected with a password", () => {
    for (const address of ["lea@outlook.com", "lea@hotmail.fr", "lea@live.com", "lea@msn.com"]) expect(mailProviderForAddress(address)).toBe("outlook");
    expect(mailProvider("outlook").password).toBe("none");
    expect(mailProviderForAddress("lea@gmail.com")).toBe("gmail");
  });
});
