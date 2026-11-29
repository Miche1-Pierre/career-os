# Deploying on a server (HTTPS)

Career OS is made to run on your own computer. To reach it from anywhere, the `docker-compose.prod.yml` overlay puts
**Caddy** in front of the app (automatic HTTPS with Let's Encrypt) and makes the **access token mandatory**.

```
Internet ──443──▶ Caddy (TLS) ──▶ app:3000 ──▶ db:5432
                                   (no published port except 80/443)
```

> [!IMPORTANT]
> On a server, Career OS holds your personal data on a machine reachable from the internet. Follow the security
> checklist at the end of this page.

## 1. Requirements

- A Linux server (1 vCPU and 2 GB of RAM are enough) with Docker Engine and the Compose plugin **2.24 or later**.
- A domain name whose DNS `A` (and/or `AAAA`) record points to the server.
- A firewall that only opens 22 (SSH), 80 and 443, for example:
  `ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable`.

## 2. Installation

Copy the project to the server (without `node_modules`, `.next`, `data` or `backups`), for example with `git` or
`rsync`, then create the `.env`:

```bash
cp .env.example .env
openssl rand -hex 32   # → APP_ACCESS_TOKEN
openssl rand -hex 24   # → POSTGRES_PASSWORD
```

Variables to set in `.env`:

| Variable | Value |
|---|---|
| `DOMAIN` | `career.example.com` |
| `APP_ACCESS_TOKEN` | the generated token (long and random) |
| `POSTGRES_PASSWORD` | a strong password, **before the first start** (it is fixed when the volume is initialized) |
| `DATABASE_URL` | not needed on the server (the container builds its own) |
| `AI_PROVIDER` and secrets | `claude-code` with `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token` on your computer), or `anthropic` with `ANTHROPIC_API_KEY`; an assistant can also be chosen later in Settings → AI assistant |
| `DOCUMENTS_DIR` | `./documents` (sync your files into it: rsync, Syncthing…) |

The host bridge (`npm run bridge`) makes no sense on a server: the overlay turns `CLAUDE_BRIDGE_URL` off.

## 3. Start

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f caddy app
```

Open `https://career.example.com`: the unlock page asks for the token once (a secure `HttpOnly`, `Secure`,
`SameSite=Lax` cookie, valid for a year).

## 4. Claude Code from a distance (MCP)

In the `.mcp.json` of the folder you start Claude Code from:

```json
{
  "mcpServers": {
    "career-os": {
      "type": "http",
      "url": "https://career.example.com/api/mcp",
      "headers": { "Authorization": "Bearer ${CAREER_OS_TOKEN}" }
    }
  }
}
```

with the environment variable `CAREER_OS_TOKEN` set on your computer, so the token is never written into a versioned
file. REST clients send the same header. See [MCP server and REST API](developers/mcp-and-api.md).

## 5. Backups

- The daily automatic JSON backups are written to `backups/` on the server.
- A scheduled native PostgreSQL dump (crontab):

  ```cron
  0 3 * * * cd /opt/career-os && docker compose run --rm backup >> backups/cron.log 2>&1
  ```

- Regularly copy `backups/`, `data/` (document snapshots) and `documents/` **off the server** (rsync to your computer,
  object storage…). A backup that stays on the same machine does not protect against losing it.
- Restore: `scripts/restore.sh backups/<file>.dump`, or **Settings → Data and backups** for the JSON backups.

## 6. Updates

```bash
git pull   # or rsync the new version
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Migrations are applied automatically when the container starts. Make a backup before a major update.

## 7. Security checklist

- [ ] `APP_ACCESS_TOKEN` long and random (the overlay refuses to start without it)
- [ ] `POSTGRES_PASSWORD` changed, database not exposed (the overlay publishes no database port)
- [ ] Only 80/443 (and SSH) open; SSH with keys only
- [ ] `.env` readable by you only: `chmod 600 .env`
- [ ] Backups copied off the server, restore tested
- [ ] HTTPS working (Caddy renews certificates automatically; HSTS is on)
- [ ] Share links: only the `/share/<token>` pages are public (read-only housing shortlist, without contacts, notes
      or income). Each link can expire and is revoked in Housing → Share; links are not exported, so a restore needs
      new ones.
