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
  with `STABLEPROXY_API_KEY`. Every push to `main` touching the package publishes the next patch after the npm
  version (no tags, no version commits; a higher `package.json` version wins) via npm Trusted Publishing — no token
  (`publish.yml`, `PUBLISHING.md`). `src/http.ts`, the
  Dockerfile, `docker-compose.yml` and `DEPLOYMENT.md` are kept for a hosted server later. With an API key there is no
  browser approval — a key with `cart.purchase` pays at once; the docs and the `/mcp` page say so.

## Verify

```bash
npm test                      # registry + HTTP surface against a fake API
npm run typecheck
node ../sp_suite/verify/37-mcp.mjs   # real apidev, local server
```
