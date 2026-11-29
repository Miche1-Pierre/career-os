"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { updateSettingsAction } from "@/app/actions/settings";
import { setProviderModelAction } from "@/app/actions/ai";
import type { AppSettings } from "@/lib/settings-schema";
import type { AiOverview } from "@/server/ai/overview";
import { SettingsCard } from "./settings-shell";
import { AiProviderPicker } from "./ai-providers";

const isClaude = (id: string) => id === "claude-code" || id === "anthropic";

export function AiSettings({ value, overview }: { value: AppSettings["ai"]; overview: AiOverview }) {
  const t = useTranslations("settings.ai");
  const tc = useTranslations("common");
  const { run, pending } = useAction();
  const [v, setV] = useState(value);
  const [o, setO] = useState(overview);
  const dirty = JSON.stringify(v) !== JSON.stringify(value);
  const active = o.active;
  const activeStatus = active === "none" ? null : o.providers[active];
  const [model, setModel] = useState(o.models[active] ?? "");
  const modelEditable = active === "claude-code" || active === "anthropic" || active === "codex" || active === "openai";
  const currentName = activeStatus ? (activeStatus.mode ? t("nameWithMode", { name: activeStatus.label, mode: activeStatus.mode }) : activeStatus.label) : null;

  return (
    <>
      <SettingsCard
        title={t("title")}
        description={t("description")}
      >
        <AiProviderPicker initial={overview} onChange={(next) => (setO(next), setModel(next.models[next.active] ?? ""))} />
      </SettingsCard>

      <SettingsCard title={t("settingsTitle")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("outputLanguage")}>
            <Select value={v.outputLanguage} onValueChange={(l) => setV({ ...v, outputLanguage: l as AppSettings["ai"]["outputLanguage"] })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fr" lang="fr">
                  {t("langFr")}
                </SelectItem>
                <SelectItem value="en" lang="en">
                  {t("langEn")}
                </SelectItem>
                <SelectItem value="auto">{t("langAuto")}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {isClaude(active) && (
            <FormField label={t("chatModel")} hint={t("chatModelHint")}>
              <Select value={v.chatModel || "default"} onValueChange={(m) => setV({ ...v, chatModel: (m === "default" ? "" : m) as AppSettings["ai"]["chatModel"] })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">{t("fast")}</SelectItem>
                  <SelectItem value="opus">{t("careful")}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="auto" checked={v.autoAnalyzeCaptures} onCheckedChange={(b) => setV({ ...v, autoAnalyzeCaptures: b })} />
          <Label htmlFor="auto">{t("autoAnalyze")}</Label>
        </div>

        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1 copy-sm text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" /> {t("advanced")}
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3 space-y-4 rounded-xl bg-muted-background p-3">
            {modelEditable ? (
              <FormField label={t("model")} hint={t("modelHint")}>
                <div className="flex gap-2">
                  <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder={activeStatus?.model ?? ""} spellCheck={false} />
                  <Button variant="outline" disabled={pending || model === (o.models[active] ?? "")} onClick={() => void run(() => setProviderModelAction(active, model), { success: t("modelSaved"), onSuccess: setO })}>
                    {tc("save")}
                  </Button>
                </div>
              </FormField>
            ) : null}
            {isClaude(active) && (
              <FormField label={t("effort")} hint={t("effortHint")}>
                <Select value={v.effort || "default"} onValueChange={(e) => setV({ ...v, effort: (e === "default" ? "" : e) as AppSettings["ai"]["effort"] })}>
                  <SelectTrigger className="w-full sm:w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["default", "low", "medium", "high", "xhigh", "max"] as const).map((level) => (
                      <SelectItem key={level} value={level}>
                        {t(`effortLevels.${level}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}
            <p className="copy-xs text-muted-foreground">
              {t("terminal")}
              {currentName ? ` ${activeStatus?.model ? t("currentWithModel", { name: currentName, model: activeStatus.model }) : t("current", { name: currentName })}` : ""}
            </p>
          </CollapsibleContent>
        </Collapsible>

        <div className="flex justify-end">
          <Button disabled={!dirty || pending} onClick={() => run(() => updateSettingsAction("ai", v), { success: t("saved") })}>
            {pending && <Loader2 className="animate-spin" />} {tc("save")}
          </Button>
        </div>
      </SettingsCard>
    </>
  );
}
