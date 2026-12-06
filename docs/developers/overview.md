# Overview of the code

Career OS is a single-user, local-first web app: one Next.js process serves the pages, a REST API and an MCP server,
on top of one PostgreSQL database. This page is the map; [Architecture](../ARCHITECTURE.md) has the reasoning behind
it.

- [Stack](#stack)
- [One business layer](#one-business-layer)
- [What lives where](#what-lives-where)
- [Ways it runs](#ways-it-runs)
- [Where to make a change](#where-to-make-a-change)

## Stack

| Area | Choice |
|---|---|
| App | Next.js 16 (App Router, Turbopack, `src/proxy.ts` in place of middleware), React 19 |
| UI | Tailwind CSS v4, shadcn/ui on Radix, the design tokens of Dust's Sparkle (`src/app/globals.css`), Geist |
| Languages | next-intl, French and English, texts in `messages/fr` and `messages/en` (see [I18N](../I18N.md)) |
| Data | Drizzle ORM with postgres.js; PostgreSQL 17 in Docker, or PGlite (PostgreSQL compiled to WebAssembly) in local mode |
| Validation | Zod 4, on every input (forms, REST, MCP) |
| AI (optional) | One provider interface for Claude Code, Codex, the Anthropic and OpenAI APIs, Ollama and compatible services |
| Other | Leaflet (maps), @react-pdf/renderer (CV PDFs), ical.js (other calendars), transformers.js (local dictation) |
| Tests | Vitest, with database tests on in-memory PGlite and the real migrations |

> [!NOTE]
> This version of Next.js differs from older ones in places. Read the matching guide in `node_modules/next/dist/docs/`
> before changing framework-level code (see [AGENTS.md](../../AGENTS.md)).

## One business layer

Every way of changing data goes through the same services in `src/server/services/*`. The screens, the REST API and
the MCP server are thin layers over them: same validation, same side effects (application dates, follow-up
scheduling, history), same audit trail. Each call carries who acted (`USER`, `CLAUDE`, `AI`, `API`, `RULE`, `SYSTEM`,
in `src/server/context.ts`), which the history shows.

```mermaid
flowchart TB
  pages["Pages<br/>src/app (Server Components)"]
  actions["Server Actions<br/>src/app/actions"]
  rest["REST API · /api/v1<br/>src/server/api/router.ts"]
  mcp["MCP server · /api/mcp<br/>src/server/mcp/server.ts"]
  chat["In-app chat · /api/chat<br/>src/server/chat"]
  registry["Tool registry<br/>src/server/mcp/registry.ts + tools.ts"]
  services["Business layer<br/>src/server/services"]
  background["Background jobs<br/>src/server/background.ts"]
  lib["Pure logic<br/>src/lib"]
  ai["AI providers<br/>src/server/ai"]
  db[("PostgreSQL<br/>Docker, or PGlite in local mode")]
  files[("Files<br/>documents, snapshots, backups")]

  pages --> services
  actions --> services
  rest --> services
  mcp --> registry
  chat -- "Claude Code, Codex" --> mcp
  chat -- "API keys, Ollama, compatible services" --> registry
  registry --> services
  background --> services
  services --> lib
  services --> ai
  services --> db
  services --> files
```

For example, changing an application's status is `changeStatus` in `src/server/services/opportunities.ts`, whether it
comes from a drag on the board (`changeStatusAction` in `src/app/actions/opportunities.ts`), from
`POST /api/v1/opportunities/:id/status`, or from the MCP tool `set_status`.

The in-app chat uses the same tools as external MCP clients. With Claude Code or Codex, the CLI is pointed at the
app's own `/api/mcp`; with an API key, Ollama or a compatible service, the agent loop in `src/server/chat/agent.ts`
calls the registry directly. A tool is written once, in `src/server/mcp/tools.ts`.

**Background jobs** (`src/server/background.ts`, started from `src/instrumentation.ts`): resuming analyses
interrupted by a restart, evaluating the built-in rules (deadlines, missing documents, no reply), the automatic
backups, and the scheduled searches.

## What lives where

| Path | Contents |
|---|---|
| `src/app/` | Pages (App Router), Server Actions (`actions/`), API routes: `api/v1` (REST), `api/mcp`, `api/chat`, `api/files`, `api/health`, `api/transcribe`… |
| `src/components/` | UI by area (`today/`, `opportunities/`, `moves/`, `chat/`…), shadcn/ui in `ui/`, Sparkle helpers in `app/sparkle.tsx` |
| `src/lib/` | Pure, client-safe logic: dates and time zones, follow-ups, duplicates, Zod schemas, relocation maths, procedures, ICS, settings schema. Most unit tests target this |
| `src/server/services/` | The business layer, one file per area |
| `src/server/db/` | Drizzle schema (`schema.ts`), connection, migration runner |
| `src/server/ai/` | AI providers, versioned prompts, verification of AI output, local dictation |
| `src/server/chat/` | The in-app chat and its agent loop |
| `src/server/mcp/` | The MCP server, the tool registry and the tools |
| `src/server/api/` | The REST router |
| `src/server/capture/` | Reading imports: text, URLs (with JSON-LD), PDF, DOCX, emails; protected fetching |
| `src/server/discovery/` | Job source connectors (Greenhouse, Lever, Ashby, Remotive, Arbeitnow, Adzuna) |
| `src/server/cv/` | The fixed PDF template of the CV editor |
| `src/proxy.ts`, `src/server/security.ts` | Host allow-list, Origin check, optional access token |
| `messages/` | UI texts, `fr` and `en`, one file per area |
| `drizzle/` | SQL migrations, generated from the schema |
| `tests/` | Vitest tests; `tests/helpers/db.ts` gives a fresh in-memory database |
| `scripts/` | Local start (`start-local.mjs`, `local-db.mjs`, `app-home.mjs`), packaging, backups, screenshots, docs assets |
| `bridge/` | The host bridge that lets the Docker container use Claude Code installed on the computer |
| `packaging/windows/` | The Microsoft Store launcher (`CareerOS.cs`), manifest and unpacker |
| `site/` | The website (get-career-os.vercel.app) and the Windows install script |
| `.claude/skills/` | Workflows for Claude Code when it operates Career OS from this folder |

## Ways it runs

The same code runs in four setups:

| Setup | Database | Started by |
|---|---|---|
| Microsoft Store (Windows) | PGlite in `%USERPROFILE%\.careeros\db` | `CareerOS.exe` → `scripts/start-local.mjs --open --idle-exit` |
| One-command install (Windows) | PGlite, same folder | Shortcut → `scripts/start-local.mjs --open` |
| From source | PGlite (`npm run local`) or Docker PostgreSQL (`npm run dev`) | You: [Running from source](local-development.md) |
| Docker / server | PostgreSQL 17 container | `docker compose up -d`; on a VPS behind Caddy: [Deployment](../DEPLOYMENT.md) |

In local mode, `scripts/local-db.mjs` serves the PGlite folder on `127.0.0.1` with the PostgreSQL protocol, so the
app connects to it like to any PostgreSQL server. One process owns the folder; a lock next to it (`career-os.lock`)
keeps a second launch from opening it twice. `scripts/app-home.mjs` decides where an install keeps its data (see
[Your data and backups](../guide/data-and-backups.md#where-your-data-lives)) and moves older installs out of
Documents.

## Where to make a change

| You want to… | Touch |
|---|---|
| Add a field | `src/server/db/schema.ts` + `npm run db:generate`, the Zod schema in `src/lib/schemas.ts`, the service, the UI, both `messages/` files, a test. If the export changes shape, see [the export format](mcp-and-api.md#the-export-format) |
| Add an assistant tool | `src/server/mcp/tools.ts` (MCP server and in-app chat pick it up); add it to `ESSENTIAL_TOOLS` in `src/server/chat/agent.ts` only if small local models need it |
| Add a REST route | `src/server/api/router.ts`, calling a service |
| Add or change a prompt | `src/server/ai/prompts.ts`, bumping its version |
| Add an AI provider | [AI providers](ai-providers.md#adding-a-provider) |
| Add a connector | `CONNECTORS` in `src/lib/connections.ts` and `catalog.<id>` in both `messages/*/connections.json`, after the checks in [Connectors](connectors-setup.md) |
| Add a UI text | `messages/fr/<area>.json` and `messages/en/<area>.json`, same keys (see [I18N](../I18N.md)) |
| Change a date or follow-up rule | `src/lib/dates.ts`, `src/lib/followups.ts`, with tests |

Tests come with every rule, date or import change; see [CONTRIBUTING.md](../../CONTRIBUTING.md).
