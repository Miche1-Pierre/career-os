# Career OS architecture

> A personal career operating system: capture any opportunity in seconds, follow it to the final decision, then
> settle in the new city. Single-user and local-first; the same code runs as a Microsoft Store app, a local install,
> a Docker container or a small server.

For a quicker map of the code, start with [Overview of the code](developers/overview.md).

- [1. The product loop](#1-the-product-loop)
- [2. Technical architecture](#2-technical-architecture)
- [3. Runtimes and distributions](#3-runtimes-and-distributions)
- [4. Data model](#4-data-model)
- [5. AI](#5-ai)
- [6. Features in depth](#6-features-in-depth)
- [7. Languages](#7-languages)
- [8. Local documents](#8-local-documents)
- [9. Security](#9-security)
- [10. Deployment and backups](#10-deployment-and-backups)
- [11. Scope](#11-scope)
- [12. Technical risks](#12-technical-risks)
- [13. Default decisions](#13-default-decisions)

## 1. The product loop

The heart of the product is not CRUD but the **daily loop**:

```
CAPTURE (paste / URL / file / conversation with an assistant)
   → TO SORT (raw, never lost)
   → ANALYSIS (optional AI, traceable, never invented)
   → REVIEW (the user validates before anything is created)
   → STRUCTURE (opportunity + organization + contacts + checklist)
   → FOLLOW-UP (statuses, follow-ups, interviews, deadlines, documents)
   → DECISION (offer, accepted, rejected, closed)
   → MOVE (housing, budget, paperwork)
```

Three principles shape every decision:

1. **Deterministic first.** Dates, follow-ups, business days, duplicates, checklists and statistics are tested code,
   never a language model.
2. **The AI proposes, the user decides.** Every extracted value carries its provenance (`EXTRACTED` with a quote from
   the source, `INFERRED`, or `USER_ENTERED`), and quotes are checked automatically against the original text.
   Unknown is `null`.
3. **Nothing is lost.** Raw captures are kept, document versions are frozen (content-addressed snapshots), changes
   are audited, deletions go to a trash, exports are versioned, and backups are automatic.

## 2. Technical architecture

```mermaid
flowchart TB
  browser["Browser<br/>Next.js App Router · React 19 · Tailwind v4 · shadcn/ui<br/>command palette, shortcuts, chat bar"]
  subgraph app["Next.js 16 server (Node.js)"]
    direction TB
    routes["Server Components (read) · Server Actions (write)<br/>/api/v1 REST · /api/mcp MCP · /api/chat · /api/files"]
    services["src/server/services: the single business layer"]
    side["src/server/ai (assistants) · src/server/capture (text, URL, PDF, DOCX, email)<br/>src/server/background.ts (analysis queue, rules, backups, scheduled searches)"]
    routes --> services --> side
  end
  db[("PostgreSQL 17 (Docker)<br/>or PGlite (local mode)")]
  files[("Documents library · snapshots · backups")]
  clients["Claude Code, Codex, scripts"]
  browser --> routes
  clients --> routes
  services --> db
  services --> files
```

| Choice | Why |
|---|---|
| **Next.js 16, full stack** (one process) | One code base, no CORS, no artificial split between front and back. The REST API still exists for other clients. `src/proxy.ts` (this version's middleware) applies the host and access rules |
| **Drizzle ORM** | TypeScript schema, explicit SQL, no binary engine or generated client: a simple image, and migrations applied at start by a small script |
| **PostgreSQL** | The source of truth: JSONB for type-specific details, provenance and analyses; arrays for tags. In local mode, the same PostgreSQL compiled to WebAssembly (PGlite), so every runtime runs the same SQL |
| **Server Actions + services** | Typed writes validated with Zod on the server; the same services serve the UI, the REST API and the MCP server |
| **MCP built into the app** | Claude Code (in this folder, through `.mcp.json`) or Codex connect to `/api/mcp`: nothing to install on the side. The in-app chat uses the same tools |
| **No login by default** | A personal tool: it listens on `127.0.0.1`, with DNS-rebinding and CSRF protection (Host and Origin checks). An optional access token (`APP_ACCESS_TOKEN`) protects a server deployment |
| **next-intl** | French and English, the language being a setting ([I18N](I18N.md)) |

## 3. Runtimes and distributions

| Runtime | Database | Notes |
|---|---|---|
| **Microsoft Store** (Windows) | PGlite | MSIX package with a launcher without a console (`packaging/windows/CareerOS.cs`), the app shipped as an archive and unpacked once per version, stops 10 minutes after the last tab closes ([Packaging](developers/packaging-and-releases.md)) |
| **One-command install** (Windows) | PGlite | `site/install.ps1`: Node.js and the prebuilt app from the latest GitHub release, in `%LOCALAPPDATA%\CareerOS`, no admin rights |
| **From source** | PGlite or Docker PostgreSQL | `npm run local`, or `npm run dev` with `docker compose up -d db` ([Running from source](developers/local-development.md)) |
| **Docker / server** | PostgreSQL 17 container | `docker compose up -d`; on a VPS, Caddy in front and a mandatory token ([Deployment](DEPLOYMENT.md)) |

**Local mode.** `scripts/local-db.mjs` opens the PGlite folder and serves it on `127.0.0.1:DB_PORT` with the
PostgreSQL protocol; the app connects to it like to any PostgreSQL server. `scripts/start-local.mjs` starts the
database, runs the migrations in a child process (the database lives in the parent and must keep answering), then
the Next.js server. One process owns the folder: a lock file next to it (`career-os.lock`, holding the owner's process
id, address and whether it is moving files) makes a second launch wait and show the running instance instead of
opening the database twice. The Store app and the one-command install share the same folders and lock.

**Home folder.** `scripts/app-home.mjs` decides where an install keeps the user's data: files in `%USERPROFILE%\CareerOS`
(`documents`, `data\app`, `backups`; macOS and Linux: `~/CareerOS`), the live database in `%USERPROFILE%\.careeros\db`.
Not in Documents, which OneDrive and other sync tools often take (online-only placeholders, and a database whose many
small files change while it runs can be damaged). Not under `%LOCALAPPDATA%` either: Windows redirects a Store app's
writes there into the package's private storage, deleted on uninstall. Installs up to 0.1 kept everything in
`Documents\CareerOS`: at the first launch of a newer version, the lock holder moves the database (`moveDatabase`),
then the files (`moveHome`), each one copied, checked by size and SHA-256, then put in place; the old files are
removed only once everything is verified, and a `LISEZ-MOI.txt` note is left behind. A name conflict or an unreadable
file stops the move without deleting anything; the next launch resumes.

**Store specifics.** The app folder is read-only, so the settings live in `<home>\data\app\settings.env`, written at
the first launch (ports, folders and distribution are rewritten at each launch; anything else the user adds is kept).
Ports are picked among free ones, away from development ports: 3300–3399 for the app, 5500–5599 for the database.
Without a window of its own, each open page checks in every minute (`/api/health?beat=1`), and the app stops 10
minutes after the last check-in, closing the database cleanly.

## 4. Data model

33 tables, a clear logical split, no over-normalization (`src/server/db/schema.ts`).

```
organizations (kind: COMPANY | INSTITUTION)          ← a company and a school are the same entity
   │ 1─n
   ├── contacts ──n─n── opportunities (via opportunity_contacts, with a role)
   │
opportunities  (type: JOB | INTERNSHIP | ALTERNANCE | VIE | FORMATION | PHD | PROGRAM | OTHER)
   ├── stage_id → pipeline_stages (pipeline JOB | EDUCATION, category, color, order; customizable)
   ├── common columns: title, place, remote policy, URL, links[], deadline, application and follow-up dates,
   │   lists (responsibilities, requirements, skills, technologies, benefits, required documents), tags[], priority, source
   ├── details JSONB      (validated by Zod per family: job ↔ salary, contract, seniority;
   │                       education ↔ level, intake, fees, language, subjects, outcomes; offer and kit)
   ├── provenance JSONB   { field → { source, confidence, evidence, verified, by } }
   ├── analysis JSONB     (descriptive matching, by dimension)
   ├── 1─n interviews     (kind, date, people, preparation, questions, feedback, outcome)
   ├── 1─n tasks          (checklist and dated tasks; completed automatically by rules)
   ├── 1─n timeline_events (statuses, messages, notes, follow-ups… with the actor USER / CLAUDE / AI / RULE / API)
   └── n─n document_versions (via opportunity_documents, with a role: CV, letter…), an exact frozen version
documents 1─n document_versions (host path, path relative to the library, SHA-256, snapshot)
inbox_items    (raw capture + AI result + metadata: provider, model, prompt, duration)
audit_logs     (who changed what: field, before, after)
tags · settings (key → JSONB) · saved_views · goals · notifications
moves (installation project: destination, dates, geocoded workplace, places, budget JSONB; optionally from an opportunity)
   ├── 1─n housing_listings (rent, charges, deposit, lease, furnished, contacts, status, visit, history,
   │        booking steps as JSON: request, payments, deposit, move-in… see src/lib/booking.ts)
   ├── 1─n share_links      (read-only shortlist links; never exported)
   ├── 1─n procedures 1─n procedure_steps (paperwork: status, due date, official link, sources, outcome, documents)
   └── 1─n move_trips       (getting there, back, weekends: options as JSON with legs, prices, official sellers,
            status and booking; discount cards; see src/lib/trips.ts)
saved_searches (jobs or housing, optionally for a move) 1─n research_runs (report of each run)
trusted_sources (per country: sites, purposes, nature, order, origin)
cv_entries · cv_variants (→ the CV document of the library)
chat_threads 1─n chat_messages (conversations with the assistant)
calendar_sources 1─n calendar_source_cache (other calendars and their last downloaded copy)
commute_cache (routes from a listing to the workplace, by mode and both ends; a cache, never exported)
```

The relocation logic (total cost, commute, fit, savings, first-message draft) is pure and tested, in
`src/lib/relocation.ts`. Geocoding uses OpenStreetMap Nominatim (best effort, one request per second, cached, off with
`GEOCODING=off`). Commutes to work (`src/server/services/commutes.ts`, sharing `src/server/services/routing.ts` with the
trip timetables: switch, throttle, pause, User-Agent) are real routes: on foot and by bike with OSRM on
the FOSSGIS servers (routing.openstreetmap.de), by public transport with Transitous (MOTIS, arriving around 9 am on a
weekday). Only the two points' coordinates are sent, one request per second per service, with an identifying
User-Agent; results go to `commute_cache` (not exported), and the move page asks for the missing ones in the
background (`POST /api/commutes`, a route handler so it never holds back the page's Server Actions). When a service
is down or has no route, the screens keep the straight-line estimate; public transport is never estimated, and its
cost is the budget's monthly pass, never a made-up fare. Off with `ROUTING=off`; the addresses of the services can be
changed (`ROUTING_OSRM_URL`, `ROUTING_TRANSIT_URL`). The dashboard map "Your places" (`src/lib/map-places.ts`, `src/server/services/map-places.ts`) groups
by city the applications sent and further along, and the moves; the map looks up city coordinates in the background, a
few at a time, and keeps them in `settings` (key `geoCities`, like the exchange rates in `fxRates`), so a page never
waits for geocoding.

Notable decisions:

- **Calendar dates as `date`** (deadline, follow-up, application), not timestamps: no time-zone drift. "Today" is
  computed in the user's time zone (`Europe/Paris` by default).
- **Statuses are pipeline stages in the database**, grouped into 8 stable categories (`BACKLOG`, `TO_APPLY`,
  `PREPARING`, `APPLIED`, `INTERVIEW`, `OFFER`, `WON`, `LOST`). Business rules and the board rely on the categories;
  the user can rename, add, reorder and color the stages freely (`pipeline_stages.color`, `src/lib/stage-colors.ts`).
- **Appearance per browser** (`src/lib/appearance.ts`): theme, accent color, font, text size, high contrast and reduced
  motion live in `localStorage` and become `data-*` attributes on `<html>`, set by an inline script before the first
  paint. The accent ramps (`src/app/accents.css`) are generated by `scripts/gen-accent-css.ts`, and their contrast is
  checked by `tests/appearance.test.ts`.
- **Tags as `text[]`** plus a `tags` registry (colors): fast filters (`&&`), readable exports, transactional rename.
- **Soft delete** (`deleted_at`) and archive (`archived_at`) on the main entities; a restorable trash.

## 5. AI

One assistant is active at a time, chosen in **Settings → AI assistant** (or at the last step of the welcome). The
choice belongs to the computer: `<APP_DATA_DIR>/ai-connection.json` (assistant, model, address of Ollama or of a
compatible service) and `<APP_DATA_DIR>/secrets.json` (keys), outside the database, so never exported or backed up.
It is read on every call (cached on the file's modification time): switching needs no restart. Without a choice made
in the app, the install configuration applies (`AI_PROVIDER`, or a Claude key pasted with an earlier version).

```
src/server/ai/index.ts        façade: aiStatus · generateStructured · chatEngine
src/server/ai/connection.ts   active assistant, models, addresses (local file)
src/server/ai/connect.ts      connect / test / disconnect (checks before activating)
src/server/ai/providers/      one interface (types.ts): status · generate · chat engine
   ├── claude-code : Claude subscription through Claude Code (CLI on this computer, token in a container, or host bridge)
   │                 sign-in: a window running `claude auth login`; state: `claude auth status --json`
   ├── codex       : ChatGPT subscription through Codex (`codex exec --json`, MCP passed as `-c mcp_servers.careeros.*`,
   │                 user config ignored, no shell, read-only sandbox); sign-in: `codex login`
   ├── anthropic   : Claude key, official SDK (structured outputs, Anthropic's server-side web search and fetch)
   ├── openai      : OpenAI key, Chat Completions (strict json_schema, then JSON mode)
   ├── ollama      : local, native /api/chat (format = JSON schema, tools, fixed context window); never downloads a
   │                 model; models listed with their capabilities (/api/show)
   └── compatible  : any OpenAI-compatible service (LM Studio, Mistral, Groq, OpenRouter…)
```

One-click install on Windows: `winget install Anthropic.ClaudeCode` or `OpenAI.Codex` in a visible window (winget
shows the publisher's terms and asks for consent). Elsewhere, a link to the publisher's install page.

- **Versioned prompts** (`capture_analysis_v2`, `matching_analysis_v1`, `contract_analysis_v1`…) with a JSON schema
  derived from Zod; output always structured, validated by Zod, never free text to parse. The same path for every
  assistant. See [AI providers](developers/ai-providers.md).
- **Against hallucination**: every field is nullable (`null` = unknown); every filled field cites its source; the
  server checks that the quote really is in the text, otherwise the field is downgraded to `INFERRED`.
- **Deterministic pre-extraction**: JSON-LD `JobPosting` on job pages, HTML metadata, email headers.
- **Background analysis queue**: capture, keep working; the item becomes "ready to check" in To sort.
- **Web research** (finding offers and homes, procedures): Claude (subscription or key) and Codex; the other
  assistants say so plainly.
- **Plain errors** in the user's language: key refused, no credit, limit reached, missing model, model without tools,
  Ollama not running, expired sign-in (with a "Sign in" button).

### In-app chat

`POST /api/chat` (`src/server/chat/chat.ts`) answers with the active assistant, with the same tools and rules for all:

- **Claude Code / Codex**: the CLI drives Career OS through the app's MCP server (`/api/mcp`, the same tools as for
  Claude Code in this folder) plus its web search; nothing else (no shell, no files). Sessions are resumed
  (`--resume` / `codex exec resume`); a Codex session id is prefixed `codex:` in `chat_threads`.
- **Keys, Ollama, compatible services**: the in-app agent loop (`src/server/chat/agent.ts`) with native tool calling,
  calling **the same tool registry** as the MCP server (`src/server/mcp/registry.ts`). Limits: 24 tool rounds (12
  locally), 15 minutes per answer, tool results cut; local models get the essential tools only (`ESSENTIAL_TOOLS`).
  Without web search on the provider's side, a `read_web_page` tool reads one public page (the same protected fetching
  as imports).
- Conversations live in `chat_threads` / `chat_messages`. When another assistant answered in between (or after a
  restore on another computer), the new CLI session receives the earlier conversation in its message. Events (text,
  tools, end, error) stream back as NDJSON and show live in the chat bar.
- For any change the user did not explicitly ask for, the assistant describes it and waits for agreement; it never
  sends a message itself. Each answer has a **Report** link (a pre-filled public GitHub issue, without the
  conversation).

### Connections (the user's other accounts)

Paramètres → Connexions lets the user connect accounts the assistant can look in when asked, whichever assistant is in
use: their tools join the shared registry (`src/server/mcp/registry.ts` → `src/server/connections/tools.ts`), so
`/api/mcp` (Claude Code, Codex) and the agent loop (keys, Ollama, compatible) see the same list. The screen follows
Claude Desktop's connectors: « Connectés » (logo, account, state; a side panel with what Career OS reads there and one
switch per feature) and « Parcourir » (search, categories, one card per service with « Connecter »).

```
src/lib/connections.ts               catalog, mail services, which tools are allowed, tool names
src/server/connections/store.ts      connections.json (what is connected) + connections-secrets.json (encrypted)
src/server/connections/dpapi.ts      Windows DPAPI (current user) through a PowerShell child process, data on stdin
src/server/connections/oauth.ts      sign-in with the official MCP SDK (auth(): discovery, registration, PKCE, refresh)
src/server/connections/remote.ts     MCP client over HTTP: list and call tools, bounded in time
src/server/connections/imap.ts       mailbox (imapflow), read-only: search, read one message
src/server/connections/tools.ts      the connections' tools for the registry (cached lists, switches, problems recorded)
src/server/services/connections.ts   connect / sign-in start and return / check / switches / disconnect
src/components/connections/*         directory cards, side panel, mailbox form, chat card, logos
/api/connections/callback            where the service sends the browser back (code + state)
```

- **Catalog = one click only**: a service is listed when its server for assistants lets an app register itself (OAuth
  dynamic client registration) and is useful for a job search, studies or a move, checked live
  ([connectors-setup.md](developers/connectors-setup.md)): Notion, Todoist, ClickUp, Airtable, Linear, Canva, Granola,
  Fireflies, Otter, Product Hunt. Nobody creates an app or pastes a key. « Connecter » opens the service's sign-in in
  a window (PKCE, a random state bound to the sign-in, used once, valid 15 minutes); the window reports back through a
  BroadcastChannel and the page also refreshes when the window closes, so the card turns connected without a reload.
  Gmail's own server stays out of the catalog unless the installation provides a Google access
  (`CAREER_OS_GOOGLE_CLIENT_ID` / `CAREER_OS_GOOGLE_CLIENT_SECRET`, for people who host Career OS themselves): Google
  lets no app register itself. A service added by its address sits under an advanced entry.
- **Mailbox** (Gmail, iCloud, Yahoo, Fastmail, Orange, Free, other): address + a password for apps, guided step by
  step with each service's official page, checked by signing in once. Outlook.com, Hotmail and Live are refused in
  plain words (Microsoft no longer accepts passwords from other apps). Tools `mail_search` (received and sent:
  Gmail's « All mail », else the inbox and the sent folder) and `mail_read` (headers + plain text, 20,000 characters at
  most). Folders are opened read-only (EXAMINE). The form keeps the other way in visible: paste an e-mail (or drop an
  `.eml`) into Import rapide, it lands in À trier.
- **Only reading**: the tools of a service are kept when it marks them read-only (or names them like a read when it
  says nothing), plus draft creation; a name that sends, deletes, archives, labels, moves or pays is refused whatever
  the service declares. Exposed as `<service>__<tool>`, the description starting with the service's name; what they
  return is marked as outside data for the model. The user can switch each feature off (`disabledTools` in
  `connections.json`): it leaves the registry and is refused if called.
- **Resilience**: tool lists kept 10 minutes (memory and `connections.json`); a slow service keeps its last list and
  never holds `tools/list` more than 4 seconds; tokens are refreshed before they expire; a refused sign-in or password
  turns the connection « à reconnecter » and removes its tools until the user signs in again.
- **In the chat**: `connections_list` and `connection_request`; the latter shows a « Connecter … » card in the same
  style (sign-in window, or the mailbox form) and « Continuer » once connected.
- **Secrets**: passwords, tokens, the app's registrations with each service and sign-ins in progress live in
  `<APP_DATA_DIR>/connections-secrets.json`, never in the database, exports, backups or the browser. On Windows the
  file is encrypted with DPAPI for the current user (AES-256 under the user's DPAPI master key, an app-specific
  entropy): a Windows PowerShell child process calls `ProtectedData` through the worker-thread runner
  (`runCommand`), the data on stdin. It is decrypted once and kept in memory, encrypted again on each change (in the
  background, changes in a row written once); a plain file of an earlier version is encrypted on first read. Elsewhere
  (macOS, Linux, Docker), or when DPAPI fails, the plain file stays, owner-only, with a warning in the log. A file
  that cannot be decrypted (profile copied to another computer) is kept aside and the connections that needed it
  turn « à reconnecter »; when PowerShell does not answer, nothing is changed and the read is tried again 30 seconds
  later. `CAREER_OS_SECRETS_PROTECTION=none|dpapi` forces the mode (the tests use `none`). Disconnecting deletes the
  secrets and asks the service to revoke the tokens when it offers it.

### Claude Code as an operator

- `.mcp.json` registers the `career-os` MCP server; the full tool list is in
  [MCP server and REST API](developers/mcp-and-api.md#mcp-tools).
- `CLAUDE.md` and the skills in `.claude/skills/*` describe the workflows (import, process To sort, today, interview
  preparation, housing, setup). Claude extracts with provenance itself and creates the records through MCP, with no
  API key.

## 6. Features in depth

### Offer and contract

An application's offer lives in `opportunities.details.offer` (`src/lib/offer.ts`): terms (net and gross pay, dates,
hours, place, meal vouchers, notice…), a review checklist (each point OK, to watch, missing or not applicable) and the
last contract analysis. It is handled by `src/server/services/offers.ts`, apart from the posting's fields: the
`create_opportunity` / `update_opportunity` tools do not change.

The contract analysis (Offer tab, **Analyze the contract**) reads the attached PDF, calls the AI
(`contract_analysis_v1`) and checks every quote against the text: a term whose quote cannot be found is not copied
into the offer, and an unfavorable clause that cannot be found is flagged. Verified terms fill the empty fields of the
offer; the checklist never overwrites a point the user already judged. Always descriptive.

**Create the move** takes the dates, the workplace, the net monthly pay and the meal vouchers (× 20 days) from the
offer; on an existing move, only empty fields are filled. Today gathers the offers under way, the visits and the homes
to contact, with a card per move (countdown).

### Paperwork

Each move has its procedures (`procedures` + `procedure_steps`, `src/server/services/procedures.ts`): category,
status, due date, official link, sources, steps, notes. Each step has its own status (`TODO`, `IN_PROGRESS`,
`WAITING` for an answer, `DONE`, `NOT_NEEDED`), usual processing time, expected outcome and linked documents; the
procedure's status follows its steps. Three origins:

- **versioned templates** in `src/lib/procedure-templates/*.json` (`FR-GENERIC` for leaving France, then `FR-BE`,
  `FR-CA`, `FR-CH`, `FR-DE`, `FR-GB`, `FR-LU`, `FR-NL`, `FR-US`), each official link checked, with a `checkedAt` date;
  delays ("within 8 days") become due dates from the arrival date. English texts in `procedure-templates/en/`;
- **research by the assistant** (`procedures_research_v1`, web search allowed for this task only) for any country:
  official sources only, non-https links dropped, results marked "to check" until reviewed;
- entered by hand.

An item imported in To sort (an email, a letter, a PDF) can be matched to a step (`src/server/services/procedure-inbox.ts`:
rules on the official site and shared words, plus the assistant's verified reading when it ran) and filed on it:
step validated or waiting, document filed. Open due dates show in Today.

### Trips

Each move has its trips (`move_trips`, `src/server/services/trips.ts`, pure rules in `src/lib/trips.ts`, tab
**Trajets** / **Travel** of the move): getting there, coming back, a recurring trip (weekends at home) or another one,
with its ends, dates and the options to compare. An option is a route made of legs (mode, from → to, operator, line,
official booking site and link, price range, duration, frequency) with pros, cons and sources; its status is `IDEA`,
`CHOSEN`, `BOOKED` (reference, departure date and time) or `EXCLUDED` (reason). Discount cards and subscriptions sit on
the trip (owned or not).

- **Comparison**: totals come from the source, else are summed from the legs; the cheapest, the fastest and the one
  with the fewest changes are computed, never stored. Stations are geocoded (known coordinates reused) and drawn on a
  Leaflet map, one line per option.
- **Writing**: `upsert_trip` and the research merge a new reading into the trip already there (same id, title or
  ends): options found again keep the user's status, booking and notes; the ones the user added stay.
- **Research by the assistant** (`trips_research_v1`, web search for this task only): every sensible route, detours
  through another hub included, official sellers only, prices only as the operator's site shows them with the day
  checked; non-https links and options without a complete leg are dropped.
- **Where to book**: the user's trusted sources of category `TRANSPORT` for the countries crossed (EU scope included,
  e.g. Eurostar). A booked or chosen trip shows on the move's overview, in Today and in the calendar.
- **Real timetables and routes** (`src/server/services/timetables.ts`, pure rules in `src/lib/timetables.ts`): for an
  option by train, bus, local transport or ferry, Transitous (MOTIS `plan`, `timetableView`) is asked for the whole day
  of the trip, through the option's hubs (`via`, at most 2 stop ids, found once with `reverse-geocode` and cached) and
  with the modes of its legs; when its legs name a line the timetables use (« OUIGO », « TGV INOUI », « TER »), only
  those trains. Up to 20 distinct departures are kept on the option (`timetables[]`, one per direction:
  local times, duration, changes, trains with their operator), with the real line of the quickest one (`track[]`,
  encoded polylines, simplified). When a far day has nothing but a day two weeks out does, the answer is "not
  published yet" instead of "nothing". Car and carpooling legs get the road from OSRM (`legs[].road`: time and
  distance, `legs[].path`), refreshed after 90 days. Changing an option's legs clears its timetables and line.
  Sequential calls through the shared throttle of `src/server/services/routing.ts` (same User-Agent, pause after a
  refusal, `ROUTING=off`), a daily budget of 200 Transitous requests, a time limit per run; only coordinates and stop
  ids are sent. Read from the Trajets tab (per option, or « Horaires réels » for all), the research (after it saves),
  `trip_timetable` and `POST /trips/:id/timetable`. These fields sit inside the `options` JSON, so the export format
  does not change.

### Calendar and other calendars

No account connection (no Google or Microsoft OAuth): the app runs on the user's computer, so Google and Outlook could
not subscribe to a `localhost` address anyway.

- **To your calendar**: **Add to my calendar** downloads an `.ics` file (`src/lib/ics.ts`, a snapshot to re-import to
  update), with steps for Google, Outlook and Apple; an interview, a deadline or a visit can also be added in one click
  through the public "create an event" pages of Google and Outlook, or a small `.ics` (`src/lib/calendar-links.ts`,
  times in UTC, all-day events with an exclusive end).
- **From your calendars**: `calendar_sources` (secret iCal address, published ICS link, `webcal://` turned into
  `https://`, or a file imported once); the last downloaded copy is in `calendar_source_cache` (not exported). Read
  with ical.js (`src/lib/ics-import.ts`: RRULE/EXDATE/RECURRENCE-ID, IANA TZIDs, Outlook's Windows names, VTIMEZONE,
  cancelled events), expanded over the displayed range, in the user's time zone. Downloads are bounded (5 MB, 15 s,
  http(s), public addresses only); opening the calendar re-downloads copies older than 30 minutes, and a failure keeps
  the last copy with a calm message. The address is a secret: never logged, never sent back to the browser (only its
  site), only accepted in request bodies.
- Show and hide: Career OS categories in the `calendar.hiddenKinds` setting, calendars in `calendar_sources.visible`.

### Discovery engine (searches)

`src/server/services/discovery.ts` and `src/lib/discovery.ts`. A saved search (`saved_searches`) looks for job offers
(title keywords, exclusions, places, countries, companies followed) or homes (move, total budget, furnished, types,
dates). Each run (`research_runs`) keeps a report: sources read, sources blocked and why, suggestions, number of
results and of new ones.

- **Connectors** (`src/server/discovery/connectors.ts`, public APIs without keys): the career pages of Greenhouse, Lever
  and Ashby per company, Remotive, Arbeitnow; Adzuna with a free key (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`).
- **Assistant research** (an option per search, web search): public pages only, never a login or a way around an
  anti-robot check; refused sites are listed. For housing, it reads the listing's detail page and separates rent,
  charges and deposit (the price quote kept in the note).
- **Pre-filled links** for the sites to open yourself (LinkedIn, Indeed, Welcome to the Jungle, Immoweb…).
- Results: offers go to To sort (not analyzed, no quota used); homes become new listings of the move. Duplicates are
  dropped by canonical URL and by company + title + city.
- Daily or weekly schedule: the background job runs at most one search at a time.

### Trusted sources (per country)

`src/lib/trusted-sources.ts` (pure rules), `src/server/services/trusted-sources.ts`, table `trusted_sources`, page
`/sources`. For each country (ISO code, `EU` = EU + EEA + Switzerland, `INT` = everywhere), a short ordered list of
sites: purpose (jobs, internships and work-study, studies, housing, visas and procedures, travel, other), nature (official,
recognized body, known platform, other), note, origin (`SEED` suggested by Career OS, `USER`, `ASSISTANT`). A soft
limit of 12 per country (a calm message; the assistant cannot exceed it, and adds 5 per day at most), a hard limit of
30.

- **Suggestions**: `src/lib/trusted-sources-seed.ts` (3 to 7 official sites per country covered by the paperwork
  templates, national rail operators included, addresses opened on `TRUSTED_SEED_CHECKED_AT`). Added on first access (state in
  `settings.trustedSources`), idempotent; a removed suggestion keeps its deleted row and never comes back on its own
  (a "Restore" button on the page).
- **Read first**: job and housing searches (a `TRUSTED SOURCES` block in the agent's instructions, results from a
  trusted source placed first, named after it and counted in the report, pre-filled links first), procedure research
  (destination country, then EU, then France), trip research (transport operators of the countries crossed), and the MCP tools `trusted_sources`, `source_add`, `list_sources`
  (field `trusted`) and `procedures_list` (field `trustedSources`).

### Structured CVs and the application kit

- **CVs** (`src/lib/cv.ts`, `src/server/services/cv.ts`, in Documents: `/documents?kind=cv`, editor
  `/documents/cv/[id]`; the old `/cv` addresses redirect): reusable entries per language (`cv_entries`) and versions
  (`cv_variants`: header, ordered sections, chosen entries, skills, style). The PDF comes from a fixed template
  (`src/server/cv/template.tsx`, @react-pdf/renderer, Gelasio font, a free equivalent of Georgia), without AI: same
  content, same PDF; ligatures off so that applicant tracking systems read the text. Each export is a new frozen version
  of the CV document in the library (never overwritten), optionally attached to an application. Optional AI: translate
  a version (a new version "to review"), tailor the summary to an offer (a proposal).
- **Messages**: templates with variables (`{{title}}`, `{{organization}}`, `{{contactFirstName}}`, `{{headline}}`,
  `{{applyUrl}}`…) for sending an application, LinkedIn, unsolicited applications, follow-ups, thank-you notes; the
  assistant can draft a personalized version from the offer, the profile and the CV.
- **Application kit** (`details.kit`): CV version, letter, channel, link; **I've applied** attaches the documents,
  records the channel and moves the application to Applied (automatic follow-ups).

### Dictation

The microphone of the chat bar records (MediaRecorder, live level), then the browser resamples to 16 kHz mono WAV and
sends it to `POST /api/transcribe`. The server transcribes locally with Whisper (`src/server/ai/transcribe.ts`,
transformers.js on onnxruntime-node): the audio never leaves the machine. The model (`Xenova/whisper-small`, about
250 MB) is downloaded once from the Hugging Face Hub into `<data>/models`, on the first recording. Variables:
`TRANSCRIBE=off`, `TRANSCRIBE_MODEL`, `TRANSCRIBE_LANGUAGE` (`french` by default, or `auto`).

## 7. Languages

French is the source language; English mirrors it key for key (`messages/fr`, `messages/en`, same keys checked by
`tests/i18n.test.ts`). The language is a setting (Settings → General, or the switch of the welcome); before the
person chooses, the browser's languages decide. Server texts go through `serverT` in the request's language or the
saved one; `src/lib` stays client-safe by taking a translator or returning codes. Long content (procedure templates,
suggested sources, sample data, default checklists and email templates) has one block per language and is written in
the person's language when it is added. Prompts keep their instructions; only the language the model writes in follows
the person. Details: [I18N.md](I18N.md).

## 8. Local documents

A browser cannot open `C:\...` for security reasons, and Career OS does not work around it. The library is a folder on
the computer that the server reads (`DOCUMENTS_ROOT`; in Docker, `DOCUMENTS_DIR` mounted into the container).

- Scanning the folder proposes files to register (type guessed from the sub-folder: `CV/`, `Cover Letters/`,
  `Academic/`…).
- Each version records the host path, the relative path, SHA-256, size and date; **the content is copied into a
  snapshot addressed by its fingerprint** (`<APP_DATA_DIR>/snapshots`): changing or deleting the file later never
  destroys what was really sent. The displayed path of a library file is computed at read time from its relative path
  (`versionDisplayPath`): it follows the library when it moves (out of `Documents\CareerOS`, or a restore on another
  computer), without rewriting the database.
- Files changed since their last version are detected, ready to become a new version.
- Uploads (drag and drop) are written into the library without ever overwriting a file; the written file is read back
  and compared (size + SHA-256) before it is registered.
- Drop zone (welcome, profile, documents): files or a whole folder, one file at a time (`POST /api/v1/documents/import`);
  type and name guessed from the name and folders (`src/lib/document-guess.ts`), filed in the type's sub-folder; the
  same content already registered → "already there"; an identical file already in the folder → simply registered.
- Paths outside the library are accepted as plain references.
- **Catalog** (`/documents`, `src/lib/documents-catalog.ts`): every document in one place, the editor's CVs included
  (one card per CV, merged with the document that keeps its exported PDFs), grouped by type, as thumbnails or a list.
  Thumbnails: the browser draws the first page of a PDF once (PDF.js) or shrinks the
  image, then sends it to the server (`PUT /api/files/versions/:id/thumb`, JPEG/PNG/WebP checked, 600 KB max), which
  keeps it in `<APP_DATA_DIR>/thumbs`, keyed by the version's SHA-256, the width and the drawing's revision. No
  server-side rendering: no native image library to ship in every distribution. A cache only: never exported or backed
  up. The document viewer also draws PDFs with PDF.js (phones do not show a PDF inside a page).
- **PDF.js in the browser** (`src/components/documents/pdf.ts`, `src/lib/pdfjs-assets.ts`): the official build
  (`pdfjs-dist`, pinned), loaded at run time from `/pdfjs/<version>/…` (route `src/app/pdfjs/[...path]`, a closed list
  of the package's files, public, cached for good), never bundled. It brings its own worker thread and the WebAssembly
  decoders of scanned pages (JBIG2 / CCITT text layers, JPEG 2000, ICC colors; CSP `'wasm-unsafe-eval'`). The copy
  embedded by `unpdf` has none of them (scans showed only their pale background) and only reads text on the server.
  Only the served files are traced into the self-contained build (`next.config.ts`).

## 9. Security

Server-side Zod validation everywhere · parameterized queries (Drizzle) · Markdown without raw HTML · security headers
(CSP, nosniff, frame-ancestors) · host allow-list (against DNS rebinding) and `Origin` check on API writes · URL import
protected against SSRF (private addresses blocked, redirects checked again, size and time bounded) · bounded uploads
(size, extensions, sanitized names, never overwriting) · path-traversal protection on files · secrets only on the
server (environment or the local secrets file), never sent to the browser · Claude CLI started without a shell, with
no tools for extraction (web tools for research tasks only, Career OS's MCP tools for the chat) · HTTPS in production
through Caddy · read-only share links (`/share/<token>`) without contacts, notes or income, with an expiry and
revocable · connected accounts read-only (tools that send, delete, archive, label or move are never offered), their
passwords and tokens in a file outside the database, encrypted with Windows DPAPI for the current user (owner-only
elsewhere), sign-ins with PKCE and a single-use state, and what they return marked as data, never instructions, for
the model · outbound connections use a hybrid post-quantum key exchange (X25519MLKEM768) when the server supports it
(Node.js 24, OpenSSL 3.5; the TLS groups are left at their defaults), the browser and the app talk over localhost
only, and DPAPI encrypts with AES-256.

## 10. Deployment and backups

- **Local**: the Microsoft Store app, the one-command install, `npm run local`, or `docker compose up -d` →
  http://localhost:3000 (bound to 127.0.0.1). Migrations at start.
- **VPS**: `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d` → Caddy (automatic HTTPS) → app →
  PostgreSQL. `APP_ACCESS_TOKEN` is mandatory. See [DEPLOYMENT.md](DEPLOYMENT.md).
- **Backups**: a daily automatic JSON backup (gzipped, `backups/`, rotation), **Export for Excel** (CSV), **Export
  everything** (ZIP with the documents) and import from Settings → Data and backups (API and MCP addresses under
  "Advanced options"); `scripts/backup.(ps1|sh)` for a native `pg_dump` in Docker; restore from the UI or
  `scripts/restore.*`. The export format is versioned (`EXPORT_SCHEMA_VERSION`, 10 today) and older exports are
  upgraded on import.

## 11. Scope

Built: multi-type opportunities with customizable statuses, Today, dashboard, filterable list with saved views, board,
full record with history, interviews, follow-ups (business days and French public holidays), deadlines, checklists,
documents and versions, contacts, companies, schools, calendar with ICS export and other calendars, tasks, global
search and command palette, tags, Markdown notes, duplicates, audit, trash, export/import; quick import (text, URL,
file), To sort, AI extraction with verified provenance, review before creation, emails to proposed actions, descriptive
matching, MCP server and Claude Code skills, built-in rules and in-app notifications; moves with housing, map, budget
and paperwork; offers and contract review; discovery engine and trusted sources; structured CVs; in-app chat with six
kinds of assistants; connections (a read-only mailbox and one-click services: Notion, Todoist, Airtable, Canva,
Granola and others) used by every assistant; local dictation; French and English; Microsoft Store distribution.

Not built: Outlook.com mailboxes (Microsoft no longer accepts passwords for apps there, and its mail servers for
assistants are for companies only), Google and Microsoft accounts in one click (they need an app registered by the
publisher, see [connectors-setup.md](developers/connectors-setup.md)), importing e-mails into To sort automatically, a browser extension
(`POST /api/v1/capture` is ready for it, with `source: "extension"`), notifications outside the app, two-way calendar
sync, a command-line tool on the REST API.

## 12. Technical risks

| Risk | Mitigation |
|---|---|
| Job sites (LinkedIn) behind a login or anti-robot checks | Best-effort URL import with a clear message → paste the text. JSON-LD used when present. Searches list the sites they could not read |
| LLM hallucinations | Every field nullable, provenance with a verified quote, review before creation, descriptive analyses |
| Latency of CLI assistants (5–60 s) | Asynchronous analysis queue; To sort receives the result; the UI never blocks |
| Claude authentication in Docker | `claude setup-token` (long-lived token) or the host bridge; or no key at all, with Claude Code driving the app through MCP |
| Time zones and dates | Calendar dates as `date`, pure arithmetic on `YYYY-MM-DD`, dedicated tests (weekends, public holidays, leap years) |
| Local files unreachable from the browser | A library folder read by the server + snapshots; no hack |
| A database in a synced folder (OneDrive) | Data outside Documents, one-time verified move of older installs, lock against a second opening |
| Data loss | Persistent storage, automatic backups, versioned export (`schemaVersion`), soft delete, safety backup before any restore or import |

## 13. Default decisions

Taken by default, all reversible:

- **Interface in French or English**, chosen by the person (the browser's language until then); dates in the chosen
  date format; AI output in the person's language (configurable).
- **The home page is a chat-first starting point**; Today and the dashboard are one click away.
- **Default models**: with a Claude subscription, `opus` for structured tasks and `sonnet` for the chat (Settings →
  AI assistant → Chat answers); with a Claude key, `claude-opus-5-5`; with an OpenAI key, `gpt-4.1-mini`. All can be
  changed in the app or with `AI_MODEL` / `CHAT_MODEL`.
- **Sample data** offered at the end of the welcome (never imposed), removable in one click.
