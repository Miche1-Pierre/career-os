"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ListingCommutes } from "@/lib/relocation";
import type { MoveView } from "@/server/services/moves";

interface RoutingAnswer {
  pending: number;
  progressed: number;
  listings: { id: string; at: string; commutes: ListingCommutes }[];
}

/**
 * Routes to work still missing for a move are computed in the background (POST /api/commutes, a few seconds per call,
 * one service request per second), and their times are laid over the page's data as they arrive: no page refresh, so
 * a form being filled in elsewhere on the page is never reset. `first`: the listing on screen, computed first.
 */
export function useRoutedMove(move: MoveView, first: string | null): { move: MoveView; routing: boolean } {
  const [found, setFound] = useState<{ moveId: string; byListing: Record<string, { at: string; commutes: ListingCommutes }> }>({ moveId: move.id, byListing: {} });
  const [finished, setFinished] = useState<string | null>(null);
  const firstRef = useRef(first);
  useEffect(() => {
    firstRef.current = first;
  }, [first]);

  const wanted = move.routing.enabled && move.routing.pending > 0;
  // Starts again when listings are added or moved (their positions change the routes to compute).
  const signature = `${move.id}|${move.workLat},${move.workLng}|${move.listings.map((l) => `${l.id}@${l.lat},${l.lng}:${l.open ? 1 : 0}`).join(";")}`;

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    void (async () => {
      for (let round = 0; round < 40 && !cancelled; round++) {
        let answer: RoutingAnswer;
        try {
          const res = await fetch("/api/commutes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ moveId: move.id, first: firstRef.current }) });
          if (!res.ok) break;
          answer = ((await res.json()) as { data: RoutingAnswer }).data;
        } catch {
          break;
        }
        if (cancelled) return;
        if (answer.listings.length) {
          setFound((prev) => ({
            moveId: move.id,
            byListing: { ...(prev.moveId === move.id ? prev.byListing : {}), ...Object.fromEntries(answer.listings.map((l) => [l.id, { at: l.at, commutes: l.commutes }])) },
          }));
        }
        if (!answer.pending || !answer.progressed) break;
      }
      if (!cancelled) setFinished(signature);
    })();
    return () => {
      cancelled = true;
    };
  }, [wanted, signature, move.id]);

  const merged = useMemo(() => {
    if (found.moveId !== move.id || !Object.keys(found.byListing).length) return move;
    return {
      ...move,
      listings: move.listings.map((l) => {
        const hit = found.byListing[l.id];
        return hit && hit.at === `${l.lat},${l.lng}` ? { ...l, commutes: hit.commutes } : l;
      }),
    };
  }, [move, found]);

  return { move: merged, routing: wanted && finished !== signature };
}
