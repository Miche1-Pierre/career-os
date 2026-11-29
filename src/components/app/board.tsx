"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { BOARD_DOCK_MAX, boardHeight } from "@/lib/board-layout";
import { cn } from "@/lib/utils";

/** Bottom padding, margins and in-flow content the page shows under the board, up to the app's main area. */
function spaceUnder(board: HTMLElement, stop: Element): number {
  let total = 0;
  for (let node: HTMLElement = board; node.parentElement && node !== stop; node = node.parentElement) {
    total += parseFloat(getComputedStyle(node).marginBottom) || 0;
    const parent = node.parentElement;
    if (parent === stop) break;
    const style = getComputedStyle(parent);
    const sideBySide = (style.display.includes("flex") && !style.flexDirection.startsWith("column")) || style.display.includes("grid");
    if (!sideBySide) {
      for (let sibling = node.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
        const s = getComputedStyle(sibling);
        if (s.display === "none" || s.position === "absolute" || s.position === "fixed") continue;
        total += (sibling as HTMLElement).offsetHeight + (parseFloat(s.marginTop) || 0) + (parseFloat(s.marginBottom) || 0);
      }
    }
    total += (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0);
  }
  return total;
}

/**
 * Height (px) that makes a board fill the window (see `boardHeight`), kept up to date when the window, the filters
 * above or the chat bar change size. `null` until measured: the CSS fallback height applies.
 */
export function useBoardHeight(ref: RefObject<HTMLElement | null>): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const main = el.closest('[data-slot="sidebar-inset"]') ?? document.body;
    const header = main.querySelector<HTMLElement>(":scope > header");
    let dock: HTMLElement | null = null;
    let frame = 0;
    const measure = () => {
      // The chat bar may appear after the board (it loads on its own): looked up each time, then watched.
      const found = document.querySelector<HTMLElement>("[data-chat-dock]");
      if (found && found !== dock) observer.observe((dock = found));
      const dockHeight = dock && getComputedStyle(dock).position !== "absolute" ? Math.min(dock.offsetHeight, BOARD_DOCK_MAX) : 0;
      const next = boardHeight({
        viewport: window.innerHeight,
        top: el.getBoundingClientRect().top + window.scrollY,
        header: header?.offsetHeight ?? 0,
        after: spaceUnder(el, main) + dockHeight,
      });
      setHeight((current) => (current === next ? current : next));
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // Anything above the board that grows or shrinks (filters wrapping, a banner) changes the page's height.
    const observer = new ResizeObserver(schedule);
    measure();
    observer.observe(document.body);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [ref]);
  return height;
}

/**
 * A board of columns: fixed height filling the window, scrolls sideways, and each column scrolls on its own under
 * its header. Spans the page's side padding so the columns scroll edge to edge.
 */
export function BoardScroller({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useBoardHeight(ref);
  return (
    <div ref={ref} style={height ? { height } : undefined} className={cn("-mx-4 flex h-[70svh] gap-3 overflow-x-auto overflow-y-hidden px-4 pb-2 sm:-mx-6 sm:px-6", className)}>
      {children}
    </div>
  );
}

/** One column: the header stays in place, the cards scroll below it. */
export function BoardColumn({
  header,
  children,
  className,
  bodyClassName,
  ref,
}: {
  header: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  ref?: React.Ref<HTMLElement>;
}) {
  return (
    <section ref={ref} className={cn("flex h-full w-72 shrink-0 flex-col rounded-2xl border border-separator bg-muted-background dark:border-border", className)}>
      <div className="flex min-w-0 shrink-0 items-center gap-2 px-3 pt-3 pb-2">{header}</div>
      <div className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2", bodyClassName)}>{children}</div>
    </section>
  );
}
