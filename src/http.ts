import {createHash} from "node:crypto"
import {createServer as createHttpServer, type IncomingMessage, type Server as HttpServer, type ServerResponse} from "node:http"
import {StreamableHTTPServerTransport} from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import {Config, loadConfig} from "./config.js"
import {MethodRegistry} from "./registry.js"
import {createServer} from "./server.js"
import {abilitiesOf, FetchLike, V3Client} from "./v3.js"

const MCP_PATHS = ["/", "/mcp"]
const METADATA_PATH = "/.well-known/oauth-protected-resource"
const MAX_BODY_BYTES = 1024 * 1024
const SCOPES = ["account:read", "packages:read", "orders:create", "payments:create", "offline_access"]

type TokenCache = Map<string, {until: number, abilities: string[] | null}>

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
	res.writeHead(status, {"Content-Type": "application/json", "Cache-Control": "no-store", ...headers})
	res.end(JSON.stringify(body))
}

function readBody(req: IncomingMessage): Promise<string> {
	return new Promise((resolve, reject) => {
		let size = 0
		const chunks: Buffer[] = []

		req.on("data", (chunk: Buffer) => {
			size += chunk.length

			if (size > MAX_BODY_BYTES) {
				reject(new Error("too_large"))
				req.destroy()
				return
			}

			chunks.push(chunk)
		})
		req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
		req.on("error", reject)
	})
}

export function protectedResourceMetadata(config: Config) {
	return {
		resource: config.publicUrl,
		authorization_servers: [config.apiBase],
		bearer_methods_supported: ["header"],
		scopes_supported: SCOPES,
		resource_name: "StableProxy",
		resource_documentation: `${config.dashboardUrl}/mcp`,
	}
}

function bearer(req: IncomingMessage): string | null {
	const header = req.headers.authorization || ""
	const match = /^Bearer\s+(.+)$/i.exec(header)

	return match ? match[1].trim() : null
}

function wantsHtml(req: IncomingMessage): boolean {
	const accept = String(req.headers.accept || "")

	return accept.includes("text/html") && !accept.includes("text/event-stream")
}

async function tokenAbilities(base: V3Client, token: string, cache: TokenCache, ttlMs: number): Promise<{abilities: string[] | null} | null> {
	const key = createHash("sha256").update(token).digest("hex")
	const hit = cache.get(key)

	if (hit && hit.until > Date.now()) {
		return {abilities: hit.abilities}
	}

	const result = await base.withToken(token).request("GET", "oauth/token-info")

	if (result.status !== 200) {
		cache.delete(key)
		return null
	}

	const abilities = abilitiesOf(result.body)
	cache.set(key, {until: Date.now() + ttlMs, abilities})

	return {abilities}
}

export function createApp(config: Config = loadConfig(), fetchImpl: FetchLike = fetch): HttpServer {
	const base = new V3Client(config.apiBase, null, fetchImpl)
	const registry = new MethodRegistry(base, config.methodsTtlMs)
	const tokens: TokenCache = new Map()
	const challenge = `Bearer resource_metadata="${config.publicUrl}${METADATA_PATH}"`

	return createHttpServer(async (req, res) => {
		try {
			const path = new URL(req.url || "/", "http://localhost").pathname

			if (req.method === "GET" && path.startsWith(METADATA_PATH)) {
				return json(res, 200, protectedResourceMetadata(config), {"Access-Control-Allow-Origin": "*"})
			}

			if (req.method === "GET" && path === "/health") {
				return json(res, 200, {ok: true})
			}

			if (req.method === "OPTIONS") {
				res.writeHead(204, {
					"Access-Control-Allow-Origin": "*",
					"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
					"Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version",
				})
				return res.end()
			}

			if (!MCP_PATHS.includes(path)) {
				return json(res, 404, {error: "not_found"})
			}

			if (req.method === "GET" && wantsHtml(req)) {
				res.writeHead(302, {Location: `${config.dashboardUrl}/mcp`})
				return res.end()
			}

			if (req.method !== "POST") {
				return json(res, 405, {error: "method_not_allowed"}, {Allow: "POST"})
			}

			const token = bearer(req)
			const access = token ? await tokenAbilities(base, token, tokens, config.tokenCacheMs) : null

			if (!token || !access) {
				return json(res, 401, {error: "invalid_token"}, {"WWW-Authenticate": challenge})
			}

			let body: unknown

			try {
				body = JSON.parse(await readBody(req))
			} catch {
				return json(res, 400, {jsonrpc: "2.0", error: {code: -32700, message: "Parse error"}, id: null})
			}

			const server = createServer(base.withToken(token), registry, access.abilities)
			const transport = new StreamableHTTPServerTransport({sessionIdGenerator: undefined, enableJsonResponse: true})

			res.on("close", () => {
				transport.close().catch(() => undefined)
				server.close().catch(() => undefined)
			})

			await server.connect(transport)
			await transport.handleRequest(req, res, body)
		} catch {
			if (!res.headersSent) {
				json(res, 500, {jsonrpc: "2.0", error: {code: -32603, message: "Internal error"}, id: null})
			}
		}
	})
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const config = loadConfig()
	createApp(config).listen(config.port, () => {
		process.stdout.write(`StableProxy MCP listening on :${config.port} (API ${config.apiBase})\n`)
	})
}
