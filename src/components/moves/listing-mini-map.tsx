"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { MapPin } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type { MovePlace } from "@/server/db/schema";
import { cn } from "@/lib/utils";

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// Lucide « house », drawn inside the listing's pin.
const HOUSE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';

const pill = (background: string, text: string) =>
  `<div style="width:max-content;background:${background};color:#fff;border-radius:8px;padding:2px 6px;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;box-shadow:0 0 0 1.5px #fff,0 1px 3px rgba(0,0,0,.3)">${escapeHtml(text)}</div>`;

/**
 * Small OpenStreetMap view of one listing: the listing, the workplace and the move's key places, framed to show them
 * all. For looking only (no dragging on touch screens, no scroll zoom), so the sheet scrolls normally over it.
 */
export function ListingMiniMap({
  point,
  color,
  title,
  work,
  places,
  className,
}: {
  point: { lat: number; lng: number } | null;
  /** Fit colour of the listing (same as on the housing map). */
  color: string;
  title: string;
  work: { lat: number; lng: number; address: string | null } | null;
  places: MovePlace[];
  className?: string;
}) {
  const t = useTranslations("moves.map");
  const ref = useRef<HTMLDivElement | null>(null);
  // Rebuilt only when what it shows changes (not each time the page's data is refreshed).
  const key = JSON.stringify([point, color, title, work, places.map((p) => [p.label, p.address, p.lat, p.lng])]);

  useEffect(() => {
    const [at, fill, name, workplace, spots] = JSON.parse(key) as [typeof point, string, string, typeof work, [string, string, number, number][]];
    if (!at) return;
    let disposed = false;
    let map: import("leaflet").Map | null = null;
    void import("leaflet").then((L) => {
      if (disposed || !ref.current || !at) return;
      const touch = L.Browser.mobile;
      map = L.map(ref.current, { scrollWheelZoom: false, dragging: !touch, touchZoom: !touch, doubleClickZoom: false, boxZoom: false, keyboard: false, attributionControl: true });
      // OpenStreetMap tiles; the app's Referrer-Policy is same-origin, so the tiles send the origin as OSM asks.
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        referrerPolicy: "strict-origin-when-cross-origin",
        className: "osm-tiles",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(map);
      const points: [number, number][] = [[at.lat, at.lng]];
      if (workplace) {
        points.push([workplace.lat, workplace.lng]);
        L.polyline(
          [
            [at.lat, at.lng],
            [workplace.lat, workplace.lng],
          ],
          { color: "#78716c", weight: 1.5, dashArray: "4 6", opacity: 0.8, interactive: false },
        ).addTo(map);
        L.marker([workplace.lat, workplace.lng], { icon: L.divIcon({ className: "", html: pill("#1c1917", t("work")), iconAnchor: [24, 10] }), keyboard: false })
          .bindTooltip(escapeHtml(workplace.address ?? t("workplace")))
          .addTo(map);
      }
      for (const [label, address, lat, lng] of spots) {
        points.push([lat, lng]);
        L.marker([lat, lng], { icon: L.divIcon({ className: "", html: pill("#7c3aed", label), iconAnchor: [12, 10] }), keyboard: false })
          .bindTooltip(escapeHtml(address))
          .addTo(map);
      }
      L.marker([at.lat, at.lng], {
        icon: L.divIcon({
          className: "",
          html: `<div style="width:28px;height:28px;border-radius:9999px;background:${fill};border:2.5px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)">${HOUSE_SVG}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        keyboard: false,
        zIndexOffset: 1000,
      })
        .bindTooltip(escapeHtml(name))
        .addTo(map);
      if (points.length > 1) map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [36, 36], paddingBottomRight: [100, 28], maxZoom: 16 }); // room on the right for the labels
      else map.setView(points[0], 15);
    });
    return () => {
      disposed = true;
      map?.remove();
    };
  }, [key, t]);

  if (!point) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-muted-background px-4 text-center", className)}>
        <MapPin className="size-5 text-faint" />
        <p className="copy-sm text-muted-foreground">{t("notLocated")}</p>
      </div>
    );
  }
  // isolate: Leaflet panes use z-index up to 1000; keep them under the sheet's header and dialogs.
  return <div ref={ref} role="img" aria-label={t("miniLabel", { title })} className={cn("relative isolate z-0 overflow-hidden rounded-2xl border border-border", className)} />;
}
