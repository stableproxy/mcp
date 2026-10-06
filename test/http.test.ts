import {test, before, after} from "node:test"
import assert from "node:assert/strict"
import type {AddressInfo} from "node:net"
import type {Server} from "node:http"
import {createApp} from "../src/http.js"
import {loadConfig} from "../src/config.js"
import {METHODS} from "./fixtures.js"

const calls: {url: string, auth: string | null, idem: string | null, body: unknown}[] = []

const fakeApi = async (input: string | URL, init?: RequestInit): Promise<Response> => {
	const url = new URL(String(input))
	const headers = new Headers(init?.headers)
	calls.push({url: url.pathname + url.search, auth: headers.get("authorization"), idem: headers.get("idempotency-key"), body: init?.body ? JSON.parse(String(init.body)) : null})
	const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}})

	if (url.pathname === "/v3/api/methods") return reply(200, {data: {methods: METHODS}})
	if (url.pathname === "/v2/api/methods") return reply(200, {data: {methods: [{url: "v2/package/view/{id}", path: "package/view/{id}", methods: ["GET"], name: "Get package", description: "Old package view", params: {id: {required: true, path: true}}, auth: ["sanctum"], deprecated: true, replaced_by: "v3/package/view/{id}"}]}})
	if (url.pathname === "/v2/package/view/42") return reply(200, {data: {id: 42}})
	if (url.pathname === "/v3/oauth/token-info" && headers.get("authorization") === "Bearer limited") return reply(200, {data: {user_id: 1, abilities: ["user.read"]}})
	if (url.pathname === "/v3/oauth/token-info") return headers.get("authorization") === "Bearer good" ? reply(200, {data: {user_id: 1}}) : reply(401, {error: {code: "unauthenticated"}})
	if (url.pathname === "/v3/catalog/countries/shared") return reply(200, {data: {countries: [{code: "UA"}]}})
	if (url.pathname === "/v3/order/confirm/abc") return reply(202, {data: {id: "abc", status: "awaiting_approval", approval: {url: "https://app.test/order/approve/abc?t=x"}}})
	if (url.pathname === "/v3/order/view/abc") return reply(200, {data: {order: {id: "abc", status: "paid", package_id: 7}}})

	return reply(404, {error: {code: "not_found"}})
}

let server: Server
let base = ""

before(async () => {
	server = createApp({...loadConfig({}), apiBase: "https://api.test", publicUrl: "https://mcp.test", dashboardUrl: "https://app.test"}, fakeApi)
	await new Promise<void>(resolve => server.listen(0, resolve))
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

after(() => new Promise<void>(resolve => server.close(() => resolve())))

const rpc = (method: string, params: unknown, token = "good") => fetch(`${base}/`, {
	method: "POST",
	headers: {"Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}`},
	body: JSON.stringify({jsonrpc: "2.0", id: 1, method, params}),
})

test("protected resource metadata points at the StableProxy authorization server", async () => {
	const body = await (await fetch(`${base}/.well-known/oauth-protected-resource`)).json()

	assert.equal(body.resource, "https://mcp.test")
	assert.deepEqual(body.authorization_servers, ["https://api.test"])
})

test("a browser visit is sent to the dashboard /mcp page", async () => {
	const response = await fetch(`${base}/`, {headers: {Accept: "text/html"}, redirect: "manual"})

	assert.equal(response.status, 302)
	assert.equal(response.headers.get("location"), "https://app.test/mcp")
})

test("no or a bad token gets a 401 with the resource metadata challenge", async () => {
	for (const token of ["", "bad"]) {
		const response = await rpc("tools/list", {}, token)

		assert.equal(response.status, 401)
		assert.match(response.headers.get("www-authenticate") || "", /resource_metadata="https:\/\/mcp\.test\/\.well-known\/oauth-protected-resource"/)
	}
})

test("tools/list returns the generated tools plus wait_for_payment, with spend hints", async () => {
	const body = await (await rpc("tools/list", {})).json()
	const tools = body.result.tools as {name: string, annotations?: Record<string, boolean>}[]

	assert.deepEqual(tools.map(tool => tool.name), ["get_catalog", "list_countries", "price_order", "confirm_order", "wait_for_payment", "find_api_methods", "call_api"])
	assert.equal(tools.find(tool => tool.name === "confirm_order")?.annotations?.destructiveHint, true)
	assert.equal(tools.find(tool => tool.name === "get_catalog")?.annotations?.readOnlyHint, true)
})

test("a tool call forwards the user's token and fills path parameters", async () => {
	const body = await (await rpc("tools/call", {name: "list_countries", arguments: {product: "shared", geo_service: "ipinfo"}})).json()
	const call = calls.find(entry => entry.url.startsWith("/v3/catalog/countries/shared"))

	assert.equal(call?.url, "/v3/catalog/countries/shared?geo_service=ipinfo")
	assert.equal(call?.auth, "Bearer good")
	assert.equal(body.result.isError, false)
})

test("a held purchase tells the agent to hand the link to the user, with a stable idempotency key", async () => {
	const body = await (await rpc("tools/call", {name: "confirm_order", arguments: {id: "abc"}})).json()
	const call = calls.find(entry => entry.url === "/v3/order/confirm/abc")

	assert.equal(call?.idem, "mcp-confirm_order-abc")
	assert.match(body.result.content[0].text, /open this link and confirm the purchase: https:\/\/app\.test\/order\/approve\/abc\?t=x/)
	assert.match(body.result.content[0].text, /wait_for_payment/)
})

test("wait_for_payment returns as soon as the order is paid", async () => {
	const body = await (await rpc("tools/call", {name: "wait_for_payment", arguments: {order_id: "abc"}})).json()

	assert.match(body.result.content[0].text, /Paid\. The new package id is 7\./)
})

test("a token only sees the tools its abilities allow, and is told why when it calls another", async () => {
	const tools = (await (await rpc("tools/list", {}, "limited")).json()).result.tools.map((tool: {name: string}) => tool.name)
	assert.equal(tools.includes("confirm_order"), false)
	assert.equal(tools.includes("get_catalog"), true)
	assert.equal(tools.includes("wait_for_payment"), true)

	const body = await (await rpc("tools/call", {name: "confirm_order", arguments: {id: "abc"}}, "limited")).json()
	assert.equal(body.result.isError, true)
	assert.match(body.result.content[0].text, /not allowed to use confirm_order/)
})

test("find_api_methods searches v2 and v3, and call_api reaches a documented v2 method", async () => {
	const found = await (await rpc("tools/call", {name: "find_api_methods", arguments: {query: "package"}})).json()
	assert.match(found.result.content[0].text, /\[v2\] GET package\/view\/\{id\} — Get package \(older — newer: v3\/package\/view\/\{id\}\)/)

	const called = await (await rpc("tools/call", {name: "call_api", arguments: {version: "v2", method: "GET", path: "package/view/42"}})).json()
	assert.notEqual(called.result.isError, true)
	assert.match(called.result.content[0].text, /"id": 42/)
	assert.match(called.result.content[0].text, /newer v3 version: v3\/package\/view\/\{id\}/)
	assert.equal(calls.at(-1)?.url, "/v2/package/view/42")

	const refused = await (await rpc("tools/call", {name: "call_api", arguments: {version: "v2", method: "GET", path: "admin/users"}})).json()
	assert.equal(refused.result.isError, true)
	assert.match(refused.result.content[0].text, /not a documented StableProxy API method/)
})
