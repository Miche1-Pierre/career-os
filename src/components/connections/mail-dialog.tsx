"use client";

/**
 * Connect a mailbox (Gmail, iCloud, Yahoo, Fastmail, Orange, Free, other): the address and a password made for apps,
 * with a short guide and the service's official page to create it. Used in Paramètres → Connexions and in the chat
 * (the password goes to the server directly, never through the assistant).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { ExternalLink, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/app/fields";
import { useAction } from "@/hooks/use-action";
import { connectMailboxAction } from "@/app/actions/connections";
import { MAIL_PROVIDERS, mailProvider, mailProviderForAddress, type MailProviderId } from "@/lib/connections";
import type { ConnectionView, ConnectionsOverview } from "@/server/services/connections";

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
  const { run, pending } = useAction();
  const [provider, setProvider] = useState<MailProviderId>(initialProvider ?? (initialAddress ? mailProviderForAddress(initialAddress) : "gmail"));
  const [picked, setPicked] = useState(Boolean(initialProvider));
  const [address, setAddress] = useState(initialAddress);
  const [password, setPassword] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("993");
  const [error, setError] = useState<string | null>(null);
  const p = mailProvider(provider);
  const other = provider === "other";
  const ready = /^\S+@\S+\.\S+$/.test(address.trim()) && password.trim().length > 0 && (!other || host.trim().length > 3);

  const onAddress = (value: string) => {
    setAddress(value);
    setError(null);
    // The service follows the address until the person picks one.
    if (!picked && value.includes("@")) {
      const guess = mailProviderForAddress(value);
      if (guess !== "other" || value.split("@")[1]?.includes(".")) setProvider(guess);
    }
  };

  const submit = () => {
    if (!ready) return;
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <FormField label={t("address")} htmlFor="mail-address">
            <Input id="mail-address" type="email" autoComplete="email" spellCheck={false} value={address} onChange={(e) => onAddress(e.target.value)} placeholder={t("addressPlaceholder")} autoFocus />
          </FormField>
          <FormField label={t("service")}>
            <Select
              value={provider}
              onValueChange={(v) => {
                setProvider(v as MailProviderId);
                setPicked(true);
                setError(null);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MAIL_PROVIDERS.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name ?? t("other")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <div className="space-y-1.5 rounded-xl bg-muted-background p-3">
            <p className="copy-xs text-muted-foreground">{t(`guide.${provider}`)}</p>
            {p.helpUrl && (
              <a className="inline-flex items-center gap-1 copy-xs font-medium text-highlight-600 hover:underline" href={p.helpUrl} target="_blank" rel="noopener noreferrer">
                {provider === "gmail" ? t("createPassword") : t("seeHow")} <ExternalLink className="size-3" />
              </a>
            )}
          </div>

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

          <FormField label={p.password === "app" ? t("appPassword") : t("accountPassword")} htmlFor="mail-password">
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
          {error && <p className="copy-xs text-destructive">{error}</p>}

          <DialogFooter className="items-center sm:justify-between">
            <span className="hidden items-center gap-1.5 copy-xs text-muted-foreground sm:inline-flex">
              <ShieldCheck className="size-3.5" /> {t("readOnly")}
            </span>
            <Button type="submit" variant="highlight" disabled={!ready || pending}>
              {pending && <Loader2 className="animate-spin" />} {pending ? t("checking") : t("connect")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
