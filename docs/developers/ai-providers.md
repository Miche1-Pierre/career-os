# AI providers

Everything in Career OS works without an assistant. When one is connected, two kinds of features use it:

- **structured answers** (`generateStructured`): reading an import, analyzing an offer or a contract, researching
  procedures, searching for offers or homes, translating or tailoring a CV, filling the profile from a CV;
- **the in-app chat** (`chatEngine`): an assistant that acts in Career OS through the same tools as the MCP server.

All of it lives in `src/server/ai/` and `src/server/chat/`.

- [The providers](#the-providers)
- [The provider interface](#the-provider-interface)
- [Adding a provider](#adding-a-provider)
- [Versioned prompts](#versioned-prompts)
- [Checking what the AI returns](#checking-what-the-ai-returns)
- [Tests](#tests)

## The providers

One provider is active at a time. It is chosen in **Settings → AI assistant** (or the last step of the welcome) and
stored on the computer, not in the database: `<APP_DATA_DIR>/ai-connection.json` (provider, model, address of
Ollama or of a compatible service) and `<APP_DATA_DIR>/secrets.json` (keys). Both are read on every call, so switching
needs no restart, and neither travels with exports or backups. Without a choice made in the app, the install defaults
apply (`AI_PROVIDER` and the keys in `.env`).

| Id | What it is | Structured answers | Chat | Web search |
|---|---|---|---|---|
| `claude-code` | Claude with the user's subscription, through the Claude Code CLI (on the computer, in the container with `CLAUDE_CODE_OAUTH_TOKEN`, or through the host bridge) | `claude -p --json-schema`, no tools (web tools for research tasks only) | The CLI, given only the Career OS MCP server (and web search) | Yes |
| `anthropic` | Claude with an API key, official SDK | Structured outputs | In-app agent loop | Yes (Anthropic's server-side tools) |
| `codex` | ChatGPT with the user's subscription, through the Codex CLI | `codex exec --json` | The CLI, with the Career OS MCP server passed on the command line, read-only sandbox | Yes |
| `openai` | ChatGPT with an OpenAI key, Chat Completions | `json_schema` strict, then JSON mode | In-app agent loop | No |
| `ollama` | A model on the user's computer, native `/api/chat` | JSON schema as `format` | In-app agent loop, essential tools only | No |
| `compatible` | Any OpenAI-compatible service: LM Studio, Mistral, Groq, OpenRouter… | As `openai` | In-app agent loop (essential tools when it runs locally) | No |
| `none` | No assistant | — | — | — |

The CLIs are never bundled (they belong to Anthropic and OpenAI). On Windows the app can open the `winget` installer
for them (`src/server/ai/install-claude.ts`), which shows the publisher's terms; signing in opens the CLI's own login
(`claude auth login`, `codex login`). Career OS never downloads an Ollama model.

## The provider interface

`src/server/ai/providers/types.ts` defines what every provider must answer:

- **status** (`AIStatus`): is it ready on this computer, which model, and what the user should do next, in plain words
  in the user's language; plus flags for the settings screen (`install`, `login`, `webSearch`, `usage`…);
- **generate** (`ProviderCall` → `ProviderResult`): one structured answer. The call carries the system prompt, the
  prompt, the JSON schema the answer must follow, the task name, the model, the effort, a timeout, and `webTools` for
  research tasks. The result is the parsed JSON value, the model actually used and the cost when known;
- **chat** (`ChatEngine`): either a CLI agent (`claude-cli`, `codex-cli`) that reaches Career OS through the app's
  MCP server, or a `ChatModel` driven by the in-app loop. A `ChatModel` has one method, `turn()`: given the system
  prompt, the messages so far and the tool specs, it streams text through `onText` and returns the turn (text, tool
  calls, stop reason).

`src/server/ai/index.ts` is the façade: `providerStatus`, `providerGenerate`, `generateStructured` and `chatEngine`
switch on the active provider id. The in-app loop (`src/server/chat/agent.ts`) runs the tools through the shared
registry (`src/server/mcp/registry.ts`) with limits: 24 tool rounds (12 for local models), 15 minutes per answer,
tool results cut to a readable size, and only `ESSENTIAL_TOOLS` for local models. When the provider cannot read the
web itself, the loop adds a `read_web_page` tool that fetches one public page with the same protections as imports.

HTTP providers share `src/server/ai/providers/http.ts`: streamed answers, and `explainHttpError`, which turns HTTP
failures into plain messages (key refused, no credit, rate limited, model missing, model without tools, context too
long).

## Adding a provider

First check whether you need one: any service that speaks the OpenAI Chat Completions format is already covered by
`compatible` (address, key, model).

Otherwise:

1. **Id and label**: add it to `PROVIDER_IDS` and, if it is a brand, to the labels in `src/server/ai/connection.ts`;
   add its settings to `ConnectionFile` if it needs an address or a model.
2. **The provider**: a new file in `src/server/ai/providers/` with a generate function (`ProviderCall` →
   `ProviderResult`, returning JSON that follows `jsonSchema`) and a chat model (`ChatModel` with `turn()` and tool
   calls), reusing `http.ts` for errors. Take `ollama.ts` or `openai.ts` as a model.
3. **Wiring**: the cases of `providerStatus`, `providerGenerate` and `chatEngine` in `src/server/ai/index.ts`, the
   list in `allProviderStatuses`, the default model in `structuredModel`.
4. **Connecting**: connect, test and disconnect in `src/server/ai/connect.ts`. A connection is checked before it is
   activated. Keys go through `src/server/ai/credentials.ts` (stored in `secrets.json`, never sent to the browser).
5. **Settings screen**: `src/components/settings/ai-providers.tsx` and the actions in `src/app/actions/ai.ts`.
6. **Texts**: the provider's states and errors in `messages/fr/server.json` and `messages/en/server.json`
   (`server.ai.*`), the screen's texts in `settings.providers.*`.
7. **Tests**: in `tests/ai-providers.test.ts`, with a fake `fetch` (`FetchLike`); the agent loop in
   `tests/ai-agent.test.ts`.

## Versioned prompts

Prompts live in `src/server/ai/prompts.ts`, and a few next to their feature (for example in
`src/server/services/cv.ts` and `src/server/services/email-templates.ts`). Each task is an object with
a task name, a **prompt version**, a strict Zod schema for the model and a tolerant parser for what comes back:

```ts
export const discoveryJobsTask = {
  task: "discovery_jobs",
  promptVersion: "discovery_jobs_v1",
  schema: jobsAgentSchema,
  parse: (value: unknown): JobsAgentResult => jobsAgentSchema.parse(value),
};
```

`generateStructured` converts the schema to JSON Schema (`toStructuredOutputSchema` in
`src/server/ai/json-schema.ts`, accepted by the strict modes of every provider), sends the same request to whichever
provider is active, and returns the data with its metadata: provider, model, prompt id and version, duration, cost.
That metadata is stored with the result, so every AI output can be traced back to the exact prompt that produced it.

Current versions include `capture_analysis_v2`, `matching_analysis_v1`, `contract_analysis_v1`,
`procedures_research_v1`, `discovery_jobs_v1`, `discovery_housing_v1`, `cv_translation_v1`, `cv_adapt_summary_v1`,
`cv_profile_import_v1` and `message_draft_v1`. **Bump the version whenever the instructions or the schema change.**

The instructions stay in English; only the language the model writes in follows the user (`aiOutputLanguage` in
`src/server/ai/text.ts`). Facts extracted from a source keep the source's language.

## Checking what the AI returns

Dates, follow-ups, business days, duplicates, checklists and statistics are computed by tested code, never by a
model. Where a model reads a source, its answer is checked by code before anyone sees it:

- **Nullable everything.** Every extracted field may be `null`; unknown is a valid answer, and the prompts say so.
- **Provenance per field.** The model must give, for each value, its source (`EXTRACTED` with a short verbatim quote,
  or `INFERRED`) and a confidence.
- **Quotes are verified** (`verifyCaptureAnalysis` in `src/server/ai/verify.ts`). The quote is looked for in the
  original text after normalization (case, accents, punctuation), or, for longer quotes, at least 60% of its
  five-word windows must be found. An `EXTRACTED` value whose quote is not found keeps its value only if the value
  itself is in the source (the false quote is dropped); otherwise it becomes `INFERRED`, with a note. The review
  screen counts the values that could not be verified.
- **Deterministic pre-extraction.** `JobPosting` structured data (JSON-LD) on job pages, HTML metadata and email
  headers are read without AI and fill gaps as verified values. Dates and enumerations are normalized, and ids the
  model picks (an existing application, a move) must be among the candidates it was given.
- **Contracts** (`src/server/services/offers.ts`): each term and each unfavorable clause is checked against the
  contract text; a term whose quote cannot be found is not copied into the offer.
- **Procedures researched on the web**: only `https` sources are kept, and the results stay marked "to check" until
  the user reviews them.
- **Nothing is saved without the user.** Imports wait in To sort for review; analyses are descriptive and never
  recommend applying or not.

## Tests

- `tests/ai-extraction.test.ts`: schemas, the verification above, and capture-to-application mapping, on fixtures
  (no model is called).
- `tests/ai-providers.test.ts`: OpenAI and compatible services, Ollama, Claude with a key, with a fake `fetch`.
- `tests/ai-agent.test.ts`, `tests/ai-chat.test.ts`: the agent loop and the chat.
- `tests/ai-connection.test.ts`, `tests/ai-language.test.ts`, `tests/api-key.test.ts`: connections, output language,
  keys.
