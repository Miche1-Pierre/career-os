"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
 * review screens. Saved views live in the Applications toolbar, the inbox only shows up when captures wait.
 */
export function AppSidebar() {
  const { badges, ai } = useAppData();
  const { open: openImport } = useQuickImport();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const pathname = usePathname();
  const onHome = pathname === "/" || pathname.startsWith("/searches");
  const collapsed = state === "collapsed";
  const apply: NavItem[] = [{ href: "/applications", label: "Candidatures", icon: Briefcase }];
  if (badges.inbox > 0) apply.push({ href: "/inbox", label: "À trier", icon: Inbox, badge: badges.inbox });
  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="gap-2">
        <Link href="/" className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-hover">
          {collapsed ? <CareerOsGlyph className="size-6" /> : <CareerOsMark className="h-[20px]" />}
          {!collapsed && (
            <span className="flex min-w-0 flex-col gap-0.5 leading-none">
              <span className="heading-sm text-foreground">Career OS</span>
              <span className="truncate text-xs text-faint">Pilotage de carrière</span>
            </span>
          )}
        </Link>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="highlight" size="icon-sm" asChild aria-label="Rechercher">
                <Link href="/" onClick={() => isMobile && setOpenMobile(false)}>
                  <Radar />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Rechercher</TooltipContent>
          </Tooltip>
        ) : (
          <Button variant="highlight" asChild className={cn("w-full justify-start gap-2", onHome && "ring-2 ring-highlight-200 dark:ring-highlight-900")}>
            <Link href="/" onClick={() => isMobile && setOpenMobile(false)}>
              <Radar />
              Rechercher
            </Link>
          </Button>
        )}
      </SidebarHeader>
      <SidebarContent>
        <NavGroup
          items={[
            { href: "/today", label: "Aujourd'hui", icon: Sun, badge: badges.today, also: ["/tasks"] },
            { href: "/calendar", label: "Calendrier", icon: CalendarDays },
          ]}
        >
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Import rapide (I)" onClick={() => openImport()}>
              <FileDown />
              <span className="truncate">Import rapide</span>
            </SidebarMenuButton>
            <SidebarMenuBadge>
              <Kbd className="h-4 min-w-4 px-1 text-[10px]">I</Kbd>
            </SidebarMenuBadge>
          </SidebarMenuItem>
        </NavGroup>
        <NavGroup
          label="Préparer"
          items={[
            { href: "/settings/profile", label: "Profil", icon: UserRound },
            { href: "/cv", label: "CV", icon: FileUser },
            { href: "/documents", label: "Documents", icon: FileText },
            { href: "/sources", label: "Sources fiables", icon: ShieldCheck },
          ]}
        />
        <NavGroup label="Candidater" items={apply} />
        <NavGroup label="S'installer" items={[{ href: "/moves", label: "Installations", icon: Plane }]} />
        <NavGroup
          label="Réseau"
          items={[
            { href: "/companies", label: "Entreprises", icon: Building2 },
            { href: "/institutions", label: "Établissements", icon: GraduationCap },
            { href: "/contacts", label: "Contacts", icon: Users },
          ]}
        />
        <NavGroup
          label="Bilan"
          items={[
            { href: "/dashboard", label: "Tableau de bord", icon: LayoutDashboard },
            { href: "/analytics", label: "Statistiques", icon: BarChart3 },
          ]}
        />
      </SidebarContent>
      <SidebarFooter>
        {ai.available && ai.provider === "claude-code" && <ClaudeUsage />}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Corbeille">
              <Link href="/trash">
                <Trash2 />
                <span>Corbeille</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Paramètres">
              <Link href="/settings/general">
                <Settings />
                <span>Paramètres</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={ai.available ? "Assistant connecté" : "Assistant déconnecté : le connecter"}>
              <Link href="/settings/ai">
                <span className={cn("ml-1 size-2 shrink-0 rounded-full", ai.available ? "bg-success-500" : "bg-red-500")} aria-hidden />
                <span className="truncate text-xs text-faint">{ai.available ? "IA · connectée" : "IA · déconnectée"}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
