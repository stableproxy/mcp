#!/usr/bin/env node
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js"
import {configFile, OAuthSession, openInBrowser} from "./auth.js"
import {loadConfig} from "./config.js"
import {MethodRegistry} from "./registry.js"
import {createServer} from "./server.js"
import {abilitiesOf, V3Client} from "./v3.js"

const config = loadConfig()
const key = process.env.STABLEPROXY_API_KEY || null

if (key) {
	const client = new V3Client(config.apiBase, key)
	const info = await client.request("GET", "oauth/token-info").catch(() => null)
	const abilities = info?.status === 200 ? abilitiesOf(info.body) : null

	await createServer(client, new MethodRegistry(client, config.methodsTtlMs), abilities).connect(new StdioServerTransport())
} else {
	const headless = Boolean(process.env.STABLEPROXY_NO_BROWSER)
	const session = new OAuthSession(config.apiBase, configFile(), headless ? () => undefined : openInBrowser, fetch, headless ? 0 : 120_000)
	const client = new V3Client(config.apiBase, session)

	await createServer(client, new MethodRegistry(client, config.methodsTtlMs), session).connect(new StdioServerTransport())
}
