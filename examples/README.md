# Example MCP configs for local testing

Copy one file to the root of a project as `.mcp.json` (Claude Code picks it up and asks before starting it), or paste
its `mcpServers` entry into another app's config (`claude_desktop_config.json`, `~/.cursor/mcp.json`, …). Use one at a
time: two StableProxy servers in one app show every tool twice.

| File | Runs | Signs in with |
|---|---|---|
| `dev.mcp.json` | the published npm package | the browser, against apidev |
| `local-build.mcp.json` | your local build — replace `/path/to/sp_mcp` and run `npm run build` there first | the browser, against apidev |
| `api-key.mcp.json` | the published npm package | an API key — the value is a placeholder; create a real one on the dev dashboard's API keys page |

All three talk to `https://apidev.stableproxy.com`. `NODE_TLS_REJECT_UNAUTHORIZED=0` is there only because Node does
not trust apidev's certificate — never copy it into a config that points at production. The browser sign-in is stored
per API address (`~/.config/stableproxy/mcp-auth.json`), so a dev sign-in never replaces a production one.

Checking a config without an app — it should print the server's `initialize` answer:

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"check","version":"1"}}}' \
  | STABLEPROXY_API_URL=https://apidev.stableproxy.com NODE_TLS_REJECT_UNAUTHORIZED=0 npx -y @stableproxy/mcp
```
