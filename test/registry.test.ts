import {test} from "node:test"
import assert from "node:assert/strict"
import {toolAllowed, toolsFromMethods} from "../src/registry.js"
import {METHODS} from "./fixtures.js"

test("only methods with an @mcp tag become tools, hidden ones never", () => {
	const names = toolsFromMethods(METHODS).map(tool => tool.name)

	assert.deepEqual(names, ["get_catalog", "list_countries", "price_order", "confirm_order"])
})

test("path parameters are required and the schema follows the validation rules", () => {
	const tool = toolsFromMethods(METHODS).find(candidate => candidate.name === "list_countries")!

	assert.equal(tool.path, "catalog/countries/{product}")
	assert.deepEqual(tool.pathParams, ["product"])
	assert.deepEqual(tool.inputSchema.required, ["product"])
	assert.equal(tool.inputSchema.properties.geo_service.type, "string")
})

test("array rules become objects and spending tools say so", () => {
	const tools = toolsFromMethods(METHODS)
	const price = tools.find(candidate => candidate.name === "price_order")!
	const confirm = tools.find(candidate => candidate.name === "confirm_order")!

	assert.equal(price.inputSchema.properties.options.type, "object")
	assert.equal(confirm.access, "spend")
	assert.match(confirm.description, /spend the user's balance/)
})

test("a list rule with item rules becomes a typed array, and in-rules become enums", () => {
	const [tool] = toolsFromMethods([{
		url: "v3/package/check/{id}",
		path: "package/check/{id}",
		methods: ["POST"],
		name: "Check proxies",
		params: {
			"indexes": {required: true, rules: {required: true, array: true}},
			"indexes.*": {required: false, rules: {integer: true}},
			"sort-order": {required: false, rules: {nullable: true, string: true, in: ["asc", "desc"]}},
			"with-hidden": {required: false, rules: {nullable: true, "ex-boolean": true}},
			"id": {required: true, rules: {required: true, integer: true}},
		},
		mcp: {name: "check_proxies", access: "write"},
	}])

	assert.deepEqual(tool.inputSchema.properties.indexes, {type: "array", items: {type: "integer"}})
	assert.equal(tool.inputSchema.properties["indexes.*"], undefined)
	assert.deepEqual(tool.inputSchema.properties["sort-order"], {type: "string", enum: ["asc", "desc"]})
	assert.equal(tool.inputSchema.properties["with-hidden"].type, "boolean")
	assert.deepEqual(tool.inputSchema.required, ["indexes", "id"])
})

test("a tool is listed only when the token holds every ability its route needs", () => {
	const [tool] = toolsFromMethods([{
		url: "v3/package/note/{id}/{proxyIndex}",
		path: "package/note/{id}/{proxyIndex}",
		methods: ["PUT"],
		name: "Set a proxy note",
		params: {},
		abilities: ["packages.set-note"],
		mcp: {name: "set_note", access: "write"},
	}])

	assert.deepEqual(tool.abilities, ["packages.set-note"])
	assert.equal(toolAllowed(tool, ["packages.read", "packages.set-note"]), true)
	assert.equal(toolAllowed(tool, ["packages.read"]), false)
	assert.equal(toolAllowed(tool, ["*"]), true)
	assert.equal(toolAllowed(tool, null), true)
})
