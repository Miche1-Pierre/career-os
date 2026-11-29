"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { ListChecks, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DueBadge } from "@/components/app/badges";
import { SectionHeader } from "@/components/app/sparkle";
import { useAppData } from "@/components/app/app-data";
import { useAction } from "@/hooks/use-action";
import { createTaskAction, updateTaskAction } from "@/app/actions/opportunities";
import { addDays } from "@/lib/dates";
import type { TaskListItem } from "@/server/services/tasks";
import { cn } from "@/lib/utils";

/** Right-hand task list of the Today page: quick add, tick, link to the application. */
export function TasksPanel({ tasks }: { tasks: TaskListItem[] }) {
  const t = useTranslations("today.tasks");
  const { today } = useAppData();
  const { run, pending } = useAction();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<string | null>(today);
  const visible = tasks.filter((task) => !task.opportunityClosed && (task.dueDate || !task.opportunityId)).slice(0, 40);

  const add = () => {
    if (!title.trim()) return;
    run(() => createTaskAction({ title: title.trim(), dueDate: due, opportunityId: null, kind: "TODO" }), { success: t("added"), onSuccess: () => setTitle("") });
  };

  return (
    <div className="space-y-3">
      <SectionHeader
        title={t("title")}
        icon={ListChecks}
        count={visible.length}
        action={
          <Button variant="link" size="sm" asChild>
            <Link href="/tasks">{t("all")}</Link>
          </Button>
        }
      />
      <div className="space-y-2 rounded-2xl border border-border bg-background p-2">
        <div className="flex gap-1.5">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder={t("newPlaceholder")} className="h-8" aria-label={t("newAria")} />
          <Button size="icon-sm" variant="outline" onClick={add} disabled={!title.trim() || pending} aria-label={t("addAria")}>
            <Plus />
          </Button>
        </div>
        <div className="flex flex-wrap gap-1">
          {(
            [
              ["today", today],
              ["tomorrow", addDays(today, 1)],
              ["nextWeek", addDays(today, 7)],
              ["noDate", null],
            ] as const
          ).map(([key, value]) => (
            <Button key={key} size="xs" variant={due === value ? "secondary" : "ghost"} onClick={() => setDue(value)}>
              {t(key)}
            </Button>
          ))}
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="copy-sm text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-border bg-background">
          {visible.map((task) => (
            <li key={task.id} className="flex items-start gap-2.5 border-b border-separator px-3 py-2 last:border-0">
              <Checkbox className="mt-0.5" checked={task.done} onCheckedChange={(v) => run(() => updateTaskAction(task.id, { done: !!v }), { success: v ? t("done") : undefined })} aria-label={task.title} />
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm leading-snug", task.done && "text-muted-foreground line-through")}>{task.title}</p>
                {task.opportunityId && (
                  <Link href={`/applications/${task.opportunityId}?tab=checklist`} className="block truncate text-xs text-muted-foreground hover:underline">
                    {task.organizationName ?? task.opportunityTitle}
                  </Link>
                )}
              </div>
              {task.dueDate && !task.done && <DueBadge date={task.dueDate} className="shrink-0" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
