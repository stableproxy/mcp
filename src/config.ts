export type Config = {
	apiBase: string;
	publicUrl: string;
	dashboardUrl: string;
	port: number;
	methodsTtlMs: number;
	tokenCacheMs: number;
}

const trim = (value: string) => value.replace(/\/+$/, "")

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
	return {
		apiBase: trim(env.STABLEPROXY_API_URL || "https://api.stableproxy.com").replace(/\/v[23]$/, ""),
		publicUrl: trim(env.MCP_PUBLIC_URL || "https://mcp.stableproxy.com"),
		dashboardUrl: trim(env.STABLEPROXY_DASHBOARD_URL || "https://app.stableproxy.com"),
		port: Number(env.PORT || 8787),
		methodsTtlMs: 10 * 60 * 1000,
		tokenCacheMs: 60 * 1000,
	}
}
