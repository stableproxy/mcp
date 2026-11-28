<p align="center">
  <img src="https://app.stableproxy.com/image/logo.svg" width="96" alt="StableProxy">
</p>

<h1 align="center">StableProxy, MCP</h1>

<p align="center">
  Lets an AI assistant (Claude, Cursor, VS Code, Codex, …) buy, connect and manage your StableProxy proxies:
  the catalog and exact prices, orders, ready-to-use logins and code, proxy checks, new IPs, package settings and more.
</p>

## Set up

Needs [Node.js](https://nodejs.org/en/download) 20 or newer on the computer that runs the assistant. No key to create: the first time a tool needs your account,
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

**n8n** (self-hosted) — install the community node [`n8n-nodes-mcp`](https://www.npmjs.com/package/n8n-nodes-mcp)
(Settings → Community nodes), set `N8N_COMMUNITY_PACKAGES_ALLOW_TOOL_USAGE=true` on the n8n server, and create an
**MCP Client (STDIO)** credential:

```
Command: npx
Arguments: -y @stableproxy/mcp
Environment Variables: STABLEPROXY_API_KEY=YOUR_API_KEY
```

n8n runs on a server without a browser, so it uses an [API key](https://app.stableproxy.com/api-keys) instead of the
browser sign-in. A regular API key that may purchase pays at once — give it only the permissions the workflow needs.

A **Claude key** from the dashboard's Connect Claude page is an API key made for this package: it starts *pending*
and activates on its first request from `@stableproxy/mcp` (every request sends
`X-StableProxy-Client: stableproxy-mcp/<version>`). A key left unused for too long expires; if a tool answers that
the key is pending, expired or was activated by another client, create a new key on the Connect Claude page and put
it in `STABLEPROXY_API_KEY` of the command. Purchases made with a Claude key wait for your approval, just like
with the browser sign-in: the assistant gives you the link to confirm.

`npx -y` fetches the latest version each time the app starts, so there is nothing to update.

Sign in ahead from a terminal if you prefer — same sign-in, stored for the assistant:

```bash
npx -y @stableproxy/mcp login     # opens the browser and waits
npx -y @stableproxy/mcp status    # who is signed in
npx -y @stableproxy/mcp logout    # forget it on this computer
```

The catalog and price tools work without signing in. In the assistant, `sign_in` switches account or grants more and
`sign_out` forgets the sign-in. You can also disconnect it in the dashboard under Settings → Security.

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
| `STABLEPROXY_API_KEY` | — | use an API key instead of signing in (servers, CI). **A regular key that may purchase pays at once, without browser confirmation; a Claude key waits for approval.** |
| `STABLEPROXY_NO_BROWSER` | — | `1` = never open a browser; the sign-in link is returned to the assistant instead (headless machines) |
| `STABLEPROXY_CONFIG_DIR` | `~/.config/stableproxy` (`%APPDATA%\StableProxy` on Windows) | where the sign-in is stored (`mcp-auth.json`, readable by you only) |
| `STABLEPROXY_API_URL` | `https://api.stableproxy.com` | API host |
| `STABLEPROXY_CLIENT_ID` | the StableProxy MCP app | OAuth client id for the sign-in (only for testing another app registration) |

## Troubleshooting

- **The app says the server failed to connect.** Check that Node.js 20+ is installed (`node -v`). Right after a new
  version is published npm can briefly answer "No matching version" — wait a minute, or use
  `npx -y --prefer-online @stableproxy/mcp`.
- **Only `stableproxy_status` and a few general tools appear.** The server is running but could not load its tool list
  from the API; ask the assistant to call `stableproxy_status`, which says which address it tried and why.
- **Nothing asks you to sign in.** Run `npx -y @stableproxy/mcp login` in a terminal, or ask the assistant to "sign in
  to StableProxy". If `login` answers "sign-in is not available at …", that API has no sign-in (yet) — for testing,
  set `STABLEPROXY_API_URL`.
- **A tool says the Claude key is pending, expired or belongs to another client.** Create a new key on the
  dashboard's Connect Claude page, replace `STABLEPROXY_API_KEY` in the command, and restart the app.
- **`stableproxy-mcp: command not found`** when running `npx` inside this repository's own folder — npx treats the
  folder as the package. Run it from any other folder, or use `node dist/stdio.js` here.

## Test against another API

Point the published package at a dev or local backend with `STABLEPROXY_API_URL`; the sign-in is stored per API, so
it does not touch your production sign-in:

```bash
claude mcp add stableproxy-dev \
  -e STABLEPROXY_API_URL=https://apidev.stableproxy.com \
  -e NODE_TLS_REJECT_UNAUTHORIZED=0 \
  -- npx -y @stableproxy/mcp
```

`NODE_TLS_REJECT_UNAUTHORIZED=0` is only for a dev server whose certificate Node does not trust (apidev today) —
never use it against production. To run a local, unpublished build the same way:

```bash
npm run build
claude mcp add stableproxy-local -e STABLEPROXY_API_URL=https://apidev.stableproxy.com -e NODE_TLS_REJECT_UNAUTHORIZED=0 \
  -- npx -y --package=/path/to/sp_mcp stableproxy-mcp
```

## Develop

```bash
npm install
npm test
npm run build
node dist/stdio.js    # speaks MCP on stdin/stdout
```

`src/http.ts` is a hosted (Streamable HTTP + OAuth) variant kept for later; it is not part of the npm workflow.
