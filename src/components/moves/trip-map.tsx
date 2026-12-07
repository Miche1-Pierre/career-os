"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Route } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type { TripOption } from "@/lib/trips";
import { mapLines } from "@/lib/timetables";
import { cn } from "@/lib/utils";

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const pill = (background: string, text: string) =>
  `<div style="width:max-content;background:${background};color:#fff;border-radius:8px;padding:2px 7px;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;box-shadow:0 0 0 1.5px #fff,0 1px 3px rgba(0,0,0,.3)">${escapeHtml(text)}</div>`;

type LatLng = [number, number];

/** Offsets that separate options drawn between the same stations: 0, then one side and the other. */
const BEND = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6];

/**
 * Points of a slightly curved line from a to b (quadratic curve, bent sideways by `bend` × 7 % of its length), so
 * that several options between the same two stations stay apart on the map. Straight when bend = 0.
 */
function curve(a: LatLng, b: LatLng, bend: number): LatLng[] {
  if (!bend) return [a, b];
  const k = Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180)) || 1;
  const ax = a[1] * k;
  const bx = b[1] * k;
  const dx = bx - ax;
  const dy = b[0] - a[0];
  const cx = (ax + bx) / 2 - dy * 0.07 * bend;
  const cy = (a[0] + b[0]) / 2 + dx * 0.07 * bend;
  const out: LatLng[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const x = (1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t ** 2 * bx;
    const y = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * cy + t ** 2 * b[0];
    out.push([y, x / k]);
  }
  return out;
}

export interface TripMapOption {
  id: string;
  title: string;
  color: string;
  status: TripOption["status"];
  legs: Pick<TripOption["legs"][number], "from" | "to" | "fromLat" | "fromLng" | "toLat" | "toLng" | "path">[];
  /** The real line of the option along the railway (from its timetables): drawn instead of its legs' curves. */
  track: string[];
}

/** A short fingerprint of a line (its length and ends), so the map is rebuilt when a line changes without comparing kilobytes. */
const print = (line: string | null) => (line ? `${line.length}:${line.slice(0, 10)}:${line.slice(-10)}` : "");

/**
 * OpenStreetMap view of a trip: departure and arrival, the stations where an option changes, and one coloured line
 * per option (the one hovered or open in the list stands out, the ruled-out ones are dashed and grey). An option whose
 * timetables were read follows the railway; a car leg measured on the road follows the road; the others are curves.
 */
