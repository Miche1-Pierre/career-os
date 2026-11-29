---
name: career-setup
description: Install and configure Career OS for a new user from a freshly downloaded repository. Asks who they are and what they look for, chooses Docker or the local mode (no Docker, database in a folder), creates the data folders and the .env, builds and starts the app, fills the profile, files their CV and creates a desktop shortcut. Use when the user says "installe Career OS", "setup", "configure l'outil", "je viens de télécharger Career OS", or asks to repair or update an install.
---

# Set up Career OS

Goal: a working install whose data survives restarts, with the user's identity, folders and CV in place, in about
ten minutes. Talk in the user's language (French by default), plainly: say what you are about to do, ask grouped
questions, never paste a wall of commands at them. Never invent data. Never print or ask for secrets in the chat
(an API key goes into `.env`, typed by the user).

## 0. Where are we?

- Not in the repository yet (the user pasted « Installe Career OS pour moi : https://github.com/Miche1-Pierre/career-os »
  in a session opened on another folder): get the application into a `career-os` folder inside the current folder
  (say where, offer another place): `git clone https://github.com/Miche1-Pierre/career-os.git`; without git, download
  `https://github.com/Miche1-Pierre/career-os/archive/refs/heads/main.zip` and extract it. Then work from that folder
  and read its `CLAUDE.md`. Users coming from the website are not developers: no jargon, no command dumps.
- Work from the repository root (`package.json` with `"name": "career-os"`).
- Already installed? If `.env` exists and `GET http://localhost:<APP_PORT>/api/health` answers
  `{"status":"ok","database":{"ok":true}}`, offer to **update or repair** (section 9) instead of reinstalling.
- Check the machine, quietly: OS; `node -v` (local mode needs **Node 22 or newer**); `npm -v`; `git --version`;
  `docker version` (installed? engine running?); free ports (`3000`, `5433`).
