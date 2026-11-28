import {test} from "node:test"
import assert from "node:assert/strict"
import {CLIENT_ID} from "../src/client.js"
import {callGenerated, waitForPayment} from "../src/server.js"
import {toolsFromMethods} from "../src/registry.js"
import {V3Client} from "../src/v3.js"
import {METHODS} from "./fixtures.js"

const pkg = await import("../package.json", {with: {type: "json"}})

function recorder(status = 200, body: unknown = {data: {}}) {
	const seen: Headers[] = []
	const fetchImpl = async (_input: string | URL, init?: RequestInit) => {
		seen.push(new Headers(init?.headers))
		return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}})
	}

	return {seen, fetchImpl}
}

const catalog = toolsFromMethods(METHODS).find(tool => tool.name === "get_catalog")!
const confirm = toolsFromMethods(METHODS).find(tool => tool.name === "confirm_order")!

test("the client id is stableproxy-mcp with the package version", () => {
	assert.equal(CLIENT_ID, `stableproxy-mcp/${pkg.default.version}`)
})

test("API-key mode sends the client header with the key on every request", async () => {
	const {seen, fetchImpl} = recorder()
	const client = new V3Client("https://api.test", "sp-key", fetchImpl)

	await client.request("GET", "oauth/token-info")
	await client.request("POST", "order/create", {body: {action: "price"}, headers: {"Idempotency-Key": "x"}})
	await client.request("GET", "package/list", {version: "v2"})

	assert.equal(seen.length, 3)
	for (const headers of seen) {
		assert.equal(headers.get("x-stableproxy-client"), CLIENT_ID)
		assert.equal(headers.get("authorization"), "Bearer sp-key")
	}
})

test("a request without a token still names the client", async () => {
	const {seen, fetchImpl} = recorder()

	await new V3Client("https://api.test", null, fetchImpl).request("GET", "api/methods")

	assert.equal(seen[0].get("x-stableproxy-client"), CLIENT_ID)
})

for (const code of ["claude_key_pending", "claude_key_expired", "claude_key_client_mismatch"]) {
	test(`a 401 ${code} tells the user to make a new key on Connect Claude, without retrying`, async () => {
		const {seen, fetchImpl} = recorder(401, {error: {code, message: "Rejected.", details: {}}})
		const result = await callGenerated(new V3Client("https://api.test", "sp-key", fetchImpl), catalog, {})
		const text = (result.content[0] as {text: string}).text

		assert.equal(result.isError, true)
		assert.equal(seen.length, 1)
		assert.match(text, /Connect Claude page of the StableProxy dashboard/)
		assert.match(text, /STABLEPROXY_API_KEY/)
		assert.doesNotMatch(text, /reconnect the StableProxy app/)
	})
}

test("any other 401 keeps the reconnect hint", async () => {
	const {fetchImpl} = recorder(401, {error: {code: "unauthenticated"}})
	const result = await callGenerated(new V3Client("https://api.test", "sp-key", fetchImpl), catalog, {})

	assert.match((result.content[0] as {text: string}).text, /reconnect the StableProxy app/)
	assert.doesNotMatch((result.content[0] as {text: string}).text, /Connect Claude/)
})

test("a Claude-key purchase held for approval gives Claude the link, not an error, like OAuth", async () => {
	const seen: {url: string, headers: Headers}[] = []
	let status = "awaiting_approval"
	const fetchImpl = async (input: string | URL, init?: RequestInit) => {
		const url = new URL(String(input)).pathname
		seen.push({url, headers: new Headers(init?.headers)})
		const reply = (code: number, body: unknown) => new Response(JSON.stringify(body), {status: code, headers: {"Content-Type": "application/json"}})

		if (url === "/v3/order/confirm/abc") return reply(202, {data: {id: "abc", status: "awaiting_approval", approval: {url: "https://app.test/order/approve/abc?t=x"}}})
		if (url === "/v3/order/view/abc") return reply(200, {data: {order: {status, package_id: status === "paid" ? 7 : null}}})

		return reply(404, {})
	}
	const client = new V3Client("https://api.test", "sp-claude-key", fetchImpl)

	const held = await callGenerated(client, confirm, {id: "abc"})
	const text = (held.content[0] as {text: string}).text

	assert.equal(held.isError, false)
	assert.match(text, /Nothing was charged yet\. Ask the user to open this link and confirm the purchase: https:\/\/app\.test\/order\/approve\/abc\?t=x/)
	assert.match(text, /wait_for_payment with order_id "abc"/)
	assert.equal(seen[0].headers.get("idempotency-key"), "mcp-confirm_order-abc")
	assert.equal(seen[0].headers.get("authorization"), "Bearer sp-claude-key")
	assert.equal(seen[0].headers.get("x-stableproxy-client"), CLIENT_ID)

	status = "paid"
	const paid = await waitForPayment(client, {order_id: "abc", timeout_seconds: 1})

	assert.equal(paid.isError, false)
	assert.match((paid.content[0] as {text: string}).text, /Paid\. The new package id is 7\./)
})
