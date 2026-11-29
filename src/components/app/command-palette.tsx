"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import {
  BarChart3,
  Bookmark,
  Briefcase,
  Building2,
  CalendarDays,
  FileText,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Loader2,
  MessageSquare,
  PenLine,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  SquareKanban,
  Sun,
  SunMoon,
  User,
  Users,
} from "lucide-react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { useAppData } from "./app-data";
import { useQuickImport } from "./quick-import";
import { useAsk } from "./ask-dialog";
import { createBlankVariantAction } from "@/app/actions/cv";
import { cvEditorHref } from "@/lib/documents-catalog";

interface PaletteContextValue {
  open: (query?: string) => void;
}
const PaletteContext = createContext<PaletteContextValue | null>(null);
export function usePalette() {
  const ctx = useContext(PaletteContext);
  if (!ctx) throw new Error("usePalette must be used inside CommandPaletteProvider");
  return ctx;
}

interface SearchHit {
  type: string;
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

const HIT_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  opportunity: Briefcase,
  organization: Building2,
  contact: User,
  document: FileText,
  cv: PenLine,
  interview: CalendarDays,
  event: MessageSquare,
};
const HIT_GROUPS = ["opportunity", "organization", "contact", "document", "cv", "interview", "event"] as const;
const isHitGroup = (type: string): type is (typeof HIT_GROUPS)[number] => (HIT_GROUPS as readonly string[]).includes(type);

