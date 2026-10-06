# StableProxy MCP — tools

State on 2026-10-06, generated from the live tool list (`GET /v3/api/methods` on apidev). Every tool except
`wait_for_payment` comes from a backend method tagged `@mcp`, so this list follows the API without a release of
this package.

**Access**: `read` only reads; `write` changes something but moves no money; `spend` can spend the balance.
**Scope**: the OAuth scope the sign-in grants (the npm package asks for all of them; the user can narrow it on the
consent page). With `STABLEPROXY_API_KEY` the key needs the same abilities instead; `*` gets everything. **The
assistant only sees the tools it may call** — a read-only key gets about two dozen, not 61. Tools that need the
account open the browser sign-in the first time; `sign_in` / `sign_out` switch or forget it.

## What it has — 61 tools, plus `sign_in`, `sign_out`, `find_api_methods` and `call_api`

### Catalog

| Tool | Access | Scope | Endpoint | Arguments | What it does |
|---|---|---|---|---|---|
| `get_catalog` | read | — | `GET /v3/catalog/config` | — | Everything a calculator needs in one request: products with their options and rules, period lengths for today, exchange rates and the full price sheet. |
| `list_countries` | read | — | `GET /v3/catalog/countries/{product}` | `geo_service`?, `product` | Where a product can be delivered, with how many addresses are free now (`available`) and can be handed out at once (`instant`). |
| `list_cities` | read | — | `GET /v3/catalog/cities/{product}` | `country`, `product` | Cities you can target with a residential product, largest first, with the number of addresses in each. |
| `list_geo_services` | read | — | `GET /v3/catalog/geo-services` | — | Which IP database decides a proxy's country. `overall` combines them and is the default. |

### Order

| Tool | Access | Scope | Endpoint | Arguments | What it does |
|---|---|---|---|---|---|
| `price_order` | write | — | `POST /v3/order/create` | `action`, `product`?, `options`?, `client`? | Prices a selection on the server and keeps it as a draft for 30 minutes. No money moves, and no token is needed. |
| `confirm_order` | spend | `orders:create` / `payments:create` | `POST /v3/order/confirm/{id}` | `pay_with`?, `id` | Pays a draft from the balance, or hands the payment to the user's browser. |
| `get_order` | read | `orders:create` / `payments:create` | `GET /v3/order/view/{id}` | `id` | Status of an order: `draft`, `awaiting_payment`, `awaiting_approval`, `paid`, `expired` or `failed`. |
| `wait_for_payment` | read | `orders:create` / `payments:create` | polls `GET /v3/order/view/{id}` | `order_id`, `timeout_seconds`? (≤ 25) | Built into the MCP server: waits until a held or unpaid order is paid, fails or expires; call again while pending. |

### Account

| Tool | Access | Scope | Endpoint | Arguments | What it does |
|---|---|---|---|---|---|
| `get_account` | read | `account:read` | `GET /v3/account/view` | — | Profile, currency and — when the token may read it — the balance. |
| `get_balance_history` | read | `account:read` | `GET /v3/account/balance-history` | `type`?, `with-hidden`?, `from`?, `to`?, `search`?, `redirect-url`?, `per-page`?, `page`?, `sort-by`?, `sort-order`? | Every top-up, purchase, renewal and refund on the balance, newest first, paginated. |
| `list_subscriptions` | read | `account:read` | `GET /v3/account/subscriptions` | `from`?, `to`?, `status`?, `search`?, `redirect-url`?, `per-page`?, `page`?, `sort-by`?, `sort-order`? | Cards and wallets saved for automatic top-ups, with whether auto-renew is on. |
| `toggle_auto_renew` | write | `account:manage` | `PUT /v3/account/subscriptions/{subscription}/auto-renew` | `subscription` | Switches automatic renewal of one saved subscription. Each call flips it. |
| `cancel_subscription` | write | `account:manage` | `DELETE /v3/account/subscriptions/{subscription}` | `subscription` | Stops and removes a saved payment subscription. Nothing already paid is refunded. |
| `get_balance_alert` | read | `account:read` | `GET /v3/account/balance-alert` | — | Whether the user is notified when the balance drops below a threshold, and that threshold in the account currency. |
| `set_balance_alert` | write | `account:manage` | `PUT /v3/account/balance-alert` | `enabled`, `amount` | Turns the alert on or off and sets its threshold. |
| `list_notifications` | read | `account:read` | `GET /v3/account/notifications` | `mark-as-read`?, `search`?, `per-page`?, `page`?, `sort-by`?, `sort-order`? | The user's notifications, newest first, paginated. |
| `list_topup_methods` | read | `payments:create` | `GET /v3/account/topup-methods` | — | Payment methods available to this user for topping up the balance, with their limits. |

