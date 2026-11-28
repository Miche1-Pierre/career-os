import * as flags from "country-flag-icons/string/3x2";

const FLAGS = flags as unknown as Record<string, string | undefined>;

/**
 * GET /api/flags/:code — a country flag (3:2 SVG, bundled with the app: no remote image). Emoji flags don't show on
 * Windows, hence real images. 404 for unknown codes (the UI then shows a globe).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const key = code.replace(/\.svg$/i, "").toUpperCase();
  const svg = /^[A-Z]{2}$/.test(key) ? FLAGS[key] : undefined;
  if (typeof svg !== "string") return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=3600" } });
  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=604800, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