export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("app.palette");
  const locale = useLocale();
  const router = useRouter();
  const { setTheme } = useTheme();
  const { views, ai } = useAppData();
  const quickImport = useQuickImport();
  const ask = useAsk();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);

  const openPalette = useCallback((q?: string) => {
    setQuery(q ?? "");
    setOpen(true);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/search?q=${encodeURIComponent(q)}&limit=6`, { signal: controller.signal });
        const body = (await res.json()) as { data?: SearchHit[] };
        setHits(body.data ?? []);
      } catch {
        /* aborted */
      } finally {
        setLoading(false);
      }
    }, 140);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const run = (fn: () => void) => {
    setOpen(false);
    setTimeout(fn, 50);
  };

  const actions = useMemo(
    () => [
      { label: t("actions.quickImport"), icon: Plus, shortcut: "I", run: () => run(() => quickImport.open()) },
      { label: t("actions.newOpportunity"), icon: Briefcase, shortcut: "N", run: () => go("/applications/new") },
      { label: t("actions.newFormation"), icon: GraduationCap, run: () => go("/applications/new?type=FORMATION") },
      { label: t("actions.newCompany"), icon: Building2, run: () => go("/companies?new=1") },
      { label: t("actions.newInstitution"), icon: GraduationCap, run: () => go("/institutions?new=1") },
      { label: t("actions.newContact"), icon: Users, run: () => go("/contacts?new=1") },
      { label: t("actions.newTask"), icon: ListChecks, run: () => go("/tasks?new=1") },
      { label: t("actions.addDocument"), icon: FileText, run: () => go("/documents?new=1") },
      // A new CV is written in the interface's language, then opens in the editor.
      { label: t("actions.createCv"), icon: PenLine, run: () => run(() => void createBlankVariantAction("CV", locale).then((r) => r.ok && router.push(cvEditorHref(r.data.id)))) },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quickImport, t, locale],
  );
  const navigation = [
    { label: t("nav.today"), icon: Sun, shortcut: "T", href: "/today" },
    { label: t("nav.inbox"), icon: Inbox, shortcut: "G I", href: "/inbox" },
    { label: t("nav.dashboard"), icon: LayoutDashboard, shortcut: "G D", href: "/dashboard" },
    { label: t("nav.applications"), icon: Briefcase, shortcut: "G A", href: "/applications" },
    { label: t("nav.board"), icon: SquareKanban, shortcut: "G B", href: "/applications/board" },
    { label: t("nav.calendar"), icon: CalendarDays, shortcut: "G C", href: "/calendar" },
    { label: t("nav.tasks"), icon: ListChecks, shortcut: "G K", href: "/tasks" },
    { label: t("nav.companies"), icon: Building2, href: "/companies" },
    { label: t("nav.institutions"), icon: GraduationCap, href: "/institutions" },
    { label: t("nav.contacts"), icon: Users, shortcut: "G P", href: "/contacts" },
    { label: t("nav.documents"), icon: FileText, shortcut: "G F", href: "/documents" },
    { label: t("nav.analytics"), icon: BarChart3, href: "/analytics" },
    { label: t("nav.settings"), icon: Settings, shortcut: "G S", href: "/settings/general" },
  ];
  const themeTerms = { light: t("themeLightSearch"), dark: t("themeDarkSearch"), system: t("themeSystemSearch") };
  const q = query.trim().toLowerCase();
  const matches = (label: string) => !q || label.toLowerCase().includes(q);
  const grouped = (query.trim() ? hits : []).reduce<Record<string, SearchHit[]>>((acc, h) => {
    (acc[h.type] ??= []).push(h);
    return acc;
  }, {});

  return (
    <PaletteContext.Provider value={{ open: openPalette }}>
      {children}
      <CommandDialog open={open} onOpenChange={setOpen} title={t("title")} description={t("description")}>
        <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:text-xs">
          <CommandInput value={query} onValueChange={setQuery} placeholder={t("placeholder")} />
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>{loading ? t("searching") : t("noResults")}</CommandEmpty>
            {q && ai.available && (
              <CommandGroup heading={t("assistant")}>
                <CommandItem value={`ask ${q}`} onSelect={() => run(() => ask.open(query))}>
                  <Sparkles className="text-highlight-500" />
                  <span className="truncate">{t.rich("ask", { query, em: (c) => <span className="text-muted-foreground">{c}</span> })}</span>
                </CommandItem>
              </CommandGroup>
            )}
            {Object.entries(grouped).map(([type, list]) => (
              <CommandGroup key={type} heading={isHitGroup(type) ? t(`hits.${type}`) : type}>
                {list.map((hit) => {
                  const Icon = HIT_ICON[hit.type] ?? Search;
                  return (
                    <CommandItem key={`${hit.type}:${hit.id}`} value={`${hit.type}:${hit.id}`} onSelect={() => go(hit.href)}>
                      <Icon />
                      <span className="truncate">{hit.title}</span>
                      {hit.subtitle && <span className="ml-2 truncate text-xs text-muted-foreground">{hit.subtitle}</span>}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
            {loading && !grouped.length && q && (
              <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> {t("searching")}
              </div>
            )}
            {actions.some((a) => matches(a.label)) && (
              <CommandGroup heading={t("groups.actions")}>
                {actions.filter((a) => matches(a.label)).map((a) => (
                  <CommandItem key={a.label} value={a.label} onSelect={a.run}>
                    <a.icon />
                    {a.label}
                    {a.shortcut && <CommandShortcut>{a.shortcut}</CommandShortcut>}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {navigation.some((n) => matches(n.label)) && (
              <>
                <CommandSeparator />
                <CommandGroup heading={t("groups.goTo")}>
                  {navigation.filter((n) => matches(n.label)).map((n) => (
                    <CommandItem key={n.href} value={n.label} onSelect={() => go(n.href)}>
                      <n.icon />
                      {n.label}
                      {n.shortcut && <CommandShortcut>{n.shortcut}</CommandShortcut>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
            {views.some((v) => matches(v.name)) && (
              <CommandGroup heading={t("groups.views")}>
                {views.filter((v) => matches(v.name)).map((v) => (
                  <CommandItem key={v.id} value={`view ${v.name}`} onSelect={() => go(`/applications?view=${v.id}`)}>
                    <Bookmark />
                    {v.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {Object.values(themeTerms).some((term) => matches(term)) && (
              <CommandGroup heading={t("groups.theme")}>
                <CommandItem value={themeTerms.light} onSelect={() => run(() => setTheme("light"))}>
                  <Sun /> {t("light")}
                </CommandItem>
                <CommandItem value={themeTerms.dark} onSelect={() => run(() => setTheme("dark"))}>
                  <Moon /> {t("dark")}
                </CommandItem>
                <CommandItem value={themeTerms.system} onSelect={() => run(() => setTheme("system"))}>
                  <SunMoon /> {t("system")}
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </PaletteContext.Provider>
  );
}
