"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, ExternalLink, Loader2, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { previewKindOf } from "@/lib/documents-catalog";
import { cn } from "@/lib/utils";
import { FileTypeTile } from "./doc-thumb";
import { drawPage, keepThumbnailFrom, openPdf, type PDFDocumentProxy } from "./pdf";

export interface PreviewVersion {
  id: string;
  version: number;
  fileName: string | null;
  storage: string;
}

/** Widest a page is drawn when it fits the frame (readable, not huge on wide screens). */
const MAX_FIT_WIDTH = 920;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/**
 * The document viewer: PDF pages drawn in the page (centered, fitting the width, zoomable; also on phones, which
 * cannot show a PDF inside a page), pictures shown whole, plain text as text, and for the rest a clear type icon with
 * « Ouvrir » / « Télécharger ».
 */
export function DocumentPreview({ version, name, hasThumb, className }: { version: PreviewVersion | null; name: string; hasThumb?: boolean; className?: string }) {
  const t = useTranslations("documents");
  const kind = previewKindOf(version?.fileName);
  const fileUrl = version ? `/api/files/versions/${version.id}?source=current` : null;

  const actions = version && version.storage !== "EXTERNAL" && (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost-secondary" size="icon-sm" asChild>
            <a href={fileUrl!} target="_blank" rel="noopener noreferrer" aria-label={t("viewer.openTab")}>
              <ExternalLink />
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("viewer.openTab")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost-secondary" size="icon-sm" asChild>
            <a href={`/api/files/versions/${version.id}?download=1`} aria-label={t("viewer.download")}>
              <Download />
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("viewer.download")}</TooltipContent>
      </Tooltip>
    </>
  );

  const frame = (toolbar: React.ReactNode, body: React.ReactNode) => (
    <div className={cn("flex h-[72dvh] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-separator bg-muted-background lg:h-[calc(100dvh-11rem)]", className)}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-separator bg-background px-2 pl-3">
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={version?.fileName ?? undefined}>
          {version ? t("viewer.fileVersion", { fileName: version.fileName ?? name, version: version.version }) : name}
        </p>
        {toolbar}
        {actions}
      </div>
      {body}
    </div>
  );

  if (!version) return frame(null, <Message>{t("viewer.noVersion")}</Message>);
  if (version.storage === "EXTERNAL") return frame(null, <Message>{t("viewer.external")}</Message>);
  if (kind === "pdf") return <PdfViewer key={version.id} url={fileUrl!} versionId={version.id} keepThumb={!hasThumb} frame={frame} name={name} />;
  if (kind === "image")
    return frame(
      null,
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file served by Career OS */}
        <img src={fileUrl!} alt={t("viewer.imageAlt", { name })} className="max-h-full max-w-full rounded-md bg-white object-contain shadow-card" />
      </div>,
    );
  if (kind === "text") return frame(null, <TextPreview url={fileUrl!} />);
  return frame(
    null,
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="h-40 w-28 overflow-hidden rounded-lg border border-border shadow-card">
        <FileTypeTile fileName={version.fileName} />
      </div>
      <p className="max-w-sm copy-sm text-muted-foreground">{t("viewer.noPreview")}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" asChild>
          <a href={`/api/files/versions/${version.id}?download=1`}>
            <Download /> {t("viewer.download")}
          </a>
        </Button>
      </div>
    </div>,
  );
}

/** A PDF that is not a stored document (the PDF preview of a CV being edited), in the same viewer. */
export function PdfUrlPreview({ url, title, className }: { url: string; title: string; className?: string }) {
  const t = useTranslations("documents");
  const frame = (toolbar: React.ReactNode, body: React.ReactNode) => (
    <div className={cn("flex h-[75dvh] min-h-[360px] flex-col overflow-hidden rounded-xl border border-separator bg-muted-background", className)}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-separator bg-background px-2 pl-3">
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{title}</p>
        {toolbar}
        <Button variant="ghost-secondary" size="icon-sm" asChild>
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label={t("viewer.openTab")} title={t("viewer.openTab")}>
            <ExternalLink />
          </a>
        </Button>
      </div>
      {body}
    </div>
  );
  return <PdfViewer key={url} url={url} versionId={null} keepThumb={false} frame={frame} name={title} />;
}

function Message({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center copy-sm text-muted-foreground">{children}</div>;
}

function TextPreview({ url }: { url: string }) {
  const t = useTranslations("documents");
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((s) => alive && setText(s.length > 200_000 ? `${s.slice(0, 200_000)}\n…` : s))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [url]);
  if (failed) return <Message>{t("viewer.failed")}</Message>;
  if (text === null)
    return (
      <Message>
        <Loader2 className="size-4 animate-spin" />
      </Message>
    );
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <pre className="mx-auto max-w-3xl rounded-lg bg-background p-5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground shadow-card">{text}</pre>
    </div>
  );
}

