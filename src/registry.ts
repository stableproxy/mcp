import {V3Client} from "./v3.js"

export type Access = "read" | "write" | "spend"

export type ApiParam = {
	required?: boolean;
	path?: boolean;
	description?: string;
	rules?: Record<string, unknown>;
}

export type ApiMethod = {
	url: string;
	path: string;
	methods: string[];
	name: string;
	description?: string;
	hidden?: boolean;
	params: Record<string, ApiParam> | [];
	mcp?: {name: string, access: Access} | null;
	abilities?: string[];
}

export type JsonSchema = {
	type: "object";
	properties: Record<string, Record<string, unknown>>;
	required: string[];
	additionalProperties: boolean;
}

export type GeneratedTool = {
	name: string;
	title: string;
	description: string;
	inputSchema: JsonSchema;
	method: string;
	path: string;
	pathParams: string[];
	access: Access;
	abilities: string[];
}

const ACCESS_NOTE: Record<Access, string> = {
	read: "Reads data only.",
	write: "Creates a draft; no money moves.",
	spend: "Can spend the user's balance. Always show the user the price from price_order first and get their go-ahead.",
}

const MAX_DESCRIPTION = 1800

function scalarSchema(rules: Record<string, unknown>): Record<string, unknown> {
	const type = "integer" in rules ? "integer" : "numeric" in rules ? "number" : "boolean" in rules || "ex-boolean" in rules ? "boolean" : "string"
	const schema: Record<string, unknown> = {type}

	if (Array.isArray(rules.in)) {
		schema.enum = rules.in
	}

	return schema
}

function paramSchema(param: ApiParam, items?: ApiParam): Record<string, unknown> {
	const rules = param.rules ?? {}
	const schema: Record<string, unknown> = "array" in rules
		? (items ? {type: "array", items: scalarSchema(items.rules ?? {})} : {type: "object", additionalProperties: true})
		: scalarSchema(rules)

	if (param.description) {
		schema.description = param.description
	}

	return schema
}

export function toolFromMethod(method: ApiMethod): GeneratedTool | null {
	if (!method.mcp || method.hidden) {
		return null
	}

	const path = method.url.replace(/^\/?v3\//, "")
	const pathParams = [...path.matchAll(/\{(\w+)\??\}/g)].map(match => match[1])
	const params = Array.isArray(method.params) ? {} : method.params
	const properties: Record<string, Record<string, unknown>> = {}
	const required: string[] = []

	for (const [key, param] of Object.entries(params)) {
		if (key.includes(".")) {
			continue
		}

		properties[key] = paramSchema(param, params[`${key}.*`])

		if (param.required || pathParams.includes(key)) {
			required.push(key)
		}
	}

	for (const key of pathParams) {
		properties[key] ??= {type: "string"}

		if (!required.includes(key)) {
			required.push(key)
		}
	}

	const text = [method.name, method.description || "", ACCESS_NOTE[method.mcp.access]].filter(Boolean).join("\n\n")

	return {
		name: method.mcp.name,
		title: method.name,
		description: text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION - 1)}…` : text,
		inputSchema: {type: "object", properties, required, additionalProperties: false},
		method: (method.methods[0] || "GET").toUpperCase(),
		path,
		pathParams,
		access: method.mcp.access,
		abilities: (method.abilities ?? []).flatMap(entry => entry.split(",")).map(entry => entry.trim()).filter(Boolean),
	}
}

export function toolAllowed(tool: GeneratedTool, abilities: string[] | null): boolean {
	if (abilities === null || abilities.includes("*")) {
		return true
	}

	return tool.abilities.every(ability => abilities.includes(ability))
}

export function toolsFromMethods(methods: ApiMethod[]): GeneratedTool[] {
	const seen = new Set<string>()

	return methods.map(toolFromMethod).filter((tool): tool is GeneratedTool => {
		if (!tool || seen.has(tool.name)) {
			return false
		}

		seen.add(tool.name)
		return true
	})
}

export class MethodRegistry {
	private cached: {at: number, tools: GeneratedTool[]} | null = null

	constructor(private readonly client: V3Client, private readonly ttlMs: number) {
	}

	async tools(): Promise<GeneratedTool[]> {
		if (this.cached && Date.now() - this.cached.at < this.ttlMs) {
			return this.cached.tools
		}

		const result = await this.client.request("GET", "api/methods")
		const methods: ApiMethod[] = result.body?.data?.methods

		if (result.status !== 200 || !Array.isArray(methods)) {
			if (this.cached) {
				return this.cached.tools
			}

			throw new Error(`Could not load the StableProxy API method list (HTTP ${result.status}).`)
		}

		this.cached = {at: Date.now(), tools: toolsFromMethods(methods)}

		return this.cached.tools
	}
}
