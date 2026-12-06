import { Globe, Mail } from "lucide-react";
import { connector } from "@/lib/connections";
import { cn } from "@/lib/utils";
import { BRAND_PATHS } from "./brand-paths";

/** Logos of the connectable services: their simple-icons mark, or their initial on their brand color. */
// i18n-ignore-start: brand colors and names
/** Colors of the services that are not in the catalog (mail services shown in the mailbox form). */
const EXTRA_COLORS: Record<string, string> = {
  icloud: "3693F3",
  yahoo: "6001D2",
  outlook: "0078D4",
  fastmail: "0067B9",
  orange: "FF7900",
  free: "CD1E25",
};

const EXTRA_NAMES: Record<string, string> = { yahoo: "Yahoo", outlook: "Outlook", fastmail: "Fastmail", orange: "Orange", free: "Free" };
// i18n-ignore-end

/** A near-black brand mark is drawn in the text color, so it stays visible in dark mode. */
const isDark = (hex: string) => {
  const n = Number.parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 60;
};

/** The bare mark of a service (or the mailbox / globe icon), in its brand color. */
export function BrandIcon({ id, className }: { id: string; className?: string }) {
  const path = BRAND_PATHS[id];
  const color = connector(id)?.color ?? EXTRA_COLORS[id] ?? null;
  if (id === "mail" || id === "other") return <Mail className={cn("size-4.5", className)} aria-hidden />;
  if (path) {
    return (
      <svg viewBox="0 0 24 24" className={cn("size-4.5", color && isDark(color) ? "fill-foreground" : "fill-current", className)} style={color && !isDark(color) ? { fill: `#${color}` } : undefined} aria-hidden>
        <path d={path} />
      </svg>
    );
  }
  const name = connector(id)?.name ?? EXTRA_NAMES[id];
  if (name && color) {
    return (
      <span className={cn("flex size-4.5 items-center justify-center rounded-[5px] text-[11px] leading-none font-semibold text-white", className)} style={{ backgroundColor: `#${color}` }} aria-hidden>
        {name.charAt(0)}
      </span>
    );
  }
  return <Globe className={cn("size-4.5", className)} aria-hidden />;
}

/** The logo tile of a service, as in the directory (white tile with a hairline border, the mark in its colors). */
export function ConnectorLogo({ id, size = "md", className }: { id: string; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center border border-separator bg-background text-muted-foreground shadow-[0_1px_1.5px_0_rgba(0,0,0,0.05)] dark:bg-muted-background",
        size === "sm" ? "size-8 rounded-lg" : size === "md" ? "size-10 rounded-xl" : "size-12 rounded-2xl",
        className,
      )}
    >
      <BrandIcon id={id} className={size === "lg" ? "size-6" : size === "md" ? "size-5" : "size-4"} />
    </span>
  );
}
