import {test} from "node:test"
import assert from "node:assert/strict"
import {Client} from "@modelcontextprotocol/sdk/client/index.js"
import {InMemoryTransport} from "@modelcontextprotocol/sdk/inMemory.js"
import {readFileSync} from "node:fs"
import {MethodRegistry} from "../src/registry.js"
import {createServer, SERVER_VERSION} from "../src/server.js"
import {V3Client} from "../src/v3.js"

test("an API without the v3 method list still connects and says why tools are missing", async () => {
	const noV3 = async () => new Response(JSON.stringify({message: "Not Found"}), {status: 404, headers: {"Content-Type": "application/json"}})
	const client = new V3Client("https://api.example.test", null, noV3)
	const server = createServer(client, new MethodRegistry(client, 60_000))
	const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
	const mcp = new Client({name: "test", version: "1"})
	const stderr = process.stderr.write
	process.stderr.write = (() => true) as typeof process.stderr.write

	try {
		await server.connect(serverSide)
		await mcp.connect(clientSide)

		assert.equal(mcp.getServerVersion()?.version, JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version)
		assert.equal(SERVER_VERSION, mcp.getServerVersion()?.version)

		const names = (await mcp.listTools()).tools.map(tool => tool.name)
		assert.deepEqual(names, ["stableproxy_status", "wait_for_payment", "find_api_methods", "call_api"])

		const status = await mcp.callTool({name: "stableproxy_status", arguments: {}})
		assert.equal(status.isError, true)
		assert.match((status.content as {text: string}[])[0].text, /https:\/\/api\.example\.test could not be reached for its tool list \(.*HTTP 404.*\)/)

		const account = await mcp.callTool({name: "get_account", arguments: {}})
		assert.equal(account.isError, true)
		assert.match((account.content as {text: string}[])[0].text, /STABLEPROXY_API_URL/)
	} finally {
		process.stderr.write = stderr
		await mcp.close()
	}
})
