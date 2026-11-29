"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  FileDown,
  FileText,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Plane,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  UserRound,
  Users,
  Radar,
  FileUser,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { CareerOsGlyph, CareerOsMark } from "@/components/app/logo";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useAppData } from "./app-data";
import { useQuickImport } from "./quick-import";
import { ClaudeUsage } from "./claude-usage";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  /** Extra path prefixes that also activate this item. */
  also?: string[];
}

function isActive(pathname: string, item: NavItem) {
  const prefixes = [item.href, ...(item.also ?? [])];
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function NavGroup({ label, items, children }: { label?: string; items: NavItem[]; children?: React.ReactNode }) {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarGroup className="py-1">
      {label && <SidebarGroupLabel className="group-data-[collapsible=icon]:pointer-events-none">{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton asChild isActive={isActive(pathname, item)} tooltip={item.label}>
                <Link href={item.href} onClick={() => isMobile && setOpenMobile(false)}>
                  <item.icon />
                  <span className="truncate">{item.label}</span>
                </Link>
              </SidebarMenuButton>
              {!!item.badge && <SidebarMenuBadge className="tabular-nums">{item.badge}</SidebarMenuBadge>}
            </SidebarMenuItem>
          ))}
          {children}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/**
 * Navigation follows the journey: what to do now, then Prepare → Apply → Settle in, then the network and the
 * review screens. Saved views live in the Applications toolbar. « À trier » sits right under « Import rapide »: every
 * import goes through it, and a red count says when something waits.
 */
export function AppSidebar() {
  const t = useTranslations("nav");
  const { badges, ai } = useAppData();
  const { open: openImport } = useQuickImport();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const pathname = usePathname();
  const onHome = pathname === "/" || pathname.startsWith("/searches");
  const collapsed = state === "collapsed";
  const inboxActive = pathname === "/inbox" || pathname.startsWith("/inbox/");
  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="gap-2">
        <Link href="/" className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-hover">
          {collapsed ? <CareerOsGlyph className="size-6" /> : <CareerOsMark className="h-[20px]" />}
          {!collapsed && (
            <span className="flex min-w-0 flex-col gap-0.5 leading-none">
              <span className="heading-sm text-foreground">{t("appName")}</span>
              <span className="truncate text-xs text-faint">{t("tagline")}</span>
            </span>
          )}
        </Link>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="highlight" size="icon-sm" asChild aria-label={t("search")}>
                <Link href="/" onClick={() => isMobile && setOpenMobile(false)}>
                  <Radar />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">{t("search")}</TooltipContent>
          </Tooltip>
        ) : (
          <Button variant="highlight" asChild className={cn("w-full justify-start gap-2", onHome && "ring-2 ring-highlight-200 dark:ring-highlight-900")}>
            <Link href="/" onClick={() => isMobile && setOpenMobile(false)}>
              <Radar />
              {t("search")}
            </Link>
          </Button>
        )}
      </SidebarHeader>
      <SidebarContent>
        <NavGroup
          items={[
            { href: "/today", label: t("today"), icon: Sun, badge: badges.today, also: ["/tasks"] },
            { href: "/calendar", label: t("calendar"), icon: CalendarDays },
          ]}
        >
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={t("quickImportTooltip")} onClick={() => openImport()}>
              <FileDown />
              <span className="truncate">{t("quickImport")}</span>
            </SidebarMenuButton>
            <SidebarMenuBadge>
              <Kbd className="h-4 min-w-4 px-1 text-[10px]">I</Kbd>
            </SidebarMenuBadge>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={inboxActive} tooltip={badges.inbox > 0 ? t("inboxWaiting", { count: badges.inbox }) : t("inbox")}>
              <Link href="/inbox" onClick={() => isMobile && setOpenMobile(false)}>
                <Inbox />
                <span className="truncate">{t("inbox")}</span>
                {badges.inbox > 0 && <span className="sr-only">{t("inboxWaiting", { count: badges.inbox })}</span>}
              </Link>
            </SidebarMenuButton>
            {badges.inbox > 0 && (
              <SidebarMenuBadge aria-hidden className="border-transparent bg-none bg-red-600 text-white peer-hover/menu-button:text-white peer-data-active/menu-button:text-white">
                {badges.inbox > 99 ? "99+" : badges.inbox}
              </SidebarMenuBadge>
            )}
            {badges.inbox > 0 && <span aria-hidden className="pointer-events-none absolute top-1 right-1 hidden size-2 rounded-full bg-red-600 ring-2 ring-sidebar group-data-[collapsible=icon]:block" />}
          </SidebarMenuItem>
        </NavGroup>
        <NavGroup
          label={t("groups.prepare")}
          items={[
            { href: "/settings/profile", label: t("profile"), icon: UserRound },
            { href: "/cv", label: t("cv"), icon: FileUser },
            { href: "/documents", label: t("documents"), icon: FileText },
            { href: "/sources", label: t("sources"), icon: ShieldCheck },
          ]}
        />
        <NavGroup label={t("groups.apply")} items={[{ href: "/applications", label: t("applications"), icon: Briefcase }]} />
        <NavGroup label={t("groups.settle")} items={[{ href: "/moves", label: t("moves"), icon: Plane }]} />
        <NavGroup
          label={t("groups.network")}
          items={[
            { href: "/companies", label: t("companies"), icon: Building2 },
            { href: "/institutions", label: t("institutions"), icon: GraduationCap },
            { href: "/contacts", label: t("contacts"), icon: Users },
          ]}
        />
        <NavGroup
          label={t("groups.review")}
          items={[
            { href: "/dashboard", label: t("dashboard"), icon: LayoutDashboard },
            { href: "/analytics", label: t("analytics"), icon: BarChart3 },
          ]}
        />
      </SidebarContent>
      <SidebarFooter>
        {ai.available && ai.usage && <ClaudeUsage />}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={t("trash")}>
              <Link href="/trash">
                <Trash2 />
                <span>{t("trash")}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={t("settings")}>
              <Link href="/settings/general">
                <Settings />
                <span>{t("settings")}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={ai.available ? t("aiConnectedTooltip") : t("aiDisconnectedTooltip")}>
              <Link href="/settings/ai">
                <span className={cn("ml-1 size-2 shrink-0 rounded-full", ai.available ? "bg-success-500" : "bg-red-500")} aria-hidden />
                <span className="truncate text-xs text-faint">{ai.available ? t("aiConnected") : t("aiDisconnected")}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