function PdfViewer({ url, versionId, keepThumb, frame, name }: { url: string; versionId: string | null; keepThumb: boolean; frame: (toolbar: React.ReactNode, body: React.ReactNode) => React.ReactNode; name: string }) {
  const t = useTranslations("documents");
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([]);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [frameWidth, setFrameWidth] = useState(0);
  const scroller = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    let doc: PDFDocumentProxy | null = null;
    (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      doc = await openPdf(await res.arrayBuffer());
      const pages: { w: number; h: number }[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
        pages.push({ w: vp.width, h: vp.height });
      }
      if (!alive) return;
      setSizes(pages);
      setPdf(doc);
    })().catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      void doc?.loadingTask.destroy();
    };
  }, [url]);

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const update = () => setFrameWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [pdf, failed]);

  const fitWidth = Math.max(160, Math.min(MAX_FIT_WIDTH, frameWidth - 32));
  const base = sizes[0]?.w ?? 595;
  const scale = zoom === "fit" ? fitWidth / base : zoom;
  const step = (dir: 1 | -1) => {
    const cur = scale;
    const next = dir > 0 ? ZOOMS.find((z) => z > cur + 0.01) : [...ZOOMS].reverse().find((z) => z < cur - 0.01);
    if (next) setZoom(next);
  };

  const toolbar = pdf && (
    <div className="flex items-center gap-0.5">
      <span className="mr-1 hidden text-xs text-muted-foreground tabular-nums sm:inline">{t("viewer.pages", { count: sizes.length })}</span>
      <Button variant="ghost-secondary" size="icon-sm" onClick={() => step(-1)} aria-label={t("viewer.zoomOut")} title={t("viewer.zoomOut")}>
        <ZoomOut />
      </Button>
      <span className="w-11 text-center text-xs text-muted-foreground tabular-nums">{t("viewer.zoomValue", { value: Math.round(scale * 100) })}</span>
      <Button variant="ghost-secondary" size="icon-sm" onClick={() => step(1)} aria-label={t("viewer.zoomIn")} title={t("viewer.zoomIn")}>
        <ZoomIn />
      </Button>
      <Button variant="ghost-secondary" size="icon-sm" onClick={() => setZoom("fit")} aria-label={t("viewer.fit")} title={t("viewer.fit")} aria-pressed={zoom === "fit"} className={cn(zoom === "fit" && "bg-selected")}>
        <Maximize2 />
      </Button>
      <span className="mx-1 h-5 w-px bg-border" />
    </div>
  );

  return frame(
    toolbar,
    <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain">
      {failed ? (
        <Message>{t("viewer.failed")}</Message>
      ) : !pdf ? (
        <Message>
          <Loader2 className="mr-2 size-4 animate-spin" /> {t("viewer.loading")}
        </Message>
      ) : (
        <div className="mx-auto flex w-max min-w-full flex-col items-center gap-4 p-4 pb-28">
          {sizes.map((s, i) => (
            <PdfPage key={i} pdf={pdf} index={i} width={Math.round(s.w * scale)} height={Math.round(s.h * scale)} label={t("viewer.pageAlt", { number: i + 1, name })} onFirstDrawn={i === 0 && keepThumb && versionId ? (c) => void keepThumbnailFrom(versionId, c) : undefined} />
          ))}
        </div>
      )}
    </div>,
  );
}

/** One page, drawn when it comes near the screen and again when its size changes. */
function PdfPage({ pdf, index, width, height, label, onFirstDrawn }: { pdf: PDFDocumentProxy; index: number; width: number; height: number; label: string; onFirstDrawn?: (canvas: HTMLCanvasElement) => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(index < 2);
  const [drawnAt, setDrawnAt] = useState(0);
  const reported = useRef(false);
  const report = useCallback((c: HTMLCanvasElement) => {
    if (reported.current || !onFirstDrawn) return;
    reported.current = true;
    onFirstDrawn(c);
  }, [onFirstDrawn]);

  useEffect(() => {
    if (near) return;
    const node = box.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "600px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near || !canvas.current) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    // Redrawn a moment after a zoom or resize settles.
    const timer = setTimeout(async () => {
      try {
        const page = await pdf.getPage(index + 1);
        if (cancelled || !canvas.current) return;
        const offscreen = document.createElement("canvas");
        task = await drawPage(page, offscreen, width);
        await task.promise;
        if (cancelled || !canvas.current) return;
        const target = canvas.current;
        target.width = offscreen.width;
        target.height = offscreen.height;
        target.getContext("2d")?.drawImage(offscreen, 0, 0);
        setDrawnAt(width);
        report(target);
      } catch {
        // cancelled or unreadable page: stays blank
      }
    }, drawnAt ? 120 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
    };
    // drawnAt only tells whether a first drawing exists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, pdf, index, width, report]);

  return (
    <div ref={box} className="relative shrink-0 overflow-hidden rounded-sm bg-white shadow-card ring-1 ring-black/5" style={{ width, height }}>
      <canvas ref={canvas} role="img" aria-label={label} className="block size-full" />
      {!drawnAt && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        </div>
      )}
    </div>
  );
}
