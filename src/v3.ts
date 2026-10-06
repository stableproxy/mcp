export type V3Result = {
	status: number;
	body: any;
}

export type V3RequestOptions = {
	query?: Record<string, unknown>;
	body?: unknown;
	headers?: Record<string, string>;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>

export class V3Client {
	constructor(
		private readonly apiBase: string,
		private readonly token: string | null,
		private readonly fetchImpl: FetchLike = fetch,
	) {
	}

	withToken(token: string | null): V3Client {
		return new V3Client(this.apiBase, token, this.fetchImpl)
	}

	url(path: string): URL {
		return new URL(`${this.apiBase}/${path.replace(/^\/+/, "")}`)
	}

	async request(method: string, path: string, options: V3RequestOptions = {}): Promise<V3Result> {
		const url = this.url(`v3/${path.replace(/^\/+/, "")}`)

		for (const [key, value] of Object.entries(options.query ?? {})) {
			if (Array.isArray(value)) {
				value.forEach(item => url.searchParams.append(`${key}[]`, String(item)))
			} else if (value !== undefined && value !== null && value !== "") {
				url.searchParams.set(key, typeof value === "object" ? JSON.stringify(value) : String(value))
			}
		}

		const response = await this.fetchImpl(url, {
			method,
			headers: {
				Accept: "application/json",
				...(options.body !== undefined ? {"Content-Type": "application/json"} : {}),
				...(this.token ? {Authorization: `Bearer ${this.token}`} : {}),
				...options.headers,
			},
			body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
		})

		const text = await response.text()

		try {
			return {status: response.status, body: text ? JSON.parse(text) : null}
		} catch {
			return {status: response.status, body: {error: {code: "invalid_response", message: text.slice(0, 500)}}}
		}
	}
}

export function abilitiesOf(body: unknown): string[] | null {
	const abilities = (body as {data?: {abilities?: unknown}} | null)?.data?.abilities

	return Array.isArray(abilities) ? abilities.map(String) : null
}
