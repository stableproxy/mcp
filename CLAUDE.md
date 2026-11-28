# sp_mcp — StableProxy MCP server

TypeScript, Node ≥ 20, `@modelcontextprotocol/sdk` 1.x (the low-level `Server`, so generated tools carry plain
JSON Schema). Public repo `stableproxy/mcp`; design in `sp_backend/docs/api-v3/04-mcp.md`.

## Rules that bite

- **No business logic here.** Every tool is one StableProxy API v3 call made with the user's own token.
  Pricing, validation, abilities, the browser approval and the spend limit all live in the backend.
- **Tools come from the API, not from this repo.** `MethodRegistry` reads `GET /v3/api/methods` (no token, cached
  10 min) and turns every method with an `mcp: {name, access}` block — the backend's `@mcp('name', 'read|write|spend')`
  PHPDoc tag — into a tool. To add a tool, tag the backend controller method; do not hand-write it here. Only
  composites that need several calls live here (`wait_for_payment`).
- **`spend` tools send `Idempotency-Key: mcp-{tool}-{path params}`**, so an agent retry replays instead of charging
  twice. A held order's later state is read with `get_order` / `wait_for_payment`, never by re-confirming.
- **HTTP is stateless** (`sessionIdGenerator: undefined`, JSON responses): one `Server` + transport per POST. No
  token → `401` with `WWW-Authenticate: Bearer resource_metadata="{MCP_PUBLIC_URL}/.well-known/oauth-protected-resource"`
  (that is how clients discover OAuth). Tokens are checked with `GET /v3/oauth/token-info`, cached 60 s by hash.
- **A browser GET** (`Accept: text/html`) redirects to `{dashboard}/mcp`.
- **No explanatory comments** (workspace rule). User-facing text is English in tool descriptions/results only.

- **Tool visibility follows the token.** `GET /v3/oauth/token-info` returns the token's abilities; a tool is listed
  and callable only when the token holds every ability of its route (`abilities` in `/v3/api/methods`; `*` = all,
  unknown = all). Routes guarded by `can-ability` (any of) report no abilities, so they always show.

- **Distribution is npm, not a hosted server (owner decision, 2026-10-07).** Users run `npx -y @stableproxy/mcp`
  and sign in in the browser on first use — no API key (`src/auth.ts`, below). Every push to `main` touching the package publishes the next patch after the npm
  version (no tags, no version commits; a higher `package.json` version wins) via npm Trusted Publishing — no token
  (`publish.yml`, `PUBLISHING.md`). `src/http.ts`, the
  Dockerfile, `docker-compose.yml` and `DEPLOYMENT.md` are kept for a hosted server later.
- **Sign-in (`src/auth.ts`, `OAuthSession`).** Without `STABLEPROXY_API_KEY` the stdio server is an OAuth public
  client with the fixed first-party id `MCP_CLIENT_ID` (`STABLEPROXY_CLIENT_ID` overrides; the backend creates it
  verified on first authorize — no DCR, so no "unverified app" warning; the backend accepts any loopback port),
  and the first tool that needs the account (`auth` in `/v3/api/methods`, or `spend`) opens
  `/v3/oauth/authorize` (PKCE S256, all scopes + `offline_access`) and waits ≤ 120 s for the local callback; if it is
  not done, the tool answers with the link and the login keeps listening. Tokens live in
  `~/.config/stableproxy/mcp-auth.json` (0600, keyed by API base), refresh themselves, and a 401 triggers one refresh
  + retry. Being an OAuth token, purchases are **held for browser approval** — a regular API key that may purchase
  pays at once, a Claude key is held like OAuth. `STABLEPROXY_NO_BROWSER=1` returns the link instead of opening a browser (headless; also what the e2e test
  uses). The listening server and its 15-min timer are `unref()`'d; the ≤ 120 s wait is not, or a test process exits
  mid-login. `stableproxy-mcp login | logout | status` (`src/stdio.ts`) are the same session from a terminal (login
  waits up to 10 min); there is deliberately **no** automatic browser on server start (owner: login command or on
  demand only). A finished sign-in fires `onSignIn` → `tools/list_changed`. `login` first checks
  `/.well-known/oauth-authorization-server` and stops with a clear message when the API has no sign-in (production
  before the v3 deploy answers 403/404) instead of opening a dead page and waiting. `npx @stableproxy/mcp` run inside
  this repo fails with `stableproxy-mcp: command not found` (npx resolves the folder itself) — use `node dist/stdio.js`.

- **Every request names the client: `X-StableProxy-Client: stableproxy-mcp/<package.json version>`** (`src/client.ts`,
  added in `V3Client.send`, `OAuthSession.form` and the `login` discovery check — key mode, OAuth mode and `http.ts`
  alike). The backend counts a request as "ours" by the `stableproxy-mcp/` prefix: a dashboard **Claude key** starts
  pending and activates on its first request carrying it; without the header a pending key is refused. A new raw
  `fetch` must spread `clientHeaders()`. No `User-Agent` is set (Node's default). A 401 with `error.code`
  `claude_key_pending | claude_key_expired | claude_key_client_mismatch` maps to a tool error (`guidance()` in
  `src/server.ts`) telling the user to create a new key on the dashboard's Connect Claude page and update the
  command — no retry; the key-mode `V3Client` has no `TokenSource`, so nothing refreshes either. Purchases with a
  Claude key are held for approval with the same `202 awaiting_approval` + `approval.url` shape as OAuth; key and
  OAuth mode share `callGenerated` → `toResult` → `guidance()`, so there is no mode branch to keep in step.

- **`tools/list` never fails.** If `/v3/api/methods` cannot be loaded (e.g. an API without v3 → 404), the server lists
  `stableproxy_status` (the reason + the API address) plus the static tools, logs the reason once to stderr, and
  every generated tool answers with it. A failing `tools/list` makes Claude Code report the whole server as "failed to
  connect" — that is what an early user saw against production (2026-10-07). `SERVER_VERSION` comes from
  `package.json` (it was hard-coded `0.1.0`).

## Verify

```bash
npm test                      # registry + HTTP surface against a fake API
npm run typecheck
node ../sp_suite/verify/37-mcp.mjs   # real apidev, local server
```
