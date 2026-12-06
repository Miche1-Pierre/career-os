import { AppError } from "@/server/context";
import { routeMissingCommutes } from "@/server/services/commutes";

/**
 * POST /api/commutes {moveId, first?} — computes a few more routes to work for a move's listings and says how many
 * are left (see services/commutes.ts). Called in the background by the move page. A route handler rather than a
 * Server Action: actions run one at a time, and a few seconds of routing must not hold back the user's own changes.
 */
export async function POST(request: Request) {
  let body: { moveId?: unknown; first?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // handled below
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof body.moveId !== "string" || !uuid.test(body.moveId)) return Response.json({ error: { code: "VALIDATION" } }, { status: 400 });
  const first = typeof body.first === "string" && uuid.test(body.first) ? body.first : null;
  try {
    const data = await routeMissingCommutes(body.moveId, { first });
    return Response.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    console.error("[commutes]", error);
    return Response.json({ error: { code: "INTERNAL" } }, { status: 500 });
  }
}
