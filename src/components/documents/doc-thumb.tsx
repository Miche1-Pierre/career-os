"use client";

import { useEffect, useRef, useState } from "react";
import { File, FileImage, FileSpreadsheet, FileText, Mail, Presentation, type LucideIcon } from "lucide-react";
import { extensionLabel, fileFamilyOf, previewKindOf, thumbnailUrl, type FileFamily } from "@/lib/documents-catalog";
import { cn } from "@/lib/utils";
import { thumbnailFor } from "./pdf";

export const FAMILY_ICON: Record<FileFamily, LucideIcon> = {
  pdf: FileText,
  image: FileImage,
  word: FileText,
  slides: Presentation,
  sheet: FileSpreadsheet,
  text: FileText,
  email: Mail,
  other: File,
};

const FAMILY_TINT: Record<FileFamily, string> = {
  pdf: "text-warning-600",
  image: "text-info-700",
  word: "text-highlight-600",
  slides: "text-warning-500",
  sheet: "text-success-700",
  text: "text-muted-foreground",
  email: "text-info-700",
  other: "text-muted-foreground",
};

/** A clear type icon for files without a picture (Word, slides…), with the extension. */
export function FileTypeTile({ fileName, compact, className }: { fileName: string | null; compact?: boolean; className?: string }) {
  const family = fileFamilyOf(fileName);
  const Icon = FAMILY_ICON[family];
  const ext = extensionLabel(fileName);
  return (
    <div className={cn("flex size-full flex-col items-center justify-center gap-1.5 bg-background", className)}>
      <Icon className={cn(compact ? "size-5" : "size-10", FAMILY_TINT[family])} strokeWidth={compact ? 1.75 : 1.25} aria-hidden />
      {ext && !compact && <span className="label-xs text-muted-foreground">{ext}</span>}
    </div>
  );
}

/**
 * Picture of a document version: the cached thumbnail when the server has one, otherwise drawn in the browser once it
 * scrolls into view (then kept by the server). Falls back to the type icon.
 */
export function DocThumb({
  version,
  hasThumb,
  compact,
  className,
  alt,
}: {
  version: { id: string; fileName: string | null; storage: string } | null;
  hasThumb: boolean;
  compact?: boolean;
  className?: string;
  alt: string;
}) {
  const kind = previewKindOf(version?.fileName);
  const drawable = !!version && version.storage !== "EXTERNAL" && (kind === "pdf" || kind === "image");
  const [src, setSrc] = useState<string | null>(drawable && hasThumb ? thumbnailUrl(version.id) : null);
  const [failed, setFailed] = useState(!drawable);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!drawable || src || failed) return;
    const node = ref.current;
    if (!node) return;
    let alive = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void thumbnailFor(version.id, version.fileName ?? "").then((url) => {
          if (!alive) return;
          if (url) setSrc(url);
          else setFailed(true);
        });
      },
      { rootMargin: "300px" },
    );
    observer.observe(node);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [drawable, src, failed, version]);

  return (
    <div ref={ref} className={cn("relative size-full overflow-hidden", className)}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- local, already reduced picture
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={cn("size-full bg-white object-contain", kind === "image" ? "object-center" : "object-top")}
          onError={() => (hasThumb && src === thumbnailUrl(version!.id) ? setSrc(null) : setFailed(true))}
        />
      ) : failed ? (
        <FileTypeTile fileName={version?.fileName ?? null} compact={compact} />
      ) : (
        <div className="size-full animate-pulse bg-muted-background" aria-hidden />
      )}
    </div>
  );
}
