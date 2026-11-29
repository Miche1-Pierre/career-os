"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { MarkdownEditor } from "@/components/app/markdown";
import { useAction } from "@/hooks/use-action";
import { updateOpportunityAction } from "@/app/actions/opportunities";
import type { OpportunityDetail } from "@/server/services/opportunities";

export function DetailNotes({ opp }: { opp: OpportunityDetail }) {
  const t = useTranslations("applications");
  const { run, pending } = useAction();
  const [notes, setNotes] = useState(opp.notes ?? "");
  const dirty = notes !== (opp.notes ?? "");
  return (
    <div className="space-y-3">
      <MarkdownEditor value={notes} onChange={setNotes} minRows={16} placeholder={t("notes.placeholder")} />
      <div className="flex items-center justify-between gap-2">
        {!notes && (
          <Button variant="ghost" size="sm" onClick={() => setNotes(t("notes.template"))}>
            {t("notes.useTemplate")}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="text-xs text-muted-foreground">{t("unsaved")}</span>}
          <Button size="sm" disabled={!dirty || pending} onClick={() => run(() => updateOpportunityAction(opp.id, { notes: notes || null }), { success: t("notes.saved") })}>
            {t("notes.save")}
          </Button>
        </div>
      </div>
    </div>
  );
}
