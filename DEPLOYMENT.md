# Deploying the MCP server (hosted — not used for now)

> The current distribution is the npm package (`PUBLISHING.md`). Everything below is for a hosted
> `mcp.stableproxy.com` later: the deploy workflow it describes was removed, so bring `deploy.yml` back from git
> history before following it.

Push to `main` → **CI** (typecheck, tests, Docker build) → if green, **Deploy** connects to the server over SSH,
checks out that exact commit, rebuilds and restarts the container, and waits for `/health`. A red CI never deploys;
an unhealthy container fails the deploy and prints its logs. Same pattern as the dashboard (`main-dashboard.yml`).

Deploy by hand from GitHub: Actions → **Deploy** → Run workflow (deploys the latest `main`).

## One-time setup

### 1. GitHub repository settings

Secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `MCP_PROD_SSH_HOST` | server host or IP |
| `MCP_PROD_SSH_USER` | SSH user (e.g. `root`) |
| `MCP_PROD_PRIVATE_KEY` | private key whose public key is in that user's `~/.ssh/authorized_keys` |
| `MCP_PROD_SSH_PORT` | optional, default `22` |
| `ACCESS_TOKEN` | only if the repo is **private**: a token that can read it (the same one the frontend uses works) |

Variable (optional): `MCP_DEPLOY_PATH`, default `/root/deploy/sp_mcp`.

### 2. Server

Needs Docker with the compose plugin and `curl`. Optional `.env` next to `docker-compose.yml` in the deploy path
(see `.env.example`); without it the defaults point at production:

| Variable | Default |
|---|---|
| `STABLEPROXY_API_URL` | `https://api.stableproxy.com` |
| `MCP_PUBLIC_URL` | `https://mcp.stableproxy.com` (must be the public URL, it is the OAuth resource) |
| `STABLEPROXY_DASHBOARD_URL` | `https://app.stableproxy.com` |
| `PORT` | `8787` (host port, bound to `127.0.0.1` only) |

### 3. DNS and nginx

DNS: `mcp.stableproxy.com` → the server (Cloudflare proxy is fine).

```nginx
server {
    listen 443 ssl http2;
    server_name mcp.stableproxy.com;

    # ssl_certificate / ssl_certificate_key as for the other StableProxy hosts

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Authorization $http_authorization;
        proxy_read_timeout 60s;
    }
}
```

`wait_for_payment` holds a request for up to 25 s, so keep `proxy_read_timeout` above that. An nginx in Docker can
reach the container as `http://mcp:8787` on the `sp_mcp` network instead.

Check after the first deploy:

```bash
curl https://mcp.stableproxy.com/health                                  # {"ok":true}
curl https://mcp.stableproxy.com/.well-known/oauth-protected-resource    # names the API as authorization server
```

## By hand on the server

```bash
cd /root/deploy/sp_mcp
git fetch origin main && git reset --hard origin/main
docker compose -p sp_mcp build && docker compose -p sp_mcp up -d --force-recreate
docker compose -p sp_mcp logs -f mcp
```

Roll back: `git reset --hard <previous commit>` and the same two `docker compose` lines, or re-run an older
**Deploy** from the Actions tab.

## What needs no deploy

New tools. The server builds its tool list from `GET /v3/api/methods` (cached for up to 10 minutes), so a backend release
with a new `@mcp` tag shows up without touching this server. Deploy only when this repo's code changes.
