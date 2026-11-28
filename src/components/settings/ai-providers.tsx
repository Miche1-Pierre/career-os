"use client";

/**
 * Choose and connect the assistant, in one or two clicks: Claude, ChatGPT, Ollama or another compatible service.
 * Used in Settings → Assistant IA and, compact, in the welcome wizard. The app does the setup itself: it opens the
 * installer or the sign-in window of Claude Code / Codex, checks keys with the provider, lists Ollama's models.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, CheckCircle2, Cpu, Download, ExternalLink, FlaskConical, KeyRound, Loader2, LogIn, Plug, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction } from "@/hooks/use-action";
import {
  activateProviderAction,
  aiOverviewAction,
  connectKeyAction,
  connectOllamaAction,
  connectServiceAction,
  disconnectProviderAction,
  installCliAction,
  listServiceModelsAction,
  loginCliAction,
  testProviderAction,
} from "@/app/actions/ai";
import type { AiOverview } from "@/server/ai/overview";
import type { AIStatus } from "@/server/ai/providers/types";
import type { ProviderId } from "@/server/ai/connection";
import { cn } from "@/lib/utils";

const KEY_PAGES = { anthropic: "https://console.anthropic.com/settings/keys", openai: "https://platform.openai.com/api-keys" } as const;
const OLLAMA_DOWNLOAD_URL = "https://ollama.com/download";

type Family = "claude" | "chatgpt";
const FAMILY = {
  claude: { sub: "claude-code", key: "anthropic", cli: "claude-code", title: "Claude", by: "par Anthropic", program: "Claude Code", subLabel: "Avec mon abonnement Claude (Pro ou Max)", keyPrefix: "sk-ant-", icon: Sparkles },
  chatgpt: { sub: "codex", key: "openai", cli: "codex", title: "ChatGPT", by: "par OpenAI", program: "Codex", subLabel: "Avec mon abonnement ChatGPT", keyPrefix: "sk-", icon: Bot },
} as const;

const SERVICES = [
  { id: "lmstudio", name: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1", key: false },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", key: true },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", key: true },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", key: true },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", key: true },
  { id: "other", name: "Autre service", baseUrl: "", key: true },
] as const;

/** The assistant in use: chosen in the app, or the installation default when it works. */
const inUse = (o: AiOverview, id: ProviderId) => o.active === id && (o.chosen || Boolean(o.providers[id as keyof AiOverview["providers"]]?.available));

/** Polls the state while a window opened by the app (install, sign-in) is in use. */
function useWaitFor(onOverview: (o: AiOverview) => void) {
  const [waiting, setWaiting] = useState<{ provider: ProviderId; until: "installed" | "signedIn" } | null>(null);
  const started = useRef(0);
  useEffect(() => {
    if (!waiting) return;
    started.current = Date.now();
    const id = setInterval(async () => {
      const result = await aiOverviewAction().catch(() => null);
      if (!result?.ok) return;
      onOverview(result.data);
      const status = result.data.providers[waiting.provider as keyof AiOverview["providers"]];
      const reached = waiting.until === "installed" ? status?.installed : status?.available;
      if (reached || Date.now() - started.current > 5 * 60_000) {
        if (reached) toast.success(waiting.until === "installed" ? `${status.label} est installé` : `${status.label} est connecté`);
        setWaiting(null);
      }
    }, 4000);
    return () => clearInterval(id);
  }, [waiting, onOverview]);
  return { waiting, setWaiting };
}

function StatusDot({ tone }: { tone: "ok" | "todo" | "off" }) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", tone === "ok" ? "bg-success-500" : tone === "todo" ? "bg-warning-500" : "bg-muted-foreground/40")} aria-hidden />;
}

function ProviderCard({
  icon: Icon,
  title,
  subtitle,
  active,
  compact,
  children,
  footer,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  active: boolean;
  compact?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-2xl border bg-background", active ? "border-highlight-500 ring-1 ring-highlight-500/25" : "border-border", compact ? "p-3.5" : "p-4")}>
      <div className="flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", active ? "bg-highlight-50 text-highlight-600 dark:bg-highlight-950/40" : "bg-muted-background text-muted-foreground")}>
          <Icon className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="heading-sm text-foreground">{title}</h3>
            {active && (
              <span className="inline-flex h-5 items-center gap-1 rounded-[7px] bg-success-50 px-1.5 label-xs text-success-700">
                <CheckCircle2 className="size-3" /> Utilisé par Career OS
              </span>
            )}
          </div>
          <p className="copy-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      <div className="mt-3 space-y-3">{children}</div>
      {footer && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-separator pt-3">{footer}</div>}
    </section>
  );
}