### Package

| Tool | Access | Scope | Endpoint | Arguments | What it does |
|---|---|---|---|---|---|
| `get_packages_summary` | read | `packages:read` | `GET /v3/package/summary` | — | How many packages the user has and what renewing all of them costs, per currency. |
| `list_packages` | read | `packages:read` | `GET /v3/package/list` | `with-deleted`?, `search`?, `per-page`?, `page`?, `sort-by`?, `sort-order`? | Every package on the account, newest first, paginated (`page`, `per-page`); `search` matches the id, uid, name, a proxy address or a product name. |
| `get_package` | read | `packages:read` | `GET /v3/package/view/{id}` | `id` | Settings, status, expiry, traffic and logins of a package you own. |
| `get_connection` | read | `packages:read` | `GET /v3/package/connection/{id}` | `index`?, `protocol`?, `id` | One proxy of a package as a ready connection: host, port, login, password, a proxy URL, the `host:port:login:password` line and copy-paste snippets (`curl`, `python`, `node`, `php`, `go`) that print the exit IP. |
| `get_statistics` | read | `packages:read` | `GET /v3/package/statistics/{id}` | — |  |
| `list_changes` | read | `packages:read` | `GET /v3/package/changes/{id}` | `per-page`?, `page`?, `sort-by`?, `sort-order`?, `id` | When the proxies of a package were replaced, added or removed, newest first. |
| `get_change` | read | `packages:read` | `GET /v3/package/changes/{id}/{diffId}` | `id`, `diffId` | What one change did: which proxies left and which came in. |
| `get_package_settings` | read | `packages:read` | `GET /v3/package/settings/{id}` | `id` | The package's settings as `{setting: value}`: `is-auto-renew`, `name`, `description`, `proxy-usernames`, `proxy-passwords`, `proxy-auth-ips`, `connect-keep-alive-seconds`, `split-super-proxies-count`, `ad-block`. |
| `get_proxies` | read | `packages:read` | `GET /v3/package/proxies/{id}` | `with-hidden`?, `countries`?, `search`?, `per-page`?, `page`?, `sort-by`?, `sort-order`?, `id` | The ready-to-use proxies of a package — host, ports, login and password, country — paginated. |
| `update_package_settings` | write | `packages:manage` | `PUT /v3/package/settings/{id}` | `is-auto-renew`?, `name`?, `description`?, `proxy-usernames`?, `proxy-passwords`?, `proxy-auth-ips`?, `connect-keep-alive-seconds`?, `split-super-proxies-count`?, `ad-block`?, `id` | Changes only the settings sent: `is-auto-renew`, `name`, `description`, `proxy-usernames[]`, `proxy-passwords[]`, `proxy-auth-ips[]` (IP allow-list), `connect-keep-alive-seconds`, `split-super-proxies-count`, `ad-block`. |
| `get_package_features` | read | `packages:read` | `GET /v3/package/features/{id}` | `id` | Optional features of a package and whether each one is on. |
| `set_package_features` | write | `packages:manage` | `PUT /v3/package/features/{id}` | `id` | Sets the listed `features[]` to `status` (true or false). Keys come from **Get package features**. |
| `get_download_links` | read | `packages:read` | `GET /v3/package/download/{id}` | `id` | Links that download the whole proxy list as txt, csv, json, xml or curl lines, for HTTP and SOCKS5. |
| `reset_download_links` | write | `proxies:manage` | `DELETE /v3/package/download/{id}` | `id` | Makes every existing download link of the package stop working; **Get proxy list download links** then gives new ones. |
| `count_dead_proxies` | read | `packages:read` | `GET /v3/package/dead/{id}` | `id` | How many proxies of a package are marked not working, and whether they can be replaced now (`allow_refresh`). |
| `replace_dead_proxies` | write | `proxies:manage` | `POST /v3/package/replace/{id}/{type}` | `type`, `id` | Swaps the proxies marked not working for fresh ones of the same kind. `type` is `non-working`. |
| `check_locations` | write | `packages:read` | `POST /v3/package/locations/{id}` | `indexes`, `id` | Starts a geo-location check of up to 20 proxies (`indexes[]`): each is connected once to learn its exit IP. Returns a `token` and the services to ask. |
| `get_location_results` | read | `packages:read` | `GET /v3/package/locations/{id}/service/{service}` | `token`, `id`, `service` | Where one geo-location service places each checked proxy. Pass the `token` from **Check where proxies are located**. |
| `list_pools` | read | `packages:read` | `GET /v3/package/pools/{id}` | `id` | Pools a residential GB package can draw IPs from. |
| `check_proxies` | write | `packages:read` | `POST /v3/package/check/{id}` | `indexes`, `id` | Connects through the chosen proxies right now and reports which answer, their exit IP and timing. |
| `set_pool_all` | write | `proxies:manage` | `PUT /v3/package/pool/{id}` | `pool_id`?, `id` | Moves every proxy of the package to `pool_id`; `null` returns them to the default pool. |
| `set_proxy_pool` | write | `proxies:manage` | `PUT /v3/package/pool/{id}/{proxyIndex}` | `pool_id`?, `id`, `proxyIndex` | Moves one proxy to `pool_id`; `null` returns it to the default pool. |
| `list_package_regions` | read | `packages:read` | `GET /v3/package/regions/{id}` | `country`, `id` | Regions of a country that a residential package can target when adding proxies. |
| `list_package_cities` | read | `packages:read` | `GET /v3/package/cities/{id}` | `regions`?, `country`, `id` | Cities a residential package can target, optionally within `regions[]`. |
| `add_proxies` | write | `proxies:manage` | `POST /v3/package/proxy/{id}` | `id`, `count`, `countries`?, `fixed`, `interval`, `pool_id`?, `regions`?, `cities`? | Adds targeted proxies to a traffic package (residential, mobile rotating, datacenter GB, B2B). |
| `remove_proxy` | write | `proxies:manage` | `DELETE /v3/package/proxy/{id}/{proxyIndex}` | `id`, `proxyIndex` | Removes one proxy the user added to a traffic package. Proxies that came with the package cannot be removed. |
| `get_note` | read | `proxies:manage` | `GET /v3/package/note/{id}/{proxyIndex}` | `note`?, `id`, `proxyIndex` | The user's own note on one proxy. |
| `set_note` | write | `proxies:manage` | `PUT /v3/package/note/{id}/{proxyIndex}` | `note`?, `id`, `proxyIndex` | Saves a note (3–100 characters) on one proxy; `null` clears it. |
| `toggle_hidden` | write | `proxies:manage` | `PUT /v3/package/hide/{id}/{proxyIndex}` | `id`, `proxyIndex` | Hides one proxy from lists and downloads, or shows it again. A hidden proxy keeps working. |
| `list_servers` | read | `packages:read` | `GET /v3/package/servers/{id}` | `with-hidden`?, `countries`?, `search`?, `per-page`?, `page`?, `sort-by`?, `sort-order`?, `id` | Servers a package can connect through, and which one is selected. A closer server can be faster. |
| `rotate_ip` | write | `proxies:manage` | `POST /v3/package/rotate/{id}/{proxyIndex}` | `id`, `proxyIndex` | Gives one proxy of a package a new exit IP, where the product supports rotation. |
| `select_server` | write | `proxies:manage` | `PUT /v3/package/servers/{id}/{pid}` | `with-hidden`?, `countries`?, `search`?, `per-page`?, `page`?, `sort-by`?, `sort-order`?, `id`, `pid` | Switches the package to another entry server from **List entry servers**. |

