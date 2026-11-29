# Questions and troubleshooting

- [About Career OS](#about-career-os)
- [Opening and closing](#opening-and-closing)
- [Ports and addresses](#ports-and-addresses)
- [OneDrive and your files](#onedrive-and-your-files)
- [The assistant](#the-assistant)
- [Importing offers](#importing-offers)
- [Still stuck?](#still-stuck)

## About Career OS

**Is it free?**
Yes, and open source ([MIT license](../../LICENSE)). The optional assistant is paid to its provider if you use a
subscription or a key; Ollama is free.

**Do I need an account?**
No. There is no Career OS account and no Career OS server. Your data stays on your computer; see
[Your data and backups](data-and-backups.md).

**Does it work on macOS or Linux?**
There is no installer for them yet. You can run it from the source code with Node.js, or with Docker: see
[Running from source](../developers/local-development.md).

**Can I use it on my phone?**
Career OS is made for a computer and runs on it. If you run it on your own server (see [Deploying on a
server](../DEPLOYMENT.md)), you can open it from any browser, your phone's included.

**Which languages?**
English and French. Change it in **Settings → General**, or with the switch at the top of the welcome.

**I deleted something by mistake.**
Look in the **Trash** (bottom of the sidebar): applications, companies, contacts and documents can be restored from
there. For anything else, restore a backup (**Settings → Data and backups**).

## Opening and closing

**Why does it open in my browser?**
Career OS is a web app that runs on your computer: a small server starts when you open it, and your usual browser
shows its pages at an address like `http://localhost:3300`. "localhost" means "this computer": nothing is online.

**The page says the site cannot be reached.**
Career OS has probably stopped. The Microsoft Store version stops by itself **10 minutes after its last tab is
closed** (and closes its database cleanly). Open it again from the Start menu. If your computer went to sleep, open
tabs get a fresh delay when it wakes up.

**How do I quit?**
Close the Career OS tabs; it stops on its own 10 minutes later. With the one-command install, closing its small
minimized window stops it right away.

**I clicked the icon twice while it was starting.**
No harm done: a second launch waits for the first one and shows it. Career OS never opens its database twice.

**The first launch after an update takes longer.**
The Store version unpacks each new version once (a small "preparing" window shows meanwhile). If you are coming from
an older version, it may also move your files out of Documents, checking each one (see below).

**It does not start at all.**
A message appears with the path of the log file: `%USERPROFILE%\CareerOS\data\app\career-os.log`. The last lines
usually say why. If they don't help, [open an issue](#still-stuck) with those lines (check that they contain nothing
personal).

## Ports and addresses

**"Port already in use", or the address changed.**
Career OS needs two free ports on your computer: one for its pages, one for its database.

- **Microsoft Store version**: it picks free ones by itself (pages between 3300 and 3399, database between 5500 and
  5599) and moves to other free ones if another program took them. The address can therefore change: open Career OS
  from the Start menu rather than from a bookmark.
- **One-command install**: the ports are chosen at install time (from 3000 and 5433). If another program uses them
  later, close that program, or change `APP_PORT`, `APP_URL` and `DB_PORT` in `%LOCALAPPDATA%\CareerOS\app\.env`.
- **From source or Docker**: set `APP_PORT` (and `DB_PORT`) in `.env`. A message like "Port 5433 déjà utilisé" means
  another Career OS, or another PostgreSQL, already uses the database port.

The Store version stays away from the ports developers usually use (3000, 5432, 5433), so it can run next to a
development copy.

## OneDrive and your files

**Does OneDrive sync my Career OS data?**
Not by default. Career OS keeps its data in `%USERPROFILE%\CareerOS` and `%USERPROFILE%\.careeros`, outside Documents,
because OneDrive often backs up Documents and a database that is synced while open can be damaged.

**My files used to be in Documents\CareerOS.**
Versions up to 0.1 kept them there. A newer version moves them once, at its first launch: each file is copied and
checked before the old one is removed, and a `LISEZ-MOI.txt` note in the old folder says where they went. Files kept
"online only" by OneDrive are downloaded during the move, so OneDrive should be running. If something cannot be moved
safely, nothing is deleted and Career OS tries again at the next launch.

**Can I keep my backups in OneDrive or another cloud?**
Copying the `CareerOS\backups` folder (or an **Export everything** file) to the cloud is fine. Do not put
`.careeros\db` in a synced folder.

## The assistant

**Do I need it?**
No. Everything works without it; it saves time on reading and writing. See [The assistant](assistant.md).

**It says it is not connected, or asks me to sign in again.**
Go to **Settings → AI assistant**. **Test** checks it; **Sign in** reopens the sign-in page of your Claude or ChatGPT
subscription. With a key, the message says whether the key was refused or has run out of credit.

**It cannot search the web.**
Web search works with Claude (subscription or key) and ChatGPT with a subscription. ChatGPT with a key, Ollama and
other services can only read the links you give them.

**With Ollama, the chat does not do anything in Career OS.**
Choose a model that can use tools in **Settings → AI assistant**; Career OS marks the ones that cannot. Small local
models also get fewer tools, to stay reliable.

## Importing offers

**Importing a link from LinkedIn (or another site) does not work.**
Some sites require you to be signed in or block automated access. Copy the text of the offer and paste it in **Quick
import** instead: the result is the same. For job pages that publish structured data, Career OS reads it directly.

**A value looks wrong after the analysis.**
Each value taken from the offer shows the sentence it came from, and values that could not be checked are marked. Fix
it before confirming: nothing is saved until you do.

## Still stuck?

[Open an issue on GitHub](https://github.com/Miche1-Pierre/career-os/issues): say what you did, what you expected and
what happened, and which version you use (Microsoft Store, one-command install, source or Docker). Issues are public:
leave out any personal information.