export function TripMap({
  origin,
  destination,
  options,
  active,
  onActive,
  onSelect,
  className,
}: {
  origin: { name: string; lat: number | null; lng: number | null };
  destination: { name: string; lat: number | null; lng: number | null };
  options: TripMapOption[];
  active: string | null;
  onActive?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  className?: string;
}) {
  const t = useTranslations("moves.trips.map");
  const ref = useRef<HTMLDivElement | null>(null);
  const lines = useRef(new Map<string, import("leaflet").Polyline[]>());
  const callbacks = useRef({ onActive, onSelect });
  const lineData = useRef(new Map<string, { track: string[]; paths: (string | null)[] }>());
  useEffect(() => {
    callbacks.current = { onActive, onSelect };
    lineData.current = new Map(options.map((o) => [o.id, { track: o.track, paths: o.legs.map((l) => l.path) }]));
  });
  // Rebuilt only when what it shows changes (not on hover, not each time the page's data is refreshed).
  const key = JSON.stringify([
    origin,
    destination,
    options.map((o) => [o.id, o.title, o.color, o.status, o.legs.map((l) => [l.from, l.to, l.fromLat, l.fromLng, l.toLat, l.toLng, print(l.path)]), o.track.map(print)]),
  ]);
  const located = (origin.lat !== null && origin.lng !== null) || (destination.lat !== null && destination.lng !== null) || options.some((o) => o.legs.some((l) => l.fromLat !== null && l.toLat !== null));

  useEffect(() => {
    const [from, to, list] = JSON.parse(key) as [typeof origin, typeof destination, [string, string, string, TripOption["status"], [string, string, number | null, number | null, number | null, number | null, string][]][]];
    let disposed = false;
    let map: import("leaflet").Map | null = null;
    const drawn = lines.current;
    void import("leaflet").then((L) => {
      if (disposed || !ref.current) return;
      const touch = L.Browser.mobile;
      map = L.map(ref.current, { scrollWheelZoom: false, dragging: !touch, touchZoom: !touch, doubleClickZoom: true, boxZoom: false, keyboard: false, attributionControl: true });
      // OpenStreetMap tiles; the app's Referrer-Policy is same-origin, so the tiles send the origin as OSM asks.
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        referrerPolicy: "strict-origin-when-cross-origin",
        className: "osm-tiles",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(map);
      const points: LatLng[] = [];
      const stops = new Map<string, { at: LatLng; name: string; colors: Set<string> }>();
      drawn.clear();
      list.forEach(([id, title, color, status, legs], index) => {
        const excluded = status === "EXCLUDED";
        const stroke = excluded ? "#a8a29e" : color;
        const parts: import("leaflet").Polyline[] = [];
        // The lines themselves come from the ref (set just before, in declaration order); the key only says when they change.
        const lines = lineData.current.get(id);
        const draw = (at: LatLng[]) => {
          const line = L.polyline(at, { color: stroke, weight: 4, opacity: excluded ? 0.5 : 0.85, dashArray: excluded ? "6 8" : undefined, lineCap: "round", lineJoin: "round" })
            .bindTooltip(escapeHtml(title), { sticky: true })
            .on("mouseover", () => callbacks.current.onActive?.(id))
            .on("mouseout", () => callbacks.current.onActive?.(null))
            .on("click", () => callbacks.current.onSelect?.(id))
            .addTo(map!);
          parts.push(line);
        };
        // The railway of its timetables when read (the whole option follows it), else each leg's road or a curve.
        const shape = mapLines({
          track: lines?.track ?? [],
          legs: legs.map(([, , fromLat, fromLng, toLat, toLng], i) => ({ fromLat, fromLng, toLat, toLng, path: lines?.paths[i] ?? null })),
        });
        for (const { leg, points: at } of shape) {
          if (at) {
            draw(at);
            points.push(at[0], at[at.length - 1]);
          } else if (leg !== null) {
            const [, , fLat, fLng, tLat, tLng] = legs[leg];
            draw(curve([fLat!, fLng!], [tLat!, tLng!], BEND[index] ?? 0));
          }
        }
        legs.forEach(([fromName, toName, fLat, fLng, tLat, tLng]) => {
          if (fLat === null || fLng === null || tLat === null || tLng === null) return;
          const a: LatLng = [fLat, fLng];
          const b: LatLng = [tLat, tLng];
          points.push(a, b);
          for (const [name, at] of [
            [fromName, a],
            [toName, b],
          ] as const) {
            const k = `${at[0].toFixed(4)},${at[1].toFixed(4)}`;
            const stop = stops.get(k) ?? { at, name, colors: new Set<string>() };
            stop.colors.add(stroke);
            stops.set(k, stop);
          }
        });
        drawn.set(id, parts);
      });
      // Stations where an option starts, changes or ends (the trip's own ends also get a label).
      for (const stop of stops.values()) {
        L.circleMarker(stop.at, { radius: 5, color: "#fff", weight: 2, fillColor: stop.colors.size === 1 ? [...stop.colors][0] : "#44403c", fillOpacity: 1 })
          .bindTooltip(escapeHtml(stop.name))
          .addTo(map);
      }
      for (const [p, label] of [
        [from, from.name],
        [to, to.name],
      ] as const) {
        if (p.lat === null || p.lng === null) continue;
        points.push([p.lat, p.lng]);
        L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "", html: pill("#1c1917", label), iconAnchor: [-8, 22] }), keyboard: false, zIndexOffset: 1000 })
          .bindTooltip(escapeHtml(label))
          .addTo(map);
      }
      if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [36, 36], maxZoom: 13 });
      else if (points.length === 1) map.setView(points[0], 11);
      else map.setView([46.6, 2.4], 5);
    });
    return () => {
      disposed = true;
      drawn.clear();
      map?.remove();
    };
  }, [key]);

  // The option hovered or open stands out; the others fade.
  useEffect(() => {
    for (const [id, parts] of lines.current) {
      const on = active === id;
      for (const p of parts) {
        p.setStyle({ weight: on ? 7 : 4, opacity: active && !on ? 0.3 : (p.options.dashArray ? 0.5 : 0.85) });
        if (on) p.bringToFront();
      }
    }
  });

  if (!located) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-muted-background px-4 text-center", className)}>
        <Route className="size-5 text-faint" />
        <p className="copy-sm text-muted-foreground">{t("notLocated")}</p>
      </div>
    );
  }
  // isolate: Leaflet panes use z-index up to 1000; keep them under the page's menus and dialogs.
  return <div ref={ref} role="img" aria-label={t("label", { from: origin.name, to: destination.name })} className={cn("relative isolate z-0 overflow-hidden rounded-2xl border border-border", className)} />;
}
