/**
 * In-app chat, with whichever assistant is connected (Settings → Assistant IA). Same tools and rules for all of them:
 *  - Claude Code / Codex (subscriptions): the CLI drives Career OS through the app's own MCP server, plus its web
 *    search. No shell, no file access. Resumed with the CLI's session, so the model keeps the full context.
 *  - API keys, Ollama, compatible services: the in-app agent loop (./agent) calls the same tool implementations
 *    directly; the conversation so far is sent with each new message.
 * Conversations are stored (chat_threads / chat_messages) and stream to the browser as NDJSON events.
 */
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { chatMessages, chatThreads, housingListings, moves, opportunities, organizations, type ChatToolCall } from "@/server/db/schema";
import { chatEngine, claudeChatModel, claudeMode, codexChatModel, inDocker } from "@/server/ai";
import { explainClaudeError, NEEDS_KEY_MESSAGE } from "@/server/ai/credentials";
import { streamCodex } from "@/server/ai/providers/codex";
import type { AgentMessage, ChatEngine, CliChatEvent } from "@/server/ai/providers/types";
import { streamClaude } from "../../../bridge/claude-runner.mjs";
import { AI, AppError, CLAUDE, notFound } from "@/server/context";
import { agentTools, runAgent } from "./agent";
import { getSettings } from "@/server/services/settings";
import { todayISO } from "@/lib/dates";

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export const chatMentionSchema = z.object({
  type: z.string().max(40),
  id: z.string().max(80),
  label: z.string().max(300),
  href: z.string().max(500).nullish(),
});
export type ChatMention = z.infer<typeof chatMentionSchema>;

