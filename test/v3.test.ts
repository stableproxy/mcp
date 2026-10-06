import {test} from "node:test"
import assert from "node:assert/strict"
import {V3Client} from "../src/v3.js"

test("arrays in a query go out as repeated key[] parameters", async () => {
	let seen = ""
	const client = new V3Client("https://api.test", "token", async input => {
		seen = String(input)
		return new Response("{}", {status: 200})
	})

	await client.request("GET", "package/proxies/7", {query: {countries: ["UA", "PL"], page: 2, search: ""}})

	assert.equal(seen, "https://api.test/v3/package/proxies/7?countries%5B%5D=UA&countries%5B%5D=PL&page=2")
})
