# Connectors: the catalog and how it was checked

Paramètres → Connexions only lists services the user connects in one click: « Connecter », the service's sign-in page
opens if needed, the user allows access, done. No key, no client ID, no address to paste. That rules out every
service that needs the publisher (or the user) to register an app first.

This page records what was checked, what made the catalog, and what did not and why. The catalog itself is
`CONNECTORS` in `src/lib/connections.ts`; its texts are in `messages/<locale>/connections.json` (`catalog.<id>`).

## How a service gets in

A service is listed when all of these hold, checked live (public metadata only, no account):

1. **Its server for assistants answers** and asks for a sign-in the standard way: a `401` with
   `WWW-Authenticate: Bearer resource_metadata=…`, or published protected-resource metadata (RFC 9728).
2. **Its sign-in server publishes its metadata** (RFC 8414 or OpenID) with **PKCE `S256`** and a
   **`registration_endpoint`** (OAuth dynamic client registration, RFC 7591): Career OS registers itself as a public
   client (`token_endpoint_auth_method: none`) on the first « Connecter », with `http://localhost:<port>/api/connections/callback`
   as its return address.
3. **The registration and the sign-in page accept that return address.** This is the one step that needed a real
   registration: Career OS was registered once with each candidate exactly as the app does it (client name
   « Career OS », no account involved), then its sign-in address was opened without signing in to see the service
   reach its login page rather than an error. Dropbox refused at that step.
4. **Read-only filtering leaves something useful**: the tools the service marks read-only (or names like a read when
   it says nothing), plus draft creation; anything that sends, deletes, archives, labels, moves or pays is never
   offered (`remoteToolDecision`, `tests/connections-catalog.test.ts` runs it on the services' real tool lists).
5. **It is useful for a job search, studies or a move**: notes and trackers the user keeps, documents such as a CV,
   recordings of interviews, company research.

To re-run the checks: the metadata discovery is the MCP SDK's own (`discoverOAuthProtectedResourceMetadata`,
`discoverAuthorizationServerMetadata`); Google's servers and Product Hunt also answer `tools/list` without a sign-in.

## The catalog (checked 2026-12-06)

| Service | Address | Sign-in checked | Access asked | What Career OS can do with it |
|---|---|---|---|---|
| Notion | `https://mcp.notion.com/mcp` | registration `mcp.notion.com/register`, PKCE S256, login page reached | service default (`default`) | Search and read pages and databases (`notion-search`, `notion-fetch`, `notion-query-data-sources`, users, teams, comments). Creating, updating, moving, deleting pages: never offered |
| Todoist | `https://ai.todoist.net/mcp` | registration `todoist.com/oauth/register`, login page reached | service default (`data:read_write`, the only one its server asks for) | Find and read tasks, projects, sections, comments (`find-*`, `fetch`, `get-overview`). Adding, completing, deleting: never offered |
| ClickUp | `https://mcp.clickup.com/mcp` | registration `mcp.clickup.com/oauth/register`, login page reached | `read` | Search, read the workspace's lists, tasks and docs (`clickup_search`, `clickup_get_*`). Creating, updating, attaching: never offered |
| Airtable | `https://mcp.airtable.com/mcp` | registration `airtable.com/oauth2/v1/register`, login page reached | `data.records:read data.recordComments:read schema.bases:read workspacesAndBases:read` | List bases and tables, read records (a job tracker). Creating fields, tables, records: never offered |
| Linear | `https://mcp.linear.app/mcp` | registration `mcp.linear.app/register`, sign-in page reached | `read` | List and read issues, projects, cycles, documents. Saving issues or comments: never offered |
| Canva | `https://mcp.canva.com/mcp` | registration `mcp.canva.com/register`, Canva's sign-in reached (behind a browser check) | read scopes only (`profile:read`, `design:meta:read`, `design:content:read`, `folder:read`, `asset:read`, `brandtemplate:meta:read`, `brandtemplate:content:read`, `comment:read`) | Search designs, read their pages and text (a CV, a cover letter). Importing, autofilling, exporting: never offered |
| Granola | `https://mcp.granola.ai/mcp` | registration `mcp-auth.granola.ai/oauth2/register`, login page reached | service default (`mcp`) | Search meetings and transcripts, read notes (an interview) |
| Fireflies | `https://api.fireflies.ai/mcp` | registration `api.fireflies.ai/register`, login page reached | service default | Read transcripts and summaries (`get_transcripts`, `get_transcript`, `get_user`) |
| Otter | `https://mcp.otter.ai/mcp` | registration `otter.ai/oauth/register`, sign-in page reached | `profile:read conversations:read` | Search and read conversations (`search`, `fetch`) |
| Product Hunt | `https://mcp.producthunt.com/mcp` | registration `producthunt.com/mcp/oauth/register` (sign-in page behind a browser check) | `mcp:account launches:read` | Search products and startups, read reviews, alternatives, leaderboards (company research). Launches, ads, checkout, feedback: never offered |

