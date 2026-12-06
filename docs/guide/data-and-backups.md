# Your data and backups

Career OS keeps everything on your computer. There is no account and no Career OS server: your applications, your
documents and your backups are files in your user folder.

- [Where your data lives](#where-your-data-lives)
- [Backups](#backups)
- [Export and import](#export-and-import)
- [Moving to another computer](#moving-to-another-computer)
- [Uninstalling](#uninstalling)
- [What goes online](#what-goes-online)

## Where your data lives

On Windows (Microsoft Store and one-command installs), two folders in your user folder (`%USERPROFILE%`, for example
`C:\Users\alex`):

| Folder | What it holds |
|---|---|
| `CareerOS\documents\` | Your files: CVs, cover letters, diplomas, contracts…, sorted into sub-folders (`CV`, `Cover Letters`, `Academic`, `Certificates`, `Contracts`…) |
| `CareerOS\data\app\` | The app's own files: settings, the assistant you chose and its key, a frozen copy of every document version, previews, the log (`career-os.log`) |
| `CareerOS\backups\` | The daily backups |
| `.careeros\db\` | The live database |

Both folders are **outside Documents** on purpose. On many Windows PCs, OneDrive backs up Documents: it turns files into
"online-only" copies, and syncing a database while it is open can damage it. Older versions of Career OS (up to 0.1)
kept everything in `Documents\CareerOS`; the first launch of a newer version moves it, once, checking every file (size
and fingerprint) before removing the old one, and leaves a `LISEZ-MOI.txt` note in the old folder. If a file cannot be
read yet (OneDrive not running, no internet) or a different file with the same name already exists, nothing is
deleted and the old folder stays in use.

The app itself lives elsewhere and holds none of your data: the Store keeps it in its own protected folder, and the
one-command install in `%LOCALAPPDATA%\CareerOS`.

Running Career OS from the source code or with Docker, the folders are the ones set in `.env` (see
[Running from source](../developers/local-development.md)).

## Backups

- **Every day**, Career OS writes a backup of all its data into `CareerOS\backups` (a compressed file named
  `career-os-auto-<date>-<time>.json.gz`) and keeps the last 14. The first one is made once you have added an
  application.
- **Back up now** (Settings → Data and backups) makes one whenever you like.
- **Restore**, next to each backup, brings your data back to that day. Just before, Career OS backs up what you have
  now, so you can go back.

A backup holds everything in the database: applications, history, interviews, tasks, contacts, companies, document
records, CVs, moves, housing, paperwork, searches, trusted sources, conversations with the assistant and your
settings. It does **not** hold the document files themselves (they stay in `documents\` and `data\app\`), nor the
assistant's key. Restoring never touches your document files.

> [!TIP]
> For a backup that survives a broken computer, copy the whole `CareerOS` folder (documents, app files, backups) to an
> external drive or a backup service from time to time. Leave `.careeros\db` out: it is the live database, and the
> backups are enough to rebuild it.

## Export and import

In **Settings → Data and backups**:

| Action | What you get |
|---|---|
| **Export for Excel** | A `.zip` of tables (applications, contacts, interviews, tasks…) to open in Excel or LibreOffice |
| **Export everything** | One `.zip` with all your data and a copy of your document versions: to keep somewhere safe, or to import on another computer |
| **Import a backup** | Reads a file from **Export everything**, a backup (`.json.gz`) or a data file (`.json`) |

When importing, choose **Add to my data** (what is missing is added, nothing is erased) or **Replace all my data** (to
get back exactly what is in the file, on a new computer for example). Career OS checks the file first, then backs up
your current data before changing anything. Files made by an older Career OS are upgraded as they are read; a file
made by a newer version asks you to update the app first.

## Moving to another computer

1. On the old computer: **Settings → Data and backups → Back up now**.
2. Copy the `CareerOS` folder from your user folder (USB stick, external drive…) into the user folder of the new
   computer.
3. Install Career OS on the new computer, open it and go through the welcome quickly (choose **With my
   applications** at the end).
4. **Settings → Data and backups**, then **Restore** the latest backup: it replaces what the welcome created.

Your applications, documents and conversations come back. Connect the assistant again if needed: a subscription sign-in
belongs to each computer. A conversation continued on the new computer starts a new session with the assistant; its
earlier messages stay on screen.

Without copying the folder, **Export everything** on the old computer then **Import a backup → Replace all my data** on
the new one also works: the export carries a copy of each document version.

## Uninstalling

- **Microsoft Store version**: right-click Career OS in the Start menu → **Uninstall** (or Windows Settings → Apps).
- **One-command install**: the **Désinstaller Career OS** shortcut in the Start menu, or Windows **Installed apps**.

Either way, **your data is kept**: `%USERPROFILE%\CareerOS` and `%USERPROFILE%\.careeros` stay where they are, and a
new install picks them up again. To erase everything, delete those two folders yourself after uninstalling; this
cannot be undone, so keep an export if in doubt.

## What goes online

Career OS has no account, no ads and no tracking. It connects to the internet only for what you use:

| When you use… | Career OS contacts… |
|---|---|
| The assistant | The service you chose (Anthropic, OpenAI, a compatible service), or nothing with Ollama |
| Maps and addresses | OpenStreetMap (map tiles, finding addresses) and Photon by Komoot (place suggestions as you type) |
| Commutes of a move | The FOSSGIS routing servers (on foot, by bike) and Transitous (public transport): only the positions of the home and the workplace |
| Company logos | Only the company's website domain: DuckDuckGo's icon service, then the site itself |
| Amounts in another currency | The European Central Bank's reference rates |
| Searches | The job sources of your searches (Greenhouse, Lever, Ashby, Remotive, Arbeitnow, Adzuna) and, if you allow it, the assistant's web search |
| Importing a link, adding a calendar | That page or that calendar address |
| Dictation, the first time | Hugging Face, to download the speech model once |

> [!NOTE]
> For advanced users: logos, address lookups, commute routes and dictation can be turned off with `LOGOS=off`,
> `GEOCODING=off`, `ROUTING=off` and `TRANSCRIBE=off`. In the Microsoft Store version, add these lines to `%USERPROFILE%\CareerOS\data\app\settings.env`
> (Career OS keeps the lines it does not own), then reopen Career OS.
