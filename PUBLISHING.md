# Releasing to npm

Users run the server with `npx -y @stableproxy/mcp`, which fetches the newest published version on every start —
so a release reaches everyone on their next restart, with nothing for them to update.

## How it works

Every push to `main` that touches the package (`src/`, `package.json`, the lockfile, `tsconfig.json`, `README.md`,
`TOOLS.md`) publishes a new version. No tags, no version commits.

**The version is picked in CI**: the next patch after the version on npm (`0.1.7` → `0.1.8`). To jump to a new
minor or major, set a higher `version` in `package.json` yourself (`0.2.0`) — CI publishes exactly that, then keeps
counting patches from it. The bump lives only inside the CI run, so `package.json` in git shows the last version you
chose, not the last one published (`npm view @stableproxy/mcp version` shows that).

`npm publish` runs `prepublishOnly` (typecheck, tests, build) first, so a red test never publishes. `ci.yml` runs the
same checks plus `npm pack` on every push and pull request.

New tools do **not** need a release: they come from the backend's `@mcp` tags at runtime.

Publish without a code change: GitHub → Actions → **Publish to npm** → Run workflow.

## One-time setup (Trusted Publishing, no token)

npm can only trust a GitHub workflow for a package that already exists, so the very first version goes out by hand:

1. Create the npm organisation `stableproxy` (npmjs.com → Add Organization). `@stableproxy/mcp` is free today.
2. Publish once from this folder:
   ```bash
   npm login
   npm publish            # 0.1.0; runs typecheck, tests and build first
   ```
3. On npmjs.com open the package → **Settings** → **Trusted Publisher** → GitHub Actions:
   organisation/user `stableproxy`, repository `mcp`, workflow file `publish.yml`, no environment.
4. Optional, same page: **Require two-factor authentication and disallow tokens**, so only that workflow can publish.

From then on the workflow publishes with GitHub's OIDC identity (`id-token: write`); there is no `NPM_TOKEN` secret.
The workflow upgrades npm first because Trusted Publishing needs npm 11.5 or newer. For a public repo npm also attaches
a provenance statement to each version automatically.

`repository.url` in `package.json` must stay `git+https://github.com/stableproxy/mcp.git` — npm checks it against the
repo that runs the workflow.

## Try a build locally as users will

```bash
npm pack
npx -y --package=./stableproxy-mcp-X.Y.Z.tgz stableproxy-mcp     # what `npx -y @stableproxy/mcp` runs
```
