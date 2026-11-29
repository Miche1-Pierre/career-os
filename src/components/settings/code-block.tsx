"use client";

import { useTranslations } from "next-intl";
import { Copy } from "lucide-react";
import { toast } from "sonner";

export function CodeBlock({ children }: { children: string }) {
  const t = useTranslations("common");
  return (
    <div className="group relative">
      <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono text-xs leading-relaxed">{children}</pre>
      <button type="button" className="absolute top-1.5 right-1.5 rounded p-1 opacity-0 group-hover:opacity-100 hover:bg-background" onClick={() => (navigator.clipboard.writeText(children), toast.success(t("copied")))} aria-label={t("copy")}>
        <Copy className="size-3.5" />
      </button>
    </div>
  );
}
