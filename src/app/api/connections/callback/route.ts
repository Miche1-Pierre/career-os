import { getTranslations } from "next-intl/server";
import { errorMessage } from "@/server/context";
import { finishRemoteConnection } from "@/server/services/connections";

export const dynamic = "force-dynamic";

/** Channel the settings page and the chat listen to, to update as soon as a connection is made. */
const CHANNEL = "career-os-connections";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(options: { lang: string; title: string; message: string; hint: string; ok: boolean; payload: Record<string, unknown> }) {
  const color = options.ok ? "#15803d" : "#b45309";
  const data = JSON.stringify({ ...options.payload, at: Date.now() }).replace(/</g, "\\u003c");
  return `<!DOCTYPE html>
<html lang="${escapeHtml(options.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.title)}</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#fafaf9;color:#1c1917">
<main style="max-width:420px;margin:24px;padding:28px;border:1px solid #e7e5e4;border-radius:16px;background:#fff;text-align:center">
<div style="width:40px;height:40px;margin:0 auto 12px;border-radius:999px;background:${color};color:#fff;display:flex;align-items:center;justify-content:center;font-size:22px">${options.ok ? "&#10003;" : "!"}</div>
<h1 style="font-size:18px;font-weight:600;margin:0 0 8px">${escapeHtml(options.title)}</h1>
<p style="font-size:14px;line-height:1.5;margin:0 0 6px">${escapeHtml(options.message)}</p>
<p style="font-size:13px;line-height:1.5;margin:0;color:#78716c">${escapeHtml(options.hint)}</p>
</main>
<script>
(function () {
  var data = ${data};
  try { new BroadcastChannel(${JSON.stringify(CHANNEL)}).postMessage(data); } catch (e) {}
  try { localStorage.setItem(${JSON.stringify(CHANNEL)}, JSON.stringify(data)); } catch (e) {}
  ${options.ok ? "setTimeout(function () { try { window.close(); } catch (e) {} }, 1500);" : ""}
})();
</script>
</body>
</html>`;
}

/**
 * The online tool sends the browser back here after the sign-in (code + state, or an error). The window shows the
 * result in plain words, tells the settings page and the chat (BroadcastChannel), and closes itself when it worked.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const t = await getTranslations("connections.callback");
  const lang = t("lang");
  const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" };
  try {
    const connection = await finishRemoteConnection({ state: url.searchParams.get("state"), code: url.searchParams.get("code"), error: url.searchParams.get("error") });
    const html = page({
      lang,
      ok: true,
      title: t("okTitle", { name: connection.name }),
      message: connection.account ? t("okAccount", { account: connection.account }) : t("okMessage"),
      hint: t("okHint"),
      payload: { type: "connected", id: connection.id, name: connection.name },
    });
    return new Response(html, { headers });
  } catch (error) {
    const html = page({ lang, ok: false, title: t("failTitle"), message: errorMessage(error), hint: t("failHint"), payload: { type: "failed" } });
    return new Response(html, { status: 400, headers });
  }
}
