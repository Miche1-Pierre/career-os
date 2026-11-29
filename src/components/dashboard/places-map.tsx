"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import "leaflet/dist/leaflet.css";
import { Globe2, Loader2, MapPin, Plane } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/app/empty-state";
import { locateMapPlacesAction } from "@/app/actions/dashboard";
import { placeApplicationsHref, placeHref, type MapPlace } from "@/lib/map-places";
import type { MapPlacesResult } from "@/server/services/map-places";
import { cn } from "@/lib/utils";
import { useSyncedState } from "@/components/settings/setting-row";

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const APPLICATION_COLOR = "var(--sp-highlight-500)";
const MOVE_COLOR = "var(--color-violet-500)";

/**
 * World map of the places that matter (dashboard, bottom): one bubble per city with its count. A click opens the
 * applications of that city (or its installation); when a city has both, the matching line of the list below is
 * highlighted. The list doubles as the accessible and offline view of the same data.
 */
export function PlacesMap({ initial }: { initial: MapPlacesResult }) {
  const t = useTranslations("dashboard.map");
  const router = useRouter();
  // « 2 candidatures envoyées · 1 en entretien · 1 installation », in the language of the interface.
  const placeSummary = useCallback(
    (p: Pick<MapPlace, "applied" | "interviews" | "offers" | "moves">) =>
      [
        p.applied ? t("summary.applied", { count: p.applied }) : null,
        p.interviews ? t("summary.interviews", { count: p.interviews }) : null,
        p.offers ? t("summary.offers", { count: p.offers }) : null,
        p.moves.length ? t("summary.moves", { count: p.moves.length }) : null,
      ]
        .filter(Boolean)
        .join(" · "),
    [t],
  );
  const [data, setData] = useSyncedState(initial);
  const [locating, setLocating] = useState(() => initial.pending > 0 && initial.canLocate);
  const [selected, setSelected] = useState<string | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const container = useRef<HTMLDivElement | null>(null);
  const leaflet = useRef<{ L: typeof import("leaflet"); map: import("leaflet").Map; layer: import("leaflet").LayerGroup } | null>(null);
  const fitted = useRef(false);
  const rows = useRef(new Map<string, HTMLLIElement>());

  // Missing coordinates are looked up in the background, a few cities per call; the page never waits for them.
  useEffect(() => {
    if (!initial.pending || !initial.canLocate) return;
    let cancelled = false;
    void (async () => {
      for (let round = 0; round < 15 && !cancelled; round++) {
        const res = await locateMapPlacesAction();
        if (cancelled || !res.ok) break;
        setData(res.data);
        if (!res.data.pending || !res.data.progressed) break;
      }
      if (!cancelled) setLocating(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [initial, setData]);

  const hasPlaces = data.places.length > 0;

  useEffect(() => {
    if (!hasPlaces) return;
    let disposed = false;
    let map: import("leaflet").Map | null = null;
    void import("leaflet").then((L) => {
      if (disposed || !container.current) return;
      map = L.map(container.current, { scrollWheelZoom: false, worldCopyJump: true, minZoom: 1, attributionControl: true });
      // OpenStreetMap asks for a Referer: the app sends `Referrer-Policy: same-origin`, so the tiles ask for the origin.
      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        referrerPolicy: "strict-origin-when-cross-origin",
        className: "osm-tiles",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      });
      let loaded = 0;
      tiles.on("tileload", () => {
        loaded++;
        setTilesFailed(false);
      });
      tiles.on("tileerror", () => !loaded && setTilesFailed(true));
      tiles.addTo(map);
      map.setView([30, 10], 2);
      leaflet.current = { L, map, layer: L.layerGroup().addTo(map) };
      setReady(true);
    });
    return () => {
      disposed = true;
      map?.remove();
      leaflet.current = null;
      fitted.current = false;
      setReady(false);
    };
  }, [hasPlaces]);

  useEffect(() => {
    const lf = leaflet.current;
    if (!ready || !lf) return;
    const { L, map, layer } = lf;
    layer.clearLayers();
    const located = data.places.filter((p): p is MapPlace & { lat: number; lng: number } => p.lat !== null && p.lng !== null);
    for (const p of located) {
      const total = p.opportunities + p.moves.length;
      const size = Math.round(Math.min(46, 24 + Math.sqrt(total - 1) * 7));
      const fill = p.opportunities ? APPLICATION_COLOR : MOVE_COLOR;
      const ring = p.opportunities && p.moves.length ? MOVE_COLOR : "#fff";
      const html = `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${fill};border:2.5px solid ${ring};color:#fff;display:flex;align-items:center;justify-content:center;font:600 12px/1 system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.35)">${total}</div>`;
      L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "", html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }), keyboard: true, title: p.city, riseOnHover: true })
        .bindTooltip(`<strong>${escapeHtml(p.city)}</strong>${p.country ? `, ${escapeHtml(p.country)}` : ""}<br/>${escapeHtml(placeSummary(p))}`, { direction: "top", offset: [0, -size / 2] })
        .on("click", () => {
          if (p.opportunities > 0 && p.moves.length > 0) {
            setSelected(p.key);
            rows.current.get(p.key)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          } else router.push(placeHref(p));
        })
        .addTo(layer);
    }
    if (!fitted.current && located.length) {
      fitted.current = true;
      if (located.length === 1) map.setView([located[0].lat, located[0].lng], 5);
      else map.fitBounds(L.latLngBounds(located.map((p) => [p.lat, p.lng] as [number, number])), { padding: [40, 40], maxZoom: 6 });
    }
  }, [ready, data.places, router, placeSummary]);

  const unplaced = data.places.filter((p) => p.lat === null);
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Globe2 className="size-4 text-muted-foreground" /> {t("title")}
        </CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {!hasPlaces ? (
          <EmptyState icon={MapPin} title={t("emptyTitle")} description={t("emptyDescription")} className="py-8" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="space-y-2">
              {/* isolate: Leaflet panes use z-index up to 1000; keep them under menus and dialogs. */}
              <div ref={container} className="relative isolate z-0 h-[360px] w-full overflow-hidden rounded-2xl border border-border bg-muted-background sm:h-[420px]" role="region" aria-label={t("mapLabel")} />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full" style={{ background: APPLICATION_COLOR }} /> {t("legendApplications")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full" style={{ background: MOVE_COLOR }} /> {t("legendMoves")}
                </span>
                {locating && (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="size-3 animate-spin" /> {t("locating")}
                  </span>
                )}
                {!locating && data.pending > 0 && <span>{t("pendingLater")}</span>}
                {tilesFailed && <span>{t("tilesFailed")}</span>}
              </div>
            </div>
            <ul className="surface-list max-h-[420px] self-start overflow-y-auto" aria-label={t("listLabel")}>
              {data.places.map((p) => (
                <li
                  key={p.key}
                  ref={(el) => {
                    if (el) rows.current.set(p.key, el);
                    else rows.current.delete(p.key);
                  }}
                  className={cn("space-y-1 px-3 py-2.5 transition-colors", selected === p.key && "bg-selected")}
                >
                  <div className="flex items-start gap-2">
                    {p.opportunities ? <MapPin className="mt-0.5 size-4 shrink-0 text-highlight-500" /> : <Plane className="mt-0.5 size-4 shrink-0 text-violet-500" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate label-sm text-foreground">
                        {p.city}
                        {p.country && <span className="font-normal text-muted-foreground">, {p.country}</span>}
                      </p>
                      <p className="copy-xs text-muted-foreground">{placeSummary(p)}</p>
                      {p.lat === null && !p.pending && <p className="copy-xs text-faint">{t("notFound")}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 pl-6 text-xs">
                    {p.opportunities > 0 && (
                      <Link href={placeApplicationsHref(p)} className="text-highlight-600 hover:underline">
                        {t("seeApplications")}
                      </Link>
                    )}
                    {p.moves.map((m) => (
                      <Link key={m.id} href={`/moves/${m.id}`} className="min-w-0 truncate text-highlight-600 hover:underline">
                        {m.title}
                      </Link>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            {unplaced.length > 0 && unplaced.length === data.places.length && !locating && <p className="copy-xs text-muted-foreground lg:col-span-2">{t("noneLocated")}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
