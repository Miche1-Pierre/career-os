"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { Languages, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { setLanguageAction } from "@/app/actions/settings";
import { LOCALES, LOCALE_LABEL, type Locale } from "@/i18n/locales";
import { cn } from "@/lib/utils";

/**
 * Français / English switch. Each language is written in itself, so someone who landed in the wrong one finds theirs.
 * Saving moves the date format and the assistant's language too, then the page refreshes in the new language.
 */
export function LanguagePicker({ className, size = "md" }: { className?: string; size?: "sm" | "md" }) {
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const choose = (next: Locale) => {
    if (next === locale || pending) return;
    start(async () => {
      const result = await setLanguageAction(next);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      router.refresh();
    });
  };
  return (
    // i18n-ignore: written in both languages on purpose, so it can be found from either one.
    <div role="radiogroup" aria-label="Langue · Language" className={cn("inline-flex items-center gap-1 rounded-xl border border-border bg-background p-1", className)}>
      {pending ? <Loader2 className="mx-1 size-3.5 animate-spin text-muted-foreground" aria-hidden /> : <Languages className="mx-1 size-3.5 text-muted-foreground" aria-hidden />}
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={l === locale}
          lang={l}
          onClick={() => choose(l)}
          className={cn(
            "rounded-lg font-medium transition-colors",
            size === "sm" ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm",
            l === locale ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-hover hover:text-foreground",
          )}
        >
          {LOCALE_LABEL[l]}
        </button>
      ))}
    </div>
  );
}
