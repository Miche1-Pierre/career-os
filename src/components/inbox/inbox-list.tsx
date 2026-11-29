"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Archive, Bot, FileText, Globe, Inbox as InboxIcon, Plug, Sparkles, Trash2, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { ListIcon } from "@/components/app/sparkle";
import { useAppData } from "@/components/app/app-data";
import { useQuickImport } from "@/components/app/quick-import";
import { useConfirm } from "@/components/app/confirm";
import { useAction } from "@/hooks/use-action";
import { analyzeInboxAction, archiveInboxAction, deleteInboxAction } from "@/app/actions/inbox";
import { formatRelativeInstant } from "@/lib/dates";
import type { InboxKind, InboxStatus } from "@/lib/constants";
import { InboxKindBadge, InboxStatusBadge } from "./inbox-bits";
import { PipelineExplainer } from "./pipeline-steps";

export interface InboxListItem {
  id: string;
  status: InboxStatus;
  kind: InboxKind;
  title: string | null;
  sourceType: string;
  sourceUrl: string | null;
  fileName: string | null;
  preview: string;
  error: string | null;
  resultMeta: { provider?: string; model?: string | null; by?: string } | null;
  convertedType: string | null;
  convertedId: string | null;
  createdAt: string;
  isDemo: boolean;
}

const SOURCE_ICON: Record<string, React.ComponentType<{ className?: string }>> = { PASTE: Type, URL: Globe, FILE: FileText, MCP: Bot, API: Plug, EXTENSION: Globe, EMAIL: InboxIcon };

export function InboxList({ items, view }: { items: InboxListItem[]; view: "active" | "converted" | "archived" }) {
  const router = useRouter();
  const t = useTranslations("inbox");
  const locale = useLocale();
  const { ai } = useAppData();
  const quickImport = useQuickImport();
  const confirm = useConfirm();
  const { run } = useAction();
  const busy = items.some((i) => i.status === "QUEUED" || i.status === "PROCESSING");

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => router.refresh(), 2500);
    return () => clearInterval(timer);
  }, [busy, router]);

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        title={t("list.title")}
        description={t("list.description")}
        actions={
          <Button onClick={() => quickImport.open()}>
            <Sparkles /> {t("list.quickImport")}
          </Button>
        }
      />
      <Tabs value={view} onValueChange={(v) => router.push(v === "active" ? "/inbox" : `/inbox?view=${v}`)} className="mb-4">
        <TabsList>
          <TabsTrigger value="active">{t("list.tabs.active")}</TabsTrigger>
          <TabsTrigger value="converted">{t("list.tabs.converted")}</TabsTrigger>
          <TabsTrigger value="archived">{t("list.tabs.archived")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {view === "active" && !ai.available && items.some((i) => i.status === "NEW") && (
        <div className="mb-4 rounded-2xl bg-highlight-50 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <Bot className="size-4 text-highlight-500" /> {t("list.assistant.title")}
          </p>
          <p className="mt-1 text-muted-foreground">
            {t("list.assistant.description")}{" "}
            <Link href="/settings/ai" className="font-medium text-highlight-600 hover:underline">
              {t("list.assistant.action")}
            </Link>
          </p>
        </div>
      )}
      {items.length === 0 ? (
        view === "active" ? (
          <EmptyState icon={InboxIcon} title={t("list.empty.title")} description={t("list.empty.description")}>
            <PipelineExplainer className="mb-2 w-full grid-cols-2 sm:grid-cols-2" />
            <Button variant="highlight" onClick={() => quickImport.open()}>
              <Sparkles /> {t("list.quickImport")}
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={InboxIcon} title={view === "converted" ? t("list.emptyConverted.title") : t("list.emptyArchived.title")} description={view === "converted" ? t("list.emptyConverted.description") : t("list.emptyArchived.description")}>
            <Button variant="outline" onClick={() => router.push("/inbox")}>
              {t("list.backToInbox")}
            </Button>
          </EmptyState>
        )
      ) : (
        <ul className="surface-list">
          {items.map((item) => {
            const Icon = SOURCE_ICON[item.sourceType] ?? Type;
            const href = `/inbox/${item.id}`;
            const busy = item.status === "QUEUED" || item.status === "PROCESSING";
            return (
              <li key={item.id} className="group flex items-start gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-muted-background">
                <ListIcon icon={Icon} tone={item.status === "READY" ? "success" : item.status === "FAILED" ? "warning" : item.status === "QUEUED" || item.status === "PROCESSING" ? "highlight" : undefined} />
                <Link href={href} className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{item.title || t("untitled")}</span>
                    <InboxKindBadge kind={item.kind} />
                    <InboxStatusBadge status={item.status} />
                    {item.isDemo && <span className="rounded-md bg-info-50 px-1 text-[10px] font-medium text-info-800">{t("list.demo")}</span>}
                  </div>
                  <p className="mt-1 line-clamp-2 copy-sm text-muted-foreground">{item.status === "FAILED" && item.error ? item.error : item.preview}</p>
                  <p className="mt-1.5 text-xs text-faint">
                    {formatRelativeInstant(item.createdAt, new Date(), locale)}
                    {item.fileName ? ` · ${item.fileName}` : item.sourceUrl ? ` · ${item.sourceUrl.replace(/^https?:\/\//, "").slice(0, 60)}` : ""}
                    {item.resultMeta?.by ? ` · ${t("list.analyzedBy", { by: item.resultMeta.by === "CLAUDE" ? t("list.claude") : t("ai") })}` : ""}
                  </p>
                </Link>
                <div className="flex shrink-0 items-center gap-1">
                  {(item.status === "NEW" || item.status === "FAILED") && ai.available && (
                    <Button size="xs" variant="outline" onClick={() => run(() => analyzeInboxAction(item.id), { success: t("analysisStarted") })}>
                      <Sparkles /> {t("analyze")}
                    </Button>
                  )}
                  {!busy && (
                    <Button size="xs" variant={item.status === "READY" ? "default" : "outline"} asChild>
                      <Link href={href}>{item.status === "READY" ? t("list.review") : item.status === "CONVERTED" ? t("list.open") : t("list.sort")}</Link>
                    </Button>
                  )}
                  {view !== "archived" && (
                    <Button size="icon-xs" variant="ghost-secondary" aria-label={t("archive")} onClick={() => run(() => archiveInboxAction(item.id), { success: t("archived") })}>
                      <Archive />
                    </Button>
                  )}
                  <Button
                    size="icon-xs"
                    variant="ghost-secondary"
                    aria-label={t("delete")}
                    onClick={async () => {
                      if (await confirm({ title: t("list.deleteConfirm.title"), description: t("list.deleteConfirm.description"), destructive: true, confirmLabel: t("delete") }))
                        run(() => deleteInboxAction(item.id), { success: t("deleted") });
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </PageContainer>
  );
}
