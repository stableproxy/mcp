import type {ApiMethod} from "../src/registry.js"

export const METHODS: ApiMethod[] = [
	{url: "v3/catalog/config", path: "catalog/config", methods: ["GET"], name: "Get the catalog and price sheet", params: [], mcp: {name: "get_catalog", access: "read"}},
	{url: "v3/catalog/countries/{product}", path: "catalog/countries/{product}", methods: ["GET"], name: "List countries of a product", params: {geo_service: {required: false, rules: {nullable: true, string: true}}, product: {required: true, path: true, rules: {required: true}}}, mcp: {name: "list_countries", access: "read"}},
	{url: "v3/order/create", path: "order/create", methods: ["POST"], name: "Create an order", params: {action: {required: true, rules: {required: true, string: true}}, product: {rules: {nullable: true, string: true}}, options: {rules: {nullable: true, array: true}}}, mcp: {name: "price_order", access: "write"}},
	{url: "v3/order/confirm/{id}", path: "order/confirm/{id}", methods: ["POST"], name: "Confirm and pay an order", params: {pay_with: {rules: {nullable: true, string: true}}, id: {required: true, path: true}}, abilities: ["cart.purchase"], mcp: {name: "confirm_order", access: "spend"}},
	{url: "v3/order/approve/{id}", path: "order/approve/{id}", methods: ["POST"], name: "Approve", params: [], mcp: null},
	{url: "v3/oauth/token", path: "oauth/token", methods: ["POST"], name: "Token", params: [], hidden: true, mcp: {name: "hidden_tool", access: "read"}},
]
