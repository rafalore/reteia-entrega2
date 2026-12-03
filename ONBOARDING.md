# ONBOARDING.md — Fresh machine setup

Step-by-step for an AI agent (or human) installing this system on a clean
machine (LXC, VPS, etc.). All paths relative to the repo root.

## 0. Prerequisites

- Debian 12 / Ubuntu 24.04 with: `bun`, `node 22`, `git`, `gh`, `sqlite3`,
  `curl`, `tmux`, `nginx`, `certbot`, `ufw` + `fail2ban`.
- GitHub access: `gh` authenticated with push rights to this repo.
- Network access to your Ollama endpoint (default `http://192.168.200.2:11435`,
  override with `OLLAMA_BASE_URL`).

## 1. Clone

```bash
git clone https://github.com/rafalore/comway-final-website.git
cd comway-final-website/panel
```

## 2. Install

```bash
CREATE_ADMIN_USERNAME=admin CREATE_ADMIN_PASSWORD='<strong-password>' ./install.sh
```

The installer is idempotent: installs deps, migrates the SQLite schema,
optionally runs the test suite, and installs systemd user services
(`comway-panel.service`, `comway-watchdog.service`).

## 3. Configure

Edit `panel/.env` (created by the installer). Per installation, set at least:

- `PANEL_URL` — public URL of this installation (e.g. `https://panel.client.com`)
- `SESSION_SECRET`, `PANEL_ENCRYPTION_KEY` — generate fresh, unique per machine
- `OLLAMA_BASE_URL` — if your Ollama lives elsewhere
- Social network OAuth credentials (LinkedIn, etc.) as needed
- LLM provider API keys (OpenRouter, OpenAI, Groq, …) via the UI
  (Admin → Proveedores de IA) — nothing hardcoded

## 4. Expose (production)

As root, from `panel/`:

```bash
sudo PANEL_DOMAIN=panel.client.com ADMIN_EMAIL=admin@client.com ./scripts/setup-ssl.sh
```

Installs nginx + certbot, obtains the Let's Encrypt certificate and configures
the reverse proxy to the panel port (default 4322).

## 5. Run

```bash
# Dev
bun run dev
# Production
systemctl --user start comway-panel.service comway-watchdog.service
journalctl --user -u comway-panel.service -f
```

## 6. First login

Open `PANEL_URL/admin`, log in with the admin created in step 2, then follow
the in-app wizards: LLM providers → social accounts → brand knowledge base.

## 7. Stay in sync

```bash
git pull   # receive code + knowledge updates
```

Do not edit code here to fix things — fix on a branch, push, and pull here.
Data (DB, `.env`, uploads) is always local and never overwritten by syncs.

## Read next

[`AGENTS.md`](AGENTS.md) → [`panel/docs/project/MEMORY.md`](panel/docs/project/MEMORY.md)
→ [`panel/docs/INDEX.md`](panel/docs/INDEX.md).
