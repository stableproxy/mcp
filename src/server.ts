import {Server} from "@modelcontextprotocol/sdk/server/index.js"
import {CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool} from "@modelcontextprotocol/sdk/types.js"
import {GeneratedTool, MethodRegistry, toolAllowed} from "./registry.js"
import {V3Client, V3Result} from "./v3.js"

export const SERVER_NAME = "stableproxy"
export const SERVER_VERSION = "0.1.0"

const FINAL_STATUSES = ["paid", "failed", "expired"]
const MAX_WAIT_SECONDS = 25
const MAX_TEXT = 60000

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

export function createServer(client: V3Client, registry: MethodRegistry, abilities: string[] | null = null): Server {
	const server = new Server(
		{name: SERVER_NAME, version: SERVER_VERSION},
		{
			capabilities: {tools: {}},
			instructions: "StableProxy proxies. Use get_catalog to see products and prices, price_order to get an exact server price, and confirm_order only after the user agreed to that price. Purchases may need the user's confirmation in the browser: pass the link you get to the user, then call wait_for_payment.",
		},
	)

	server.setRequestHandler(ListToolsRequestSchema, async () => {
		const tools = (await registry.tools()).filter(tool => toolAllowed(tool, abilities))

		return {
			tools: [
				...tools.map(tool => ({name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema, annotations: annotations(tool)})),
				WAIT_TOOL,
			],
		}
	})

	server.setRequestHandler(CallToolRequestSchema, async request => {
		const args = (request.params.arguments ?? {}) as Record<string, unknown>

		if (request.params.name === WAIT_TOOL.name) {
			return waitForPayment(client, args)
		}

		const tool = (await registry.tools()).find(candidate => candidate.name === request.params.name)

		if (!tool) {
			return {content: [{type: "text", text: `Unknown tool "${request.params.name}".`}], isError: true}
		}

		if (!toolAllowed(tool, abilities)) {
			return {content: [{type: "text", text: `This connection is not allowed to use ${tool.name} (needs ${tool.abilities.join(", ")}). Ask the user to reconnect StableProxy and allow it.`}], isError: true}
		}

		return callGenerated(client, tool, args)
	})

	return server
}
