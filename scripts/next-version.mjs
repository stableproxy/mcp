import {execFileSync} from "node:child_process"
import {readFileSync} from "node:fs"

const pkg = JSON.parse(readFileSync("package.json", "utf8"))
const parse = version => version.split(".").map(Number)
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

function published() {
	for (let attempt = 1; attempt <= 3; attempt++) {
		try {
			const out = execFileSync("npm", ["view", pkg.name, "versions", "--json"], {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]})
			const list = JSON.parse(out || "[]")
			return Array.isArray(list) ? list : [list]
		} catch (error) {
			const output = `${error.stdout ?? ""}${error.stderr ?? ""}`
			if (/E404|404 Not Found/.test(output)) return []
			if (attempt === 3) throw new Error(`npm view failed: ${output.trim().slice(0, 500)}`)
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 5000)
		}
	}
	return []
}

const versions = published().filter(v => /^\d+\.\d+\.\d+$/.test(v)).map(parse).sort(compare)
const latest = versions.at(-1) ?? [0, 0, 0]
const ours = parse(pkg.version)
let next = compare(ours, latest) > 0 ? ours : [latest[0], latest[1], latest[2] + 1]
while (versions.some(v => compare(v, next) === 0)) next = [next[0], next[1], next[2] + 1]

console.error(`published ${versions.length ? latest.join(".") : "none"}, package.json ${pkg.version} → ${next.join(".")}`)
console.log(next.join("."))
