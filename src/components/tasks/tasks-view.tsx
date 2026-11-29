"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ListChecks, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { DueBadge } from "@/components/app/badges";
import { DateInput } from "@/components/app/fields";
import { EntityCombobox, type ComboOption } from "@/components/app/entity-combobox";
import { EmptyState } from "@/components/app/empty-state";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { createTaskAction, deleteTaskAction, updateTaskAction } from "@/app/actions/opportunities";
import { addDays } from "@/lib/dates";
import type { TaskListItem } from "@/server/services/tasks";
import { cn } from "@/lib/utils";

export function TasksView({ tasks, showDone, opportunities, autoFocus }: { tasks: TaskListItem[]; showDone: boolean; opportunities: ComboOption[]; autoFocus?: boolean }) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const { today } = useAppData();
  const { run } = useAction();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<string | null>(null);
  const [opp, setOpp] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  const [includeClosed, setIncludeClosed] = useState(false);
  const [includeChecklists, setIncludeChecklists] = useState(false);

  const visible = tasks.filter((task) => (includeClosed || !task.opportunityClosed) && (includeChecklists || task.dueDate || !task.opportunityId || showDone));
  const groups: { key: string; title: string; items: TaskListItem[]; tone?: string }[] = showDone
    ? [{ key: "done", title: t("groups.done"), items: visible }]
    : [
        { key: "overdue", title: t("groups.overdue"), items: visible.filter((task) => task.dueDate && task.dueDate < today), tone: "text-warning-600" },
        { key: "today", title: t("groups.today"), items: visible.filter((task) => task.dueDate === today) },
        { key: "week", title: t("groups.week"), items: visible.filter((task) => task.dueDate && task.dueDate > today && task.dueDate <= addDays(today, 7)) },
        { key: "later", title: t("groups.later"), items: visible.filter((task) => task.dueDate && task.dueDate > addDays(today, 7)) },
        { key: "nodate", title: t("groups.nodate"), items: visible.filter((task) => !task.dueDate) },
      ];

  const add = () => {
    if (!title.trim()) return;
    run(() => createTaskAction({ title: title.trim(), dueDate: due, opportunityId: opp.id, kind: "TODO" }), {
      success: t("added"),
      onSuccess: () => {
        setTitle("");
        setDue(null);
      },
    });
  };

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader title={t("title")} description={t("description")} />
      <div className="mb-4 surface p-3">
        <div className="flex flex-col gap-2 md:flex-row">
          <Input id="new-task" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder={t("newPlaceholder")} autoFocus={autoFocus} />
          <DateInput value={due} onChange={setDue} className="md:w-40" />
          <div className="md:w-72">
            <EntityCombobox options={opportunities} value={opp} onChange={setOpp} placeholder={t("linkPlaceholder")} allowCreate={false} />
          </div>
          <Button onClick={add} disabled={!title.trim()}>
            <Plus /> {tc("add")}
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {(
            [
              ["today", today],
              ["tomorrow", addDays(today, 1)],
              ["in3", addDays(today, 3)],
              ["nextWeek", addDays(today, 7)],
            ] as const
          ).map(([key, value]) => (
            <Button key={key} size="xs" variant={due === value ? "secondary" : "ghost"} onClick={() => setDue(value)}>
              {t(`quick.${key}`)}
            </Button>
          ))}
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Tabs value={showDone ? "done" : "open"} onValueChange={(v) => router.push(v === "done" ? "/tasks?show=done" : "/tasks")}>
          <TabsList>
            <TabsTrigger value="open">{t("tabs.open")}</TabsTrigger>
            <TabsTrigger value="done">{t("tabs.done")}</TabsTrigger>
          </TabsList>
        </Tabs>
        {!showDone && (
          <div className="flex items-center gap-2">
            <Switch id="chk" size="sm" checked={includeChecklists} onCheckedChange={setIncludeChecklists} />
            <Label htmlFor="chk" className="text-xs text-muted-foreground">
              {t("includeChecklists")}
            </Label>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Switch id="closed-t" size="sm" checked={includeClosed} onCheckedChange={setIncludeClosed} />
          <Label htmlFor="closed-t" className="text-xs text-muted-foreground">
            {t("includeClosed")}
          </Label>
        </div>
      </div>
      {visible.length === 0 ? (
        showDone ? (
          <EmptyState icon={ListChecks} title={t("emptyDoneTitle")} description={t("emptyDoneDescription")}>
            <Button variant="outline" onClick={() => router.push("/tasks")}>
              {t("seeOpen")}
            </Button>
          </EmptyState>
        ) : (
          <EmptyState icon={ListChecks} title={t("emptyOpenTitle")} description={t("emptyOpenDescription")}>
            <Button variant="outline" onClick={() => document.getElementById("new-task")?.focus()}>
              <Plus /> {t("addTask")}
            </Button>
          </EmptyState>
        )
      ) : (
        <div className="space-y-5">
          {groups
            .filter((g) => g.items.length)
            .map((g) => (
              <section key={g.key} className="space-y-1.5">
                <h2 className={cn("heading-sm text-foreground", g.tone)}>
                  {g.title} <span className="font-normal">({g.items.length})</span>
                </h2>
                <ul className="surface-list">
                  {g.items.map((task) => (
                    <li key={task.id} className="group flex items-center gap-3 px-3 py-2">
                      <Checkbox checked={task.done} onCheckedChange={(v) => run(() => updateTaskAction(task.id, { done: !!v }))} aria-label={task.title} />
                      <div className="min-w-0 flex-1">
                        <p className={cn("truncate text-sm", task.done && "text-muted-foreground line-through")}>{task.title}</p>
                        {task.opportunityId && (
                          <Link href={`/applications/${task.opportunityId}?tab=checklist`} className="block truncate text-xs text-muted-foreground hover:underline">
                            {task.organizationName ? `${task.organizationName} — ` : ""}
                            {task.opportunityTitle}
                          </Link>
                        )}
                      </div>
                      {task.origin === "RULE" && <span className="hidden text-[10px] text-muted-foreground sm:inline">{t("auto")}</span>}
                      {task.dueDate && !task.done && <DueBadge date={task.dueDate} />}
                      <button type="button" className="opacity-0 group-hover:opacity-100" onClick={() => run(() => deleteTaskAction(task.id), { success: t("deleted") })} aria-label={t("deleteAria")}>
                        <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        </div>
      )}
    </PageContainer>
  );
}
