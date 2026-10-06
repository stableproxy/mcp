<p align="center">
  <img src="https://app.stableproxy.com/image/logo.svg" width="96" alt="StableProxy">
</p>

<h1 align="center">StableProxy, MCP</h1>

<p align="center">
  Lets an AI assistant (Claude, Cursor, VS Code, Codex, …) buy, connect and manage your StableProxy proxies:
  the catalog and exact prices, orders, ready-to-use logins and code, proxy checks, new IPs, package settings and more.
</p>

## Set up

Add the server to your assistant (Node.js 20 or newer). No key to create: the first time a tool needs your account,
StableProxy opens in your browser — sign in and choose what the assistant may do. The sign-in is kept on your
computer and renews itself.

**Claude Code**

```bash
claude mcp add stableproxy -- npx -y @stableproxy/mcp
```

**Claude Desktop, Cursor and most other apps** — `claude_desktop_config.json`, `~/.cursor/mcp.json`, …:

```json
{
  "mcpServers": {
    "stableproxy": {
      "command": "npx",
      "args": ["-y", "@stableproxy/mcp"]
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
      "args": ["-y", "@stableproxy/mcp"]
    }
  }
}
```

`npx -y` fetches the latest version each time the app starts, so there is nothing to update.

The catalog and price tools work without signing in. `sign_in` switches account or grants more; `sign_out` forgets
the sign-in on this computer. You can also disconnect it in the dashboard under Settings → Security.

## Purchases

Every purchase the assistant makes waits for you: it gives you a link, you confirm in the browser, and only then is
the order paid. If you want, allow automatic purchases with a daily limit when you sign in or later in Settings →
Security.

## Tools

Tools are generated from the StableProxy API method list, so new features appear without a new version of this
package. 61 today, plus `wait_for_payment`, `sign_in`, `sign_out`, and two general ones — `find_api_methods` and
`call_api` reach any documented method of the StableProxy API, v3 and the older v2 (v2 methods need an API key) — catalog and buying, account and balance, packages, proxies, referral links and promo codes; the
full list with permissions and arguments is in [TOOLS.md](TOOLS.md).

After sign-in the assistant sees only the tools you allowed, and a tool it cannot use answers with the permission
that is missing.

Pair it with the [StableProxy skills](https://github.com/stableproxy/skills), which teach the assistant how proxies
work and how to use StableProxy well.

## Configuration

| Variable | Default | |
|---|---|---|
| `STABLEPROXY_API_KEY` | — | use an API key instead of signing in (servers, CI). **A key that may purchase pays at once, without browser confirmation.** |
| `STABLEPROXY_NO_BROWSER` | — | `1` = never open a browser; the sign-in link is returned to the assistant instead (headless machines) |
| `STABLEPROXY_CONFIG_DIR` | `~/.config/stableproxy` (`%APPDATA%\StableProxy` on Windows) | where the sign-in is stored (`mcp-auth.json`, readable by you only) |
| `STABLEPROXY_API_URL` | `https://api.stableproxy.com` | API host |

## Develop

```bash
npm install
npm test
npm run build
node dist/stdio.js    # speaks MCP on stdin/stdout
```

`src/http.ts` is a hosted (Streamable HTTP + OAuth) variant kept for later; it is not part of the npm workflow.