« Service default » means the service publishes no separate read-only access, so its sign-in page may mention wider
access; the side panel says so in plain words, and Career OS still only gets the read tools. The access asked for was
not tried with a real account: a service that would refuse a read-only access only shows it at the first real sign-in.

**Gmail** stays in the code but out of the user's catalog: Google's server for assistants
(`https://gmailmcp.googleapis.com/mcp/v1self`, the address for assistants that cannot show Google's own approval
questions) publishes no registration endpoint, so it needs an OAuth client created in Google Cloud. An installation
that sets `CAREER_OS_GOOGLE_CLIENT_ID` and `CAREER_OS_GOOGLE_CLIENT_SECRET` (someone hosting Career OS themselves) gets
the Gmail card; without them it is never shown, and Gmail stays readable as a mailbox (below). Its tools after
filtering: `search_threads`, `get_thread`, `get_message`, `list_drafts`, `get_draft`, `list_labels`, `list_filters`,
`create_draft`.

## Mailbox (for everyone, no setup)

« Boîte mail » connects Gmail, iCloud, Yahoo, Fastmail, Orange, Free or any other service with a password for apps:
the form opens each service's official page to make it (Gmail `myaccount.google.com/apppasswords`, Apple
`account.apple.com`, Yahoo `login.yahoo.com/account/security`, Fastmail `app.fastmail.com/settings/security`), then
« Vérifier » signs in once and it is connected. Gmail needs 2-step verification first (the form links to it).
Outlook.com, Hotmail and Live are refused in plain words: Microsoft no longer lets other apps read them with a
password. The form always offers the other way in: paste an e-mail (or drop its `.eml` file) into Import rapide, it
lands in À trier.

## Not included, and why

Checked live and left out:

- **Dropbox**: its server refuses apps that register themselves (« Only pre-registered MCP trusted partners are
  allowed »): partnership required.
- **Asana** (`mcp.asana.com/v2/mcp`): no registration endpoint; an app must be registered with Asana first.
- **Box** (`mcp.box.com`): no registration endpoint; an app must be registered in Box's developer console.
- **HubSpot** (`mcp.hubspot.com`): no registration endpoint; a sales CRM, not a job search tool anyway.
- **GitHub** (`api.githubcopilot.com/mcp`): no registration endpoint (a GitHub OAuth app is needed); public profiles
  and repositories are readable by link without it.
- **Atlassian** (Jira, Confluence): one click works, left out on purpose: work tools whose content belongs to the
  employer, little use for a personal job search.
- **monday.com**: one click works, left out: team work management, same reason.
- **Calendly, Cal.com**: one click works, left out: they hold the booking pages of whoever offers time slots; an
  interview booked through a recruiter's link is in the recruiter's account and in the user's own calendar.
- **Zapier**: one click works, left out: it exists to run actions in other apps; read-only filtering leaves nothing.
- **Webflow, Wix, Vercel, Netlify**: one click works, left out: building and hosting websites; a portfolio is readable
  by its public address.

From the wish-list, not reachable without an app registered by the publisher, a partnership, or at all:

- **Google (Gmail, Calendar, Contacts, Drive) and Microsoft (Outlook, Outlook.com, calendar, contacts, OneDrive,
  To Do)**: need a publisher app registered with Google Cloud or Microsoft Entra (and Google's verification for Gmail
  and Drive): not done, by choice. Gmail and iCloud mail stay available through « Boîte mail ».
- **LinkedIn, Indeed, Welcome to the Jungle, Glassdoor, APEC, France Travail**: no public API for a personal account
  (partner programs only), and their terms forbid automated reading; postings are imported by link or text instead.
- **Apple iCloud Calendar, Contacts, Notes, Reminders**: no web API for third-party apps (CalDAV/CardDAV with a
  password for apps only, not one click); calendars can be followed by their link in Calendrier → Mes agendas.
- **WhatsApp, Messenger, Instagram, SMS**: no API for reading a personal account.
- **Slack, Microsoft Teams, Discord**: workspace tools that need an app installed by the workspace's admins.
- **Zoom, Google Meet, Microsoft Teams recordings**: need a publisher app (Zoom Marketplace, Google, Microsoft);
  Granola, Fireflies and Otter cover interview recordings.
- **Evernote, OneNote, Apple Notes, Trello**: no server for assistants with self-registration found (Trello and
  Evernote need a registered API key; OneNote is Microsoft Graph).
- **Banks, housing sites (Leboncoin, SeLoger, Airbnb), administrations (CAF, impôts)**: no public API for a personal
  account, or terms that forbid automation; housing listings and letters come in by link, text or file.