function StateLine({ status, okText }: { status: AIStatus; okText?: string }) {
  const tone = status.available ? "ok" : status.installed || status.apiKey ? "todo" : "off";
  return (
    <p className="flex items-start gap-2 copy-sm text-foreground">
      <span className="mt-1.5">
        <StatusDot tone={tone} />
      </span>
      <span className="min-w-0">
        {status.available && okText ? okText : status.detail}
        {!status.available && status.setup && <span className="block copy-xs text-muted-foreground">{status.setup}</span>}
      </span>
    </p>
  );
}

function KeyForm({ provider, label, prefix, onDone }: { provider: "anthropic" | "openai"; label: string; prefix: string; onDone: (o: AiOverview) => void }) {
  const { run, pending } = useAction();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!value.trim()) return;
          setError(null);
          void run(() => connectKeyAction(provider, value), {
            success: `${label} est connecté`,
            onSuccess: (o) => (setValue(""), onDone(o)),
            onError: setError,
          });
        }}
      >
        <div className="relative min-w-0 flex-1">
          <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(e) => (setValue(e.target.value), setError(null))}
            placeholder={`Colle ta clé (${prefix}…)`}
            aria-label={`Clé ${label}`}
            aria-invalid={Boolean(error)}
            className="pl-9"
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending || !value.trim()}>
          {pending && <Loader2 className="animate-spin" />} Connecter
        </Button>
      </form>
      {error && <p className="copy-xs text-destructive">{error}</p>}
      <p className="copy-xs text-muted-foreground">
        Pas encore de clé ?{" "}
        <a className="inline-flex items-center gap-1 font-medium text-highlight-600 hover:underline" href={KEY_PAGES[provider]} target="_blank" rel="noopener noreferrer">
          Crée-la sur le site {provider === "anthropic" ? "d'Anthropic" : "d'OpenAI"} <ExternalLink className="size-3" />
        </a>
        . Elle est payante à l&apos;usage et reste sur cet ordinateur.
      </p>
    </div>
  );
}

/** Test and disconnect, shown on the active assistant. */
function ActiveFooter({ provider, label, onDone }: { provider: ProviderId; label: string; onDone: (o: AiOverview) => void }) {
  const { run, pending } = useAction();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          setResult(null);
          void run(() => testProviderAction(provider), { onSuccess: (r) => (setResult(r), toast[r.ok ? "success" : "error"](r.message)) });
        }}
      >
        {pending ? <Loader2 className="animate-spin" /> : <FlaskConical />} Tester
      </Button>
      {confirm ? (
        <>
          <span className="copy-xs text-muted-foreground">{provider === "anthropic" || provider === "openai" || provider === "compatible" ? "La clé sera oubliée sur cet ordinateur." : `${label} ne sera plus utilisé.`}</span>
          <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
            Annuler
          </Button>
          <Button size="sm" variant="destructive" disabled={pending} onClick={() => void run(() => disconnectProviderAction(provider), { success: "Assistant déconnecté", onSuccess: (o) => (setConfirm(false), onDone(o)) })}>
            Déconnecter
          </Button>
        </>
      ) : (
        <Button size="sm" variant="ghost-secondary" onClick={() => setConfirm(true)}>
          Déconnecter
        </Button>
      )}
      {result && <p className={cn("basis-full copy-xs", result.ok ? "text-success-700" : "text-destructive")}>{result.message}</p>}
    </>
  );
}

