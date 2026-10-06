#!/usr/bin/env node
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js"
import {loadConfig} from "./config.js"
import {MethodRegistry} from "./registry.js"
import {createServer} from "./server.js"
import {abilitiesOf, V3Client} from "./v3.js"

const config = loadConfig()
const token = process.env.STABLEPROXY_API_KEY || null
const client = new V3Client(config.apiBase, token)
const registry = new MethodRegistry(client, config.methodsTtlMs)

if (!token) {
	process.stderr.write("STABLEPROXY_API_KEY is not set: only catalog and price tools will work.\n")
}

const info = token ? await client.request("GET", "oauth/token-info").catch(() => null) : null
const abilities = info?.status === 200 ? abilitiesOf(info.body) : null

await createServer(client, registry, abilities).connect(new StdioServerTransport())
