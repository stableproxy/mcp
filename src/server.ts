import {Server} from "@modelcontextprotocol/sdk/server/index.js"
import {CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool} from "@modelcontextprotocol/sdk/types.js"
import {type ApiVersion, type Endpoint, findEndpoint, GeneratedTool, MethodRegistry, searchEndpoints, toolAllowed} from "./registry.js"
import {V3Client, V3Result} from "./v3.js"
import type {SignIn} from "./auth.js"
import {PACKAGE_VERSION} from "./client.js"

export const SERVER_NAME = "stableproxy"
export const SERVER_VERSION = PACKAGE_VERSION

const FINAL_STATUSES = ["paid", "failed", "expired"]
const MAX_WAIT_SECONDS = 25
const MAX_TEXT = 60000

const CLAUDE_KEY_REJECTIONS: Record<string, string> = {
	claude_key_pending: "is a Claude key that was never activated",
	claude_key_expired: "is a Claude key that expired before it was first used",
	claude_key_client_mismatch: "is a Claude key that was activated by another client",
}

const WAIT_TOOL: Tool = {
	name: "wait_for_payment",
	title: "Wait for an order to be paid or approved",
	description: "Waits up to 25 seconds for an order to leave awaiting_approval / awaiting_payment and returns its status. Call it again while the status is still pending. Use it after the user was given an approval or payment link.",
	inputSchema: {
		type: "object",
		properties: {
			order_id: {type: "string", description: "The order id from price_order / confirm_order."},
			timeout_seconds: {type: "integer", minimum: 1, maximum: MAX_WAIT_SECONDS},
		},
		required: ["order_id"],
		additionalProperties: false,
	},
	annotations: {readOnlyHint: true, openWorldHint: true},
}

export type Access = {
	abilities(): Promise<string[] | null>;
	ensureSignedIn?(force?: boolean): Promise<SignIn>;
	signOut?(): Promise<void>;
}

const staticAccess = (abilities: string[] | null): Access => ({abilities: async () => abilities})

const SIGN_IN_TOOL: Tool = {
	name: "sign_in",
	title: "Sign in to StableProxy",
	description: "Opens the StableProxy sign-in page in the user's browser and waits until they finish. Use it to switch to another account or to grant more permissions; other tools ask for sign-in on their own when needed.",
	inputSchema: {type: "object", properties: {}, additionalProperties: false},
	annotations: {readOnlyHint: false, openWorldHint: true},
}

const SIGN_OUT_TOOL: Tool = {
	name: "sign_out",
	title: "Sign out of StableProxy",
	description: "Forgets and revokes this computer's StableProxy sign-in. The next tool that needs the account opens the sign-in page again.",
	inputSchema: {type: "object", properties: {}, additionalProperties: false},
	annotations: {readOnlyHint: false, destructiveHint: true, openWorldHint: true},
}

const FIND_TOOL: Tool = {
	name: "find_api_methods",
	title: "Find StableProxy API methods",
	description: "Searches every documented StableProxy API method, v3 and the older v2, for things no dedicated tool covers. Returns the HTTP method, path, a short description and the parameters. Prefer the dedicated tools when one exists; prefer v3 over v2.",
	inputSchema: {
		type: "object",
		properties: {
			query: {type: "string", description: "Words to look for, e.g. \"renew package\" or \"proxy statistics\"."},
			version: {type: "string", enum: ["v2", "v3"], description: "Limit to one API version."},
		},
		required: ["query"],
		additionalProperties: false,
	},
	annotations: {readOnlyHint: true, openWorldHint: true},
}

const CALL_TOOL: Tool = {
	name: "call_api",
	title: "Call a StableProxy API method",
	description: "Calls one documented StableProxy API method found with find_api_methods. Only documented paths are accepted. Read the method first, and get the user's go-ahead before anything that changes their account or spends money.",
	inputSchema: {
		type: "object",
		properties: {
			version: {type: "string", enum: ["v2", "v3"]},
			method: {type: "string", enum: ["GET", "POST", "PUT", "PATCH", "DELETE"]},
			path: {type: "string", description: "The path with its values filled in, without the version, e.g. \"package/view/14800\"."},
			query: {type: "object", additionalProperties: true, description: "Query parameters (GET)."},
			body: {type: "object", additionalProperties: true, description: "JSON body (POST, PUT, PATCH, DELETE)."},
		},
		required: ["version", "method", "path"],
		additionalProperties: false,
	},
	annotations: {readOnlyHint: false, destructiveHint: true, openWorldHint: true},
}

