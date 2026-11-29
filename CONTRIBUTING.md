# Contributing to Career OS

Thank you for taking the time. Career OS is a small project maintained in spare time, so clear reports and focused
changes help a lot.

## Bugs and ideas

Use [GitHub issues](https://github.com/Miche1-Pierre/career-os/issues):

- **a bug**: what you did, what you expected, what happened, and how you run Career OS (Microsoft Store, one-command
  install, from source, Docker). The last lines of the log help (`%USERPROFILE%\CareerOS\data\app\career-os.log` for
  the Store version);
- **an idea**: the situation it would help with, before the solution;
- **a wrong answer from the assistant**: the **Report** link under the answer opens a pre-filled issue.

Issues are public: leave out names, emails, real applications and any other personal information.

## Setting up

Follow [Running from source](docs/developers/local-development.md), then read [Overview of the code](docs/developers/overview.md).
If you work with Claude Code, [`CLAUDE.md`](CLAUDE.md) and [`AGENTS.md`](AGENTS.md) hold the project's conventions.

## Branches and pull requests

```
feat/… or fix/… or docs/…  ──▶  dev  ──▶  main
```

- Start a branch from `dev`, named after its purpose: `feat/…`, `fix/…`, `docs/…`, `chore/…`.
- Open the pull request **into `dev`**. `dev` is merged into `main` when it is ready to ship: every app change merged
  into `main` builds a Windows release and a Microsoft Store package.
- Keep a pull request about one thing, and say in its description what you checked.

There is no CI on pull requests yet: run the checks below yourself before opening one.

## Checks

```bash
npm test             # Vitest
npm run typecheck    # TypeScript, including translation keys
npm run lint         # ESLint
node scripts/check-doc-links.mjs   # when you change the documentation
```

## Rules of the code

- **Tests come with every change to a rule, a date calculation or an import.** Pure logic goes in `src/lib` with unit
  tests; database behavior is tested on in-memory PGlite (`tests/helpers/db.ts`).
- **Every UI text exists in both `messages/fr` and `messages/en`**, with the same keys (`tests/i18n.test.ts` checks
  it). French is the source language; English is natural English, not a word-for-word copy. Never build a sentence
  from fragments. See [I18N.md](docs/I18N.md); `node scripts/i18n-scan.mjs <folders>` finds texts left in the code.
- **One business layer.** Changes to data go through `src/server/services/*`; the UI, the REST API and the MCP server
  call it. A new assistant tool is written once, in `src/server/mcp/tools.ts`.
- **Do not break the MCP tool contracts or the export format** (`EXPORT_SCHEMA_VERSION`) without an upgrade path for
  older data. Schema changes come with a migration (`npm run db:generate`).
- **Never invent data.** Unknown stays empty; values from AI carry their provenance and are checked against the
  source. Analyses describe; they never tell the user what to do. Nothing is sent on the user's behalf.
- **Design**: use the tokens and utilities of `src/app/globals.css` and the helpers of
  `src/components/app/sparkle.tsx`; one highlighted button per view. Plain words for the user, no jargon.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/) with a scope, written in French like the rest of the
history, describing the change from the user's side:

```
feat(i18n): modèles par défaut, recherches et agendas dans la langue de l'utilisateur
fix: barre de discussion au centre dès le premier affichage
docs(store): notes de certification sous 2 000 caractères
```

Types in use: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`.

## Code of conduct

Be kind and respectful to everyone; harassment and discrimination are not tolerated.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
