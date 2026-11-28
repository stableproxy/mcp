import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtemp, readFile, stat, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {MCP_CLIENT_ID, OAuthSession} from "../src/auth.js"
import {CLIENT_ID} from "../src/client.js"
import {V3Client} from "../src/v3.js"

const API = "https://api.test"

function fakeApi() {
	const calls: string[] = []
	const clients: (string | null)[] = []
	let issued = 0

	const fetchImpl = async (input: string | URL, init?: RequestInit): Promise<Response> => {
		const url = new URL(String(input))
		const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}})
		const form = new URLSearchParams(String(init?.body ?? ""))
		clients.push(new Headers(init?.headers).get("x-stableproxy-client"))
		calls.push(`${init?.method ?? "GET"} ${url.pathname}${form.get("grant_type") ? ` ${form.get("grant_type")}` : ""}`)

		if (url.pathname === "/v3/oauth/register") return reply(201, {client_id: "client-1"})
		if (url.pathname === "/v3/oauth/token" && form.get("grant_type") === "authorization_code") {
			return form.get("code") === "good-code" && form.get("code_verifier") ? reply(200, {access_token: `access-${++issued}`, refresh_token: "refresh-1", expires_in: 3600}) : reply(400, {error: "invalid_grant"})
		}
		if (url.pathname === "/v3/oauth/token" && form.get("grant_type") === "refresh_token") return reply(200, {access_token: `access-${++issued}`, refresh_token: "refresh-2", expires_in: 3600})
		if (url.pathname === "/v3/oauth/revoke") return reply(200, {})
		if (url.pathname === "/v3/oauth/token-info") return reply(200, {data: {abilities: ["user.read"]}})
		if (url.pathname === "/v3/account/view") {
			const auth = new Headers(init?.headers).get("authorization")
			return auth?.startsWith("Bearer access-") ? reply(200, {data: {id: 7}}) : reply(401, {error: {code: "unauthenticated"}})
		}

		return reply(404, {})
	}

	return {fetchImpl, calls, clients}
}

const consent = (code: string) => (authorizeUrl: string) => {
	const params = new URL(authorizeUrl).searchParams
	const back = new URL(params.get("redirect_uri")!)
	back.searchParams.set("code", code)
	back.searchParams.set("state", params.get("state")!)
	setTimeout(() => fetch(back).catch(() => undefined), 20)
}

const tempFile = async () => join(await mkdtemp(join(tmpdir(), "sp-mcp-")), "mcp-auth.json")

test("the first account call opens the browser, and the sign-in is kept for the next ones", async () => {
	const file = await tempFile()
	const {fetchImpl, calls} = fakeApi()
	const opened: string[] = []
	const session = new OAuthSession(API, file, url => {
		opened.push(url)
		consent("good-code")(url)
	}, fetchImpl, 5000)

	assert.equal(await session.signedIn(), false)
	assert.deepEqual(await session.ensureSignedIn(), {ok: true})

	const authorize = new URL(opened[0])
	assert.equal(authorize.pathname, "/v3/oauth/authorize")
	assert.equal(authorize.searchParams.get("code_challenge_method"), "S256")
	assert.match(authorize.searchParams.get("redirect_uri")!, /^http:\/\/127\.0\.0\.1:\d+\/callback$/)
	assert.match(authorize.searchParams.get("scope")!, /offline_access/)

	const client = new V3Client(API, session, fetchImpl)
	assert.equal((await client.request("GET", "account/view")).body.data.id, 7)
	assert.deepEqual(await session.ensureSignedIn(), {ok: true})
	assert.equal(opened.length, 1)
	assert.deepEqual(await session.abilities(), ["user.read"])
	assert.equal(authorize.searchParams.get("client_id"), MCP_CLIENT_ID)
	assert.equal(calls.filter(call => call === "POST /v3/oauth/register").length, 0)
	assert.equal(JSON.parse(await readFile(file, "utf8"))[API].client_id, MCP_CLIENT_ID)
	assert.equal((await stat(file)).mode & 0o777, 0o600)
})

test("every OAuth-mode request, sign-in included, names the MCP client", async () => {
	const file = await tempFile()
	const {fetchImpl, calls, clients} = fakeApi()
	const session = new OAuthSession(API, file, consent("good-code"), fetchImpl, 5000)

	assert.deepEqual(await session.ensureSignedIn(), {ok: true})
	await new V3Client(API, session, fetchImpl).request("GET", "account/view")
	await session.abilities()
	await session.signOut()

	assert.ok(calls.includes("POST /v3/oauth/token authorization_code"))
	assert.ok(calls.includes("GET /v3/account/view"))
	assert.ok(calls.includes("POST /v3/oauth/revoke"))
	assert.ok(clients.length >= 4)
	assert.deepEqual(new Set(clients), new Set([CLIENT_ID]))
})

test("an expired access token is renewed with the refresh token, without the browser", async () => {
	const file = await tempFile()
	const {fetchImpl, calls} = fakeApi()
	await writeFile(file, JSON.stringify({[API]: {client_id: "client-1", access_token: "old", refresh_token: "refresh-1", expires_at: Date.now() - 1000}}))
	const session = new OAuthSession(API, file, () => assert.fail("must not open a browser"), fetchImpl, 1000)

	assert.equal(await session.token(), "access-1")
	assert.ok(calls.includes("POST /v3/oauth/token refresh_token"))
	assert.equal(JSON.parse(await readFile(file, "utf8"))[API].refresh_token, "refresh-2")
})

test("a cancelled sign-in reports the link instead of hanging, and sign-out forgets everything", async () => {
	const file = await tempFile()
	const {fetchImpl} = fakeApi()
	const cancelled = new OAuthSession(API, file, consent("bad-code"), fetchImpl, 2000)

	const result = await cancelled.ensureSignedIn()
	assert.equal(result.ok, false)

	const pending = new OAuthSession(API, await tempFile(), () => undefined, fetchImpl, 50)
	const waiting = await pending.ensureSignedIn()
	assert.equal(waiting.ok, false)
	assert.match(waiting.ok ? "" : waiting.url ?? "", /\/v3\/oauth\/authorize\?/)

	const signedIn = new OAuthSession(API, file, consent("good-code"), fetchImpl, 5000)
	assert.deepEqual(await signedIn.ensureSignedIn(), {ok: true})
	await signedIn.signOut()
	assert.equal(await signedIn.signedIn(), false)
	const left = JSON.parse(await readFile(file, "utf8"))[API]
	assert.equal(left.access_token, undefined)
	assert.equal(left.refresh_token, undefined)
})

test("a finished sign-in notifies listeners, so the server can refresh its tool list", async () => {
	const {fetchImpl} = fakeApi()
	let notified = 0
	const session = new OAuthSession(API, await tempFile(), consent("good-code"), fetchImpl, 5000)
	session.onSignIn(() => notified++)

	assert.deepEqual(await session.ensureSignedIn(), {ok: true})
	assert.equal(notified, 1)
})
