# Running from source

Two ways to run Career OS from the code: **local mode** (no Docker; the database is a folder on your disk) or
**Docker** (PostgreSQL in a container). Both run the same code against PostgreSQL.

- [Requirements](#requirements)
- [Local mode, without Docker](#local-mode-without-docker)
- [With Docker](#with-docker)
- [Developing](#developing)
- [Tests and checks](#tests-and-checks)
- [Database migrations](#database-migrations)
- [Useful environment variables](#useful-environment-variables)

## Requirements

- Node.js 22 or later, and Git.
- For Docker: [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine with Compose.
- Optional, for the assistant: one of the services described in [The assistant](../guide/assistant.md).

```bash
git clone https://github.com/Miche1-Pierre/career-os.git
cd career-os
cp .env.example .env
npm ci
```

Every setting is documented in [`.env.example`](../../.env.example).

## Local mode, without Docker

The database is [PGlite](https://pglite.dev) (PostgreSQL compiled to WebAssembly), stored in a folder and served on
`127.0.0.1:DB_PORT` by `scripts/local-db.mjs`. In `.env`, fill in the "Local" part, for example on Windows:

```ini
CAREER_OS_DB_DIR=C:/Users/you/.careeros/db
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres
DATABASE_POOL_SIZE=1
CAREER_OS_DATA_DIR=C:/Users/you/CareerOS
DOCUMENTS_ROOT=C:/Users/you/CareerOS/documents
APP_DATA_DIR=C:/Users/you/CareerOS/data/app
BACKUPS_DIR=C:/Users/you/CareerOS/backups
```

On macOS or Linux, use `/Users/you/...` or `/home/you/...`. Keep the database folder out of Documents or any folder
that OneDrive, iCloud or Dropbox syncs. Without `DOCUMENTS_ROOT`, `APP_DATA_DIR` and `BACKUPS_DIR`, the app uses
`./documents`, `./data` and `./backups` inside the project (ignored by Git).

Then:

```bash
npm run build:local   # once, and after each update
npm run local         # starts the database, applies migrations, then serves the app
```

Open the address shown (`http://localhost:3000` by default). Ctrl+C, or closing the window, stops the app and closes
the database cleanly. Options of `scripts/start-local.mjs`:

| Option | Effect |
|---|---|
| `npm run local -- --dev` | Development server with hot reload instead of the built app |
| `--open` | Opens the browser once the app answers |
| `--idle-exit` | Stops once no Career OS page has been open for 10 minutes (`CAREER_OS_IDLE_MINUTES`) |

On Windows, `scripts/career-os-local.ps1` starts everything in a minimized window and opens the browser.

> [!IMPORTANT]
> One process owns the database folder. Never point two copies at the same folder (for example a development copy
> at the folder of your installed Career OS). Career OS guards against it: a second `npm run local` on the same
> folder waits for the first one (lock file `career-os.lock` next to the folder) instead of opening it, and
> `npm run db:local` refuses to start on a port already in use.

## With Docker

```bash
docker compose up -d
```

Open http://localhost:3000. Migrations run at each container start. By default the app listens on `127.0.0.1` only.

| Command | Effect |
|---|---|
| `docker compose up -d` | Starts (or restarts) Career OS |
| `docker compose up -d --build` | Rebuilds the image after a code update |
| `docker compose logs -f app` | App logs |
| `docker compose down` | Stops everything; **data is kept** (volume `postgres_data`) |
| `docker compose down -v` | Stops **and deletes the database** |
| `docker compose run --rm backup` | Native PostgreSQL dump into `backups/` |

The documents folder (`DOCUMENTS_DIR`, `./documents` by default), `./data` and `./backups` are mounted into the
container. For the assistant in Docker, see the AI section of `.env.example`: a token from `claude setup-token`
(`CLAUDE_CODE_OAUTH_TOKEN`), the host bridge (`npm run bridge`, which lets the container use the Claude Code signed in
on your computer), or an API key.

To run Career OS on a server, see [Deploying on a server](../DEPLOYMENT.md).

## Developing

With Docker for the database only:

```bash
docker compose up -d db     # PostgreSQL on localhost:5433
npm run db:migrate          # migrations and first-run defaults
npm run dev                 # http://localhost:3000 (stop the app container first: same port)
```

Or without Docker, with the "Local" settings above: `npm run local -- --dev`. Another way is `npm run db:local` in
one terminal (the PGlite server alone) and `npm run dev` in another; `npm run db:migrate` reads `DATABASE_URL` from the
environment, not from `.env`, so prefer `npm run local -- --dev`, which applies the migrations for you.

Other commands:

| Command | What it does |
|---|---|
| `npm run db:studio` | Drizzle Studio on the database of `DATABASE_URL` |
| `npm run bridge` | Host bridge for the Docker container (Claude Code on your computer) |
| `node scripts/screens.mjs` | Rebuilds the Store and website screenshots on a throwaway copy with sample data |
| `node scripts/docs-assets.mjs` | Redraws the README banner |
| `node scripts/check-doc-links.mjs` | Checks the links of the documentation |
| `node scripts/i18n-scan.mjs <folders>` | Lists texts still written in the code instead of `messages/` |

> [!TIP]
> To work on Career OS with Claude Code, open it in the repository: `CLAUDE.md` describes the conventions, and
> `.mcp.json` connects the `career-os` MCP server of the running app at `http://localhost:3000/api/mcp`.

## Tests and checks

```bash
npm test             # Vitest, once
npm run test:watch   # Vitest, watching
npm run typecheck    # TypeScript (also catches a missing translation key)
npm run lint         # ESLint
```

The tests in `tests/` cover the pure logic (dates and time zones, business days and public holidays, follow-ups,
duplicates), AI extraction on fixtures and its verification, imports and exports, the MCP server, the REST API, and
database integration. Database tests need no server: `createTestDb()` in `tests/helpers/db.ts` creates an in-memory
PGlite with the real migrations and defaults, and `useTempStorage()` gives them their own folders.

Every change to a rule, a date calculation or an import comes with a test. Both languages must keep the same keys
(`tests/i18n.test.ts`).

## Database migrations

1. Change `src/server/db/schema.ts`.
2. `npm run db:generate` writes a new SQL migration in `drizzle/`.
3. The migration is applied at the next start: the Docker entrypoint, `npm run local` and `npm run db:migrate` all run
   `src/server/db/migrate.ts`, which also creates the first-run defaults.

If you add a table or change data that is exported, update `src/server/services/data-transfer.ts`: the table list,
`EXPORT_SCHEMA_VERSION` in `src/lib/constants.ts`, and an upgrade step so that older exports and backups still import.
See [the export format](mcp-and-api.md#the-export-format).

## Useful environment variables

| Variable | Default | Purpose |
|---|---|---|
| `APP_PORT`, `APP_BIND`, `APP_URL` | `3000`, `127.0.0.1`, `http://localhost:3000` | Where the app listens, and the address used in links |
| `DATABASE_URL`, `DB_PORT` | Docker database on `5433` | Database connection |
| `CAREER_OS_DB_DIR` | none | Local mode: the PGlite folder (enables the local database in `npm run local`) |
| `DOCUMENTS_ROOT`, `APP_DATA_DIR`, `BACKUPS_DIR` | `./documents`, `./data`, `./backups` | Where files go (Docker sets them itself) |
| `APP_ACCESS_TOKEN` | none | Required as soon as the app is reachable from a network |
| `ALLOWED_HOSTS` | none | Extra host names accepted (anti DNS-rebinding) |
| `TZ` | `Europe/Paris` | Time zone of the server |
| `AI_PROVIDER` | `claude-code` | Install-time default assistant, until one is chosen in the app |
| `AUTO_BACKUP_HOURS`, `AUTO_BACKUP_KEEP` | `24`, `14` | Automatic backups (0 hours turns them off) |
| `MAX_UPLOAD_MB` | `25` | Largest file accepted |
| `GEOCODING`, `LOGOS`, `TRANSCRIBE` | on | Set to `off` to turn off address lookups, logo fetching, dictation |
| `ROUTING` | on | Set to `off` to turn off commute routes (straight-line estimates only) |
| `ROUTING_OSRM_URL`, `ROUTING_TRANSIT_URL` | `https://routing.openstreetmap.de`, `https://api.transitous.org` | Routing services for commutes (OSRM; MOTIS) |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | none | Adzuna job API keys for searches |
