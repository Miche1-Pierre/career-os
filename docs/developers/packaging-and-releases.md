# Packaging and releases

Career OS ships on Windows in two forms, both built by one GitHub workflow from the same code:

- the **prebuilt app** downloaded by the one-command install (`site/install.ps1`), as a GitHub release;
- the **Microsoft Store package** (MSIX), uploaded to Partner Center by the owner of the Store listing.

Other platforms run from source or Docker ([Running from source](local-development.md)).

- [The release workflow](#the-release-workflow)
- [Version numbers](#version-numbers)
- [The prebuilt Windows app](#the-prebuilt-windows-app)
- [The Microsoft Store package](#the-microsoft-store-package)
- [Building locally](#building-locally)
- [Submitting to the Store](#submitting-to-the-store)

## The release workflow

[`.github/workflows/release-windows.yml`](../../.github/workflows/release-windows.yml) runs on a Windows runner, on
every push to `main` that changes the app (changes to `site/`, `docs/`, Markdown files and `.claude/` are ignored), or
by hand from the Actions tab. Changes reach `main` through `dev` (see [CONTRIBUTING.md](../../CONTRIBUTING.md)), so
merging into `dev` releases nothing.

```mermaid
flowchart LR
  build["npm ci<br/>next build (standalone)<br/>build-scripts"] --> zip["package-windows.mjs<br/>career-os-windows-x64.zip"]
  zip --> smoke["Smoke test<br/>database, migrations,<br/>/api/health, /welcome"]
  smoke --> release["GitHub release<br/>v0.1.N"]
  release --> msix["package-msix.mjs<br/>MSIX 0.1.N.0"]
  msix --> storesmoke["Store layout smoke test"]
  storesmoke --> attach["MSIX attached<br/>to the release"]
```

1. `npm ci`, then `npm run build` with `NEXT_OUTPUT=standalone` (a self-contained Next.js server), then
   `node scripts/build-scripts.mjs` (bundles the migration runner into `dist/migrate.mjs`).
2. `node scripts/package-windows.mjs` assembles `release/career-os-windows-x64.zip` and its `.sha256`. The workflow
   checks that the archive has no symbolic links (a normal Windows user could not extract them).
3. **Smoke test**: the packaged app is started with `scripts/start-local.mjs` on a fresh local database; it must apply
   its migrations and answer `/api/health` and `/welcome`. The archive is then rebuilt without the test files.
4. **Release**: `gh release create v<version>` with the zip and its checksum, notes generated from the merged pull
   requests, marked as latest. This is what `install.ps1` downloads.
5. **MSIX**: `node scripts/package-msix.mjs` builds the Store package, then a second smoke test runs the real
   launcher on the Store layout: app folder made read-only, an old install in `Documents\CareerOS` moved to the
   new home, a second launch that must exit cleanly, the heartbeat, and the database outside the home.
6. The MSIX is kept as a workflow artifact and, when the Store identity is configured, attached to the release as
   `career-os-store-x64.msix`.

## Version numbers

Each build is its own version: `major.minor` from `package.json` plus the workflow's run number, for example `0.1.12`,
tagged `v0.1.12`. The Store package of the same build is `0.1.12.0`, as the Store requires a higher four-part version
at each submission. To start a new minor series, change `version` in `package.json`.

## The prebuilt Windows app

The zip holds the standalone server (`server.js` and its traced `node_modules`), the static files, `public/`, the
migrations (`drizzle/`), `dist/`, the local start scripts (`start-local.mjs`, `local-db.mjs`, `app-home.mjs`), the
PGlite packages, the uninstaller, `LICENSE` and `THIRD_PARTY_NOTICES.md`. It never contains a `.env`.

Node.js and Claude Code are not bundled: `install.ps1` downloads Node.js from nodejs.org and Claude Code from npm, checks
the fingerprints of Node.js and of the zip, writes the `.env`, and creates the shortcuts and the uninstall entry. When
`server.js` is present, `start-local.mjs` runs it directly, with no build step.

## The Microsoft Store package

`scripts/package-msix.mjs` lays out `release/msix/layout/` and, with the Windows SDK's `makeappx` (present on GitHub's
Windows runners), produces `release/career-os-<version>-x64.msix`:

| Part | Role |
|---|---|
| `CareerOS.exe` | The launcher (`packaging/windows/CareerOS.cs` + `StoreUpdate.cs`): no console window; starts `start-local.mjs --open --idle-exit` with `CAREER_OS_HOME`; shows a clear message, with the log path, if the start fails; checks and installs Store updates (below) |
| `node\node.exe` | Node.js, bundled in the package |
| `app.zip`, `app.version` | The prebuilt app, as an archive: MSIX refuses file names with brackets, which the app's routes use (`[id]`). `packaging/windows/unpack.mjs` unpacks it once per version into `%LOCALAPPDATA%\CareerOS-Store` (removed by Windows with the app) and deletes older versions |
| `AppxManifest.xml` | From `packaging/windows/AppxManifest.xml`: languages `fr-FR` then `en-US`, Windows 10 2004 (`10.0.19041.0`) minimum, and the restricted `runFullTrust` capability that a desktop program needs |

The package identity comes from Partner Center (Product identity) through repository variables:
`MSIX_IDENTITY_NAME`, `MSIX_PUBLISHER`, `MSIX_PUBLISHER_DISPLAY_NAME`. Without them the package gets a test identity
that the Store refuses, and it is not attached to the release. The package is not signed: the Store signs it after
certification.

At run time, the Store version keeps the user's data in `%USERPROFILE%\CareerOS` and `%USERPROFILE%\.careeros`
(`scripts/app-home.mjs`), not in the package, so uninstalling keeps it. It picks free ports in 3300–3399 and
5500–5599, writes its settings to `%USERPROFILE%\CareerOS\data\app\settings.env`, and stops 10 minutes after the
last Career OS tab closes (each page checks in every minute through `/api/health?beat=1`).

### Updates from inside the app

Only a process inside the package has the package identity that the Store's API needs (`Windows.Services.Store`), so
the server asks the launcher (`src/server/services/app-update.ts`, `packaging/windows/StoreUpdate.cs`):

1. `CareerOS.exe --check-update` prints one JSON line (`{"ok":true,"updates":1,…}`). The server asks at most every
   6 hours (an hour after a failure), keeps the answer in `<APP_DATA_DIR>/store-update.json` per installed version, and
   the page (`src/components/app/app-update.tsx`) offers **Install** / **Later** in a notification.
2. **Install** starts `CareerOS.exe --update` and the server exits: `start-local.mjs` closes the database cleanly.
3. The update window waits for the app's processes to stop, downloads with progress (silently when the Store's
   « Update apps automatically » setting allows it, otherwise through the Store's own dialog), then installs. Windows
   closes the window and starts Career OS again (`RegisterApplicationRestart`, after a minute of running, as Windows
   requires). Nothing to install, a cancel or a failure: the window starts Career OS again itself.
4. Started again with `--after-update`, `start-local.mjs` opens the browser only if no page checks in: the page that
   asked for the update waits on `/api/health` and reloads.

The launcher also registers `--after-update` at every launch, so a background Store update that closes a running Career
OS starts it again. Child processes keep the package identity only when their program is inside the package: a copy of
`CareerOS.exe` elsewhere cannot check (`0x803F6101`). `Invoke-CommandInDesktopPackage` runs a program with the
identity of the installed package, which is how these modes were tried.

## Building locally

On Windows, with the Windows SDK for `makeappx` (the layout is produced without it):

```powershell
$env:NEXT_OUTPUT='standalone'; npm run build; node scripts/build-scripts.mjs; node scripts/package-windows.mjs; node scripts/package-msix.mjs
```

To try the Store layout without the Store, turn on Windows Developer Mode, then:

```powershell
Add-AppxPackage -Register release\msix\layout\AppxManifest.xml
```

Career OS then appears in the Start menu; right-click → Uninstall removes it.

## Submitting to the Store

Everything for Partner Center is in [`docs/store/`](../store/README.md) (in French): the steps for each update, the
listing texts in [French](../store/fiche.md) and [English](../store/fiche-en.md), the
[certification notes](../store/certification.md) (including the `runFullTrust` justification), and the images.

- The 10 screenshots and the website's screens are made on a throwaway copy of the app with sample data:
  `node scripts/screens.mjs` (needs Edge or Chrome).
- The listing artwork (box art, poster, hero art) is drawn by `node scripts/store-art.mjs`.
- Each update: download `career-os-store-x64.msix` from the
  [latest release](https://github.com/Miche1-Pierre/career-os/releases/latest), replace the package in a new
  submission, paste the "What's new" texts, submit.