function describeEndpoint(endpoint: Endpoint): string {
	const params = Object.entries(endpoint.params)
		.filter(([key]) => !key.includes("."))
		.map(([key, param]) => `${key}${param.required || param.path ? "" : "?"}`)
	const older = endpoint.replacedBy ? ` (older — newer: ${endpoint.replacedBy})` : ""

	return `[${endpoint.version}] ${endpoint.methods.join("|")} ${endpoint.path} — ${endpoint.name}${older}${endpoint.description ? `\n  ${endpoint.description}` : ""}${params.length ? `\n  params: ${params.join(", ")}` : ""}`
}

function unavailable(apiBase: string, reason: string): string {
	return `The StableProxy API at ${apiBase} could not be reached for its tool list (${reason}). Only sign_in, sign_out, wait_for_payment, find_api_methods and call_api are available. If this is a test setup, check STABLEPROXY_API_URL; otherwise try again in a minute.`
}

function signInNeeded(result: SignIn & {ok: false}): CallToolResult {
	const link = result.url ? ` If no browser window opened, give the user this link: ${result.url}` : ""

	return {content: [{type: "text", text: `The user needs to sign in to StableProxy first. A sign-in page was opened in their browser.${link} When they have finished, call the tool again.`}], isError: true, _meta: {signInUrl: result.url}}
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function annotations(tool: GeneratedTool): Tool["annotations"] {
	if (tool.access === "read") {
		return {title: tool.title, readOnlyHint: true, openWorldHint: true}
	}

	return {
		title: tool.title,
		readOnlyHint: false,
		destructiveHint: tool.access === "spend",
		idempotentHint: tool.access === "spend",
		openWorldHint: true,
	}
}

export function guidance(result: V3Result, orderId?: string): string | null {
	const data = result.body?.data
	const id = data?.id ?? data?.order?.id ?? orderId

	const reason = result.status === 401 ? CLAUDE_KEY_REJECTIONS[result.body?.error?.code] : undefined

	if (reason) {
		return `The StableProxy API key in this MCP server's command ${reason}. Ask the user to create a new key on the Connect Claude page of the StableProxy dashboard, put it in STABLEPROXY_API_KEY in the command that starts this server, and restart it. Retrying with the current key will not help.`
	}

	if (result.status === 401) {
		return "The StableProxy connection is missing or expired. Ask the user to reconnect the StableProxy app."
	}

	if (data?.status === "awaiting_approval" && data?.approval?.url) {
		return `Nothing was charged yet. Ask the user to open this link and confirm the purchase: ${data.approval.url}\nThen call wait_for_payment with order_id "${id}".`
	}

	if (data?.status === "awaiting_payment" && data?.checkout?.url) {
		return `The balance does not cover this order. Ask the user to pay in their browser: ${data.checkout.url}\nThen call wait_for_payment with order_id "${id}".`
	}

	if (data?.status === "paid" && data?.package_id) {
		return `Paid. The new package id is ${data.package_id}.`
	}

	return null
}

export function toResult(result: V3Result, orderId?: string): CallToolResult {
	const json = JSON.stringify(result.body, null, 2) ?? "null"
	const hint = guidance(result, orderId)
	const text = json.length > MAX_TEXT ? `${json.slice(0, MAX_TEXT)}\n…(truncated)` : json

	return {
		content: [{type: "text", text: hint ? `${hint}\n\n${text}` : text}],
		isError: result.status >= 400,
	}
}

export async function callGenerated(client: V3Client, tool: GeneratedTool, args: Record<string, unknown>): Promise<CallToolResult> {
	let path = tool.path
	const rest: Record<string, unknown> = {...args}

	for (const key of tool.pathParams) {
		const value = rest[key]

		if (value === undefined || value === null || value === "") {
			return {content: [{type: "text", text: `Missing required argument "${key}".`}], isError: true}
		}

		path = path.replace(new RegExp(`\\{${key}\\??\\}`), encodeURIComponent(String(value)))
		delete rest[key]
	}

	const headers = tool.access === "spend"
		? {"Idempotency-Key": `mcp-${tool.name}-${tool.pathParams.map(key => String(args[key])).join("-")}`}
		: undefined

	const result = tool.method === "GET"
		? await client.request("GET", path, {query: rest, headers})
		: await client.request(tool.method, path, {body: rest, headers})

	return toResult(result, typeof args.id === "string" ? args.id : undefined)
}

export async function waitForPayment(client: V3Client, args: Record<string, unknown>): Promise<CallToolResult> {
	const orderId = String(args.order_id ?? "")

	if (!orderId) {
		return {content: [{type: "text", text: "Missing required argument \"order_id\"."}], isError: true}
	}

	const limit = Math.min(MAX_WAIT_SECONDS, Math.max(1, Number(args.timeout_seconds) || 20)) * 1000
	const started = Date.now()
	let result = await client.request("GET", `order/view/${encodeURIComponent(orderId)}`)

	while (result.status === 200 && !FINAL_STATUSES.includes(result.body?.data?.order?.status) && Date.now() - started < limit) {
		await sleep(2000)
		result = await client.request("GET", `order/view/${encodeURIComponent(orderId)}`)
	}

	const status = result.body?.data?.order?.status
	const flattened: V3Result = status ? {status: result.status, body: {data: {...result.body.data.order, id: orderId}}} : result
	const still = status && !FINAL_STATUSES.includes(status) ? `Still ${status}. Call wait_for_payment again in a moment.\n\n` : ""
	const base = toResult(flattened, orderId)

	return still ? {...base, content: [{type: "text", text: still + (base.content[0] as {text: string}).text}]} : base
}

export function createServer(client: V3Client, registry: MethodRegistry, access: Access | string[] | null = null): Server {
	const gate: Access = Array.isArray(access) || access === null ? staticAccess(access) : access
	const accountTools = gate.ensureSignedIn ? [SIGN_IN_TOOL, SIGN_OUT_TOOL] : []
	const server = new Server(
		{name: SERVER_NAME, version: SERVER_VERSION},
		{
			capabilities: {tools: {listChanged: true}},
			instructions: "StableProxy proxies. Use get_catalog to see products and prices, price_order to get an exact server price, and confirm_order only after the user agreed to that price. Purchases may need the user's confirmation in the browser: pass the link you get to the user, then call wait_for_payment. Tools that need the user's account open the StableProxy sign-in page in their browser the first time.",
		},
	)

	const apiBase = client.url("").toString().replace(/\/+$/, "")
	let reported: string | null = null

	const loadTools = async (): Promise<{tools: GeneratedTool[], error: string | null}> => {
		try {
			return {tools: await registry.tools(), error: null}
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error)

			if (reported !== reason) {
				reported = reason
				process.stderr.write(`${unavailable(apiBase, reason)}\n`)
			}

			return {tools: [], error: reason}
		}
	}

	const loadEndpoints = async () => {
		try {
			return await registry.endpoints()
		} catch {
			return []
		}
	}

	const signIn = async (force = false): Promise<CallToolResult | null> => {
		if (!gate.ensureSignedIn) {
			return null
		}

		const result = await gate.ensureSignedIn(force)

		if (!result.ok) {
			return signInNeeded(result)
		}

		await server.sendToolListChanged().catch(() => undefined)

		return null
	}

	const callApi = async (args: Record<string, unknown>): Promise<CallToolResult> => {
		const version = args.version === "v2" ? "v2" : "v3" as ApiVersion
		const method = String(args.method ?? "GET").toUpperCase()
		const path = String(args.path ?? "").replace(/^\/+/, "").replace(/^v[23]\//, "")
		const endpoint = findEndpoint(await loadEndpoints(), version, method, path)

		if (!endpoint) {
			return {content: [{type: "text", text: `${method} ${version}/${path} is not a documented StableProxy API method. Look it up with find_api_methods.`}], isError: true}
		}

		if (endpoint.auth) {
			const blocked = await signIn()

			if (blocked) {
				return blocked
			}
		}

		const spend = version === "v3" && method !== "GET" && (await loadTools()).tools.some(tool => tool.access === "spend" && tool.path === endpoint.path)
		const headers = spend ? {"Idempotency-Key": `mcp-call-${path.replace(/[^\w-]/g, "-")}`} : undefined
		const query = method === "GET" && args.query && typeof args.query === "object" ? args.query as Record<string, unknown> : undefined
		const body = method !== "GET" ? (args.body && typeof args.body === "object" ? args.body : {}) : undefined
		const result = await client.request(method, path, {version, query, body, headers})

		if (version === "v2" && result.status === 401 && gate.ensureSignedIn) {
			return {content: [{type: "text", text: "The StableProxy API refused this v2 method for a browser sign-in: v2 accepts API keys only. Use the v3 method or a dedicated tool instead, or ask the user to run the server with STABLEPROXY_API_KEY."}], isError: true}
		}

		const base = toResult(result, typeof (args.body as {id?: unknown} | undefined)?.id === "string" ? String((args.body as {id: string}).id) : undefined)
		const note = endpoint.replacedBy ? `Note: this v2 method has a newer v3 version: ${endpoint.replacedBy}.\n\n` : ""

		return note ? {...base, content: [{type: "text", text: note + (base.content[0] as {text: string}).text}]} : base
	}

	server.setRequestHandler(ListToolsRequestSchema, async () => {
		const abilities = await gate.abilities()
		const loaded = await loadTools()
		const tools = loaded.tools.filter(tool => toolAllowed(tool, abilities))
		const status: Tool[] = loaded.error ? [{
			name: "stableproxy_status",
			title: "Why StableProxy tools are missing",
			description: unavailable(apiBase, loaded.error),
			inputSchema: {type: "object", properties: {}, additionalProperties: false},
			annotations: {readOnlyHint: true},
		}] : []

		return {
			tools: [
				...status,
				...tools.map(tool => ({name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema, annotations: annotations(tool)})),
				WAIT_TOOL,
				FIND_TOOL,
				CALL_TOOL,
				...accountTools,
			],
		}
	})

	server.setRequestHandler(CallToolRequestSchema, async request => {
		const args = (request.params.arguments ?? {}) as Record<string, unknown>

		if (request.params.name === SIGN_IN_TOOL.name && gate.ensureSignedIn) {
			return (await signIn(true)) ?? {content: [{type: "text", text: "Signed in to StableProxy."}]}
		}

		if (request.params.name === SIGN_OUT_TOOL.name && gate.signOut) {
			await gate.signOut()
			await server.sendToolListChanged().catch(() => undefined)
			return {content: [{type: "text", text: "Signed out of StableProxy on this computer."}]}
		}

		if (request.params.name === FIND_TOOL.name) {
			const version = args.version === "v2" || args.version === "v3" ? args.version : undefined
			const found = searchEndpoints(await loadEndpoints(), String(args.query ?? ""), version)

			return {content: [{type: "text", text: found.length ? found.map(describeEndpoint).join("\n\n") : "No documented StableProxy API method matches. Try other words."}]}
		}

		if (request.params.name === CALL_TOOL.name) {
			return callApi(args)
		}

		if (request.params.name === WAIT_TOOL.name) {
			return (await signIn()) ?? waitForPayment(client, args)
		}

		const loaded = await loadTools()

		if (request.params.name === "stableproxy_status" || loaded.error) {
			return {content: [{type: "text", text: loaded.error ? unavailable(apiBase, loaded.error) : `The StableProxy API at ${apiBase} is reachable and all tools are loaded.`}], isError: Boolean(loaded.error)}
		}

		const tool = loaded.tools.find(candidate => candidate.name === request.params.name)

		if (!tool) {
			return {content: [{type: "text", text: `Unknown tool "${request.params.name}".`}], isError: true}
		}

		if (tool.auth || tool.access === "spend") {
			const blocked = await signIn()

			if (blocked) {
				return blocked
			}
		}

		if (!toolAllowed(tool, await gate.abilities())) {
			return {content: [{type: "text", text: `This connection is not allowed to use ${tool.name} (needs ${tool.abilities.join(", ")}). Ask the user to call sign_in again and allow it, or to use a key that has it.`}], isError: true}
		}

		return callGenerated(client, tool, args)
	})

	return server
}
