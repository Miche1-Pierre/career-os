"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  AArrowDown,
  AArrowUp,
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUp,
  ArrowUpToLine,
  Bold,
  Briefcase,
  CaseUpper,
  Check,
  Copy,
  Download,
  Eye,
  Files,
  Italic,
  LibraryBig,
  List,
  Loader2,
  Lock,
  Maximize2,
  Minus,
  MoreHorizontal,
  Palette,
  PenLine,
  Plus,
  Redo2,
  Shapes,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { editCvWithClaudeAction, exportVariantAction, renameVariantAction, saveDesignAction } from "@/app/actions/cv";
import {
  type RefusedOp,
  ACCENT_SWATCHES,
  FONT_CSS,
  FONT_LABEL,
  FONTS,
  PAGE_H,
  PAGE_W,
  accentOf,
  applyAccent,
  applyFont,
  contentBottom,
  cvDesignSchema,
  findElement,
  heightOf,
  layoutToFit,
  mainFont,
  newId,
  pushBelow,
  rowLeaders,
  scaleText,
  snapBox,
  snapTargets,
  snapValue,
  textStyleSchema,
  updateElements,
  type Box,
  type CvDesign,
  type DesignElement,
  type FontKey,
  type Guide,
  type TextElement,
  type TextStyle,
} from "@/lib/cv-design";
import { CV_SECTIONS, type CvBlock, type CvEntryView, type CvHeader, type CvLang, type CvStyle } from "@/lib/cv";
import { CV_SECTION_HREF } from "@/lib/documents-catalog";
import { cn } from "@/lib/utils";
import { PdfUrlPreview } from "@/components/documents/document-preview";
import { ElementView, FitPageThumb, TextContent, createDomMeasure, fillTextBox, textCss } from "./design-view";

export interface EditorVariant {
  id: string;
  name: string;
  lang: CvLang;
  design: CvDesign | null;
  header: CvHeader;
  sections: CvBlock[];
  style: CvStyle;
}

type DragState =
  | { kind: "move"; page: number; startX: number; startY: number; from: CvDesign; ids: string[]; moved: boolean }
  | { kind: "resize"; page: number; handle: string; startX: number; startY: number; from: CvDesign; id: string; moved: boolean }
  | { kind: "marquee"; page: number; x0: number; y0: number; rect: DOMRect; moved: boolean };

interface Pending {
  id: string;
  oldBottom: number;
  oldH: number;
}

const HISTORY = 100;

/**
 * Starting text of the boxes added from the left panel. It is CV content, so it follows the CV's language (not the
 * interface's): the person replaces it with their own words.
 */
const PRESET_TEXT: Record<CvLang, { title: string; subtitle: string; body: string; list: string }> = {
  // i18n-ignore: CV content in the CV's own language
  fr: { title: "| TITRE", subtitle: "Intitulé du poste, Entreprise", body: "Ton texte", list: "Première réalisation\nDeuxième réalisation" },
  // i18n-ignore: CV content in the CV's own language
  en: { title: "| TITLE", subtitle: "Job title, Company", body: "Your text", list: "First achievement\nSecond achievement" },
};

const CLAUDE_SUGGESTIONS = ["shorten", "fitOnePage", "translate", "greyDates"] as const;
/** Tools of the left rail (a bottom bar on phones); each opens its panel. */
const PANELS = [
  { key: "elements", icon: Shapes },
  { key: "content", icon: LibraryBig },
  { key: "design", icon: Palette },
  { key: "pages", icon: Files },
] as const;
type PanelKey = (typeof PANELS)[number]["key"];
/** Below this width the editor switches to its phone layout (bottom bar, page fitted to the screen). */
const NARROW = 768;
const round = (n: number) => Math.round(n * 10) / 10;
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Converts the inline editor's DOM back to markup (**bold**, *italic*, [label](url), one line per paragraph). */
function serialize(root: HTMLElement): string {
  const walk = (node: Node, bold: boolean, italic: boolean): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = (node.textContent ?? "").replace(/ /g, " ");
      if (!t) return "";
      if (bold) return `**${t}**`;
      if (italic) return `*${t}*`;
      return t;
    }
    if (!(node instanceof HTMLElement)) return "";
    if (node.tagName === "BR") return "";
    const tag = node.tagName;
    const href = node.getAttribute("data-href") ?? (tag === "A" ? node.getAttribute("href") : null);
    if (href) return `[${node.textContent ?? ""}](${href})`;
    const fw = node.style.fontWeight;
    const b = bold || tag === "B" || tag === "STRONG" || fw === "bold" || Number(fw) >= 600;
    const i = italic || tag === "I" || tag === "EM" || node.style.fontStyle === "italic";
    return [...node.childNodes].map((c) => walk(c, b, i)).join("");
  };
  const lines: string[] = [];
  let inline = "";
  for (const child of [...root.childNodes]) {
    if (child instanceof HTMLElement && (child.tagName === "DIV" || child.tagName === "P")) {
      if (inline) {
        lines.push(inline);
        inline = "";
      }
      lines.push(walk(child, false, false));
    } else inline += walk(child, false, false);
  }
  if (inline) lines.push(inline);
  // Merge "**a****b**" produced by adjacent bold nodes.
  return lines
    .map((l) => l.replace(/\*\*\*\*/g, "").replace(/(?<!\*)\*\*(?!\*)/g, "**"))
    .join("\n")
    .replace(/\n+$/, "");
}

