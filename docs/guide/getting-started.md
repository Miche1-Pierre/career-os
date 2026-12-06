# Getting started

This page takes you from installing Career OS to finding your way around it. It takes about five minutes.

- [Install it from the Microsoft Store](#install-it-from-the-microsoft-store)
- [The welcome](#the-welcome)
- [Where things are](#where-things-are)
- [Opening and closing Career OS](#opening-and-closing-career-os)
- [Other ways to install it](#other-ways-to-install-it)

## Install it from the Microsoft Store

You need Windows 10 (version 2004) or later, 64-bit.

1. Open **[Career OS on the Microsoft Store](https://apps.microsoft.com/detail/9NCQ7PFQVM2Q)** and click **Get**.
   (From a terminal: `winget install --id 9NCQ7PFQVM2Q --source msstore`.)
2. Open **Career OS** from the Start menu.
3. The first time each version opens, a small window shows for a few seconds while Career OS gets ready. Then your
   usual browser opens on the welcome.

Career OS is free, needs no account, and the Store keeps it up to date.

> [!NOTE]
> Career OS shows its screens in your browser, at an address like `http://localhost:3300`. That address only exists
> on your computer: nothing is put online.

## The welcome

The welcome has four short steps. The language switch (English or French) is at the top of each one, and you can
change everything later.

1. **About you.** Only your first name is needed: it is used to greet you and to sign the messages Career OS drafts.
   Email, phone and city are optional.
2. **What you are looking for.** Jobs, internships or programs you aim for, fields, places. All optional; it helps sort
   offers and suggest the right ones.
3. **Your documents.** Drop your CV and other documents once, to find them again for every application. They are
   kept in your `CareerOS` folder, on this computer. You can skip this step.
4. **To start.** Choose an assistant if you want one (Claude, ChatGPT, Ollama or another service, see
   [The assistant](assistant.md)), or **Later**. Then pick how to begin:
   - **With my applications**: an empty Career OS, ready for your first offer;
   - **With examples**: made-up applications, interviews and documents, and a move to Paris (homes on the map with
     their commutes, one being booked step by step, paperwork), to explore the app safely.

> [!TIP]
> The examples are easy to remove and never touch your own data: **Settings → Data and backups → Examples to explore
> → Remove the examples**. The same place adds them back, and **See the welcome again** reopens the welcome.

## Where things are

The sidebar groups the pages by what you are doing:

| Group | Pages |
|---|---|
| (top) | **Search** (the home page), **Today**, **Calendar**, **Quick import**, **To sort** |
| Prepare | **Profile**, **Documents** (your files and your CVs), **Trusted sources** |
| Apply | **Applications** (board or list) |
| Settle in | **Moves** (housing, budget and paperwork once you have an offer) |
| Network | **Companies**, **Schools**, **Contacts** |
| Review | **Dashboard**, **Statistics** |
| (bottom) | **Trash**, **Settings**, and whether an assistant is connected |

The **home page** has a box to ask the assistant anything, buttons for common tasks (find offers, find a place to
live, import an offer, my day, prepare an interview), your saved searches and your recent conversations. The same box sits at the bottom of
every page; without an assistant, it offers to connect one.

[A tour of the features](features.md) shows each page.

### Keyboard shortcuts

| Keys | What they do |
|---|---|
| `Ctrl` + `K` or `/` | Search, or run a command |
| `Ctrl` + `J` | Write to the assistant |
| `N` | New application |
| `I` | Quick import (paste a text, a link or a file) |
| `T` | Today |
| `G` then a letter | Go to a page: `A` applications, `B` board, `C` calendar, `I` To sort, `F` documents, `D` dashboard… |
| `?` | Every shortcut |

On a Mac, `Cmd` works in place of `Ctrl`.

## Opening and closing Career OS

The Microsoft Store version has no window of its own: it lives in your browser tab.

- **To open it**, use the Start menu. If Career OS is already running, this just opens a new tab.
- **To close it**, close its tabs. It stops by itself 10 minutes after the last Career OS tab is closed, and closes
  its database cleanly.
- **Updates**: when a new version is published, Career OS tells you (« A new version of Career OS is ready »). Click
  **Install**: a small Career OS window downloads it, Career OS closes, updates and reopens by itself, and your page
  reloads. **Later** asks again the next day. The Microsoft Store also updates it on its own when Career OS is closed.

If Career OS cannot start, it says so in a message that also gives the path of its log file:
`%USERPROFILE%\CareerOS\data\app\career-os.log`. See [Questions and troubleshooting](faq.md).

## Other ways to install it

### Windows, with one command (without the Store)

Open Terminal (right-click the Start button → Terminal) and paste:

```powershell
irm https://get-career-os.vercel.app/install.ps1 | iex
```

The script ([site/install.ps1](../../site/install.ps1), readable before you run it) downloads Node.js from nodejs.org and
the prebuilt Career OS from the [latest GitHub release](https://github.com/Miche1-Pierre/career-os/releases/latest),
checks their fingerprints, installs Claude Code for the assistant, creates your folders and the shortcuts, then opens
the app. Everything goes into `%LOCALAPPDATA%\CareerOS`, with no admin rights. Your data goes into the same folders as
the Store version.

This version runs in a small minimized window: closing that window stops Career OS. Running the command again updates
it. To remove it, use the **Désinstaller Career OS** shortcut in the Start menu (its name is in French), or Windows
**Installed apps**; your data is kept.

### macOS and Linux (or Windows) from the source code

You need Node.js 22 or later and Git. In short:

```bash
git clone https://github.com/Miche1-Pierre/career-os.git
cd career-os
cp .env.example .env      # then fill in the "Local" section, see the guide below
npm ci
npm run build:local       # once, and after each update
npm run local             # starts the local database, then the app
```

The full steps, and the Docker alternative, are in [Running from source](../developers/local-development.md).

### With Claude Code

If you use [Claude Code](https://claude.com/claude-code), open it in any folder and write
"Install Career OS for me: https://github.com/Miche1-Pierre/career-os". It follows the
[`career-setup`](../../.claude/skills/career-setup/SKILL.md) procedure: it asks your name, what you are looking for and
where to keep your data, creates the folders and the settings, builds and starts the app, fills your profile from your
CV and, on Windows, creates a desktop shortcut.
