"use client";

import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { editorSegments, fromEditorText, normalizeEditorText, selectionForEdit, templateVariables, tokenRanges, tokenText, toEditorText } from "@/lib/template-tokens";
import { cn } from "@/lib/utils";

export interface TemplateFieldHandle {
  insert: (key: string) => void;
}

// Same box for the textarea and the backdrop that paints the chips: any difference would misalign them.
const BOX = "w-full rounded-xl border px-3 py-2 font-sans copy-sm [overflow-wrap:break-word] whitespace-pre-wrap [tab-size:4]";

/**
 * Text field where template variables show as chips with their human label. Why a textarea + a painted backdrop
 * rather than a contentEditable: the browser keeps doing all the editing (typing, IME, spellcheck, undo, copy and
 * paste, mobile keyboards) on plain text, which contentEditable editors notoriously get wrong around atomic chips.
 * A chip is its label between two zero-width marks (see `@/lib/template-tokens`); we only steer the caret and the
 * selection so a chip is never cut, and convert `{{key}}` ⇄ chips on the way in and out.
 */
export const TemplateField = forwardRef<
  TemplateFieldHandle,
  {
    value: string;
    onChange: (stored: string) => void;
    onFocus?: () => void;
    singleLine?: boolean;
    placeholder?: string;
    id?: string;
    "aria-label"?: string;
    minRows?: number;
  }
>(function TemplateField({ value, onChange, onFocus, singleLine, placeholder, id, minRows = 1, ...aria }, ref) {
  const el = useRef<HTMLTextAreaElement | null>(null);
  const lastCaret = useRef(0);
  const pendingCaret = useRef<number | null>(null);
  const locale = useLocale();
  const text = toEditorText(value, locale);

  // Grow with the content (no inner scroll, so the backdrop never has to follow a scroll position).
  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
    if (pendingCaret.current !== null) {
      node.setSelectionRange(pendingCaret.current, pendingCaret.current);
      lastCaret.current = pendingCaret.current;
      pendingCaret.current = null;
    }
  }, [text]);

  const commit = (raw: string, caret: number) => {
    const clean = normalizeEditorText(singleLine ? raw.replace(/\r?\n/g, " ") : raw, locale);
    if (clean !== raw) pendingCaret.current = Math.min(clean.length, normalizeEditorText(raw.slice(0, caret), locale).length);
    onChange(fromEditorText(clean));
  };

  useImperativeHandle(ref, () => ({
    insert: (key: string) => {
      const node = el.current;
      if (!node) return;
      node.focus();
      const sel = selectionForEdit(node.value, node.selectionStart, node.selectionEnd, "insert");
      if (sel) node.setSelectionRange(sel[0], sel[1]);
      // execCommand keeps the browser's undo history; setRangeText is the fallback.
      const token = tokenText(key, locale);
      if (!document.execCommand("insertText", false, token)) {
        const start = node.selectionStart;
        const next = node.value.slice(0, start) + token + node.value.slice(node.selectionEnd);
        pendingCaret.current = start + token.length;
        commit(next, start + token.length);
      }
    },
  }));

  /** Keeps the caret out of chips, in the direction it was moving (arrow keys go past a chip in one step). */
  const onSelect = () => {
    const node = el.current;
    if (!node || node.selectionStart !== node.selectionEnd) return;
    const pos = node.selectionStart;
    const r = tokenRanges(node.value).find((t) => pos > t.start && pos < t.end);
    if (r) {
      const prev = lastCaret.current;
      const target = prev >= r.end ? r.start : prev <= r.start ? r.end : pos - r.start <= r.end - pos ? r.start : r.end;
      node.setSelectionRange(target, target);
      lastCaret.current = target;
      return;
    }
    lastCaret.current = pos;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const node = e.currentTarget;
    if (singleLine && e.key === "Enter") {
      e.preventDefault();
      return;
    }
    const kind = e.key === "Backspace" ? "Backspace" : e.key === "Delete" ? "Delete" : e.key.length === 1 || e.key === "Enter" ? "insert" : null;
    if (!kind || e.ctrlKey || e.metaKey || e.altKey) {
      // Ctrl+Backspace etc. still must not cut a chip: grow the selection first.
      if (kind === "Backspace" || kind === "Delete") {
        const sel = selectionForEdit(node.value, node.selectionStart, node.selectionEnd, kind);
        if (sel) node.setSelectionRange(sel[0], sel[1]);
      }
      return;
    }
    // Select the whole chip and let the browser delete or replace it natively (undo keeps working).
    const sel = selectionForEdit(node.value, node.selectionStart, node.selectionEnd, kind);
    if (sel) node.setSelectionRange(sel[0], sel[1]);
  };

  return (
    <div className="relative">
      <div aria-hidden className={cn(BOX, "pointer-events-none absolute inset-0 overflow-hidden border-transparent bg-field text-foreground")}>
        {editorSegments(text).map((s, i) =>
          s.type === "token" ? (
            <span key={i} className="rounded-[5px] bg-highlight-100 text-highlight-800 shadow-[0_0_0_2px_var(--color-highlight-100)] [box-decoration-break:clone]">
              {s.text}
            </span>
          ) : (
            <span key={i}>{s.text}</span>
          ),
        )}
        {/* Keeps the last empty line's height when the text ends with a line break. */}
        {"​"}
      </div>
      <textarea
        ref={el}
        id={id}
        aria-label={aria["aria-label"]}
        value={text}
        rows={minRows}
        placeholder={placeholder}
        spellCheck
        onFocus={onFocus}
        onSelect={onSelect}
        onKeyDown={onKeyDown}
        onChange={(e) => commit(e.target.value, e.target.selectionStart)}
        className={cn(
          BOX,
          "relative block resize-none overflow-hidden border-border-form bg-transparent text-transparent caret-foreground outline-none placeholder:text-muted-foreground focus-visible:border-border-form-active selection:bg-highlight-300/40",
        )}
      />
    </div>
  );
});

/** « Insérer une information »: the list of variables with their human label and an example. */
export function InsertVariableMenu({ onInsert }: { onInsert: (key: string) => void }) {
  const t = useTranslations("settings.emails");
  const locale = useLocale();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Plus /> {t("insert")} <ChevronDown className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuLabel>{t("filledFor")}</DropdownMenuLabel>
        {templateVariables(locale).map((v) => (
          <DropdownMenuItem key={v.key} onSelect={() => requestAnimationFrame(() => onInsert(v.key))} className="flex-col items-start gap-0">
            <span>{v.label}</span>
            <span className="max-w-full truncate text-xs text-muted-foreground">{t("example", { value: v.example })}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
