import {spawn} from "node:child_process"
import {createHash, randomBytes} from "node:crypto"
import {mkdir, readFile, rm, writeFile} from "node:fs/promises"
import {createServer, type Server} from "node:http"
import {homedir} from "node:os"
import {dirname, join} from "node:path"
import {abilitiesOf, type FetchLike, type TokenSource, V3Client} from "./v3.js"

export const SCOPES = "account:read account:manage packages:read packages:manage proxies:manage orders:create payments:create promos:manage referrals:manage offline_access"

const CLIENT_NAME = "StableProxy MCP (npx)"
const REFRESH_EARLY_MS = 60_000
const ABILITIES_TTL_MS = 60_000

type Stored = {
	client_id?: string;
	access_token?: string;
	refresh_token?: string;
	expires_at?: number;
}

type Login = {url: string, done: Promise<boolean>}

export type SignIn = {ok: true} | {ok: false, url: string | null, reason: string}

export type BrowserOpener = (url: string) => void

export function configFile(env: NodeJS.ProcessEnv = process.env): string {
	const base = env.STABLEPROXY_CONFIG_DIR
		|| (process.platform === "win32" && env.APPDATA ? join(env.APPDATA, "StableProxy") : join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "stableproxy"))

	return join(base, "mcp-auth.json")
}

export const openInBrowser: BrowserOpener = url => {
	const [command, args] = process.platform === "darwin"
		? ["open", [url]]
		: process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]]

	try {
		spawn(command, args, {detached: true, stdio: "ignore"}).on("error", () => undefined).unref()
	} catch {
		return
	}
}

const base64url = (buffer: Buffer) => buffer.toString("base64url")

export class OAuthSession implements TokenSource {
	private login: Login | null = null
	private refreshing: Promise<string | null> | null = null
	private abilitiesCache: {at: number, abilities: string[] | null} | null = null
	private readonly signInListeners: Array<() => void> = []
	private readonly api: V3Client

	constructor(
		private readonly apiBase: string,
		private readonly file: string = configFile(),
		private readonly openBrowser: BrowserOpener = openInBrowser,
		private readonly fetchImpl: FetchLike = fetch,
		private readonly waitMs: number = 120_000,
	) {
		this.api = new V3Client(apiBase, null, fetchImpl)
	}

	async token(): Promise<string | null> {
		const stored = await this.read()

		if (!stored.access_token) {
			return null
		}

		if (stored.expires_at && stored.expires_at - REFRESH_EARLY_MS < Date.now()) {
			return this.refresh()
		}

		return stored.access_token
	}

	async invalid(): Promise<void> {
		const stored = await this.read()
		await this.write({...stored, access_token: undefined, expires_at: undefined})
		this.abilitiesCache = null
	}

	async signedIn(): Promise<boolean> {
		return (await this.token()) !== null
	}

	async abilities(): Promise<string[] | null> {
		if (this.abilitiesCache && Date.now() - this.abilitiesCache.at < ABILITIES_TTL_MS) {
			return this.abilitiesCache.abilities
		}

		const token = await this.token()
		const abilities = token ? abilitiesOf((await this.api.withToken(token).request("GET", "oauth/token-info")).body) : null
		this.abilitiesCache = {at: Date.now(), abilities}

		return abilities
	}

	async ensureSignedIn(force = false): Promise<SignIn> {
		if (!force && await this.signedIn()) {
			return {ok: true}
		}

		const login = await this.startLogin()

		if (!login) {
			return {ok: false, url: null, reason: "StableProxy sign-in could not be started."}
		}

		let timer: ReturnType<typeof setTimeout> | undefined
		const finished = await Promise.race([login.done, new Promise<false>(resolve => {
			timer = setTimeout(() => resolve(false), this.waitMs)
		})])
		clearTimeout(timer)

		return finished ? {ok: true} : {ok: false, url: login.url, reason: "Sign-in was not finished yet."}
	}

	onSignIn(listener: () => void): void {
		this.signInListeners.push(listener)
	}

	async signOut(): Promise<void> {
		const stored = await this.read()

		for (const token of [stored.refresh_token, stored.access_token]) {
			if (token && stored.client_id) {
				await this.form("revoke", {token, client_id: stored.client_id}).catch(() => undefined)
			}
		}

		await this.write({})
		this.abilitiesCache = null
	}