function SubscriptionSteps({ family, o, onDone, waitFor }: { family: Family; o: AiOverview; onDone: (o: AiOverview) => void; waitFor: ReturnType<typeof useWaitFor> }) {
  const f = FAMILY[family];
  const status = o.providers[f.sub];
  const { run, pending } = useAction();
  const waiting = waitFor.waiting?.provider === f.sub ? waitFor.waiting.until : null;
  const check = () => void run(() => aiOverviewAction(), { onSuccess: onDone });

  if (status.available) {
    if (inUse(o, f.sub)) return null;
    return (
      <Button size="sm" variant="outline" disabled={pending} onClick={() => void run(() => activateProviderAction(f.sub), { success: `${f.title} est connecté`, onSuccess: onDone })}>
        {pending && <Loader2 className="animate-spin" />} Utiliser {f.title}
      </Button>
    );
  }
  if (status.install) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              void run(() => installCliAction(f.cli), {
                onSuccess: (r) => {
                  if (r.started) waitFor.setWaiting({ provider: f.sub, until: "installed" });
                  else window.open(r.url, "_blank", "noopener,noreferrer");
                },
              })
            }
          >
            <Download /> Installer {f.program}
          </Button>
          {waiting && (
            <Button size="sm" variant="ghost-secondary" disabled={pending} onClick={check}>
              <RefreshCw /> Vérifier
            </Button>
          )}
        </div>
        {waiting && <p className="flex items-center gap-1.5 copy-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Une fenêtre s&apos;est ouverte : accepte les conditions et attends la fin. Career OS le voit tout seul.</p>}
      </div>
    );
  }
  if (status.login) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={pending} onClick={() => void run(() => loginCliAction(f.cli), { onSuccess: (r) => (r.started ? waitFor.setWaiting({ provider: f.sub, until: "signedIn" }) : toast.error("Impossible d'ouvrir la fenêtre de connexion sur cet ordinateur.")) })}>
            <LogIn /> Se connecter
          </Button>
          {waiting && (
            <Button size="sm" variant="ghost-secondary" disabled={pending} onClick={check}>
              <RefreshCw /> Vérifier
            </Button>
          )}
        </div>
        {waiting && <p className="flex items-center gap-1.5 copy-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Connecte-toi dans la page qui s&apos;est ouverte. Career OS voit la connexion tout seul.</p>}
      </div>
    );
  }
  return (
    <Button size="sm" variant="ghost-secondary" disabled={pending} onClick={check}>
      <RefreshCw /> Vérifier
    </Button>
  );
}