### Referral

| Tool | Access | Scope | Endpoint | Arguments | What it does |
|---|---|---|---|---|---|
| `get_referral_summary` | read | `referrals:manage` | `GET /v3/referral/summary` | — | Totals of the referral programme: visits, sign-ups, earnings and what is ready to withdraw. |
| `list_referral_links` | read | `referrals:manage` | `GET /v3/referral/links` | `search`?, `per-page`?, `page`?, `sort-by`?, `sort-order`? | The user's referral links with their codes and counters. |
| `create_referral_link` | write | `referrals:manage` | `POST /v3/referral/links` | `name`?, `token`? | Adds a referral link. `name` labels it; `token` (4–12 characters) picks the code, otherwise one is generated. |
| `update_referral_link` | write | `referrals:manage` | `PUT /v3/referral/links/{id}` | `name`?, `token`?, `id` | Changes the name or the code of a referral link. |
| `delete_referral_link` | write | `referrals:manage` | `DELETE /v3/referral/links/{id}` | `id` | Removes a referral link; people who already signed up through it stay referred. |
| `list_referrals` | read | `referrals:manage` | `GET /v3/referral/links/{id}/referrals` | `per-page`?, `page`?, `sort-by`?, `sort-order`?, `id` | Users who signed up through one referral link, paginated. |
| `list_referral_earnings` | read | `referrals:manage` | `GET /v3/referral/links/{id}/earnings` | `per-page`?, `page`?, `sort-by`?, `sort-order`?, `id` | Rewards earned through one referral link, paginated. |

