"use client";

/**
 * Connect a mailbox (Gmail, iCloud, Yahoo, Fastmail, Orange, Free, other) with a password made for apps, step by
 * step: pick the service, open its official page to make the password (one short line says what to click), paste it
 * with the address, « Vérifier ». Outlook.com says plainly it cannot be connected this way. The other way in stays in
 * view: paste an e-mail into Import rapide (it lands in À trier). Used in Paramètres → Connexions and in the chat (the
 * password goes to the server directly, never through the assistant).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ExternalLink, Inbox, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/app/fields";
import { useQuickImport } from "@/components/app/quick-import";
import { useAction } from "@/hooks/use-action";
import { connectMailboxAction } from "@/app/actions/connections";
import { MAIL_PROVIDERS, mailProvider, mailProviderForAddress, type MailProviderId } from "@/lib/connections";
import type { ConnectionView, ConnectionsOverview } from "@/server/services/connections";
import { cn } from "@/lib/utils";
import { BrandIcon } from "./brand-icon";

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-highlight-50 label-xs text-highlight-700">{n}</span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="heading-sm text-foreground">{title}</p>
        {children}
      </div>
    </li>
  );
}

function ExternalButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Button asChild size="sm" variant="outline">
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children} <ExternalLink />
      </a>
    </Button>
  );
}

export function MailDialog({
  open,
  onOpenChange,
  initialProvider,
  initialAddress = "",
  onConnected,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialProvider?: MailProviderId | null;
  /** To reconnect a mailbox: its address. */
  initialAddress?: string;
  onConnected?: (connection: ConnectionView, overview: ConnectionsOverview) => void;
}) {
  const t = useTranslations("connections.mailDialog");
  const quickImport = useQuickImport();
  const { run, pending } = useAction();
  const start = initialProvider ?? (initialAddress ? mailProviderForAddress(initialAddress) : null);
  const [provider, setProvider] = useState<MailProviderId | null>(start);
  const [address, setAddress] = useState(initialAddress);
  const [password, setPassword] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("993");
  const [error, setError] = useState<string | null>(null);
  const p = provider ? mailProvider(provider) : null;
  const other = provider === "other";
  const ready = !!p && p.password !== "none" && /^\S+@\S+\.\S+$/.test(address.trim()) && password.trim().length > 0 && (!other || host.trim().length > 3);

  const pick = (id: MailProviderId) => {
    setProvider(id);
    setError(null);
  };

  const submit = () => {
    if (!ready || !provider) return;
    setError(null);
    void run(
      () =>
        connectMailboxAction({
          provider,
          address: address.trim(),
          password,
          ...(other ? { host: host.trim(), port: Number(port) || 993 } : {}),
        }),
      {
        success: t("done"),
        onSuccess: (data) => {
          setPassword("");
          onOpenChange(false);
          onConnected?.(data.connection, data.overview);
        },
        onError: setError,
      },
    );
  };

  const openImport = () => {
    onOpenChange(false);
    quickImport.open();
  };

  const fields = (
    <>
      <FormField label={t("address")} htmlFor="mail-address">
        <Input
          id="mail-address"
          type="email"
          autoComplete="email"
          spellCheck={false}
          value={address}
          onChange={(e) => (setAddress(e.target.value), setError(null))}
          placeholder={t("addressPlaceholder")}
          autoFocus={p?.password !== "app"}
        />
      </FormField>
      {other && (
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
          <FormField label={t("host")} htmlFor="mail-host">
            <Input id="mail-host" value={host} onChange={(e) => setHost(e.target.value)} placeholder={t("hostPlaceholder")} spellCheck={false} />
          </FormField>
          <FormField label={t("port")} htmlFor="mail-port">
            <Input id="mail-port" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, "").slice(0, 5))} />
          </FormField>
        </div>
      )}
      <FormField label={p?.password === "app" ? t("appPassword") : t("accountPassword")} htmlFor="mail-password">
        <div className="relative">
          <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="mail-password"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={password}
            onChange={(e) => (setPassword(e.target.value), setError(null))}
            aria-invalid={Boolean(error)}
            className="pl-9"
          />
        </div>
      </FormField>
    </>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {!p ? (
          <div className="space-y-3">
            <p className="heading-sm text-foreground">{t("pick")}</p>
            <div className="grid grid-cols-2 gap-2">
              {MAIL_PROVIDERS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => pick(m.id)}
                  className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-3 py-2.5 text-left copy-sm text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <BrandIcon id={m.id} className="size-5 shrink-0" />
                  <span className="truncate">{m.name ?? t("other")}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <div className="flex items-center gap-2.5">
              <BrandIcon id={p.id} className="size-5 shrink-0" />
              <span className="heading-sm text-foreground">{p.name ?? t("other")}</span>
              <Button type="button" variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => (setProvider(null), setError(null))}>
                <ArrowLeft /> {t("back")}
              </Button>
            </div>

            {p.password === "none" ? (
              <div className="space-y-1.5 rounded-xl bg-warning-50 p-3">
                <p className="heading-sm text-warning-700">{t("outlook.title")}</p>
                <p className="copy-xs text-warning-700">{t("outlook.body")}</p>
              </div>
            ) : p.password === "app" && p.createUrl ? (
              <ol className="space-y-4">
                <Step n={1} title={t("step.create")}>
                  <p className="copy-xs text-muted-foreground">{t(`guide.${p.id as "gmail" | "icloud" | "yahoo" | "fastmail"}`)}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <ExternalButton href={p.createUrl}>{t("createPassword")}</ExternalButton>
                    {p.helpUrl && (
                      <a className="copy-xs text-muted-foreground hover:text-foreground hover:underline" href={p.helpUrl} target="_blank" rel="noopener noreferrer">
                        {t("seeHow")}
                      </a>
                    )}
                  </div>
                  {p.twoStepUrl && (
                    <p className="copy-xs text-muted-foreground">
                      {t("guide.gmailTwoStep")}{" "}
                      <a className="font-medium text-highlight-600 hover:underline" href={p.twoStepUrl} target="_blank" rel="noopener noreferrer">
                        {t("twoStep")}
                      </a>
                    </p>
                  )}
                </Step>
                <Step n={2} title={t("step.paste")}>
                  {fields}
                </Step>
                <Step n={3} title={t("step.verify")} />
              </ol>
            ) : (
              <>
                <p className="rounded-xl bg-muted-background p-3 copy-xs text-muted-foreground">{t(`guide.${p.id as "orange" | "free" | "other"}`)}</p>
                {fields}
              </>
            )}

            {error && <p className="copy-xs text-destructive">{error}</p>}

            <div className={cn("flex items-start gap-2.5 rounded-xl border border-separator p-3", p.password === "none" ? "bg-highlight-50/60" : "bg-background")}>
              <Inbox className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 space-y-1.5">
                <p className="copy-xs text-muted-foreground">{t("alternative")}</p>
                <Button type="button" size="xs" variant="outline" onClick={openImport}>
                  {t("openImport")}
                </Button>
              </div>
            </div>

            {p.password !== "none" && (
              <DialogFooter className="items-center sm:justify-between">
                <span className="hidden items-center gap-1.5 copy-xs text-muted-foreground sm:inline-flex">
                  <ShieldCheck className="size-3.5" /> {t("readOnly")}
                </span>
                <Button type="submit" variant="highlight" disabled={!ready || pending}>
                  {pending && <Loader2 className="animate-spin" />} {pending ? t("checking") : t("verify")}
                </Button>
              </DialogFooter>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
