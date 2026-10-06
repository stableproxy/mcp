<p align="center">
  <img src="https://app.stableproxy.com/image/logo.svg" width="96" alt="StableProxy">
</p>

<h1 align="center">StableProxy, MCP</h1>

<p align="center">
  Lets an AI assistant (Claude, Cursor, VS Code, Codex, …) buy, connect and manage your StableProxy proxies:
  the catalog and exact prices, orders, ready-to-use logins and code, proxy checks, new IPs, package settings and more.
</p>

## Set up

1. Create an API key at [app.stableproxy.com/api-keys](https://app.stableproxy.com/api-keys). **The key decides what
   the assistant may do** — tick only what you want it to have.
2. Add the server to your assistant (Node.js 20 or newer):

**Claude Code**

```bash
claude mcp add stableproxy -e STABLEPROXY_API_KEY=YOUR_API_KEY -- npx -y @stableproxy/mcp
```

**Claude Desktop, Cursor and most other apps** — `claude_desktop_config.json`, `~/.cursor/mcp.json`, …:

```json
{
  "mcpServers": {
    "stableproxy": {
      "command": "npx",
      "args": ["-y", "@stableproxy/mcp"],
      "env": {"STABLEPROXY_API_KEY": "YOUR_API_KEY"}
    }
  }
}
```

**VS Code** — `.vscode/mcp.json`:

```json
{
  "servers": {
    "stableproxy": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@stableproxy/mcp"],
      "env": {"STABLEPROXY_API_KEY": "YOUR_API_KEY"}
    }
  }
}
```

`npx -y` fetches the latest version each time the app starts, so there is nothing to update.

Without a key the catalog and price tools still work.

## Purchases

With an API key that may purchase (`cart.purchase`), **an order the assistant confirms is paid from your balance at
once**. To keep buying in your own hands, create the key without purchase permissions: the assistant can then still
find products and get exact prices, and you buy in the dashboard.

## Tools

Tools are generated from the StableProxy API method list, so new features appear without a new version of this
package. 61 today — catalog and buying, account and balance, packages, proxies, referral links and promo codes; the
full list with permissions and arguments is in [TOOLS.md](TOOLS.md).

The assistant sees only the tools your key allows, and a tool it cannot use answers with the permission that is
missing.

Pair it with the [StableProxy skills](https://github.com/stableproxy/skills), which teach the assistant how proxies
work and how to use StableProxy well.

## Configuration

| Variable | Default | |
|---|---|---|
| `STABLEPROXY_API_KEY` | — | your API key |
| `STABLEPROXY_API_URL` | `https://api.stableproxy.com` | API host (no `/v2` / `/v3`) |

## Develop

```bash
npm install
npm test
npm run build
STABLEPROXY_API_KEY=YOUR_API_KEY node dist/stdio.js    # speaks MCP on stdin/stdout
```

`src/http.ts` is a hosted (Streamable HTTP + OAuth) variant kept for later; it is not part of the npm workflow.
