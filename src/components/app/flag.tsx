import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Country flag (3:2), served by the app itself: emoji flags don't show on Windows. "INT" (and anything unknown) shows
 * a globe.
 */
export function Flag({ code, className }: { code: string; className?: string }) {
  const c = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) {
    return (
      <span className={cn("inline-flex aspect-[3/2] h-4 shrink-0 items-center justify-center rounded-[3px] bg-muted-background text-muted-foreground ring-1 ring-border", className)} aria-hidden>
        <Globe className="size-[70%]" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny local SVG, no optimization needed
    <img src={`/api/flags/${c}`} alt="" aria-hidden width={24} height={16} loading="lazy" decoding="async" className={cn("inline-block aspect-[3/2] h-4 w-auto shrink-0 rounded-[3px] object-cover ring-1 ring-black/10 dark:ring-white/15", className)} />
  );
}
