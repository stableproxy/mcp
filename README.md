<p align="center">
  <img src="assets/logo.svg" width="96" alt="StableProxy">
</p>

<h1 align="center">StableProxy, MCP</h1>

<p align="center">
  Lets an AI assistant (Claude, ChatGPT, Cursor, VS Code, Claude Code, …) buy, connect and manage your StableProxy
  proxies — every purchase is confirmed by you in the browser unless you allowed automatic purchases within a daily limit.
</p>

## Connect

**Remote (recommended)** — nothing to install. Add a custom connector with the URL:

```
https://mcp.stableproxy.com
```

Your client opens the StableProxy sign-in and consent page (OAuth 2.1). Claude Code:

```bash
claude mcp add --transport http stableproxy https://mcp.stableproxy.com
```

**Local (stdio)** with an API key from Dashboard → API keys:

```json
{
  "mcpServers": {
    "stableproxy": {
      "command": "npx",
      "args": ["-y", "@stableproxy/mcp"],
      "env": {"STABLEPROXY_API_KEY": "<your key>"}
    }
  }
}
```

## Tools

Tools are generated from the StableProxy API v3 method list (every endpoint tagged `@mcp`), so a new
API endpoint becomes a tool without a release of this package. 61 today — catalog and buying, account and balance,
packages, proxies, referral links and promo codes; the full list with scopes and arguments is in
[TOOLS.md](TOOLS.md).

A connection lists only the tools its token may call: an app allowed to buy but not to read the account sees the
buying tools and nothing else. Calling a tool the token cannot use returns an error that says which permission is
missing.
| `wait_for_payment` | Waits up to 25 s for an order to be approved or paid |

## Configuration

| Variable | Default | |
|---|---|---|
| `STABLEPROXY_API_URL` | `https://api.stableproxy.com` | API host (no `/v2`/`/v3`) |
| `MCP_PUBLIC_URL` | `https://mcp.stableproxy.com` | This server's public URL (OAuth resource) |
| `STABLEPROXY_DASHBOARD_URL` | `https://app.stableproxy.com` | Where a browser visit is redirected (`/mcp`) |
| `PORT` | `8787` | HTTP port |
| `STABLEPROXY_API_KEY` | — | stdio only |

## Develop

```bash
npm install
npm test
npm run dev        # http on :8787
npm run build
```
