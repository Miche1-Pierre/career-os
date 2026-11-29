/**
 * Page reader for the assistants that cannot read the web themselves (OpenAI with a key, Ollama, compatible services):
 * the user pastes a link in the chat, the assistant reads the page with the same safe fetch as the quick import
 * (public addresses only, bounded size and time). Claude Code, Codex and Claude with a key use their own web tools.
 */
import { safeFetch } from "@/server/capture/safe-fetch";
import { extractHtml, normalizeWhitespace } from "@/server/capture/html";
import { extractPdf } from "@/server/capture/files";
import { errorMessage } from "@/server/context";
import type { ToolOutcome } from "@/server/mcp/registry";

const MAX_CHARS = 30_000;

export async function readWebPage(url: string): Promise<ToolOutcome> {
  if (!/^https?:\/\//i.test(url.trim())) return { text: "Error: give a full address starting with http:// or https://", isError: true };
  try {
    const page = await safeFetch(url.trim());
    let title: string | null = null;
    let text = "";
    let loginWall = false;
    if (page.contentType === "application/pdf") text = (await extractPdf(page.body)).text;
    else if (page.contentType.includes("html")) {
      const html = extractHtml(page.body.toString("utf8"), page.finalUrl);
      title = html.title;
      text = html.text;
      loginWall = html.loginWall;
    } else text = normalizeWhitespace(page.body.toString("utf8"));
    const cut = text.length > MAX_CHARS;
    const result = {
      url: page.finalUrl,
      title,
      ...(loginWall ? { warning: "This page seems to require a login or blocks robots: tell the user and ask them to paste the text of the page." } : {}),
      text: cut ? `${text.slice(0, MAX_CHARS)}\n… (page coupée)` : text, // i18n-ignore: for the model
    };
    return { text: JSON.stringify(result, null, 1), structured: result, isError: false };
  } catch (error) {
    return { text: `Error: ${errorMessage(error)}. If the site needs a login or blocks robots, ask the user to paste the text of the page.`, isError: true };
  }
}

// i18n-ignore-start: tool description for the model
export const readWebPageTool = {
  name: "read_web_page",
  description:
    "Read a public web page (job posting, program page, housing listing, official procedure page) from a full URL the user gave or a tool returned. Returns the readable text. You cannot search the web: only read addresses you already have. Pages behind a login or an anti-robot wall cannot be read: say so and ask the user to paste the text.",
  parameters: { type: "object", properties: { url: { type: "string", description: "Full address, starting with https://" } }, required: ["url"], additionalProperties: false },
  run: (args: Record<string, unknown>) => readWebPage(String(args.url ?? "")),
};
// i18n-ignore-end
