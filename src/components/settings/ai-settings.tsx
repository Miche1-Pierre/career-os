"use client";

import { useState } from "react";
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
  const { run, pending } = useAction();
  const [v, setV] = useState(value);
  const [o, setO] = useState(overview);
  const dirty = JSON.stringify(v) !== JSON.stringify(value);
  const active = o.active;
  const activeStatus = active === "none" ? null : o.providers[active];
  const [model, setModel] = useState(o.models[active] ?? "");
  const modelEditable = active === "claude-code" || active === "anthropic" || active === "codex" || active === "openai";

  return (
    <>
      <SettingsCard
        title="Assistant IA"
        description="Choisis l'assistant qui t'aide dans Career OS : le chat, l'import rapide, les analyses et l'import de CV. Un seul à la fois, et tu peux changer quand tu veux. Tout le reste de Career OS marche sans."
      >
        <AiProviderPicker initial={overview} onChange={(next) => (setO(next), setModel(next.models[next.active] ?? ""))} />
      </SettingsCard>

      <SettingsCard title="Réglages de l'assistant">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Langue des textes qu'il écrit">
            <Select value={v.outputLanguage} onValueChange={(l) => setV({ ...v, outputLanguage: l as AppSettings["ai"]["outputLanguage"] })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fr">Français</SelectItem>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="auto">La même que l&apos;offre ou le message</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {isClaude(active) && (
            <FormField label="Réponses du chat" hint="Le plus soigneux est plus fiable sur les longues demandes, mais consomme davantage ton abonnement ou ta clé.">
              <Select value={v.chatModel || "default"} onValueChange={(m) => setV({ ...v, chatModel: (m === "default" ? "" : m) as AppSettings["ai"]["chatModel"] })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Rapide</SelectItem>
                  <SelectItem value="opus">Le plus soigneux</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="auto" checked={v.autoAnalyzeCaptures} onCheckedChange={(b) => setV({ ...v, autoAnalyzeCaptures: b })} />
          <Label htmlFor="auto">Analyser tout de suite ce que j&apos;ajoute avec l&apos;import rapide</Label>
        </div>

        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1 copy-sm text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" /> Options avancées
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3 space-y-4 rounded-xl bg-muted-background p-3">
            {modelEditable ? (
              <FormField label="Modèle précis" hint="Laisse vide pour le choix de Career OS. À remplir seulement si tu connais le nom exact d'un modèle.">
                <div className="flex gap-2">
                  <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder={activeStatus?.model ?? ""} spellCheck={false} />
                  <Button variant="outline" disabled={pending || model === (o.models[active] ?? "")} onClick={() => void run(() => setProviderModelAction(active, model), { success: "Modèle enregistré", onSuccess: setO })}>
                    Enregistrer
                  </Button>
                </div>
              </FormField>
            ) : null}
            {isClaude(active) && (
              <FormField label="Réflexion" hint="Plus de réflexion donne des analyses plus fines, mais plus lentes.">
                <Select value={v.effort || "default"} onValueChange={(e) => setV({ ...v, effort: (e === "default" ? "" : e) as AppSettings["ai"]["effort"] })}>
                  <SelectTrigger className="w-full sm:w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Par défaut</SelectItem>
                    <SelectItem value="low">Légère</SelectItem>
                    <SelectItem value="medium">Moyenne</SelectItem>
                    <SelectItem value="high">Poussée</SelectItem>
                    <SelectItem value="xhigh">Très poussée</SelectItem>
                    <SelectItem value="max">Maximale</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            )}
            <p className="copy-xs text-muted-foreground">
              Pour piloter Career OS depuis Claude Code ou Codex dans un terminal, utilise l&apos;adresse indiquée dans Paramètres → Intégrations et API.
              {activeStatus ? ` En cours : ${activeStatus.label}${activeStatus.mode ? ` (${activeStatus.mode})` : ""}${activeStatus.model ? `, modèle ${activeStatus.model}` : ""}.` : ""}
            </p>
          </CollapsibleContent>
        </Collapsible>

        <div className="flex justify-end">
          <Button disabled={!dirty || pending} onClick={() => run(() => updateSettingsAction("ai", v), { success: "Réglages enregistrés" })}>
            {pending && <Loader2 className="animate-spin" />} Enregistrer
          </Button>
        </div>
      </SettingsCard>
    </>
  );
}
