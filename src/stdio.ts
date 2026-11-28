#!/usr/bin/env node
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js"
import {configFile, OAuthSession, openInBrowser} from "./auth.js"
import {clientHeaders} from "./client.js"
import {loadConfig} from "./config.js"
import {MethodRegistry} from "./registry.js"
import {createServer} from "./server.js"
import {abilitiesOf, V3Client} from "./v3.js"

const config = loadConfig()
const key = process.env.STABLEPROXY_API_KEY || null
const headless = Boolean(process.env.STABLEPROXY_NO_BROWSER)
const command = process.argv[2]

if (command === "login" || command === "logout" || command === "status") {
	const session = new OAuthSession(config.apiBase, configFile(), url => {
		process.stderr.write(`Opening StableProxy sign-in in your browser. If nothing opens, go to:\n${url}\n`)
		if (!headless) {
			openInBrowser(url)
		}
	}, fetch, 10 * 60_000)

	if (command === "logout") {
		await session.signOut()
		process.stdout.write("Signed out of StableProxy on this computer.\n")
		process.exit(0)
	}

	if (command === "login") {
		const check = await fetch(`${config.apiBase}/.well-known/oauth-authorization-server`, {headers: {Accept: "application/json", ...clientHeaders()}}).catch(() => null)

		if (!check?.ok) {
			process.stderr.write(`StableProxy sign-in is not available at ${config.apiBase} (${check ? `HTTP ${check.status}` : "not reachable"}). To use another API, set STABLEPROXY_API_URL.\n`)
			process.exit(1)
		}

		const result = await session.ensureSignedIn(true)

		if (!result.ok) {
			process.stderr.write(`Sign-in was not finished. ${result.reason}\n`)
			process.exit(1)
		}
	}

	const token = await session.token()
	const account = token ? await new V3Client(config.apiBase, token).request("GET", "account/view") : null
	const who = account?.status === 200 ? account.body?.data?.email ?? `user #${account.body?.data?.id}` : null

	process.stdout.write(token ? `Signed in to StableProxy${who ? ` as ${who}` : ""} (${config.apiBase}).\n` : `Not signed in to StableProxy (${config.apiBase}). Run: npx -y @stableproxy/mcp login\n`)
	process.exit(token ? 0 : 1)
}

if (key) {
	const client = new V3Client(config.apiBase, key)
	const info = await client.request("GET", "oauth/token-info").catch(() => null)
	const abilities = info?.status === 200 ? abilitiesOf(info.body) : null

	await createServer(client, new MethodRegistry(client, config.methodsTtlMs), abilities).connect(new StdioServerTransport())
} else {
	const session = new OAuthSession(config.apiBase, configFile(), headless ? () => undefined : openInBrowser, fetch, headless ? 0 : 120_000)
	const client = new V3Client(config.apiBase, session)
	const server = createServer(client, new MethodRegistry(client, config.methodsTtlMs), session)

	session.onSignIn(() => {
		server.sendToolListChanged().catch(() => undefined)
	})

	await server.connect(new StdioServerTransport())
}
