import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Bookmark,
  Cable,
  CalendarClock,
  DatabaseBackup,
  FolderOpen,
  ListChecks,
  Mail,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Target,
  UserRound,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { cn } from "@/lib/utils";

export const SETTINGS_NAV = [
  { key: "general", group: "preferences", icon: SlidersHorizontal },
  { key: "profile", group: "preferences", icon: UserRound },
  { key: "follow-ups", group: "preferences", icon: CalendarClock },
  { key: "appearance", group: "preferences", icon: Palette },
  { key: "pipelines", group: "tracking", icon: Workflow },
  { key: "templates", group: "tracking", icon: ListChecks },
  { key: "emails", group: "tracking", icon: Mail },
  { key: "automation", group: "tracking", icon: Zap },
  { key: "tags", group: "tracking", icon: Tags },
  { key: "views", group: "tracking", icon: Bookmark },
  { key: "goals", group: "tracking", icon: Target },
  { key: "ai", group: "system", icon: Sparkles },
  { key: "connections", group: "system", icon: Cable },
  { key: "documents", group: "system", icon: FolderOpen },
  { key: "data", group: "system", icon: DatabaseBackup },
  // « Intégrations et API » lives under Données et sauvegardes → Options avancées (/settings/integrations redirects).
] as const satisfies readonly { key: string; group: "preferences" | "tracking" | "system"; icon: LucideIcon }[];

export function SettingsShell({ section, children }: { section: string; children: React.ReactNode }) {
  const t = useTranslations("settings");
  const groups = [...new Set(SETTINGS_NAV.map((n) => n.group))];
  return (
    <PageContainer wide>
      <PageHeader title={t("title")} />
      <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
        {/* On wide screens the section list stays in view while the page scrolls (below the sticky app header). */}
        <nav
          aria-label={t("navLabel")}
          className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-1 md:sticky md:top-[4.5rem] md:mx-0 md:max-h-[calc(100svh-5.5rem)] md:flex-col md:gap-3 md:self-start md:overflow-x-visible md:overflow-y-auto md:px-0 md:pb-0"
        >
          {groups.map((group) => (
            <div key={group} className="flex shrink-0 gap-0.5 md:flex-col">
              <p className="hidden px-2 pt-3 pb-1 text-xs font-semibold text-faint uppercase md:block">{t(`groups.${group}`)}</p>
              {SETTINGS_NAV.filter((n) => n.group === group).map((n) => {
                const active = section === n.key;
                return (
                  <Link
                    key={n.key}
                    href={`/settings/${n.key}`}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2 rounded-lg p-2 text-sm font-medium whitespace-nowrap transition-colors duration-150",
                      active ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-hover hover:text-foreground",
                    )}
                  >
                    <n.icon className={cn("size-4 shrink-0", active ? "text-foreground" : "text-faint")} aria-hidden />
                    <span className="truncate">{t(`nav.${n.key}`)}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="min-w-0 max-w-3xl">{children}</div>
      </div>
    </PageContainer>
  );
}

export function SettingsCard({ title, description, children, footer }: { title: string; description?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className="mb-5 surface">
      <div className="border-b border-separator px-5 py-4">
        <h2 className="heading-base text-foreground">{title}</h2>
        {description && <p className="mt-0.5 copy-sm text-muted-foreground">{description}</p>}
      </div>
      <div className="@container space-y-4 px-5 py-5">{children}</div>
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-separator px-5 py-3">{footer}</div>}
    </section>
  );
}
