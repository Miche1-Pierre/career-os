<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
    <img src="docs/assets/banner-light.png" alt="Career OS: one place for your whole job search" width="100%">
  </picture>
</p>

<p align="center">
  A free app that keeps your job, internship or master's search in one place, on your computer.
</p>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9NCQ7PFQVM2Q"><img alt="Get it on the Microsoft Store" src="https://img.shields.io/badge/Microsoft_Store-free-1D43C4?style=flat"></a>
  <a href="https://github.com/Miche1-Pierre/career-os/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Miche1-Pierre/career-os?style=flat&color=1D43C4&label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-1D43C4?style=flat"></a>
</p>

<p align="center">
  <a href="https://get-career-os.vercel.app">Website</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="README.fr.md">Version française</a>
</p>

---

## What it does

I built Career OS for my own job search. It brings everything into one place:

- **Your applications on one board**, by stage: jobs, internships, work-study, VIE, programs of study and PhDs,
  each with its own stages. Drag a card to move it on; every change is kept in the history.
- **A "Today" page** that tells you what to follow up, what to prepare and which dates are coming up. Follow-up dates
  are worked out for you; you always send the message yourself.
- **"To sort"**: paste a job ad, a link or an email, check what was understood, then file it as an application, a
  home, paperwork, a contact or a company.
- **Your documents**, with a preview, and the exact version of the CV you sent to each application. A CV editor to
  lay out several versions and export them as PDF.
- **One calendar** for interviews, deadlines and visits, which you can add to Google Calendar, Outlook or Apple
  Calendar. No account needed.
- **Your move, once you get an offer**: compare homes (rent, bills, commute, what is left each month), see them on a
  map, and follow the paperwork step by step, with official links.
- **In English and French**, with options to make it easier to read: accent color, a clearer font or one made for
  dyslexia, bigger text, high contrast.

<table>
  <tr>
    <td><img src="docs/store/images/02-today.png" alt="The Today page: what to follow up, interviews and deadlines coming up" width="400"></td>
    <td><img src="docs/store/images/03-board.png" alt="The applications board, one column per stage" width="400"></td>
  </tr>
  <tr>
    <td align="center"><sub>Today: what needs your attention</sub></td>
    <td align="center"><sub>Applications, one column per stage</sub></td>
  </tr>
  <tr>
    <td><img src="docs/store/images/01-home.png" alt="The home page and its chat box" width="400"></td>
    <td><img src="docs/store/images/09-move-map.png" alt="Homes of a move on a map, with the workplace and key places" width="400"></td>
  </tr>
  <tr>
    <td align="center"><sub>Home, with the optional assistant</sub></td>
    <td align="center"><sub>A move: homes on the map</sub></td>
  </tr>
</table>

<sub>Screenshots show the sample data that comes with the app.</sub>

## Get it

### Windows: the Microsoft Store

**[Career OS on the Microsoft Store](https://apps.microsoft.com/detail/9NCQ7PFQVM2Q)**: click "Get", then open Career OS
from the Start menu. The Store keeps it up to date. Windows 10 (version 2004) or later, 64-bit.

From a terminal: `winget install --id 9NCQ7PFQVM2Q --source msstore`

> [!NOTE]
> Career OS opens in your usual browser, but nothing is online: it runs on your computer only. It stops by itself
> 10 minutes after you close its last tab; open it again from the Start menu.

### Other ways

| Where | How |
|---|---|
| Windows, without the Store | In Terminal: `irm https://get-career-os.vercel.app/install.ps1 \| iex` (no admin rights; [what the script does](site/install.ps1)) |
| macOS, Linux, or Windows from source | Node.js 22 or later, then `npm ci`, `npm run build:local`, `npm run local` (a `.env` first) |
| Docker | `docker compose up -d`, then open http://localhost:3000 |

Step by step: [Getting started](docs/guide/getting-started.md) and [Running from source](docs/developers/local-development.md).

You can also ask [Claude Code](https://claude.com/claude-code) to do it: open it in any folder and write
"Install Career OS for me: https://github.com/Miche1-Pierre/career-os".

> **Claude Code:** to install Career OS, get this repository if it is not on disk yet, then follow
> [`.claude/skills/career-setup/SKILL.md`](.claude/skills/career-setup/SKILL.md) from the repository root.

## Your data

- Everything stays on your computer. No account, no ads, no tracking.
- On Windows, your documents, settings and backups are in `%USERPROFILE%\CareerOS`, and the database in
  `%USERPROFILE%\.careeros`. Both are outside Documents, which OneDrive often syncs (a synced database can be damaged).
- A backup is made every day. You can export everything at any time, and uninstalling the app deletes nothing.
- Career OS goes online only for what you use: the assistant you choose, the map and place search (OpenStreetMap),
  company logos, exchange rates, job searches, and the web pages or calendars you add.

More in [Your data and backups](docs/guide/data-and-backups.md).

## The assistant (optional)

Everything above works without it. If you want one, pick it in **Settings → AI assistant**: Claude, ChatGPT, Ollama
(free, runs on your computer) or another compatible service. Subscriptions and keys are separate from Career OS.

- It reads a job ad or an email and fills in the record, quoting the text it used. Each quote is checked against the
  source; what cannot be found is marked as a guess, and nothing is saved until you confirm.
- It can look for offers or homes, compare an offer with your profile, prepare an interview or draft a follow-up.
  The comparison describes; it never tells you whether to apply.
- It never sends anything for you, and asks before changing something you did not ask for.
- Its answers can contain mistakes: each one has a "Report" link.

More in [The assistant](docs/guide/assistant.md).

## Documentation

| Using Career OS | Building on Career OS |
|---|---|
| [Getting started](docs/guide/getting-started.md) | [Overview of the code](docs/developers/overview.md) |
| [A tour of the features](docs/guide/features.md) | [Running from source](docs/developers/local-development.md) |
| [The assistant](docs/guide/assistant.md) | [MCP server and REST API](docs/developers/mcp-and-api.md) |
| [Your data and backups](docs/guide/data-and-backups.md) | [AI providers](docs/developers/ai-providers.md) |
| [Questions and troubleshooting](docs/guide/faq.md) | [Packaging and releases](docs/developers/packaging-and-releases.md) |

All of it starts at [docs/README.md](docs/README.md).

## Build on it

The screens, a REST API (`/api/v1`) and an MCP server (`/api/mcp`) all go through the same business layer, so a
script or an assistant can do what you do in the app. The MCP server has the same tools as the in-app assistant. To
connect Claude Code to a running Career OS:

```bash
claude mcp add --transport http career-os http://localhost:3300/api/mcp
```

The Store app usually listens on port 3300; the exact addresses are in **Settings → Data and backups → Advanced
options**. Everything else: [MCP server and REST API](docs/developers/mcp-and-api.md) and
[Architecture](docs/ARCHITECTURE.md).

## Feedback

Career OS is a small project that I maintain in my spare time. If you try it:

- found a bug, or have an idea? [Open an issue](https://github.com/Miche1-Pierre/career-os/issues);
- find it useful? A ⭐ on GitHub or a review on the
  [Microsoft Store](https://apps.microsoft.com/detail/9NCQ7PFQVM2Q) helps other people find it.

I will keep improving it as long as people use it. Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). The visual design is adapted from Dust's open-source design system
[Sparkle](https://github.com/dust-tt/dust/tree/main/sparkle) (MIT); Career OS is not affiliated with Dust. Third-party
assets and their licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Claude is a trademark of Anthropic. ChatGPT is a trademark of OpenAI.
