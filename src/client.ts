import {createRequire} from "node:module"

export const PACKAGE_VERSION: string = createRequire(import.meta.url)("../package.json").version
export const CLIENT_HEADER = "X-StableProxy-Client"
export const CLIENT_ID = `stableproxy-mcp/${PACKAGE_VERSION}`
export const clientHeaders = (): Record<string, string> => ({[CLIENT_HEADER]: CLIENT_ID})