- Node missing or too old: say how to get it (Windows: `winget install OpenJS.NodeJS.LTS`, else https://nodejs.org)
  and wait. Do not install software without the user's yes.

## 1. Ask (one message, then confirm the answers back)

1. Prénom et nom ; e-mail ; téléphone (facultatif) ; ville et pays ; langue de l'app (français / anglais).
   Propose the system time zone (`Get-TimeZone` / `timedatectl`) instead of asking for it.
2. Ce que tu cherches : postes ou formations visés, domaines, lieux, type (CDI, stage, alternance, VIE, master,
   thèse…), critères rédhibitoires s'il y en a.
3. Où ranger tes données : propose `~/CareerOS` (Windows : `%USERPROFILE%\CareerOS`, e.g. `C:\Users\lea\CareerOS`),
   never Documents (often synced by OneDrive, iCloud or Dropbox, which put files "online only"). Everything personal
   goes there, outside the repository, so an update or a new download never touches it.
4. Ton CV actuel (chemin d'un PDF ou DOCX), et d'autres documents à ranger (lettres, diplômes, relevés…).
5. Mode d'installation:
   - Docker installed and running → ask: **« Local » (recommandé : la base est un dossier sur ton disque, rien d'autre
     à lancer)** or **« Docker »** (PostgreSQL dans un conteneur).
   - No Docker → local mode, without asking.
6. L'IA dans l'application: **Claude Code** (ton abonnement, celui qui tourne ici : rien à configurer, default), or
   **une clé API Claude** (someone without a subscription, or a friend's key): nothing to write in `.env`, the user
   pastes it in the app, at the last step of the first launch or in Paramètres → Assistant IA; the app checks it and every
   feature uses it (chat, web searches, analyses). Or **aucune** (the app works, Claude Code still drives it through MCP).

## 2. Create the folders (under the chosen root, written `<HOME>` below)

```
<HOME>/
  documents/     the app's library: one folder per kind (the app files uploads there too)
    CV/  Cover Letters/  Academic/  Certificates/  Recommendations/  Portfolio/
    Presentations/  Contracts/  Admin/  Other/
  data/app/      app files (cache: logos, dictation model…)
  backups/       daily automatic backups (JSON), manual backups

~/.careeros/     local mode only (Windows: %USERPROFILE%\.careeros), NOT under <HOME>
  db/            the live database
```

The database stays out of `<HOME>` on purpose: one process owns it, and a sync tool can damage a database while it
runs. Documents is often synced (OneDrive "Documents backup" on Windows 11, iCloud "Desktop & Documents" on macOS,
Dropbox…): keep `<HOME>` out of it too. Never put `CAREER_OS_DB_DIR` in a synced folder, even if the user insists on
one for `<HOME>`.

Keep these folder names (they are the app's: Academic = diplômes, relevés, documents d'écoles; Admin = identité,
logement, démarches). Write `<HOME>/LISEZ-MOI.txt` (or README.txt in English) in 10 lines: what each folder holds,
that backups are automatic, and where the database is (« ~/.careeros/db, ne le supprime pas, c'est ta base »). Copy
(never move) the documents the user pointed to into the matching folders.

## 3. Write `.env`

Copy `.env.example` to `.env`, then set (forward slashes in paths, also on Windows):

- Always: `APP_PORT` (3000 unless taken), `APP_BIND=127.0.0.1`, `APP_URL=http://localhost:<APP_PORT>`, `TZ`,
  `AI_OUTPUT_LANGUAGE` (fr / en), `AI_PROVIDER` (`claude-code`, `anthropic` or `none`), `DOCUMENTS_DIR=<HOME>/documents`.
- **Local mode**:
  ```
  CAREER_OS_DB_DIR=<USER HOME>/.careeros/db     # e.g. C:/Users/lea/.careeros/db, never under a synced folder
  DB_PORT=5433                      # another free port if 5433 is taken
  DATABASE_URL=postgres://postgres:postgres@127.0.0.1:<DB_PORT>/postgres
  DATABASE_POOL_SIZE=1
  CAREER_OS_DATA_DIR=<HOME>
  DOCUMENTS_ROOT=<HOME>/documents
  APP_DATA_DIR=<HOME>/data/app
  BACKUPS_DIR=<HOME>/backups
  ```
  An existing install whose `.env` has `CAREER_OS_DB_DIR=<HOME>/data/db`: set the new `CAREER_OS_DB_DIR` and
  `CAREER_OS_DB_PREVIOUS_DIR=<HOME>/data/db`; the next `npm run local` moves the database once (copy, check of every
  file, then deletion of the old folder; nothing is deleted if anything fails). Never move it by hand while it runs.
  An existing install whose `<HOME>` is under Documents (`~/Documents/CareerOS`, older default): with the user's yes,
  point `DOCUMENTS_ROOT`, `DOCUMENTS_DIR`, `APP_DATA_DIR`, `BACKUPS_DIR` and `CAREER_OS_DATA_DIR` to the new `<HOME>`
  and add `CAREER_OS_PREVIOUS_HOME=<old HOME>`; the next `npm run local` moves the files once, app closed (each file
  copied and checked, nothing deleted or replaced if a file differs or cannot be read, a `LISEZ-MOI.txt` left in the
  old folder). Never move them by hand.
- **Docker mode**: keep `CAREER_OS_DB_DIR` empty; set a random `POSTGRES_PASSWORD` and the matching `DATABASE_URL`;
  the database lives in the `postgres_data` volume (persistent), documents in `DOCUMENTS_DIR` (mounted).
- Claude API key: never ask for it in the chat and never write it in `.env`; the user pastes it in the app (see 1.6).

## 4. Install, build, start

- The app runs the **Claude Code CLI** for its chat, searches and analyses (with the subscription or with the pasted
  key). Check `claude --version` in a normal terminal: if it is missing (some people only have the Claude desktop
  app), install it, with the user's yes: `npm i -g @anthropic-ai/claude-code`. No login is needed for it when the user
  pastes a key in the app.

- **Local**: `npm ci` (a few minutes) → `npm run build:local` (3 to 5 minutes) → start:
  - Windows: `powershell -ExecutionPolicy Bypass -File scripts/career-os-local.ps1` (starts a minimized « Career OS »
    window and opens the browser; closing that window stops the app and closes the database cleanly).
  - macOS / Linux: `npm run local` in its own terminal (or ask the user to keep a terminal open).
- **Docker**: `docker compose up -d --build`.
- Wait for `GET <APP_URL>/api/health` → `"database":{"ok":true}` (up to 2 minutes on the first start: migrations).
  If it fails, read the window or `docker compose logs app`, fix, retry. Typical causes: port taken (change
  `APP_PORT` / `DB_PORT`), Node too old, a second copy already running (the database refuses to open twice).

## 5. Fill the app (REST API, header `Authorization: Bearer <APP_ACCESS_TOKEN>` only if that variable is set)

1. `PATCH /api/v1/settings/general` `{ "userName": "<prénom>", "timezone": "<tz>", "dateLocale": "fr-FR" | "en-GB", "currency": "EUR" }`
2. `PATCH /api/v1/settings/profile` `{ "fullName", "email", "phone", "location", "targetRoles": [...], "targetDomains": [...], "preferredLocations": [...], "languages": [...], "dealBreakers": [...] }`
   with the user's answers only.
3. CV given: read it (Read tool); propose `headline`, `summary`, `skills`, `education`, `yearsOfExperience`, `languages`
   taken from it (nothing else); show them; `PATCH /api/v1/settings/profile` once the user agrees.
4. Documents copied in step 2: `GET /api/v1/documents/scan`, then `POST /api/v1/documents/register` with the new files
   (`[{ "relativePath", "name", "kind" }]`, kind among CV, COVER_LETTER, PORTFOLIO, TRANSCRIPT, DIPLOMA, CERTIFICATE,
   RECOMMENDATION, LANGUAGE_CERT, PRESENTATION, ID_DOCUMENT, CONTRACT, OTHER).
5. `PATCH /api/v1/settings/onboarding` `{ "completedAt": "<now, ISO>" }` (skips the welcome wizard).

## 6. Connect Claude Code to the app (MCP)

`.mcp.json` (shared, versioned) points to `http://localhost:3000/api/mcp`. **Never edit it.** If `APP_PORT` is not 3000,
add a server of the same name for this machine and this folder only; the local scope wins over `.mcp.json`:

```
claude mcp add --scope local --transport http career-os http://localhost:<APP_PORT>/api/mcp
claude mcp get career-os   # expect "Scope: Local config" and "✔ Connected"
```

The app must be running for the check. Then tell the user: « tape `/mcp` et reconnecte `career-os` ». A session that
was already open may keep the old address: if the tools are still missing, a new session picks the setting up.
Undo with `claude mcp remove career-os -s local`.

## 7. Desktop shortcut (Windows, ask first)

Create « Career OS » on the desktop with `WScript.Shell`:
target `powershell.exe`, arguments `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "<repo>\scripts\career-os-local.ps1"`
(Docker mode: `scripts\career-os.ps1`), working directory `<repo>`, icon `<repo>\scripts\career-os.ico`.

## 8. Wrap up (short)

- Adresse : `<APP_URL>` · données : `<HOME>` · démarrer : le raccourci (ou `npm run local` / `docker compose up -d`).
- Persistance : la base est `~/.careeros/db` (local, hors de Documents) ou le volume Docker `postgres_data`; une sauvegarde JSON complète
  est écrite chaque jour dans `<HOME>/backups` (Paramètres → Données pour en faire une à la main ou restaurer).
- Mise à jour : `git pull`, `npm ci`, `npm run build:local`, relancer (Docker : `docker compose up -d --build`).
- Premiers pas : « Ajoute cette offre : … », « Qu'est-ce que je dois faire aujourd'hui ? », la page Rechercher.

## 9. Update, repair, move

- Update: as above; migrations apply by themselves at start.
- App does not start: check `.env` paths exist, ports, `node -v`; local mode: is another « Career OS » window open?
- Career OS tools missing in Claude Code while the app answers: the app runs on a port other than the MCP address
  (`claude mcp get career-os`); fix it with the local override of section 6, never by editing `.mcp.json`.
- Port changed: update `APP_PORT`/`APP_URL` in `.env`, the local MCP override (section 6), and the desktop shortcut.
- Move the data: stop the app, copy `<HOME>` elsewhere, update the paths in `.env`, start.

## Persistence rules (do not break them)

- Local mode: **one process owns `~/.careeros/db`** (the local database server started by `npm run local`, which holds `~/.careeros/career-os.lock`). Never open,
  copy, zip or delete that folder while the app runs; scripts reach the data through the API or the database port.
- Docker: never run `docker compose down -v` (it deletes the database volume).
- Never put personal data in the repository folder (it is a public project); everything personal lives in `<HOME>`.
