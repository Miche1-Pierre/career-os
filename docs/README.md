# Career OS documentation

Career OS keeps a job, internship or master's search in one place, on your own computer. These pages are for two
kinds of readers: people who want to **use** it, and developers who want to **understand it or build on it**.

New here? Start with [Getting started](guide/getting-started.md), or go back to the [project page](../README.md).

## Using Career OS

| Page | What you will find |
|---|---|
| [Getting started](guide/getting-started.md) | Installing from the Microsoft Store, the welcome, sample data, where things are |
| [A tour of the features](guide/features.md) | Today, the applications board, To sort, an application, documents and the CV editor, the calendar, moves (housing, map, budget, paperwork), trusted sources, statistics |
| [The assistant](guide/assistant.md) | Choosing Claude, ChatGPT, Ollama or another service; what it can and cannot do |
| [Your data and backups](guide/data-and-backups.md) | Where your data lives, daily backups, export and import, moving to another computer, uninstalling |
| [Questions and troubleshooting](guide/faq.md) | Why it opens in the browser, when it stops, ports, OneDrive, and other common questions |

## Building on Career OS

| Page | What you will find |
|---|---|
| [Overview of the code](developers/overview.md) | The stack, what lives where, the one business layer behind the screens, the REST API and the MCP server |
| [Running from source](developers/local-development.md) | Docker or local mode (no Docker), commands, tests, lint and type checks, migrations |
| [MCP server and REST API](developers/mcp-and-api.md) | Connecting Claude Code or another MCP client, every tool, the REST routes and their access rules, the export format |
| [AI providers](developers/ai-providers.md) | The provider interface, adding a provider, versioned prompts, how AI output is checked |
| [Connectors](developers/connectors-setup.md) | The one-click catalog of Paramètres → Connexions, how each service was checked, what was left out and why |
| [Packaging and releases](developers/packaging-and-releases.md) | The Windows build, the Microsoft Store package, version numbers, the release workflow |
| [Architecture](ARCHITECTURE.md) | The design in depth: principles, data model, AI, documents, security |
| [Deploying on a server](DEPLOYMENT.md) | Running Career OS on a VPS behind HTTPS, with an access token |
| [Translating Career OS](I18N.md) | Where texts live, French and English, how to check a translation |
| [Contributing](../CONTRIBUTING.md) | Issues, branches, tests, commit style |

The Microsoft Store listing and submission notes (in French) are in [store/](store/README.md).