function FamilyCard({ family, o, onDone, compact, waitFor }: { family: Family; o: AiOverview; onDone: (o: AiOverview) => void; compact?: boolean; waitFor: ReturnType<typeof useWaitFor> }) {
  const f = FAMILY[family];
  const sub = o.providers[f.sub];
  const key = o.providers[f.key];
  const activeId = inUse(o, f.sub) ? f.sub : inUse(o, f.key) ? f.key : null;
  // Opens on what is in use, else on what is already set up, else on the subscription.
  const [mode, setMode] = useState<"sub" | "key">(activeId === f.key || (!sub.installed && key.available) ? "key" : "sub");
  const { run, pending } = useAction();
  const shown = mode === "sub" ? sub : key;
  return (
    <ProviderCard
      icon={f.icon}
      title={f.title}
      subtitle={f.by}
      active={Boolean(activeId)}
      compact={compact}
      footer={activeId ? <ActiveFooter provider={activeId} label={f.title} onDone={onDone} /> : undefined}
    >
      <div className="grid gap-1.5 sm:grid-cols-2" role="radiogroup" aria-label={`Comment utiliser ${f.title}`}>
        {(
          [
            ["sub", compact ? "Avec mon abonnement" : f.subLabel],
            ["key", "Avec une clé"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className={cn("rounded-xl border px-3 py-2 text-left copy-sm transition-colors", mode === value ? "border-highlight-500 bg-highlight-50/60 text-foreground dark:bg-highlight-950/30" : "border-border text-muted-foreground hover:bg-hover")}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "sub" ? (
        <>
          <StateLine status={sub} />
          <SubscriptionSteps family={family} o={o} onDone={onDone} waitFor={waitFor} />
        </>
      ) : key.apiKey ? (
        <div className="space-y-2">
          <StateLine status={key} okText={`Clé enregistrée sur cet ordinateur (${key.apiKey.hint ?? "…"}).`} />
          {!inUse(o, f.key) && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={pending} onClick={() => void run(() => activateProviderAction(f.key), { success: `${f.title} est connecté`, onSuccess: onDone })}>
                Utiliser cette clé
              </Button>
            </div>
          )}
          {!inUse(o, f.key) && <KeyForm provider={f.key} label={f.title} prefix={f.keyPrefix} onDone={onDone} />}
        </div>
      ) : (
        <KeyForm provider={f.key} label={f.title} prefix={f.keyPrefix} onDone={onDone} />
      )}
      {mode === "key" && !shown.webSearch && <p className="copy-xs text-muted-foreground">Avec une clé, ChatGPT ne cherche pas sur internet : il lit les liens que tu lui donnes.</p>}
    </ProviderCard>
  );
}

function OllamaCard({ o, onDone, compact }: { o: AiOverview; onDone: (o: AiOverview) => void; compact?: boolean }) {
  const status = o.providers.ollama;
  const active = inUse(o, "ollama");
  const { run, pending } = useAction();
  const [model, setModel] = useState<string>(status.model ?? o.ollama.models[0]?.name ?? "");
  const current = active ? status.model : null;
  const label = (m: AiOverview["ollama"]["models"][number]) => [m.name, m.parameterSize, m.tools ? "recommandé" : "ne peut pas agir dans Career OS"].filter(Boolean).join(" · ");
  return (
    <ProviderCard icon={Cpu} title="Ollama" subtitle="Gratuit, sur cet ordinateur" active={active} compact={compact} footer={active ? <ActiveFooter provider="ollama" label="Ollama" onDone={onDone} /> : undefined}>
      <StateLine status={status} />
      {!o.ollama.running ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <a href={OLLAMA_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
              <Download /> Télécharger Ollama
            </a>
          </Button>
          <Button size="sm" variant="ghost-secondary" disabled={pending} onClick={() => void run(() => aiOverviewAction(), { onSuccess: onDone })}>
            <RefreshCw /> Vérifier
          </Button>
        </div>
      ) : o.ollama.models.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={model} onValueChange={setModel}>
            <SelectTrigger className="min-w-0 flex-1 sm:max-w-sm" aria-label="Modèle Ollama">
              <SelectValue placeholder="Choisis un modèle" />
            </SelectTrigger>
            <SelectContent>
              {o.ollama.models.map((m) => (
                <SelectItem key={m.name} value={m.name}>
                  {label(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {(!active || model !== current) && (
            <Button size="sm" variant="outline" disabled={pending || !model} onClick={() => void run(() => connectOllamaAction(model), { success: active ? "Modèle changé" : "Ollama est connecté", onSuccess: onDone })}>
              {pending && <Loader2 className="animate-spin" />} {active ? "Utiliser ce modèle" : "Utiliser Ollama"}
            </Button>
          )}
        </div>
      ) : (
        <Button size="sm" variant="ghost-secondary" disabled={pending} onClick={() => void run(() => aiOverviewAction(), { onSuccess: onDone })}>
          <RefreshCw /> Vérifier
        </Button>
      )}
      {!compact && <p className="copy-xs text-muted-foreground">Rien ne quitte ton ordinateur. C&apos;est plus lent qu&apos;un assistant en ligne, et il ne cherche pas sur internet.</p>}
    </ProviderCard>
  );
}

function ServiceCard({ o, onDone, compact }: { o: AiOverview; onDone: (o: AiOverview) => void; compact?: boolean }) {
  const status = o.providers.compatible;
  const active = inUse(o, "compatible");
  const configured = o.compatible.baseUrl ? SERVICES.find((s) => s.baseUrl && s.baseUrl === o.compatible.baseUrl) : null;
  const [service, setService] = useState<(typeof SERVICES)[number]["id"]>(configured?.id ?? (o.compatible.baseUrl ? "other" : "mistral"));
  const preset = SERVICES.find((s) => s.id === service)!;
  const [baseUrl, setBaseUrl] = useState(o.compatible.baseUrl && !configured ? o.compatible.baseUrl : "");
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState<string[] | null>(null);
  const [model, setModel] = useState(o.compatible.model ?? "");
  const [editing, setEditing] = useState(!o.compatible.model);
  const { run, pending } = useAction();
  const url = preset.id === "other" ? baseUrl : preset.baseUrl;
  const name = preset.id === "other" ? null : preset.name;
  const sameService = Boolean(o.compatible.baseUrl && o.compatible.baseUrl === url && o.compatible.hasKey);

  const loadModels = () =>
    void run(() => listServiceModelsAction({ baseUrl: url, apiKey: apiKey || null, name }), {
      onSuccess: (list) => {
        setModels(list);
        if (!list.includes(model)) setModel(list[0] ?? "");
        if (!list.length) toast.error("Ce service ne donne pas sa liste de modèles : écris le nom du modèle.");
      },
    });

  return (
    <ProviderCard icon={Plug} title="Autre service" subtitle="LM Studio, Mistral, Groq, OpenRouter et les autres services compatibles" active={active} compact={compact} footer={active ? <ActiveFooter provider="compatible" label={status.label} onDone={onDone} /> : undefined}>
      {o.compatible.model && !editing ? (
        <div className="space-y-2">
          <StateLine status={status} />
          <Button size="sm" variant="ghost-secondary" onClick={() => setEditing(true)}>
            Changer de service ou de modèle
          </Button>
          {!active && status.available && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => void run(() => activateProviderAction("compatible"), { success: `${status.label} est connecté`, onSuccess: onDone })}>
              Utiliser {status.label}
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Select value={service} onValueChange={(v) => (setService(v as typeof service), setModels(null))}>
              <SelectTrigger className="w-full" aria-label="Service">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERVICES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {preset.id === "other" && <Input value={baseUrl} onChange={(e) => (setBaseUrl(e.target.value), setModels(null))} placeholder="Adresse du service (https://…/v1)" aria-label="Adresse du service" spellCheck={false} />}
          </div>
          {preset.key && (
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => (setApiKey(e.target.value), setModels(null))} placeholder={sameService ? "Clé déjà enregistrée (colle-en une autre pour la remplacer)" : "Colle la clé du service"} aria-label="Clé du service" className="pl-9" />
            </div>
          )}
          {preset.id === "lmstudio" && <p className="copy-xs text-muted-foreground">Ouvre LM Studio, charge un modèle et démarre son serveur local, puis clique sur « Voir les modèles ».</p>}
          <div className="flex flex-wrap items-center gap-2">
            {models === null ? (
              <Button size="sm" variant="outline" disabled={pending || !url || (preset.key && !apiKey && !sameService)} onClick={loadModels}>
                {pending && <Loader2 className="animate-spin" />} Voir les modèles
              </Button>
            ) : (
              <>
                {models.length ? (
                  <Select value={model} onValueChange={setModel}>
                    <SelectTrigger className="min-w-0 flex-1 sm:max-w-sm" aria-label="Modèle">
                      <SelectValue placeholder="Choisis un modèle" />
                    </SelectTrigger>
                    <SelectContent>
                      {models.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Nom du modèle" aria-label="Nom du modèle" className="min-w-0 flex-1 sm:max-w-sm" />
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending || !model.trim()}
                  onClick={() => void run(() => connectServiceAction({ name, baseUrl: url, apiKey: apiKey || null, model }), { success: "Service connecté", onSuccess: (next) => (setEditing(false), onDone(next)) })}
                >
                  {pending && <Loader2 className="animate-spin" />} Connecter
                </Button>
              </>
            )}
          </div>
          {!compact && <p className="copy-xs text-muted-foreground">Choisis un modèle qui sait utiliser des outils pour que le chat puisse agir dans Career OS. Ces services ne cherchent pas sur internet.</p>}
        </div>
      )}
    </ProviderCard>
  );
}

export function AiProviderPicker({ initial, compact = false, onChange }: { initial: AiOverview; compact?: boolean; onChange?: (o: AiOverview) => void }) {
  const [o, setO] = useState(initial);
  const update = useCallback(
    (next: AiOverview) => {
      setO(next);
      onChange?.(next);
    },
    [onChange],
  );
  const waitFor = useWaitFor(update);
  return (
    <div className={cn("grid", compact ? "gap-2" : "gap-3")}>
      <FamilyCard family="claude" o={o} onDone={update} compact={compact} waitFor={waitFor} />
      <FamilyCard family="chatgpt" o={o} onDone={update} compact={compact} waitFor={waitFor} />
      <OllamaCard o={o} onDone={update} compact={compact} />
      <ServiceCard o={o} onDone={update} compact={compact} />
    </div>
  );
}
