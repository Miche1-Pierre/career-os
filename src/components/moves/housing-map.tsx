"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import "leaflet/dist/leaflet.css";
import type { ListingView, MoveView } from "@/server/services/moves";
import { commuteMinutes, type CommuteMode } from "@/lib/relocation";
import { useMoney } from "./use-money";
import { FIT_COLOR } from "./format";

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * OpenStreetMap view of the move: the workplace, a walking-distance circle and every located listing
 * (colour = fit: green OK, blue to check, amber warning, grey blocking). Click a pin to open the listing.
 */
export function HousingMap({ move, listings, onOpen, commuteMode = "WALK" }: { move: MoveView; listings: ListingView[]; onOpen: (id: string) => void; commuteMode?: CommuteMode }) {
  const t = useTranslations("moves.map");
  const { money } = useMoney();
  const ref = useRef<HTMLDivElement | null>(null);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    let disposed = false;
    let map: import("leaflet").Map | null = null;
    void import("leaflet").then((L) => {
      if (disposed || !ref.current) return;
      map = L.map(ref.current, { scrollWheelZoom: true, attributionControl: true });
      // OpenStreetMap tiles. Their usage policy requires a Referer: the app sends `Referrer-Policy: same-origin`, so the
      // tiles ask for the origin explicitly (otherwise OSM answers 403 "Access blocked").
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        referrerPolicy: "strict-origin-when-cross-origin",
        className: "osm-tiles",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(map);
      const points: [number, number][] = [];
      if (move.workLat !== null && move.workLng !== null) {
        const work: [number, number] = [move.workLat, move.workLng];
        points.push(work);
        L.circle(work, { radius: move.budgetPlan.walkThresholdKm * 1000, color: "#2563eb", weight: 1, fillOpacity: 0.05, dashArray: "4 4" }).addTo(map);
        L.marker(work, {
          icon: L.divIcon({ className: "", html: `<div style="width:max-content;background:#111827;color:#fff;border-radius:8px;padding:2px 6px;font:600 11px/16px system-ui;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.3)">${escapeHtml(t("work"))}</div>`, iconAnchor: [24, 10] }),
        })
          .bindTooltip(escapeHtml(move.workAddress ?? t("workplace")))
          .addTo(map);
      }
      for (const place of move.places ?? []) {
        const p: [number, number] = [place.lat, place.lng];
        points.push(p);
        L.marker(p, {
          icon: L.divIcon({
            className: "",
            html: `<div style="width:max-content;background:#7c3aed;color:#fff;border-radius:8px;padding:2px 6px;font:600 11px/16px system-ui;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.3)">${escapeHtml(place.label)}</div>`,
            iconAnchor: [12, 10],
          }),
        })
          .bindTooltip(escapeHtml(place.address))
          .addTo(map);
      }
      for (const l of listings) {
        if (l.lat === null || l.lng === null) continue;
        const p: [number, number] = [l.lat, l.lng];
        points.push(p);
        const trips = l.trips.map((trip) => escapeHtml(t("trip", { label: trip.label, minutes: trip.walkMin }))).join("<br/>");
        const price = l.total !== null ? money(l.total, move.currency) : t("priceUnknown");
        // The chosen way to work when its time is known, else the walking estimate.
        const chosen = commuteMinutes(l.commutes, commuteMode);
        const work = chosen !== null ? ` · ${t(`workBy.${commuteMode}`, { minutes: chosen })}` : l.walkMin !== null ? ` · ${t("workWalk", { minutes: l.walkMin })}` : "";
        const label = `${escapeHtml(l.title)}<br/>${escapeHtml(`${price}${work}`)}${trips ? `<br/>${trips}` : ""}`;
        L.circleMarker(p, { radius: l.pick === "YES" ? 9 : 7, color: "#fff", weight: 2, fillColor: FIT_COLOR[l.fit], fillOpacity: 0.95 })
          .bindTooltip(label)
          .on("click", () => onOpenRef.current(l.id))
          .addTo(map);
      }
      if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 15 });
      else if (points.length === 1) map.setView(points[0], 14);
      else map.setView([50.8466, 4.3528], 12);
    });
    return () => {
      disposed = true;
      map?.remove();
    };
  }, [move, listings, t, money, commuteMode]);

  const located = listings.filter((l) => l.lat !== null).length;
  return (
    <div className="space-y-2">
      {/* isolate: Leaflet panes use z-index up to 1000; keep them inside the map so sheets and dialogs stay on top. */}
      <div ref={ref} className="relative isolate z-0 h-[520px] w-full overflow-hidden rounded-2xl border border-border" />
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{t("located", { located, total: listings.length })}</span>
        {(
          [
            ["ok", t("fitOk")],
            ["unknown", t("fitUnknown")],
            ["warn", t("fitWarn")],
            ["ko", t("fitKo")],
          ] as const
        ).map(([k, label]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: FIT_COLOR[k] }} />
            {label}
          </span>
        ))}
        <span>{t("circle", { km: move.budgetPlan.walkThresholdKm })}</span>
        {(move.places ?? []).length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-violet-600" />
            {t("places")}
          </span>
        )}
      </p>
    </div>
  );
}