	private async startLogin(): Promise<Login | null> {
		if (this.login) {
			return this.login
		}

		const verifier = base64url(randomBytes(32))
		const challenge = base64url(createHash("sha256").update(verifier).digest())
		const state = base64url(randomBytes(16))
		const server = createServer()

		await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
		server.unref()

		const port = (server.address() as {port: number}).port
		const redirectUri = `http://127.0.0.1:${port}/callback`
		const clientId = await this.clientId()

		if (!clientId) {
			server.close()
			return null
		}

		const url = new URL(`${this.apiBase}/v3/oauth/authorize`)
		url.search = new URLSearchParams({
			response_type: "code",
			client_id: clientId,
			redirect_uri: redirectUri,
			scope: SCOPES,
			state,
			code_challenge: challenge,
			code_challenge_method: "S256",
		}).toString()

		const done = this.awaitCallback(server, state).then(async code => {
			if (!code) {
				return false
			}

			const result = await this.form("token", {grant_type: "authorization_code", client_id: clientId, code, redirect_uri: redirectUri, code_verifier: verifier})
			const saved = await this.saveTokens(result)

			if (saved) {
				this.signInListeners.forEach(listener => listener())
			}

			return saved
		}).catch(() => false).finally(() => {
			server.close()
			this.login = null
		})

		this.login = {url: url.toString(), done}
		this.openBrowser(this.login.url)

		return this.login
	}

	private awaitCallback(server: Server, state: string): Promise<string | null> {
		return new Promise(resolve => {
			const timer = setTimeout(() => resolve(null), 15 * 60_000)
			timer.unref()

			server.on("request", (req, res) => {
				const url = new URL(req.url || "/", "http://127.0.0.1")

				if (url.pathname !== "/callback") {
					res.writeHead(404).end()
					return
				}

				const code = url.searchParams.get("state") === state ? url.searchParams.get("code") : null
				res.writeHead(200, {"Content-Type": "text/html; charset=utf-8"})
				res.end(page(code ? "You are signed in to StableProxy. You can close this tab and go back to your assistant." : "StableProxy sign-in was cancelled or failed. Ask your assistant to try again."))
				clearTimeout(timer)
				resolve(code)
			})
		})
	}

	private async refresh(): Promise<string | null> {
		if (this.refreshing) {
			return this.refreshing
		}

		this.refreshing = (async () => {
			const stored = await this.read()

			if (!stored.refresh_token || !stored.client_id) {
				await this.invalid()
				return null
			}

			const result = await this.form("token", {grant_type: "refresh_token", client_id: stored.client_id, refresh_token: stored.refresh_token})

			if (!await this.saveTokens(result)) {
				await this.write({client_id: stored.client_id})
				return null
			}

			return (await this.read()).access_token ?? null
		})().finally(() => {
			this.refreshing = null
		})

		return this.refreshing
	}

	private async clientId(): Promise<string | null> {
		const stored = await this.read()

		if (stored.client_id) {
			return stored.client_id
		}

		const response = await this.fetchImpl(`${this.apiBase}/v3/oauth/register`, {
			method: "POST",
			headers: {"Content-Type": "application/json", Accept: "application/json"},
			body: JSON.stringify({client_name: CLIENT_NAME, redirect_uris: ["http://127.0.0.1/callback"], token_endpoint_auth_method: "none"}),
		})
		const body = await response.json().catch(() => null) as {client_id?: string} | null

		if (!body?.client_id) {
			return null
		}

		await this.write({...stored, client_id: body.client_id})

		return body.client_id
	}

	private async form(endpoint: "token" | "revoke", params: Record<string, string>): Promise<{status: number, body: any}> {
		const response = await this.fetchImpl(`${this.apiBase}/v3/oauth/${endpoint}`, {
			method: "POST",
			headers: {"Content-Type": "application/x-www-form-urlencoded", Accept: "application/json"},
			body: new URLSearchParams(params).toString(),
		})

		return {status: response.status, body: await response.json().catch(() => null)}
	}

	private async saveTokens(result: {status: number, body: any}): Promise<boolean> {
		if (result.status !== 200 || !result.body?.access_token) {
			return false
		}

		const stored = await this.read()
		await this.write({
			...stored,
			access_token: result.body.access_token,
			refresh_token: result.body.refresh_token ?? stored.refresh_token,
			expires_at: result.body.expires_in ? Date.now() + Number(result.body.expires_in) * 1000 : undefined,
		})
		this.abilitiesCache = null

		return true
	}

	private async read(): Promise<Stored> {
		try {
			const all = JSON.parse(await readFile(this.file, "utf8")) as Record<string, Stored>
			return all[this.apiBase] ?? {}
		} catch {
			return {}
		}
	}

	private async write(value: Stored): Promise<void> {
		let all: Record<string, Stored> = {}

		try {
			all = JSON.parse(await readFile(this.file, "utf8"))
		} catch {
			all = {}
		}

		all[this.apiBase] = value
		await mkdir(dirname(this.file), {recursive: true, mode: 0o700})
		await writeFile(this.file, JSON.stringify(all, null, 2), {mode: 0o600})
	}
}

function page(message: string): string {
	return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>StableProxy</title><style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;background:#f5f8ff;color:#1b2540}@media(prefers-color-scheme:dark){body{background:#11151f;color:#e7ecf7}}main{max-width:420px;text-align:center}</style></head><body><main><p>${message}</p></main></body></html>`
}
