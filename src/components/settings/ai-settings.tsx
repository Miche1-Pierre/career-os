"use client";

import { useState } from "react";
import { Bot, CheckCircle2, FlaskConical, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { testAiAction, updateSettingsAction } from "@/app/actions/settings";
import type { AppSettings } from "@/lib/settings-schema";
import type { AIStatus } from "@/server/ai";
import { SettingsCard } from "./settings-shell";
import { ApiKeyField } from "@/components/app/api-key-field";
import { cn } from "@/lib/utils";
import { CodeBlock } from "./code-block";

export function AiSettings({ value, status, prompts, appUrl }: { value: AppSettings["ai"]; status: AIStatus; prompts: string[]; appUrl: string }) {
  const { run, pending } = useAction();
  const [v, setV] = useState(value);
  const [live, setLive] = useState(status);
  const dirty = JSON.stringify(v) !== JSON.stringify(value);
  return (
    <>
      <SettingsCard title="Connecter Claude" description="Colle une clé API Claude : le chat, les recherches et les analyses l’utilisent aussitôt. Sans clé, Career OS passe par Claude Code s’il est connecté sur cet ordinateur.">
        <ApiKeyField status={live} onChange={setLive} />
      </SettingsCard>

      <SettingsCard title="IA intégrée" description="Utilisée par l’import rapide, l’analyse, les questions à l’IA et l’import de CV. Tout le reste de Career OS est déterministe et fonctionne sans IA.">
        <div className={cn("flex items-start gap-3 rounded-lg border p-3", live.available ? "border-transparent bg-emerald-50 dark:bg-emerald-950" : "bg-muted-background")}>
          {live.available ? <CheckCircle2 className="mt-0.5 size-5 text-emerald-700" /> : <XCircle className="mt-0.5 size-5 text-muted-foreground" />}
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">
              {live.provider}
              {live.mode ? ` · ${live.mode}` : ""} — {live.available ? "disponible" : "indisponible"}
            </p>
            <p className="break-words text-muted-foreground">{live.detail}</p>
            {live.setup && <p className="mt-1 text-xs break-words">{live.setup}</p>}
            {live.model && <p className="mt-1 text-xs text-muted-foreground">Modèle : {live.model}</p>}
          </div>
          <Button size="sm" variant="outline" onClick={() => run(() => testAiAction(), { onSuccess: (s) => (setLive(s), toast[s.available ? "success" : "error"](s.available ? "IA joignable" : s.detail)) })} disabled={pending} className="shrink-0">
            <FlaskConical /> Tester
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Modèle (remplacement)" hint="Vide = AI_MODEL du fichier .env (opus, sonnet, haiku ou un identifiant complet)">
            <Input value={v.model} onChange={(e) => setV({ ...v, model: e.target.value.trim() })} placeholder="opus" />
          </FormField>
          <FormField label="Effort">
            <Select value={v.effort || "default"} onValueChange={(e) => setV({ ...v, effort: (e === "default" ? "" : e) as AppSettings["ai"]["effort"] })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["default", "low", "medium", "high", "xhigh", "max"].map((e) => (
                  <SelectItem key={e} value={e}>
                    {e === "default" ? "Par défaut" : e}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Assistant du chat" hint="Le plus soigneux est plus fiable sur les longues demandes, mais consomme davantage de ton quota ou de ta clé.">
            <Select value={v.chatModel || "default"} onValueChange={(m) => setV({ ...v, chatModel: (m === "default" ? "" : m) as AppSettings["ai"]["chatModel"] })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">Rapide (par défaut)</SelectItem>
                <SelectItem value="opus">Le plus soigneux</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Langue des textes générés">
            <Select value={v.outputLanguage} onValueChange={(l) => setV({ ...v, outputLanguage: l as AppSettings["ai"]["outputLanguage"] })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fr">Français</SelectItem>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="auto">Identique à la source</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="auto" checked={v.autoAnalyzeCaptures} onCheckedChange={(b) => setV({ ...v, autoAnalyzeCaptures: b })} />
          <Label htmlFor="auto">Analyser automatiquement les captures après un import rapide</Label>
        </div>
        <div className="flex justify-end">
          <Button disabled={!dirty || pending} onClick={() => run(() => updateSettingsAction("ai", v), { success: "Paramètres enregistrés" })}>
            Enregistrer
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard title="Activer l’IA intégrée avec votre abonnement Claude" description="Choisissez une option, puis redémarrez : docker compose up -d">
        <div className="space-y-4 text-sm">
          <div>
            <p className="font-medium">Option A — Claude Code dans Docker (recommandé)</p>
            <p className="mb-1.5 text-xs text-muted-foreground">Crée un jeton longue durée pour votre abonnement, utilisé uniquement par ce conteneur.</p>
            <CodeBlock>{"claude setup-token\n# puis dans C:\\Candidature\\.env :\nCLAUDE_CODE_OAUTH_TOKEN=<le jeton>\n\ndocker compose up -d"}</CodeBlock>
          </div>
          <div>
            <p className="font-medium">Option B — Pont hôte (sans jeton)</p>
            <p className="mb-1.5 text-xs text-muted-foreground">Utilise le Claude Code déjà connecté sur votre PC. Laissez la fenêtre ouverte.</p>
            <CodeBlock>{"cd C:\\Candidature\nnpm run bridge"}</CodeBlock>
          </div>
          <div>
            <p className="font-medium">Option C — Clé API Claude</p>
            <p className="text-xs text-muted-foreground">Collez-la dans « Connecter Claude » en haut de cette page : rien à redémarrer.</p>
          </div>
          <div>
            <p className="font-medium">Option D — API compatible OpenAI ou LLM local (Ollama, LM Studio…)</p>
            <CodeBlock>{"AI_PROVIDER=openai\nOPENAI_BASE_URL=http://host.docker.internal:11434/v1\nOPENAI_MODEL=qwen3:14b"}</CodeBlock>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard title="Claude Code comme opérateur (MCP)" description="Fonctionne sans aucune configuration : Claude Code lit et met à jour Career OS grâce à une quarantaine d’outils.">
        <p className="text-sm">
          <Bot className="mr-1 inline size-4" /> Ouvrez Claude Code dans <code className="rounded bg-muted px-1">C:\Candidature</code> (il détecte <code className="rounded bg-muted px-1">.mcp.json</code> et vous demande d’approuver le serveur <b>career-os</b>), puis parlez-lui naturellement :
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>“Ajoute cette offre : [annonce collée]” · “Importe cette formation : https://…”</li>
          <li>“Traite mon inbox Career OS”</li>
          <li>“Qu&apos;est-ce que je dois faire aujourd&apos;hui ?” · “Rédige la relance pour Roche”</li>
          <li>“J&apos;ai envoyé ma candidature à Siemens aujourd&apos;hui” · “Ajoute un entretien avec Jean mardi à 14h”</li>
          <li>“Prépare mon entretien technique chez Zefir” · “Lis mon CV et remplis mon profil”</li>
        </ul>
        <CodeBlock>{`{\n  "mcpServers": {\n    "career-os": { "type": "http", "url": "${appUrl}/api/mcp" }\n  }\n}`}</CodeBlock>
        <p className="text-xs break-words text-muted-foreground">Ou ajoutez-le une fois pour tous vos projets : claude mcp add --transport http career-os {appUrl}/api/mcp</p>
      </SettingsCard>

      <SettingsCard title="Prompts" description="Prompts internes versionnés : la version est enregistrée avec chaque résultat de l’IA.">
        <div className="flex flex-wrap gap-2">
          {prompts.map((p) => (
            <code key={p} className="rounded bg-muted px-2 py-1 text-xs">
              {p}
            </code>
          ))}
        </div>
      </SettingsCard>
    </>
  );
}