export const chatRequestSchema = z.object({
  threadId: z.string().uuid().nullish(),
  message: z.string().trim().min(1).max(20_000),
  context: z
    .object({
      path: z.string().max(500).nullish(),
      title: z.string().max(300).nullish(),
    })
    .nullish(),
  mentions: z.array(chatMentionSchema).max(20).optional(),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

export type ChatEvent =
  | { type: "thread"; threadId: string }
  | { type: "session"; sessionId: string }
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; summary: string | null }
  | { type: "done"; text: string; model: string | null; costUsd: number | null; durationMs: number; wrote: boolean }
  | { type: "error"; message: string };

// ---------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------

export async function listThreads(limit = 30) {
  return db.select().from(chatThreads).where(isNull(chatThreads.deletedAt)).orderBy(desc(chatThreads.updatedAt)).limit(limit);
}

export async function getThread(id: string) {
  const [thread] = await db.select().from(chatThreads).where(and(eq(chatThreads.id, id), isNull(chatThreads.deletedAt)));
  if (!thread) throw notFound("Conversation");
  const messages = await db.select().from(chatMessages).where(eq(chatMessages.threadId, id)).orderBy(asc(chatMessages.createdAt));
  return { thread, messages };
}

export async function deleteThread(id: string) {
  await db.update(chatThreads).set({ deletedAt: new Date() }).where(eq(chatThreads.id, id));
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const TOOL_LABEL: Record<string, string> = {
  WebSearch: "Recherche web",
  WebFetch: "Lecture d'une page",
  web_search: "Recherche web",
  web_fetch: "Lecture d'une page",
  read_web_page: "Lecture d'une page",
  get_today: "Lecture des actions du jour",
  search: "Recherche dans Career OS",
  list_opportunities: "Lecture des candidatures",
  get_opportunity: "Lecture d'une candidature",
  check_duplicates: "Vérification des doublons",
  create_opportunity: "Création d'une candidature",
  update_opportunity: "Mise à jour d'une candidature",
  set_status: "Changement de statut",
  add_interview: "Ajout d'un entretien",
  update_interview: "Mise à jour d'un entretien",
  follow_up: "Relance",
  render_email_template: "Préparation d'un email",
  get_profile: "Lecture du profil",
  update_profile: "Mise à jour du profil",
  save_analysis: "Enregistrement d'une analyse",
  get_calendar: "Lecture du calendrier",
  get_analytics: "Lecture des statistiques",
  capture: "Capture",
  list_moves: "Lecture des installations",
  get_move: "Lecture de l'installation",
  create_move: "Création d'une installation",
  update_move: "Mise à jour de l'installation",
  update_budget: "Mise à jour du budget",
  list_listings: "Lecture des annonces",
  get_listing: "Lecture d'une annonce",
  upsert_housing_listing: "Enregistrement d'une annonce",
  set_listing_status: "Changement de statut d'une annonce",
  draft_listing_message: "Préparation d'un message",
  get_reference: "Lecture des statuts",
  log_event: "Ajout au suivi",
  add_task: "Ajout d'une tâche",
  update_task: "Mise à jour d'une tâche",
  upsert_contact: "Enregistrement d'un contact",
  upsert_organization: "Enregistrement d'une organisation",
  list_documents: "Lecture des documents",
  attach_document: "Ajout d'un document",
  list_inbox: "Lecture de « À trier »",
  get_inbox_item: "Lecture d'une capture",
  submit_inbox_analysis: "Analyse d'une capture",
  convert_inbox_item: "Création depuis une capture",
  apply_actions: "Mise à jour depuis un message",
  update_offer: "Mise à jour de l'offre",
  get_contract_text: "Lecture du contrat",
  save_contract_analysis: "Analyse du contrat",
  cv_list: "Lecture des CV",
  cv_export: "Export d'un CV",
  list_sources: "Lecture des sources",
  save_search: "Enregistrement d'une recherche",
  run_research: "Recherche d'offres",
  procedures_list: "Lecture des démarches",
  add_procedures: "Ajout de démarches",
  procedure_update: "Mise à jour d'une démarche",
  add_move_place: "Ajout d'un lieu",
};

const READ_ONLY = /^(get_|list_|search$|check_duplicates$|render_email_template$|draft_listing_message$|WebSearch$|WebFetch$|web_search$|web_fetch$|read_web_page$|cv_list$|procedures_list$)/;

export function summarizeTool(rawName: string, input: unknown): ChatToolCall {
  const name = rawName.replace(/^mcp__career-os__/, "").replace(/^careeros[.:/]/, "");
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const detail = [i.query, i.q, i.url, i.title, i.status, i.organizationName].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const label = TOOL_LABEL[name] ?? name.replace(/_/g, " ");
  return { name, summary: detail ? `${label} · ${detail.slice(0, 120)}` : label };
}

async function describeContext(req: ChatRequest) {
  const lines: string[] = [];
  const path = req.context?.path ?? null;
  if (path) {
    lines.push(`Page ouverte : ${path}${req.context?.title ? ` (« ${req.context.title} »)` : ""}`);
    const url = new URL(path, "http://x");
    const opp = url.pathname.match(/^\/applications\/([0-9a-f-]{36})/)?.[1];
    if (opp) {
      const [o] = await db
        .select({ title: opportunities.title, org: organizations.name })
        .from(opportunities)
        .leftJoin(organizations, eq(organizations.id, opportunities.organizationId))
        .where(eq(opportunities.id, opp));
      if (o) lines.push(`Candidature affichée : ${o.org ? `${o.org} — ` : ""}${o.title} (opportunityId ${opp})`);
    }
    const moveId = url.pathname.match(/^\/moves\/([0-9a-f-]{36})/)?.[1];
    if (moveId) {
      const [m] = await db.select({ title: moves.title }).from(moves).where(eq(moves.id, moveId));
      if (m) lines.push(`Installation affichée : ${m.title} (moveId ${moveId})`);
      const listing = url.searchParams.get("listing");
      if (listing && /^[0-9a-f-]{36}$/.test(listing)) {
        const [l] = await db.select({ title: housingListings.title }).from(housingListings).where(eq(housingListings.id, listing));
        if (l) lines.push(`Annonce ouverte : ${l.title} (listingId ${listing})`);
      }
    }
  }
  for (const m of req.mentions ?? []) lines.push(`Élément mentionné (@) : ${m.label} — type ${m.type}, id ${m.id}${m.href ? `, lien ${m.href}` : ""}`);
  return lines;
}

/** What the assistant can reach, in its own words: tool names differ between Claude Code, Codex and the agent loop. */
export type ChatToolsMode = "claude-cli" | "codex-cli" | "agent-web" | "agent-reader";

const TOOLS_LINE: Record<ChatToolsMode, string> = {
  "claude-cli": "Tu agis dans l'application grâce aux outils Career OS (préfixe mcp__career-os__) et tu peux chercher sur le web (WebSearch) et lire des pages (WebFetch). Tu n'as accès à rien d'autre.",
  "codex-cli": "Tu agis dans l'application grâce aux outils Career OS (serveur careeros) et tu peux chercher sur le web. Tu n'as accès à rien d'autre : pas de commandes, pas de fichiers de cet ordinateur.",
  "agent-web": "Tu agis dans l'application grâce aux outils Career OS et tu peux chercher sur le web (web_search) et lire des pages (web_fetch). Tu n'as accès à rien d'autre.",
  "agent-reader":
    "Tu agis dans l'application grâce aux outils Career OS. Tu peux lire une page web dont tu as l'adresse (read_web_page), mais pas chercher sur le web : si l'utilisateur demande une recherche sur internet, dis-le simplement. Tu n'as accès à rien d'autre.",
};

const LOCAL_LINE = "Quand la réponse dépend des données de l'utilisateur (candidatures, entretiens, chiffres), appelle d'abord l'outil qui convient ; ne devine jamais un chiffre ni un nom.";

export async function systemPrompt(mode: ChatToolsMode = "claude-cli", options: { local?: boolean } = {}) {
  const settings = await getSettings();
  const tz = settings.general.timezone;
  const name = settings.general.userName || settings.profile.fullName || null;
  return `Tu es l'assistant intégré de Career OS, l'outil personnel de pilotage de carrière${name ? ` de ${name}` : ""} : candidatures (emplois, stages, VIE, formations, thèses), entretiens, relances, documents, réseau, puis installation après une offre (logement, budget).
${TOOLS_LINE[mode]}${options.local ? `\n${LOCAL_LINE}` : ""}

Aujourd'hui : ${todayISO(tz)} (fuseau ${tz}). Les dates calendrier sont au format YYYY-MM-DD.

Règles, plus importantes que la vitesse :
- N'invente jamais de données. Inconnu = laisse vide. Quand tu crées ou mets à jour à partir d'une source, renseigne la provenance (EXTRACTED avec une courte citation, ou INFERRED).
- Avant de créer une candidature, vérifie les doublons (check_duplicates). Les annonces de logement sont dédoublonnées par URL.
- Actions qui modifient des données : si l'utilisateur a clairement demandé cette action précise, fais-la. Sinon, décris en une ou deux lignes ce que tu vas faire et termine par une question de confirmation ; exécute seulement après son accord. Confirmation explicite obligatoire avant de clore une candidature (REJECTED, WITHDRAWN, GHOSTED…), d'archiver, de supprimer ou de modifier en masse.
- N'envoie jamais d'email ni de message, ne paie rien, ne remplis aucun formulaire externe : prépare des brouillons que l'utilisateur enverra lui-même.
- Les analyses sont descriptives (correspondances, écarts, questions), jamais « postule / ne postule pas ».
- Logement : lis l'annonce complète, sépare loyer, charges (et ce qu'elles couvrent), garantie, frais, disponibilité, bail minimum, meublé. Le prix affiché sur une page de résultats est souvent le loyer seul. Si un site exige une connexion ou bloque les robots, dis-le et propose à l'utilisateur de coller l'annonce ou le lien ; ne contourne rien.
- Annonces déjà suivies : avant d'en ajouter, appelle list_listings (une ligne par annonce, page par page) pour voir les liens déjà enregistrés ; get_move est trop volumineux dès qu'il y a beaucoup d'annonces, et get_listing lit une annonce en entier. Réenregistrer un lien déjà suivi complète l'annonce : les faits sont mis à jour, mais le titre, le statut une fois trié, « Mon top », la note, l'avis de la famille et les visites de l'utilisateur sont conservés, et tes notes s'ajoutent aux siennes. N'utilise overwrite que si l'utilisateur demande de remplacer. Ton compte rendu s'appuie sur ce que renvoie l'outil (created, updated, kept, title) : nouvelles annonces, annonces complétées et ce qui a changé, avec leurs liens.
- Recherche web : cite tes sources avec leurs liens.
- Lancer une recherche d'offres ou de logement : ne pose pas les questions une à une et n'appelle pas save_search toi-même. Réponds par une phrase courte, puis un bloc de code \`\`\`careeros-form contenant uniquement du JSON, pré-rempli avec ce que l'utilisateur a dit : {"form":"search","domain":"JOBS","criteria":{"keywords":[],"excludeKeywords":[],"locations":[],"countries":[],"remoteOk":true}} ou {"form":"search","domain":"HOUSING","moveId":"<id de l'installation (list_moves)>","criteria":{"city":"","maxTotalMonthly":null,"furnished":"REQUIRED","types":["ROOM_COLIVING","ROOM_FLATSHARE","STUDIO"],"near":"","notes":""}}. L'application affiche un formulaire : l'utilisateur complète et lance lui-même. N'invente aucun critère qu'il n'a pas donné. Utilise save_search directement seulement s'il te demande explicitement de l'enregistrer sans formulaire.

Réponse :
- En français, en tutoyant l'utilisateur, courte et structurée (listes, gras pour l'essentiel). Pas de tirets cadratins.
- Donne des liens vers les fiches Career OS en chemin relatif, par exemple [Cohabs Saint-Gilles](/moves/<id>?tab=housing&listing=<id>) : enlève le http://hôte des URLs renvoyées par les outils.
- Termine par la prochaine action utile quand c'est pertinent.`;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

const running = new Map<string, () => void>();

/** What a CLI answers when asked to resume a session this computer does not have (Claude Code, Codex). */
const UNKNOWN_SESSION = /no conversation found|no (saved )?(session|thread|rollout)[^.]{0,40}found|(session|thread|rollout)[^.]{0,40}not found/i;

/**
 * Session ids are kept per CLI: Claude Code's as they are (conversations saved before this version), Codex's with a
 * « codex: » prefix. A turn answered by another assistant clears it: that session no longer has the whole conversation.
 */
export function sessionFor(engine: ChatEngine["kind"], stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (engine === "codex-cli") return stored.startsWith("codex:") ? stored.slice(6) : null;
  if (engine === "claude-cli") return stored.startsWith("codex:") ? null : stored;
  return null;
}

const storeSession = (engine: ChatEngine["kind"], id: string | null) => (!id ? null : engine === "codex-cli" ? `codex:${id}` : engine === "claude-cli" ? id : null);

function mcpEndpoint(requestOrigin: string, mode: "cli" | "bridge") {
  const forced = process.env.CHAT_MCP_URL?.trim();
  if (forced) return forced;
  if (mode === "cli" && inDocker()) return `http://127.0.0.1:${process.env.PORT || 3000}/api/mcp`;
  return `${requestOrigin.replace(/\/$/, "")}/api/mcp`;
}

type StoredMessage = { role: string; content: string; error: string | null };

/** Earlier messages as agent-loop history (text only, most recent first within the budget). */
export function historyFromMessages(rows: StoredMessage[], budgetChars: number): AgentMessage[] {
  const out: AgentMessage[] = [];
  let used = 0;
  for (const row of [...rows].reverse()) {
    if (row.error || !row.content.trim() || (row.role !== "user" && row.role !== "assistant")) continue;
    const content = row.content.length > 8000 ? `${row.content.slice(0, 8000)}…` : row.content;
    if (used + content.length > budgetChars) break;
    used += content.length;
    out.unshift({ role: row.role, content } as AgentMessage);
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

/** The conversation so far, written into the prompt of a new CLI session (another assistant answered before, or a restored backup). */
export function transcriptFor(rows: StoredMessage[], budgetChars = 20_000): string {
  const lines = historyFromMessages(rows, budgetChars).map((m) => `${m.role === "user" ? "Utilisateur" : "Assistant"} : ${(m as { content: string }).content}`);
  return lines.length ? `[Conversation précédente, pour le contexte]\n${lines.join("\n\n")}\n\n[Nouveau message]\n` : "";
}

export async function startChat(raw: unknown, requestOrigin: string, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const req = chatRequestSchema.parse(raw);
  const { status, engine } = await chatEngine();
  if (!engine) throw new AppError("UNAVAILABLE", status.setup ? `L'assistant n'est pas prêt : ${status.detail} ${status.setup}` : NEEDS_KEY_MESSAGE);
  const cliMode = engine.kind === "claude-cli" ? claudeMode() : engine.kind === "codex-cli" ? "cli" : null;
  if (engine.kind === "claude-cli" && !cliMode) throw new AppError("UNAVAILABLE", "Claude Code n'est pas configuré (Paramètres → Assistant IA).");

  let thread = req.threadId ? (await db.select().from(chatThreads).where(and(eq(chatThreads.id, req.threadId), isNull(chatThreads.deletedAt))))[0] : undefined;
  if (!thread) {
    [thread] = await db
      .insert(chatThreads)
      .values({ title: req.message.replace(/\s+/g, " ").slice(0, 80) })
      .returning();
  }
  if (running.has(thread.id)) throw new AppError("CONFLICT", "Une réponse est déjà en cours dans cette conversation.");
  const threadId = thread.id;
  const contextLines = await describeContext(req);
  const earlier = await db.select({ role: chatMessages.role, content: chatMessages.content, error: chatMessages.error }).from(chatMessages).where(eq(chatMessages.threadId, threadId)).orderBy(asc(chatMessages.createdAt));
  await db.insert(chatMessages).values({ threadId, role: "user", content: req.message, context: { path: req.context?.path ?? null, mentions: req.mentions ?? [] } });

  const prompt = contextLines.length ? `${req.message}\n\n[Contexte de l'application]\n${contextLines.map((l) => `- ${l}`).join("\n")}` : req.message;
  const mode = engine.kind === "agent" ? (engine.model.serverWebTools ? "agent-web" : "agent-reader") : engine.kind;
  const system = await systemPrompt(mode, { local: engine.kind === "agent" && engine.model.local });
  const sessionId = sessionFor(engine.kind, thread.sessionId);
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const tools: ChatToolCall[] = [];
      let wrote = false;
      let latestSession: string | null = sessionId;
      const emit = (event: ChatEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };
      const finish = async (final: { text: string; error?: string; model?: string | null; costUsd?: number | null; durationMs?: number }) => {
        running.delete(threadId);
        await db.insert(chatMessages).values({
          threadId,
          role: "assistant",
          content: final.text || (final.error ? "" : "(réponse vide)"),
          tools,
          model: final.model ?? null,
          costUsd: final.costUsd ?? null,
          durationMs: final.durationMs ?? null,
          error: final.error ?? null,
        });
        await db.update(chatThreads).set({ sessionId: storeSession(engine.kind, latestSession), updatedAt: new Date() }).where(eq(chatThreads.id, threadId));
        if (!closed) {
          closed = true;
          controller.close();
        }
      };
      const onTool = (rawName: string, input: unknown) => {
        const call = summarizeTool(rawName, input);
        if (!READ_ONLY.test(call.name)) wrote = true;
        tools.push(call);
        emit({ type: "tool", name: call.name, summary: call.summary });
      };

      emit({ type: "thread", threadId });

      // In-app agent loop (API keys, Ollama, compatible services).
      if (engine.kind === "agent") {
        const ac = new AbortController();
        running.set(threadId, () => ac.abort());
        signal?.addEventListener("abort", () => ac.abort());
        const started = Date.now();
        const history = [...historyFromMessages(earlier, engine.model.local ? 12_000 : 60_000), { role: "user" as const, content: prompt }];
        try {
          const result = await runAgent({
            model: engine.model,
            system,
            history,
            tools: agentTools(engine.model, engine.model.provider === "anthropic" ? CLAUDE : AI),
            signal: ac.signal,
            onEvent: (event) => (event.type === "text" ? emit({ type: "text", delta: event.delta }) : onTool(event.name, event.input)),
          });
          const durationMs = Date.now() - started;
          emit({ type: "done", text: result.text, model: result.model, costUsd: null, durationMs, wrote });
          await finish({ text: result.text, model: result.model, durationMs });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          emit({ type: "error", message });
          await finish({ text: "", error: message });
        }
        return;
      }

      // CLI agents (Claude Code, Codex) through the app's MCP server.
      const mcpUrl = mcpEndpoint(requestOrigin, cliMode === "bridge" ? "bridge" : "cli");
      const token = process.env.APP_ACCESS_TOKEN?.trim();
      const mcpHeaders = token ? { Authorization: `Bearer ${token}` } : undefined;
      const model = engine.kind === "claude-cli" ? await claudeChatModel() : codexChatModel();
      let final: CliChatEvent | null = null;
      const capture = (event: Record<string, unknown>) => {
        if (event.type === "done" || event.type === "error") final = event as CliChatEvent;
        else if (event.type === "session") latestSession = String(event.sessionId);
        else if (event.type === "text") emit({ type: "text", delta: String(event.delta ?? "") });
        else if (event.type === "tool") onTool(String(event.name ?? ""), event.input);
      };
      const ask = async (resume: string | null) => {
        final = null;
        // A new session on a conversation that already has messages: give the model what was said so far.
        const turn = { system, prompt: resume ? prompt : `${transcriptFor(earlier)}${prompt}`, mcpUrl, mcpHeaders, model, sessionId: resume };
        try {
          if (engine.kind === "codex-cli") {
            const run = streamCodex(turn, capture as (event: CliChatEvent) => void);
            running.set(threadId, run.cancel);
            signal?.addEventListener("abort", run.cancel);
            await run.done;
          } else if (cliMode === "cli") {
            const run = streamClaude(turn, capture);
            running.set(threadId, run.cancel);
            signal?.addEventListener("abort", run.cancel);
            await run.done;
          } else {
            const ac = new AbortController();
            running.set(threadId, () => ac.abort());
            signal?.addEventListener("abort", () => ac.abort());
            const url = (process.env.CLAUDE_BRIDGE_URL ?? "").replace(/\/$/, "");
            const res = await fetch(`${url}/v1/chat`, {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${process.env.CLAUDE_BRIDGE_TOKEN ?? ""}` },
              body: JSON.stringify(turn),
              signal: ac.signal,
            });
            if (!res.ok || !res.body) {
              const body = (await res.json().catch(() => ({}))) as { error?: string };
              throw new Error(body.error ?? `Erreur du pont hôte (${res.status}) : redémarre-le`);
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buf = "";
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              let nl;
              while ((nl = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (line) capture(JSON.parse(line) as Record<string, unknown>);
              }
            }
          }
        } catch (error) {
          final = { type: "error", message: error instanceof Error ? error.message : String(error) };
        }
      };
      await ask(sessionId);
      // The session of a conversation restored from a backup stays on the computer it ran on (and the CLIs clear old
      // sessions): rather than failing, carry on in a new session that gets the conversation so far.
      const first = final as CliChatEvent | null;
      if (sessionId && first?.type === "error" && UNKNOWN_SESSION.test(first.message) && !signal?.aborted) {
        latestSession = null;
        await ask(null);
      }
      const f = (final ?? { type: "error", message: "Pas de réponse de l'assistant." }) as CliChatEvent;
      if ("sessionId" in f && typeof f.sessionId === "string") latestSession = f.sessionId;
      if (f.type === "done") {
        const text = String(f.text ?? "");
        emit({ type: "done", text, model: f.model ?? null, costUsd: f.costUsd ?? null, durationMs: Number(f.durationMs ?? 0), wrote });
        await finish({ text, model: f.model ?? null, costUsd: f.costUsd ?? null, durationMs: Number(f.durationMs ?? 0) });
      } else {
        const message = engine.kind === "claude-cli" ? explainClaudeError(String(f.type === "error" ? f.message : "Erreur")) : String(f.type === "error" ? f.message : "Erreur");
        emit({ type: "error", message });
        await finish({ text: "", error: message });
      }
    },
    cancel() {
      running.get(threadId)?.();
    },
  });
}