export function CvEditor({ variant, entries, opportunities }: { variant: EditorVariant; entries: CvEntryView[]; opportunities: { id: string; label: string }[] }) {
  const t = useTranslations("cv");
  const tl = useTranslations("labels");
  const tRefused = useTranslations("server.lib.cvDesign.refused");
  const firstSave = useRef(!variant.design);
  const [design, setDesignState] = useState<CvDesign>(() => {
    if (variant.design) {
      const parsed = cvDesignSchema.safeParse(variant.design);
      if (parsed.success) return parsed.data;
    }
    // Never opened in the editor: lay the structured CV out like its PDF (heights measured by the browser).
    const { measure, dispose } = createDomMeasure();
    try {
      return layoutToFit({ header: variant.header, sections: variant.sections, entries: new Map(entries.map((e) => [e.id, e])), style: variant.style }, measure);
    } finally {
      dispose();
    }
  });
  const designRef = useRef(design);
  const setDesign = useCallback((next: CvDesign | ((d: CvDesign) => CvDesign)) => {
    setDesignState((cur) => {
      const value = typeof next === "function" ? next(cur) : next;
      designRef.current = value;
      return value;
    });
  }, []);
  const history = useRef<{ past: CvDesign[]; future: CvDesign[] }>({ past: [], future: [] });
  const [hist, setHist] = useState({ past: 0, future: 0 });
  const syncHistory = useCallback(() => setHist({ past: history.current.past.length, future: history.current.future.length }), []);
  const [selection, setSelection] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  /** The page follows the width of the screen until the person zooms by hand. */
  const [autoFit, setAutoFit] = useState(true);
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < NARROW);
  const [panel, setPanel] = useState<PanelKey | null>(() => (typeof window !== "undefined" && window.innerWidth >= 1100 ? "elements" : null));
  const [dragging, setDragging] = useState(false);
  const canvasRef = useRef<HTMLElement | null>(null);
  const [guides, setGuides] = useState<{ page: number; guides: Guide[] } | null>(null);
  const [marquee, setMarquee] = useState<{ page: number; box: Box } | null>(null);
  const [pushDown, setPushDown] = useState(true);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty" | "error">(variant.design ? "saved" : "dirty");
  const [name, setName] = useState(variant.name);
  const [preview, setPreview] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const drag = useRef<DragState | null>(null);
  const pending = useRef<Pending[]>([]);
  const clipboard = useRef<DesignElement[]>([]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savePromise = useRef<Promise<void> | null>(null);
  const editRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  useLayoutEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // ---------------------------------------------------------------------------
  // Saving (debounced autosave) and history
  // ---------------------------------------------------------------------------

  const save = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    setSaveState("saving");
    const r = await saveDesignAction(variant.id, designRef.current);
    setSaveState(r.ok ? "saved" : "error");
    if (!r.ok) toast.error(t("editor.saveFailed", { error: r.error }));
  }, [variant.id, t]);

  const scheduleSave = useCallback(() => {
    setSaveState("dirty");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      savePromise.current = save();
    }, 800);
  }, [save]);

  const flush = useCallback(async () => {
    if (saveTimer.current) await save();
    else if (savePromise.current) await savePromise.current;
  }, [save]);

  useEffect(() => {
    if (!firstSave.current) return;
    firstSave.current = false;
    const t = setTimeout(() => void save(), 300);
    return () => clearTimeout(t);
  }, [save]);

  // Save on leave.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (saveTimer.current) {
        void save();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [save]);

  /** Records `before` in the history and applies `next`. */
  const commit = useCallback(
    (next: CvDesign, before: CvDesign = designRef.current) => {
      const h = history.current;
      h.past.push(before);
      if (h.past.length > HISTORY) h.past.shift();
      h.future = [];
      setDesign(next);
      syncHistory();
      scheduleSave();
    },
    [scheduleSave, setDesign, syncHistory],
  );

  const undo = useCallback(() => {
    const h = history.current;
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push(designRef.current);
    setDesign(prev);
    syncHistory();
    scheduleSave();
  }, [scheduleSave, setDesign, syncHistory]);

  const redo = useCallback(() => {
    const h = history.current;
    const next = h.future.pop();
    if (!next) return;
    h.past.push(designRef.current);
    setDesign(next);
    syncHistory();
    scheduleSave();
  }, [scheduleSave, setDesign, syncHistory]);

  // ---------------------------------------------------------------------------
  // Measuring text heights; content below follows a box that grows
  // ---------------------------------------------------------------------------

  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  useLayoutEffect(() => {
    const heights = new Map<string, number>();
    for (const pageEl of pageRefs.current) {
      pageEl?.querySelectorAll<HTMLElement>("[data-text-id]").forEach((node) => heights.set(node.dataset.textId!, Math.round(node.offsetHeight * 100) / 100));
    }
    const cur = designRef.current;
    let changed = false;
    let next: CvDesign = {
      ...cur,
      pages: cur.pages.map((pg) => ({
        ...pg,
        elements: pg.elements.map((el) => {
          if (el.type !== "text") return el;
          const h = heights.get(el.id);
          if (h === undefined || (el.h !== undefined && Math.abs(el.h - h) < 0.3)) return el;
          changed = true;
          return { ...el, h };
        }),
      })),
    };
    if (pending.current.length) {
      const todo = [...pending.current].sort((a, b) => b.oldBottom - a.oldBottom);
      pending.current = [];
      if (pushDown)
        for (const p of todo) {
          const h = heights.get(p.id);
          if (h === undefined) continue;
          const moved = pushBelow(next, p.id, p.oldBottom, h - p.oldH);
          if (moved !== next) {
            next = moved;
            changed = true;
          }
        }
    }
    // Heights are measurements, not edits: no history entry (the edit that caused them already has one).
    if (changed) setDesign(next);
  });

  /** Remembers the text boxes whose content changes, so the content below can follow their new height. */
  const watchGrowth = useCallback((before: CvDesign, ids: string[]) => {
    for (const id of ids) {
      const at = findElement(before, id);
      if (at && at.el.type === "text") pending.current.push({ id, oldBottom: at.el.y + heightOf(at.el), oldH: heightOf(at.el) });
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Selection helpers
  // ---------------------------------------------------------------------------

  const selected = useMemo(() => selection.map((id) => findElement(design, id)).filter((x): x is NonNullable<typeof x> => !!x), [design, selection]);
  const selectedTexts = selected.map((s) => s.el).filter((e): e is TextElement => e.type === "text");
  const onlyTexts = selected.length > 0 && selectedTexts.length === selected.length;

  const pagePoint = (page: number, clientX: number, clientY: number) => {
    const rect = pageRefs.current[page]?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left) / zoomRef.current, y: (clientY - rect.top) / zoomRef.current };
  };

  // ---------------------------------------------------------------------------
  // Pointer: move, resize, marquee
  // ---------------------------------------------------------------------------

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const z = zoomRef.current;
      if (d.kind === "marquee") {
        const x1 = (e.clientX - d.rect.left) / z;
        const y1 = (e.clientY - d.rect.top) / z;
        if (!d.moved && Math.abs(x1 - d.x0) + Math.abs(y1 - d.y0) < 3) return;
        d.moved = true;
        setMarquee({ page: d.page, box: { x: Math.min(d.x0, x1), y: Math.min(d.y0, y1), w: Math.abs(x1 - d.x0), h: Math.abs(y1 - d.y0) } });
        return;
      }
      let dx = (e.clientX - d.startX) / z;
      let dy = (e.clientY - d.startY) / z;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) < 2 / z) return;
      d.moved = true;
      setDragging(true);
      const threshold = 6 / z;
      const page = d.from.pages[d.page];
      if (d.kind === "move") {
        const ids = new Set(d.ids);
        const moving = page.elements.filter((el) => ids.has(el.id) && !el.locked);
        if (!moving.length) return;
        const minX = Math.min(...moving.map((el) => el.x));
        const minY = Math.min(...moving.map((el) => el.y));
        const maxX = Math.max(...moving.map((el) => el.x + el.w));
        const maxY = Math.max(...moving.map((el) => el.y + heightOf(el)));
        const snapped = e.altKey ? { dx: 0, dy: 0, guides: [] } : snapBox({ x: minX + dx, y: minY + dy, w: maxX - minX, h: maxY - minY }, snapTargets(page, ids), threshold);
        dx += snapped.dx;
        dy += snapped.dy;
        setGuides({ page: d.page, guides: snapped.guides });
        const movingIds = new Set(moving.map((m) => m.id));
        setDesign(updateElements(d.from, movingIds, (el) => ({ ...el, x: round(el.x + dx), y: round(el.y + dy) })));
      } else {
        const at = findElement(d.from, d.id);
        if (!at) return;
        const el = at.el;
        const t = snapTargets(page, new Set([d.id]));
        const g: Guide[] = [];
        let { x, y, w } = el;
        let h = heightOf(el);
        if (d.handle.includes("e")) {
          const s = e.altKey ? { value: el.x + el.w + dx, guide: null } : snapValue(el.x + el.w + dx, t.xs, threshold);
          w = Math.max(12, s.value - el.x);
          if (s.guide !== null) g.push({ axis: "x", at: s.guide });
        }
        if (d.handle.includes("w")) {
          const s = e.altKey ? { value: el.x + dx, guide: null } : snapValue(el.x + dx, t.xs, threshold);
          x = Math.min(s.value, el.x + el.w - 12);
          w = el.x + el.w - x;
          if (s.guide !== null) g.push({ axis: "x", at: s.guide });
        }
        if (el.type === "rect" && d.handle.includes("s")) {
          const s = e.altKey ? { value: el.y + h + dy, guide: null } : snapValue(el.y + h + dy, t.ys, threshold);
          h = Math.max(2, s.value - el.y);
          if (s.guide !== null) g.push({ axis: "y", at: s.guide });
        }
        if (el.type === "rect" && d.handle.includes("n")) {
          const s = e.altKey ? { value: el.y + dy, guide: null } : snapValue(el.y + dy, t.ys, threshold);
          y = Math.min(s.value, el.y + h - 2);
          h = el.y + h - y;
          if (s.guide !== null) g.push({ axis: "y", at: s.guide });
        }
        setGuides({ page: d.page, guides: g });
        setDesign(updateElements(d.from, [d.id], (cur) => (cur.type === "rect" ? { ...cur, x: round(x), y: round(y), w: round(w), h: round(h) } : { ...cur, x: round(x), w: round(w) })));
      }
    },
    [setDesign],
  );

  const onPointerUp = useCallback(() => {
    const d = drag.current;
    drag.current = null;
    setGuides(null);
    setDragging(false);
    if (!d) return;
    if (d.kind === "marquee") {
      setMarquee((m) => {
        if (m && d.moved) {
          const page = designRef.current.pages[m.page];
          const hit = page.elements.filter((el) => el.x < m.box.x + m.box.w && el.x + el.w > m.box.x && el.y < m.box.y + m.box.h && el.y + heightOf(el) > m.box.y);
          setSelection(hit.map((el) => el.id));
        } else setSelection([]);
        return null;
      });
      return;
    }
    if (d.moved) {
      const h = history.current;
      h.past.push(d.from);
      if (h.past.length > HISTORY) h.past.shift();
      h.future = [];
      syncHistory();
      scheduleSave();
    }
  }, [scheduleSave, syncHistory]);

  const startDrag = (state: DragState) => {
    drag.current = state;
    const move = (e: PointerEvent) => onPointerMove(e);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      onPointerUp();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const onElementPointerDown = (e: React.PointerEvent, page: number, el: DesignElement) => {
    if (editingId === el.id || e.button !== 0) return;
    e.stopPropagation();
    if (editingId) setEditingId(null);
    let ids = selection;
    if (e.shiftKey) ids = selection.includes(el.id) ? selection.filter((x) => x !== el.id) : [...selection, el.id];
    else if (!selection.includes(el.id)) ids = [el.id];
    setSelection(ids);
    // On a touch screen a finger on the page scrolls it: elements are selected, not dragged.
    if (e.pointerType === "touch") return;
    if (!e.shiftKey && !el.locked) startDrag({ kind: "move", page, startX: e.clientX, startY: e.clientY, from: designRef.current, ids: ids.filter((id) => findElement(designRef.current, id)?.page === page), moved: false });
  };

  const onHandlePointerDown = (e: React.PointerEvent, page: number, id: string, handle: string) => {
    e.stopPropagation();
    e.preventDefault();
    startDrag({ kind: "resize", page, handle, startX: e.clientX, startY: e.clientY, from: designRef.current, id, moved: false });
  };

  const onPagePointerDown = (e: React.PointerEvent, page: number) => {
    if (e.button !== 0) return;
    if (editingId) {
      editRef.current?.blur();
      return;
    }
    if (e.pointerType === "touch") {
      if (e.target === e.currentTarget) setSelection([]);
      return;
    }
    const rect = pageRefs.current[page]!.getBoundingClientRect();
    const p = pagePoint(page, e.clientX, e.clientY);
    startDrag({ kind: "marquee", page, x0: p.x, y0: p.y, rect, moved: false });
  };

  // ---------------------------------------------------------------------------
  // Text editing (double click)
  // ---------------------------------------------------------------------------

  const startEditing = (id: string) => {
    const at = findElement(designRef.current, id);
    if (!at || at.el.type !== "text" || at.el.locked) return;
    setSelection([id]);
    setEditingId(id);
  };

  const editorRef = useCallback(
    (node: HTMLDivElement | null) => {
      editRef.current = node;
      if (!node || !editingId) return;
      const at = findElement(designRef.current, editingId);
      if (!at || at.el.type !== "text") return;
      fillTextBox(node, at.el);
      node.focus();
      const range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    },
    [editingId],
  );

  const finishEditing = () => {
    const node = editRef.current;
    const id = editingId;
    setEditingId(null);
    if (!node || !id) return;
    const at = findElement(designRef.current, id);
    if (!at || at.el.type !== "text") return;
    const text = serialize(node);
    if (text === at.el.text) return;
    const before = designRef.current;
    watchGrowth(before, [id]);
    commit(updateElements(before, [id], (el) => ({ ...el, text }) as DesignElement), before);
  };

  // ---------------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------------

  const styleTexts = (patch: Partial<TextStyle>) => {
    const ids = selectedTexts.map((t) => t.id);
    if (!ids.length) return;
    const before = designRef.current;
    watchGrowth(before, ids);
    commit(updateElements(before, ids, (el) => (el.type === "text" ? { ...el, style: textStyleSchema.parse({ ...el.style, ...patch }) } : el)), before);
  };

  const patchSelected = (fn: (el: DesignElement) => DesignElement) => {
    if (!selection.length) return;
    const before = designRef.current;
    watchGrowth(before, selectedTexts.map((t) => t.id));
    commit(updateElements(before, selection, fn), before);
  };

  const removeSelected = () => {
    const ids = new Set(selected.filter((s) => !s.el.locked).map((s) => s.el.id));
    if (!ids.size) return;
    commit({ ...designRef.current, pages: designRef.current.pages.map((pg) => ({ ...pg, elements: pg.elements.filter((el) => !ids.has(el.id)) })) });
    setSelection([]);
  };

  const insert = (page: number, els: DesignElement[]) => {
    commit({ ...designRef.current, pages: designRef.current.pages.map((pg, i) => (i === page ? { ...pg, elements: [...pg.elements, ...els] } : pg)) });
    setSelection(els.map((e) => e.id));
  };

  const duplicate = (els: DesignElement[] = selected.map((s) => s.el)) => {
    if (!els.length) return;
    const page = findElement(designRef.current, els[0].id)?.page ?? 0;
    insert(
      page,
      els.map((el) => ({ ...el, id: newId(el.type[0]), x: round(el.x + 10), y: round(el.y + 10), locked: false })),
    );
  };

  const reorder = (direction: "front" | "back") => {
    const ids = new Set(selection);
    commit({
      ...designRef.current,
      pages: designRef.current.pages.map((pg) => {
        const moving = pg.elements.filter((el) => ids.has(el.id));
        const rest = pg.elements.filter((el) => !ids.has(el.id));
        return { ...pg, elements: direction === "front" ? [...rest, ...moving] : [...moving, ...rest] };
      }),
    });
  };

  const align = (how: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => {
    const els = selected.map((s) => s.el);
    if (!els.length) return;
    const single = els.length === 1;
    const box = single
      ? { x: 0, y: 0, w: PAGE_W, h: PAGE_H }
      : { x: Math.min(...els.map((e) => e.x)), y: Math.min(...els.map((e) => e.y)), w: Math.max(...els.map((e) => e.x + e.w)) - Math.min(...els.map((e) => e.x)), h: Math.max(...els.map((e) => e.y + heightOf(e))) - Math.min(...els.map((e) => e.y)) };
    patchSelected((el) => {
      if (el.locked) return el;
      const h = heightOf(el);
      if (how === "left") return { ...el, x: round(box.x) };
      if (how === "hcenter") return { ...el, x: round(box.x + (box.w - el.w) / 2) };
      if (how === "right") return { ...el, x: round(box.x + box.w - el.w) };
      if (how === "top") return { ...el, y: round(box.y) };
      if (how === "vcenter") return { ...el, y: round(box.y + (box.h - h) / 2) };
      return { ...el, y: round(box.y + box.h - h) };
    });
  };

  const distribute = (axis: "x" | "y") => {
    const els = [...selected.map((s) => s.el)].sort((a, b) => (axis === "x" ? a.x - b.x : a.y - b.y));
    if (els.length < 3) return;
    const size = (e: DesignElement) => (axis === "x" ? e.w : heightOf(e));
    const start = axis === "x" ? els[0].x : els[0].y;
    const end = axis === "x" ? els[els.length - 1].x + els[els.length - 1].w : els[els.length - 1].y + heightOf(els[els.length - 1]);
    const gap = (end - start - els.reduce((s, e) => s + size(e), 0)) / (els.length - 1);
    let cursor = start;
    const pos = new Map<string, number>();
    for (const e of els) {
      pos.set(e.id, round(cursor));
      cursor += size(e) + gap;
    }
    patchSelected((el) => (pos.has(el.id) ? (axis === "x" ? { ...el, x: pos.get(el.id)! } : { ...el, y: pos.get(el.id)! }) : el));
  };

  /** Where new content goes: under the lowest element of the last page. */
  const insertionPoint = () => {
    const page = designRef.current.pages.length - 1;
    const bottom = contentBottom(designRef.current.pages[page]);
    return { page, y: Math.min(PAGE_H - 60, bottom ? bottom + 8 : 40) };
  };

  const addText = (kind: "title" | "subtitle" | "body" | "list") => {
    const { page, y } = insertionPoint();
    const words = PRESET_TEXT[variant.lang] ?? PRESET_TEXT.fr;
    // New texts take the CV's font, and titles its accent colour.
    const font = mainFont(designRef.current) ?? "gelasio";
    const accent = accentOf(designRef.current) ?? "#111111";
    const presets: Record<typeof kind, { role: string; text: string; style: Partial<TextStyle>; list?: TextElement["list"] }> = {
      title: { role: "heading", text: words.title, style: { size: 11, bold: true, color: accent } },
      subtitle: { role: "subtitle", text: words.subtitle, style: { bold: true, italic: true } },
      body: { role: "body", text: words.body, style: { align: "justify" } },
      list: { role: "bullets", text: words.list, style: { align: "justify" }, list: "dash" },
    };
    const p = presets[kind];
    insert(page, [{ type: "text", id: newId("t"), role: p.role, x: 44, y, w: PAGE_W - 88, text: p.text, list: p.list ?? "none", style: textStyleSchema.parse({ size: 9.2, font, ...p.style }) }]);
    scrollToPage(page);
  };

  const addShape = (kind: "line" | "rect") => {
    const { page, y } = insertionPoint();
    insert(page, [kind === "line" ? { type: "line", id: newId("l"), x: 44, y, w: PAGE_W - 88, h: 0.6, color: "#9a9a9a" } : { type: "rect", id: newId("r"), x: 44, y, w: 160, h: 60, fill: "#eef2ff", stroke: null, strokeWidth: 0, radius: 6 }]);
    scrollToPage(page);
  };

  /** Inserts an entry of the library (experience, project, education) as title + dates + bullets. */
  const insertEntry = (entry: CvEntryView) => {
    const { page, y } = insertionPoint();
    const { measure, dispose } = createDomMeasure();
    try {
      const W = PAGE_W - 88;
      // In the CV's own font.
      const font = mainFont(designRef.current) ?? "gelasio";
      const datesW = entry.dates ? Math.min(150, Math.max(70, entry.dates.length * 4.6)) : 0;
      const els: DesignElement[] = [];
      const title: TextElement = { type: "text", id: newId("t"), role: "entry-title", x: 44, y, w: W - datesW - 10, text: entry.title, list: "none", style: textStyleSchema.parse({ font, bold: true, italic: true }) };
      title.h = measure(title);
      els.push(title);
      let bottom = y + title.h;
      if (entry.dates) {
        const dates: TextElement = { type: "text", id: newId("t"), role: "dates", x: 44 + W - datesW, y, w: datesW, text: entry.dates, list: "none", style: textStyleSchema.parse({ font, color: "#444444", align: "right" }) };
        dates.h = measure(dates);
        els.push(dates);
        bottom = Math.max(bottom, y + dates.h);
      }
      if (entry.subtitle) {
        const sub: TextElement = { type: "text", id: newId("t"), role: "subtitle", x: 44, y: bottom, w: W, text: entry.subtitle, list: "none", style: textStyleSchema.parse({ font, size: 8.8, italic: true, color: "#444444" }) };
        sub.h = measure(sub);
        els.push(sub);
        bottom += sub.h;
      }
      if (entry.bullets.length) {
        const bullets: TextElement = { type: "text", id: newId("t"), role: "bullets", x: 48, y: bottom, w: W - 4, text: entry.bullets.join("\n"), list: "dash", style: textStyleSchema.parse({ font, align: "justify" }) };
        bullets.h = measure(bullets);
        els.push(bullets);
      }
      insert(page, els);
      scrollToPage(page);
    } finally {
      dispose();
    }
  };

  /** Changes for the whole CV (Design panel): one history step, texts measured again afterwards. */
  const restyleAll = (fn: (d: CvDesign) => CvDesign) => {
    const before = designRef.current;
    const next = fn(before);
    if (next === before) return;
    watchGrowth(before, rowLeaders(before));
    commit(next, before);
  };

  const pageBoxes = useRef<(HTMLDivElement | null)[]>([]);
  const scrollToPage = (index: number) => requestAnimationFrame(() => pageBoxes.current[index]?.scrollIntoView({ behavior: "smooth", block: "start" }));
  const addPage = () => {
    if (designRef.current.pages.length >= 6) return;
    commit({ ...designRef.current, pages: [...designRef.current.pages, { id: newId("p"), elements: [] }] });
    scrollToPage(designRef.current.pages.length - 1);
  };
  const removePage = (index: number) => {
    if (designRef.current.pages.length < 2) return;
    commit({ ...designRef.current, pages: designRef.current.pages.filter((_, i) => i !== index) });
    setSelection([]);
  };

  // ---------------------------------------------------------------------------
  // Keyboard
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (editingId) {
        if (e.key === "Escape") {
          e.preventDefault();
          editRef.current?.blur();
        }
        return;
      }
      if (isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (mod && key === "d") {
        e.preventDefault();
        duplicate();
      } else if (mod && key === "c" && selected.length) clipboard.current = selected.map((s) => s.el);
      else if (mod && key === "v" && clipboard.current.length) {
        e.preventDefault();
        duplicate(clipboard.current);
      } else if (mod && key === "a") {
        e.preventDefault();
        const page = selected[0]?.page ?? 0;
        setSelection(designRef.current.pages[page].elements.map((el) => el.id));
      } else if ((e.key === "Delete" || e.key === "Backspace") && selected.length) {
        e.preventDefault();
        removeSelected();
      } else if (e.key === "Escape") setSelection([]);
      else if (e.key === "Enter" && selected.length === 1 && selected[0].el.type === "text") {
        e.preventDefault();
        startEditing(selected[0].el.id);
      } else if (e.key.startsWith("Arrow") && selected.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        patchSelected((el) => (el.locked ? el : { ...el, x: round(el.x + dx), y: round(el.y + dy) }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------------------------------------------------------------------------
  // Name, preview, export
  // ---------------------------------------------------------------------------

  const rename = async () => {
    const n = name.trim();
    if (!n || n === variant.name) return setName(variant.name);
    const r = await renameVariantAction(variant.id, n);
    if (!r.ok) {
      toast.error(r.error);
      setName(variant.name);
    }
  };

  const openPreview = async () => {
    await flush();
    setPreview(`/api/cv/variants/${variant.id}/pdf?t=${Date.now()}`);
  };

  const exportPdf = async () => {
    setExporting(true);
    try {
      await flush();
      const r = await exportVariantAction(variant.id);
      if (!r.ok) return void toast.error(r.error);
      toast.success(t("editor.exported", { fileName: r.data.fileName ?? "" }), { action: { label: t("editor.download"), onClick: () => window.open(`/api/files/versions/${r.data.versionId}?download=1`, "_blank") } });
    } finally {
      setExporting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Claude
  // ---------------------------------------------------------------------------

  const [instruction, setInstruction] = useState("");
  const [offerId, setOfferId] = useState<string>("none");
  const [claudeBusy, setClaudeBusy] = useState(false);
  const [claudeNote, setClaudeNote] = useState<{ summary: string; refused: RefusedOp[] } | null>(null);
  const [claudeFocused, setClaudeFocused] = useState(false);
  const claudeInputRef = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = claudeInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const max = 6 * 20 + 16;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [instruction]);

  const askClaude = async (text = instruction) => {
    const ask = text.trim();
    if (!ask || claudeBusy) return;
    if (editingId) editRef.current?.blur();
    setClaudeBusy(true);
    setClaudeNote(null);
    const before = designRef.current;
    const r = await editCvWithClaudeAction(variant.id, { instruction: ask, design: before, opportunityId: offerId === "none" ? null : offerId });
    setClaudeBusy(false);
    if (!r.ok) return void toast.error(r.error);
    const changedTexts = before.pages.flatMap((pg) => pg.elements.filter((el) => el.type === "text" && JSON.stringify(findElement(r.data.design, el.id)?.el) !== JSON.stringify(el)).map((el) => el.id));
    if (r.data.applied) {
      watchGrowth(before, changedTexts);
      commit(r.data.design, before);
    }
    setInstruction("");
    setClaudeNote({ summary: r.data.summary, refused: r.data.refused });
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  // Zoom: the page fits the canvas until the person zooms by hand (« Ajuster » goes back to fitting).
  useLayoutEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const update = () => {
      const isNarrow = window.innerWidth < NARROW;
      setNarrow(isNarrow);
      if (!autoFit) return;
      const room = node.clientWidth - (isNarrow ? 24 : 112);
      setZoom(Math.max(0.3, Math.min(1.2, Math.floor((room / PAGE_W) * 100) / 100)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [autoFit]);
  const zoomBy = (delta: number) => {
    setAutoFit(false);
    setZoom((z) => Math.max(0.3, Math.min(3, Math.round((z + delta) * 10) / 10)));
  };

  const canUndo = hist.past > 0;
  const canRedo = hist.future > 0;
  const textStyle = selectedTexts[0]?.style;
  const single = selected.length === 1 ? selected[0].el : null;
  const lang = variant.lang;
  const library = CV_SECTIONS.map((section) => ({ section, items: entries.filter((e) => e.section === section && e.lang === lang) })).filter((g) => g.items.length);
  const togglePanel = (key: PanelKey) => setPanel((p) => (p === key ? null : key));
  // Insert from a panel on a phone: the sheet closes so the person sees the result.
  const fromPanel = (fn: () => void) => {
    fn();
    if (narrow) setPanel(null);
  };
  const selectionPage = selected.length && selected.every((s) => s.page === selected[0].page) ? selected[0].page : null;
  const font = mainFont(design);
  const accent = accentOf(design);

  const panelBody =
    panel === "elements" ? (
      <div className="space-y-5">
        <PanelSection title={t("editor.panels.texts")}>
          <div className="space-y-1.5">
            <PresetButton onClick={() => fromPanel(() => addText("title"))} className="text-lg font-bold">
              {t("editor.add.heading")}
            </PresetButton>
            <PresetButton onClick={() => fromPanel(() => addText("subtitle"))} className="text-sm font-semibold italic">
              {t("editor.add.subtitle")}
            </PresetButton>
            <PresetButton onClick={() => fromPanel(() => addText("body"))} className="text-xs">
              {t("editor.add.body")}
            </PresetButton>
            <PresetButton onClick={() => fromPanel(() => addText("list"))} className="text-xs">
              <span className="flex items-center gap-2">
                <List className="size-3.5 text-muted-foreground" /> {t("editor.add.list")}
              </span>
            </PresetButton>
          </div>
        </PanelSection>
        <PanelSection title={t("editor.panels.shapes")}>
          <div className="grid grid-cols-2 gap-1.5">
            <ShapeButton label={t("editor.add.line")} onClick={() => fromPanel(() => addShape("line"))}>
              <span className="h-0.5 w-10 rounded bg-foreground/60" />
            </ShapeButton>
            <ShapeButton label={t("editor.add.shape")} onClick={() => fromPanel(() => addShape("rect"))}>
              <span className="h-7 w-10 rounded-md bg-highlight-100 ring-1 ring-highlight-200" />
            </ShapeButton>
          </div>
        </PanelSection>
      </div>
    ) : panel === "content" ? (
      library.length ? (
        <div className="space-y-4">
          <p className="copy-xs text-muted-foreground">{t("editor.panels.contentHint")}</p>
          {library.map((g) => (
            <PanelSection key={g.section} title={tl(`cvSection.${g.section}`)}>
              <div className="space-y-1">
                {g.items.map((e) => (
                  <button key={e.id} type="button" onClick={() => fromPanel(() => insertEntry(e))} className="group/entry flex w-full items-start gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-xs transition-colors hover:border-border hover:bg-background" title={t("editor.addToCv")}>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-medium text-foreground">{e.title}</span>
                      {e.dates && <span className="text-muted-foreground">{e.dates}</span>}
                    </span>
                    <Plus className="mt-0.5 size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/entry:opacity-100" />
                  </button>
                ))}
              </div>
            </PanelSection>
          ))}
        </div>
      ) : (
        <p className="copy-sm text-muted-foreground">{t("editor.panels.contentEmpty")}</p>
      )
    ) : panel === "design" ? (
      <div className="space-y-5">
        <PanelSection title={t("editor.panels.font")}>
          <div className="space-y-1.5">
            {FONTS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => restyleAll((d) => applyFont(d, f as FontKey))}
                aria-pressed={font === f}
                className={cn("flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors", font === f ? "border-highlight-400 bg-highlight-50" : "border-border bg-background hover:bg-hover")}
                style={{ fontFamily: FONT_CSS[f] }}
              >
                {FONT_LABEL[f]}
                {font === f && <Check className="size-4 text-highlight-600" />}
              </button>
            ))}
          </div>
        </PanelSection>
        <PanelSection title={t("editor.panels.accent")} description={t("editor.panels.accentHint")}>
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => restyleAll((d) => applyAccent(d, c))}
                aria-pressed={accent === c}
                aria-label={t("editor.panels.accentSwatch", { color: c })}
                className={cn("size-7 rounded-full ring-offset-2 ring-offset-background transition-shadow", accent === c ? "ring-2 ring-highlight-500" : "ring-1 ring-border hover:ring-2")}
                style={{ background: c }}
              />
            ))}
            <label className="relative flex size-7 cursor-pointer items-center justify-center rounded-full border border-dashed border-border text-muted-foreground hover:bg-hover" title={t("editor.panels.accentCustom")}>
              <Plus className="size-3.5" />
              <input type="color" value={accent ?? "#111111"} onChange={(e) => restyleAll((d) => applyAccent(d, e.target.value))} className="absolute inset-0 cursor-pointer opacity-0" aria-label={t("editor.panels.accentCustom")} />
            </label>
          </div>
        </PanelSection>
        <PanelSection title={t("editor.panels.textSize")} description={t("editor.panels.textSizeHint")}>
          <div className="grid grid-cols-2 gap-1.5">
            <Button variant="outline" size="sm" onClick={() => restyleAll((d) => scaleText(d, 1 / 1.05))}>
              <AArrowDown /> {t("editor.panels.smaller")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => restyleAll((d) => scaleText(d, 1.05))}>
              <AArrowUp /> {t("editor.panels.bigger")}
            </Button>
          </div>
        </PanelSection>
      </div>
    ) : panel === "pages" ? (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {design.pages.map((pg, i) => (
            <div key={pg.id} className="group/page space-y-1">
              <button type="button" onClick={() => fromPanel(() => scrollToPage(i))} className="block w-full overflow-hidden rounded-md bg-white shadow-card ring-1 ring-black/5 transition-shadow hover:ring-2 hover:ring-highlight-400" aria-label={t("editor.page", { number: i + 1 })}>
                <FitPageThumb page={pg} className="w-full" />
              </button>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{t("editor.page", { number: i + 1 })}</span>
                {design.pages.length > 1 && (
                  <button type="button" onClick={() => removePage(i)} className="rounded p-0.5 hover:bg-hover hover:text-destructive" aria-label={t("editor.deletePageNumber", { number: i + 1 })} title={t("editor.deletePage")}>
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        {design.pages.length < 6 && (
          <Button variant="outline" size="sm" className="w-full" onClick={() => fromPanel(addPage)}>
            <Plus /> {t("editor.addPage")}
          </Button>
        )}
        <label className="flex items-start gap-2 rounded-lg bg-background p-2.5 text-xs text-muted-foreground">
          <input type="checkbox" className="mt-0.5" checked={pushDown} onChange={(e) => setPushDown(e.target.checked)} />
          {t("editor.pushDown")}
        </label>
      </div>
    ) : null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-muted-background text-foreground">
      {/* Top bar: back, name, history, zoom, preview and export */}
      <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-separator bg-background px-2 sm:gap-2 sm:px-3">
        <Button variant="ghost" size={narrow ? "icon-sm" : "sm"} asChild>
          <Link href={CV_SECTION_HREF} onClick={() => void flush()} aria-label={t("editor.back")}>
            <ArrowLeft /> {!narrow && t("editor.back")}
          </Link>
        </Button>
        <span className="hidden h-5 w-px bg-border sm:block" />
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void rename()} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} className="h-8 w-full min-w-0 border-transparent bg-transparent font-medium shadow-none hover:border-border sm:w-56 lg:w-72" aria-label={t("nameAria")} title={t("editor.nameTitle")} />
          <SaveState state={saveState} compact={narrow} />
        </div>
        <div className="flex items-center gap-0.5 sm:mx-auto">
          <ToolButton label={t("editor.undo")} onClick={undo} disabled={!canUndo}>
            <Undo2 />
          </ToolButton>
          <ToolButton label={t("editor.redo")} onClick={redo} disabled={!canRedo}>
            <Redo2 />
          </ToolButton>
          {!narrow && (
            <>
              <Sep />
              <ToolButton label={t("editor.zoomOut")} onClick={() => zoomBy(-0.1)}>
                <ZoomOut />
              </ToolButton>
              <span className="w-12 text-center text-xs text-muted-foreground tabular-nums">{t("editor.zoomValue", { value: Math.round(zoom * 100) })}</span>
              <ToolButton label={t("editor.zoomIn")} onClick={() => zoomBy(0.1)}>
                <ZoomIn />
              </ToolButton>
              <ToolButton label={t("editor.zoomFit")} onClick={() => setAutoFit(true)} active={autoFit}>
                <Maximize2 />
              </ToolButton>
            </>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {narrow ? (
            <ToolButton label={t("editor.preview")} onClick={() => void openPreview()}>
              <Eye />
            </ToolButton>
          ) : (
            <Button variant="outline" size="sm" onClick={() => void openPreview()}>
              <Eye /> {t("editor.preview")}
            </Button>
          )}
          <Button variant="highlight" size="sm" onClick={() => void exportPdf()} disabled={exporting} aria-label={t("editor.export")}>
            {exporting ? <Loader2 className="animate-spin" /> : <Download />} {!narrow && t("editor.export")}
          </Button>
        </div>
      </header>

      <div className={cn("flex min-h-0 flex-1", narrow && "flex-col-reverse")}>
        {/* Rail of tools: a slim column on the left, a bottom bar on phones */}
        <nav aria-label={t("editor.panels.aria")} className={cn("flex shrink-0 bg-background", narrow ? "h-16 items-stretch justify-around border-t border-separator px-1" : "w-[76px] flex-col items-stretch gap-1 border-r border-separator px-1.5 py-2")}>
          {PANELS.map(({ key, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => togglePanel(key)}
              aria-pressed={panel === key}
              className={cn(
                "flex flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] leading-tight font-medium transition-colors",
                narrow ? "flex-1" : "py-2.5",
                panel === key ? "bg-highlight-50 text-highlight-700" : "text-muted-foreground hover:bg-hover hover:text-foreground",
              )}
            >
              <Icon className="size-5" strokeWidth={1.75} />
              {t(`editor.panels.${key}`)}
            </button>
          ))}
        </nav>

        <div className="relative flex min-h-0 min-w-0 flex-1">
          {/* Panel of the selected tool (a sheet over the page on phones) */}
          {panel && (
            <aside
              className={cn(
                "flex flex-col bg-muted-background",
                narrow ? "absolute inset-x-0 bottom-0 z-20 max-h-[60%] rounded-t-2xl border-t border-separator shadow-[0_-8px_30px_rgba(0,0,0,0.12)]" : "w-72 shrink-0 border-r border-separator",
              )}
              aria-label={t(`editor.panels.${panel}`)}
            >
              <div className="flex h-11 shrink-0 items-center justify-between px-4">
                <p className="heading-sm text-foreground">{t(`editor.panels.${panel}`)}</p>
                <Button variant="ghost-secondary" size="icon-xs" onClick={() => setPanel(null)} aria-label={t("editor.panels.close")}>
                  <X />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{panelBody}</div>
            </aside>
          )}

          <main ref={canvasRef} className="relative min-w-0 flex-1 overflow-auto bg-stone-200/60 dark:bg-stone-950" onPointerDown={(e) => e.target === e.currentTarget && setSelection([])}>
            {/* Contextual toolbar: what can be changed on the selection */}
            <div className="pointer-events-none sticky top-0 z-10 flex justify-center px-2 pt-2 sm:px-3 sm:pt-3">
              {selected.length > 0 || editingId ? (
                <div className="pointer-events-auto flex h-11 max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-border bg-background px-1.5 shadow-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {onlyTexts && textStyle && (
                    <>
                      <Select value={textStyle.font} onValueChange={(v) => styleTexts({ font: v as TextStyle["font"] })}>
                        <SelectTrigger size="sm" className="h-8 w-36 shrink-0 border-transparent bg-transparent shadow-none hover:bg-hover" aria-label={t("editor.font")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[60]">
                          {FONTS.map((f) => (
                            <SelectItem key={f} value={f}>
                              <span style={{ fontFamily: FONT_CSS[f] }}>{FONT_LABEL[f]}</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Sep />
                      <div className="flex shrink-0 items-center">
                        <ToolButton label={t("editor.smaller")} onClick={() => styleTexts({ size: Math.max(4, Math.round((textStyle.size - 0.5) * 10) / 10) })}>
                          <Minus />
                        </ToolButton>
                        <Input
                          key={`${selection.join()}-${textStyle.size}`}
                          defaultValue={textStyle.size}
                          onBlur={(e) => {
                            const v = Number(e.target.value.replace(",", "."));
                            if (Number.isFinite(v) && v >= 4 && v <= 96 && v !== textStyle.size) styleTexts({ size: v });
                          }}
                          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
                          className="h-8 w-12 px-1 text-center tabular-nums"
                          aria-label={t("editor.fontSize")}
                        />
                        <ToolButton label={t("editor.bigger")} onClick={() => styleTexts({ size: Math.min(96, Math.round((textStyle.size + 0.5) * 10) / 10) })}>
                          <Plus />
                        </ToolButton>
                      </div>
                      <Sep />
                      <label className="relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[10px] hover:bg-hover" title={t("editor.textColor")}>
                        <span className="flex flex-col items-center">
                          <span className="text-sm leading-none font-semibold">A</span>
                          <span className="mt-0.5 h-1 w-4 rounded-full border border-black/10" style={{ background: textStyle.color }} />
                        </span>
                        <input type="color" value={textStyle.color} onChange={(e) => styleTexts({ color: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" aria-label={t("editor.textColor")} />
                      </label>
                      <ToolButton label={t("editor.bold")} active={editingId ? false : textStyle.bold} onMouseDown={(e) => e.preventDefault()} onClick={() => (editingId ? document.execCommand("bold") : styleTexts({ bold: !textStyle.bold }))}>
                        <Bold />
                      </ToolButton>
                      <ToolButton label={t("editor.italic")} active={editingId ? false : textStyle.italic} onMouseDown={(e) => e.preventDefault()} onClick={() => (editingId ? document.execCommand("italic") : styleTexts({ italic: !textStyle.italic }))}>
                        <Italic />
                      </ToolButton>
                      <ToolButton label={t("editor.uppercase")} active={textStyle.uppercase} onClick={() => styleTexts({ uppercase: !textStyle.uppercase })}>
                        <CaseUpper />
                      </ToolButton>
                      <Sep />
                      <DropdownMenu>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={t("editor.alignment")}>
                                {textStyle.align === "center" ? <AlignCenter /> : textStyle.align === "right" ? <AlignRight /> : textStyle.align === "justify" ? <AlignJustify /> : <AlignLeft />}
                              </Button>
                            </DropdownMenuTrigger>
                          </TooltipTrigger>
                          <TooltipContent className="z-[60]">{t("editor.alignment")}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent align="center" className="z-[60] min-w-0">
                          <div className="flex gap-0.5 p-0.5">
                            {(
                              [
                                ["left", AlignLeft],
                                ["center", AlignCenter],
                                ["right", AlignRight],
                                ["justify", AlignJustify],
                              ] as const
                            ).map(([a, Icon]) => (
                              <ToolButton key={a} label={t(`editor.align.${a}`)} active={textStyle.align === a} onClick={() => styleTexts({ align: a })}>
                                <Icon />
                              </ToolButton>
                            ))}
                          </div>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <ToolButton
                        label={selectedTexts[0].list === "none" ? t("editor.list.dash") : selectedTexts[0].list === "dash" ? t("editor.list.bullet") : t("editor.list.none")}
                        active={selectedTexts[0].list !== "none"}
                        onClick={() => patchSelected((el) => (el.type === "text" ? { ...el, list: el.list === "none" ? "dash" : el.list === "dash" ? "bullet" : "none" } : el))}
                      >
                        <List />
                      </ToolButton>
                      <Select value={String(textStyle.lineHeight)} onValueChange={(v) => styleTexts({ lineHeight: Number(v) })}>
                        <SelectTrigger size="sm" className="h-8 w-auto shrink-0 border-transparent bg-transparent shadow-none hover:bg-hover" title={t("editor.lineHeight")} aria-label={t("editor.lineHeight")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[60]">
                          {[...new Set([1, 1.1, 1.15, 1.2, 1.25, 1.3, 1.4, 1.5, 1.75, 2, textStyle.lineHeight])]
                            .sort((a, b) => a - b)
                            .map((v) => (
                              <SelectItem key={v} value={String(v)}>
                                {t("editor.lineHeightValue", { value: String(v) })}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <Select value={String(textStyle.letterSpacing)} onValueChange={(v) => styleTexts({ letterSpacing: Number(v) })}>
                        <SelectTrigger size="sm" className="h-8 w-auto shrink-0 border-transparent bg-transparent shadow-none hover:bg-hover" title={t("editor.letterSpacing")} aria-label={t("editor.letterSpacing")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[60]">
                          {[...new Set([-0.3, 0, 0.3, 0.6, 1, 1.5, 2, 3, textStyle.letterSpacing])]
                            .sort((a, b) => a - b)
                            .map((v) => (
                              <SelectItem key={v} value={String(v)}>
                                {t("editor.letterSpacingValue", { value: v > 0 ? `+${v}` : String(v) })}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </>
                  )}
                  {single?.type === "line" && (
                    <>
                      <ColorField label={t("editor.color")} value={single.color} onChange={(c) => patchSelected((el) => (el.type === "line" ? { ...el, color: c } : el))} />
                      <Select value={String(single.h)} onValueChange={(v) => patchSelected((el) => (el.type === "line" ? { ...el, h: Number(v) } : el))}>
                        <SelectTrigger size="sm" className="h-8 w-auto border-transparent bg-transparent shadow-none hover:bg-hover" aria-label={t("editor.thicknessLabel")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[60]">
                          {[...new Set([0.3, 0.6, 1, 1.5, 2, 3, 4, single.h])]
                            .sort((a, b) => a - b)
                            .map((v) => (
                              <SelectItem key={v} value={String(v)}>
                                {t("editor.thickness", { value: String(v) })}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </>
                  )}
                  {single?.type === "rect" && (
                    <>
                      <ColorField label={t("editor.fill")} value={single.fill ?? "#ffffff"} onChange={(c) => patchSelected((el) => (el.type === "rect" ? { ...el, fill: c } : el))} />
                      <ColorField label={t("editor.border")} value={single.stroke ?? "#9a9a9a"} onChange={(c) => patchSelected((el) => (el.type === "rect" ? { ...el, stroke: c, strokeWidth: el.strokeWidth || 1 } : el))} />
                      <Select value={String(single.radius)} onValueChange={(v) => patchSelected((el) => (el.type === "rect" ? { ...el, radius: Number(v) } : el))}>
                        <SelectTrigger size="sm" className="h-8 w-auto border-transparent bg-transparent shadow-none hover:bg-hover" aria-label={t("editor.radiusLabel")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[60]">
                          {[...new Set([0, 2, 4, 6, 8, 12, 20, single.radius])]
                            .sort((a, b) => a - b)
                            .map((v) => (
                              <SelectItem key={v} value={String(v)}>
                                {t("editor.radius", { value: String(v) })}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </>
                  )}
                  {!onlyTexts && !single && <span className="px-2 text-xs whitespace-nowrap text-muted-foreground">{t("editor.selectedCount", { count: selected.length })}</span>}
                </div>
              ) : (
                !narrow && <p className="pointer-events-auto rounded-full bg-background/80 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur">{t("editor.hint")}</p>
              )}
            </div>

            <div className="mx-auto flex w-max flex-col items-center gap-6 px-3 pt-4 pb-56 sm:px-12">
              {design.pages.map((pg, p) => {
                const overflow = contentBottom(pg) > PAGE_H + 0.5;
                const selBox =
                  selectionPage === p && !editingId && !dragging
                    ? (() => {
                        const els = selected.map((s) => s.el);
                        const x0 = Math.min(...els.map((e) => e.x));
                        const y0 = Math.min(...els.map((e) => e.y));
                        const x1 = Math.max(...els.map((e) => e.x + e.w));
                        const y1 = Math.max(...els.map((e) => e.y + heightOf(e)));
                        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
                      })()
                    : null;
                return (
                  <div
                    key={pg.id}
                    ref={(node) => {
                      pageBoxes.current[p] = node;
                    }}
                    className="scroll-mt-16 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {t("editor.page", { number: p + 1 })}
                        {overflow && <span className="ml-2 text-destructive">{t("editor.overflow")}</span>}
                      </span>
                      {design.pages.length > 1 && (
                        <button type="button" onClick={() => removePage(p)} className="rounded px-1 hover:text-destructive">
                          {t("editor.deletePage")}
                        </button>
                      )}
                    </div>
                    <div className="relative bg-white shadow-lg ring-1 ring-black/5" style={{ width: PAGE_W * zoom, height: PAGE_H * zoom }}>
                      <div
                        ref={(node) => {
                          pageRefs.current[p] = node;
                        }}
                        className="absolute top-0 left-0 origin-top-left text-[#111] select-none"
                        style={{ width: PAGE_W, height: PAGE_H, transform: `scale(${zoom})` }}
                        onPointerDown={(e) => onPagePointerDown(e, p)}
                      >
                        {pg.elements.map((el) => {
                          const isSel = selection.includes(el.id);
                          if (el.type === "text" && editingId === el.id)
                            return (
                              // Own key: React must drop this node (and the DOM typed into it) when editing ends.
                              <div
                                key={`edit-${el.id}`}
                                ref={editorRef}
                                data-text-id={el.id}
                                contentEditable
                                suppressContentEditableWarning
                                spellCheck
                                lang={lang}
                                className="cv-text outline outline-2 outline-[#8b5cf6] outline-offset-1 select-text"
                                style={{ position: "absolute", left: el.x, top: el.y, width: el.w, minHeight: el.style.size * el.style.lineHeight, cursor: "text", ...textCss(el) }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onBlur={finishEditing}
                              />
                            );
                          return (
                            <div
                              key={el.id}
                              data-el={el.id}
                              className={cn("absolute", !el.locked && "cursor-move", el.locked && "cursor-default")}
                              style={{ left: el.x, top: el.y, width: el.w, height: el.type === "text" ? undefined : Math.max(el.h, 4) }}
                              onPointerDown={(e) => onElementPointerDown(e, p, el)}
                              onDoubleClick={() => el.type === "text" && startEditing(el.id)}
                            >
                              {el.type === "text" ? (
                                <div className="cv-text" data-text-id={el.id} style={textCss(el)}>
                                  <TextContent el={el} />
                                </div>
                              ) : (
                                <div className="pointer-events-none absolute inset-0">
                                  <ElementView el={{ ...el, x: 0, y: 0 }} />
                                </div>
                              )}
                              {!isSel && <div className="pointer-events-none absolute -inset-px rounded-[1px] opacity-0 ring-1 ring-[#8b5cf6]/60 hover:opacity-100" />}
                            </div>
                          );
                        })}

                        {/* Selection frames and handles (constant size on screen) */}
                        {selected
                          .filter((s) => s.page === p && s.el.id !== editingId)
                          .map(({ el }) => {
                            const h = heightOf(el);
                            const hs = (narrow ? 12 : 8) / zoom;
                            const handles = el.locked || selected.length > 1 ? [] : el.type === "rect" ? ["nw", "n", "ne", "e", "se", "s", "sw", "w"] : ["w", "e"];
                            return (
                              <div key={`sel-${el.id}`} className="pointer-events-none absolute" style={{ left: el.x, top: el.y, width: el.w, height: Math.max(h, 2) }}>
                                <div className="absolute inset-0" style={{ outline: `${1.5 / zoom}px solid ${el.locked ? "#a8a29e" : "#8b5cf6"}` }} />
                                {handles.map((hd) => {
                                  const left = hd.includes("w") ? 0 : hd.includes("e") ? el.w : el.w / 2;
                                  const top = hd.includes("n") ? 0 : hd.includes("s") ? Math.max(h, 2) : Math.max(h, 2) / 2;
                                  const vertical = hd === "w" || hd === "e";
                                  return (
                                    <div
                                      key={hd}
                                      className="pointer-events-auto absolute touch-none rounded-full border bg-white shadow-sm"
                                      style={{
                                        left: left - (vertical ? hs / 3 : hs / 2),
                                        top: top - (vertical ? hs : hs / 2),
                                        width: vertical ? (hs * 2) / 3 : hs,
                                        height: vertical ? hs * 2 : hs,
                                        borderColor: "#8b5cf6",
                                        borderWidth: 1 / zoom,
                                        cursor: hd === "n" || hd === "s" ? "ns-resize" : vertical ? "ew-resize" : hd === "nw" || hd === "se" ? "nwse-resize" : "nesw-resize",
                                      }}
                                      onPointerDown={(e) => onHandlePointerDown(e, p, el.id, hd)}
                                    />
                                  );
                                })}
                              </div>
                            );
                          })}

                        {/* Alignment guides */}
                        {guides?.page === p &&
                          guides.guides.map((g, i) => (
                            <div key={i} className="pointer-events-none absolute bg-[#ff2fb3]" style={g.axis === "x" ? { left: g.at - 0.5 / zoom, top: 0, width: 1 / zoom, height: PAGE_H } : { top: g.at - 0.5 / zoom, left: 0, height: 1 / zoom, width: PAGE_W }} />
                          ))}
                        {marquee?.page === p && <div className="pointer-events-none absolute border border-[#8b5cf6] bg-[#8b5cf6]/10" style={{ left: marquee.box.x, top: marquee.box.y, width: marquee.box.w, height: marquee.box.h }} />}
                      </div>

                      {/* Small toolbar next to the selection (on screen, outside the scaled page) */}
                      {selBox && (
                        <SelectionToolbar box={selBox} zoom={zoom}>
                          {single?.type === "text" && !single.locked && (
                            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => startEditing(single.id)}>
                              <PenLine /> {t("editor.editText")}
                            </Button>
                          )}
                          <ToolButton label={t("editor.duplicate")} onClick={() => duplicate()}>
                            <Copy />
                          </ToolButton>
                          <ToolButton label={selected.every((s) => s.el.locked) ? t("editor.unlock") : t("editor.lock")} onClick={() => patchSelected((el) => ({ ...el, locked: !selected.every((s) => s.el.locked) }))}>
                            {selected.every((s) => s.el.locked) ? <Unlock /> : <Lock />}
                          </ToolButton>
                          <DropdownMenu>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" aria-label={t("editor.position.button")}>
                                    <MoreHorizontal />
                                  </Button>
                                </DropdownMenuTrigger>
                              </TooltipTrigger>
                              <TooltipContent className="z-[60]">{t("editor.position.button")}</TooltipContent>
                            </Tooltip>
                            <DropdownMenuContent align="end" className="z-[60] w-56">
                              <DropdownMenuLabel>{selected.length > 1 ? t("editor.position.alignSelection") : t("editor.position.alignPage")}</DropdownMenuLabel>
                              <DropdownMenuItem onClick={() => align("left")}>
                                <AlignHorizontalJustifyStart /> {t("editor.position.left")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => align("hcenter")}>
                                <AlignHorizontalJustifyCenter /> {t("editor.position.hcenter")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => align("right")}>
                                <AlignHorizontalJustifyEnd /> {t("editor.position.right")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => align("top")}>
                                <AlignVerticalJustifyStart /> {t("editor.position.top")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => align("vcenter")}>
                                <AlignVerticalJustifyCenter /> {t("editor.position.vcenter")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => align("bottom")}>
                                <AlignVerticalJustifyEnd /> {t("editor.position.bottom")}
                              </DropdownMenuItem>
                              {selected.length > 2 && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={() => distribute("x")}>{t("editor.position.distributeX")}</DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => distribute("y")}>{t("editor.position.distributeY")}</DropdownMenuItem>
                                </>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => reorder("front")}>
                                <ArrowUpToLine /> {t("editor.position.front")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => reorder("back")}>
                                <ArrowDownToLine /> {t("editor.position.back")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          <ToolButton label={t("editor.remove")} onClick={removeSelected} className="hover:text-destructive">
                            <Trash2 />
                          </ToolButton>
                        </SelectionToolbar>
                      )}
                    </div>
                  </div>
                );
              })}
              {design.pages.length < 6 && (
                <Button variant="outline" size="sm" onClick={addPage}>
                  <Plus /> {t("editor.addPage")}
                </Button>
              )}
            </div>
          </main>

          {/* Claude */}
          {!(narrow && panel) && (
            <div className="pointer-events-none absolute right-0 bottom-0 z-10 flex justify-center px-3 pb-3" style={{ left: panel && !narrow ? 288 : 0 }}>
              <div className="pointer-events-auto w-full max-w-2xl space-y-2">
                {claudeNote && (
                  <div className="rounded-2xl border border-border bg-background px-3 py-2 text-sm shadow-lg">
                    <div className="flex items-start gap-2">
                      <Sparkles className="mt-0.5 size-4 shrink-0 text-highlight-500" />
                      <p className="min-w-0 flex-1">{claudeNote.summary}</p>
                      <Button size="xs" variant="ghost" onClick={() => (undo(), setClaudeNote(null))} disabled={!canUndo}>
                        {t("editor.claude.undo")}
                      </Button>
                      <Button size="icon-xs" variant="ghost" onClick={() => setClaudeNote(null)} aria-label={t("editor.claude.close")}>
                        <Check />
                      </Button>
                    </div>
                    {claudeNote.refused.length > 0 && (
                      <ul className="mt-1 list-disc pl-9 text-xs text-warning-700">
                        {claudeNote.refused.map((r, i) => (
                          <li key={i}>{r.kind === "add" ? tRefused("add", { numbers: r.numbers.join(", ") }) : tRefused("text", { excerpt: r.excerpt ?? "", numbers: r.numbers.join(", ") })}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <div className="relative isolate">
                  <div aria-hidden className={cn("composer-halo pointer-events-none absolute -inset-[3px] -z-10 rounded-[23px] opacity-45 blur-md transition-opacity duration-300", (claudeFocused || claudeBusy) && "opacity-100")} />
                  <div className={cn("relative rounded-[20px] border bg-background shadow-lg transition-colors", claudeFocused || claudeBusy ? "border-transparent" : "border-border")}>
                    <textarea
                      ref={claudeInputRef}
                      value={instruction}
                      rows={1}
                      disabled={claudeBusy}
                      onChange={(e) => setInstruction(e.target.value)}
                      onFocus={() => setClaudeFocused(true)}
                      onBlur={() => setClaudeFocused(false)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void askClaude();
                        }
                      }}
                      placeholder={claudeBusy ? t("editor.claude.busy") : t("editor.claude.placeholder")}
                      className="block min-h-11 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-sm leading-5 outline-none placeholder:text-faint disabled:cursor-wait"
                      aria-label={t("editor.claude.aria")}
                    />
                    <div className="flex items-center gap-1.5 px-2 pt-1 pb-2">
                      <div className="min-w-0 flex-1">
                        {!instruction.trim() && !claudeBusy && (
                          <div className="flex items-center gap-1.5 overflow-x-auto px-1 [mask-image:linear-gradient(to_right,black_88%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                            <Sparkles className="size-3.5 shrink-0 text-highlight-500" aria-hidden />
                            {CLAUDE_SUGGESTIONS.map((key) => t(`editor.claude.suggestions.${key}`)).map((text) => (
                              <button
                                key={text}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => void askClaude(text)}
                                className="shrink-0 rounded-full bg-highlight-50 px-2.5 py-1 text-xs whitespace-nowrap text-highlight-700 transition-colors hover:bg-highlight-100"
                              >
                                {text}
                              </button>
                            ))}
                          </div>
                        )}
                        {claudeBusy && (
                          <p className="flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin" /> {t("editor.claude.busy")}
                          </p>
                        )}
                      </div>
                      <Select value={offerId} onValueChange={setOfferId}>
                        <SelectTrigger size="sm" className="h-7 w-auto max-w-40 shrink-0 gap-1 rounded-full border-transparent bg-muted-background px-2.5 text-xs shadow-none sm:max-w-52" title={t("editor.claude.offer")} aria-label={t("editor.claude.offer")}>
                          <Briefcase className="size-3.5 text-muted-foreground" />
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[60] max-h-72">
                          <SelectItem value="none">{t("editor.claude.noOffer")}</SelectItem>
                          {opportunities.map((o) => (
                            <SelectItem key={o.id} value={o.id}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button variant="highlight" size="icon-sm" onClick={() => void askClaude()} disabled={!instruction.trim() || claudeBusy} aria-label={t("editor.claude.send")}>
                        {claudeBusy ? <Loader2 className="animate-spin" /> : <ArrowUp />}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="z-[60] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("editor.previewTitle")}</DialogTitle>
          </DialogHeader>
          {preview && <PdfUrlPreview url={preview} title={`${name.trim() || variant.name}.pdf`} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ToolButton({ label, active, children, className, ...props }: { label: string; active?: boolean; children: React.ReactNode } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={active} className={cn("shrink-0", active && "bg-selected text-foreground", className)} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent className="z-[60]">{label}</TooltipContent>
    </Tooltip>
  );
}

function Sep() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-border" />;
}

function SaveState({ state, compact }: { state: "saved" | "saving" | "dirty" | "error"; compact?: boolean }) {
  const t = useTranslations("cv");
  const label = t(`editor.saveState.${state}`);
  return (
    <span className={cn("flex shrink-0 items-center gap-1.5 text-xs", state === "error" ? "text-destructive" : "text-muted-foreground")} title={label} role="status">
      {state === "saving" ? <Loader2 className="size-3.5 animate-spin" /> : state === "saved" ? <Check className="size-3.5" /> : <span className={cn("size-2 rounded-full", state === "error" ? "bg-destructive" : "bg-warning-400")} />}
      <span className={cn(compact && "sr-only")}>{label}</span>
    </span>
  );
}

function PanelSection({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="space-y-0.5">
        <p className="label-xs text-muted-foreground">{title}</p>
        {description && <p className="copy-xs text-faint">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function PresetButton({ onClick, className, children }: { onClick: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn("block w-full rounded-lg border border-border bg-background px-3 py-2.5 text-left text-foreground transition-colors hover:border-highlight-300 hover:bg-highlight-50", className)}>
      {children}
    </button>
  );
}

function ShapeButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex h-20 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-background text-xs text-muted-foreground transition-colors hover:border-highlight-300 hover:bg-highlight-50 hover:text-foreground">
      <span className="flex h-7 items-center">{children}</span>
      {label}
    </button>
  );
}

/** The small toolbar shown above the selection (below it when the selection touches the top of the page). */
function SelectionToolbar({ box, zoom, children }: { box: { x: number; y: number; w: number; h: number }; zoom: number; children: React.ReactNode }) {
  const above = box.y * zoom > 52;
  const center = Math.min(Math.max((box.x + box.w / 2) * zoom, 90), PAGE_W * zoom - 90);
  return (
    <div
      className="absolute z-[5] flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-border bg-background p-0.5 shadow-lg"
      style={{ left: center, top: above ? box.y * zoom - 46 : (box.y + box.h) * zoom + 10 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <label className="relative flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap hover:bg-hover">
      <span className="size-4 rounded-full border border-border" style={{ background: value }} />
      {label}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label} />
    </label>
  );
}