### Promo

| Tool | Access | Scope | Endpoint | Arguments | What it does |
|---|---|---|---|---|---|
| `list_active_promos` | read | `promos:manage` | `GET /v3/promo/active` | — | Promo codes the user has activated and that still apply. |
| `list_available_promos` | read | `promos:manage` | `GET /v3/promo/available` | — | Public promo codes the user can still activate. |
| `activate_promo` | write | `promos:manage` | `POST /v3/promo/activate` | `code` | Applies a promo code to the account. A code that does not exist, expired or was used answers 422. |
| `list_topup_rewards` | read | `promos:manage` | `GET /v3/promo/topup-rewards` | — | Bonuses the user earned by topping up, and whether each one is taken. |
| `claim_topup_reward` | write | `promos:manage` | `PUT /v3/promo/topup-rewards/{id}` | `id` | Takes one earned top-up bonus onto the account. |

### Any other API method (v3 and v2)

| Tool | Access | What it does |
|---|---|---|
| `find_api_methods` | read | Searches every documented method of `/v3/api/methods` and `/v2/api/methods` (v3 first); returns method, path, description, parameters, and the v3 replacement of an older v2 method |
| `call_api` | write | Calls one documented method (`version`, `method`, `path`, `query`, `body`). Undocumented paths are refused. v2 methods need an API key |

## Remaining

**Not tools yet**
- **Renewing, adding traffic, adding IPs, changing a package.** `price_order` answers `422 action_not_supported` for
  `renew`, `traffic`, `ips` and `change` until the open product decisions (renew price, IP changes on hybrid
  products, the 28-day month — `sp_backend/docs/api-v3/07` §6) are made. Until then: automatic renewal
  (`update_package_settings`, `is-auto-renew`) or the dashboard.
- Cancelling a package that was never activated (refunds the balance): needs a decision on whether an agent may do it.
- `refresh_use_until`: v2 clears `allow_use_until`, but what the user sees from it is unclear; left out until it is.
- The IP-rotation link (`rotate-token`): v2 requires `api-tokens.create`, which OAuth never grants on purpose.
- The proxy list of one change (`changes/{id}/{diffId}/proxies`).

**Not tools, on purpose:** password, email, 2FA, sessions, API keys, social and phone links, account or package
deletion, avatar, account settings, and support tickets (owner decision, 2026-10-06).

**Outside the tool list**
- Publishing: the npm organisation `stableproxy`, the first `npm publish` by hand, then Trusted Publishing
  (`PUBLISHING.md`). Later:
  `server.json` to the MCP Registry, a `.mcpb` bundle.
- A hosted `mcp.stableproxy.com` (connect by URL, sign-in instead of API keys, browser approval of purchases) —
  postponed; the code is kept (`DEPLOYMENT.md`).
- URL elicitation, so a client opens the approval link itself where it supports it.
- An end-to-end run from Claude Code and Claude.ai against dev.
- The skills pack (`stableproxy/skills`).
