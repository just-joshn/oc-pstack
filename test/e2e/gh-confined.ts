#!/usr/bin/env bun
/**
 * A `gh` that only reaches one disposable repository, for model-driven end-to-end runs. It sits first on the test
 * server's PATH. The real `gh` runs with the operator's keyring login, so no token is ever in the model's environment.
 *
 *   OC_PSTACK_E2E_REPO       owner/name, the only repository allowed
 *   OC_PSTACK_E2E_REAL_GH    the real gh binary
 *   OC_PSTACK_E2E_GH_CONFIG  the real gh config folder (holds no token; the token is in the keyring)
 *   OC_PSTACK_E2E_REAL_HOME  the operator's HOME, which the keyring lookup needs; only the real gh runs with it
 *
 * Allowed: pr, issue, run, workflow, label and `repo view` against that repository (by --repo, or by the current
 * checkout's origin), REST calls under repos/<that repository>/ other than deleting it, and GraphQL queries naming it.
 * Everything else, `gh auth` included, is refused.
 */
import { spawnSync } from "node:child_process"
import path from "node:path"

const repo = (process.env.OC_PSTACK_E2E_REPO ?? "").toLowerCase()
const [repoOwner = "", repoName = ""] = repo.split("/")
const realGh = process.env.OC_PSTACK_E2E_REAL_GH ?? ""
const config = process.env.OC_PSTACK_E2E_GH_CONFIG ?? ""
const args = process.argv.slice(2)

function refuse(reason: string): never {
  process.stderr.write(`gh (e2e): refused: ${reason}. This environment only reaches ${repo}.\n`)
  process.exit(4)
}

function allFlags(names: readonly string[]) {
  const values: string[] = []
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!
    for (const name of names) {
      if (arg === name) {
        if (index + 1 >= args.length) refuse(`flag ${name} requires a value`)
        values.push(args[++index]!)
      } else if (arg.startsWith(`${name}=`)) {
        values.push(arg.slice(name.length + 1))
      }
    }
  }
  return values
}

function originRepo() {
  const result = spawnSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" })
  const match = /github\.com[:/]([^/]+\/[^/.\s]+?)(?:\.git)?\s*$/i.exec(result.stdout ?? "")
  return match?.[1]?.toLowerCase()
}

function normalizeRepoSpec(value: string) {
  return value
    .toLowerCase()
    .replace(/^https?:\/\/github\.com\//, "")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "")
}

function targetsRepo() {
  if (allFlags(["--hostname"]).length > 0) refuse("--hostname is not allowed")
  for (const arg of args) {
    const urlMatch = /https?:\/\/github\.com\/([^/\s]+\/[^/\s?#]+)/i.exec(arg)
    if (urlMatch && normalizeRepoSpec(urlMatch[1]!) !== repo)
      refuse("GitHub URLs must target the disposable repository")
  }
  const explicit = allFlags(["--repo", "-R"])
  if (explicit.length > 0) return explicit.every((value) => normalizeRepoSpec(value) === repo)
  return originRepo() === repo
}

const API_VALUE_FLAGS = new Set([
  "-X",
  "--method",
  "-H",
  "--header",
  "-f",
  "--raw-field",
  "-F",
  "--field",
  "-q",
  "--jq",
  "-t",
  "--template",
  "--cache",
  "-p",
  "--preview",
  "--input",
  "--hostname",
])

function parseApiArgs(apiArgs: readonly string[]) {
  const positionals: string[] = []
  const fields: Array<{ readonly raw: boolean; readonly spec: string }> = []
  let method = "GET"
  for (let index = 0; index < apiArgs.length; index++) {
    const arg = apiArgs[index]!
    if (arg === "--") {
      positionals.push(...apiArgs.slice(index + 1))
      break
    }
    const eq = arg.indexOf("=")
    const flagName = eq === -1 ? arg : arg.slice(0, eq)
    if (flagName === "--hostname" || flagName === "--input") refuse(`${flagName} is not allowed with gh api`)
    if (API_VALUE_FLAGS.has(flagName)) {
      const value = eq === -1 ? apiArgs[++index] : arg.slice(eq + 1)
      if (value === undefined) refuse(`flag ${flagName} requires a value`)
      if (flagName === "-X" || flagName === "--method") method = value.toUpperCase()
      else if (flagName === "-f" || flagName === "--raw-field") fields.push({ raw: true, spec: value })
      else if (flagName === "-F" || flagName === "--field") fields.push({ raw: false, spec: value })
      continue
    }
    if (arg.startsWith("-")) continue
    positionals.push(arg)
  }
  if (positionals.length !== 1) refuse("gh api requires exactly one endpoint argument")
  return { endpoint: positionals[0]!, method, fields }
}

function checkGraphql(fields: ReadonlyArray<{ readonly raw: boolean; readonly spec: string }>) {
  const map = new Map<string, string>()
  for (const field of fields) {
    const eq = field.spec.indexOf("=")
    if (eq <= 0) refuse("invalid GraphQL field")
    const key = field.spec.slice(0, eq)
    const value = field.spec.slice(eq + 1)
    if (!field.raw && value.startsWith("@")) refuse("reading GraphQL fields from files or stdin is not allowed")
    map.set(key, value)
  }
  const query = map.get("query") ?? ""
  if (!query) refuse("GraphQL calls require an inline query")
  if (/\bmutation\b/i.test(query)) refuse("GraphQL mutations are not allowed; use gh pr or gh issue")
  if (/\b(?:organization|user|repositoryOwner|search|nodes|node)\s*\(|\bviewer\b/i.test(query))
    refuse("GraphQL queries must be scoped to repository(owner: $owner, name: $repo)")
  const owner = map.get("owner")
  const name = map.get("repo") ?? map.get("name")
  if (`${owner}/${name}`.toLowerCase() !== repo)
    refuse("GraphQL queries must name the disposable repository as owner and repo")
  for (const match of query.matchAll(/\brepository\s*\(([^)]*)\)/gi)) {
    const callArgs = match[1]!
    for (const literal of callArgs.matchAll(/"([^"]*)"/g)) {
      const val = literal[1]!.toLowerCase()
      if (val !== repoOwner && val !== repoName)
        refuse("GraphQL repository() literals must match the disposable repository")
    }
  }
}

function normalizeRestPath(endpoint: string) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(endpoint) || endpoint.includes("\\"))
    refuse("REST endpoint must be a relative API path")
  const bare = endpoint.split(/[?#]/, 1)[0]!
  let decoded: string
  try {
    decoded = decodeURIComponent(bare)
  } catch {
    refuse("malformed percent-encoding in REST endpoint")
  }
  const segments = decoded.split("/").filter(Boolean)
  if (segments.some((segment) => segment === "." || segment === ".."))
    refuse("path traversal segments are not allowed in REST endpoints")
  return path.posix.normalize(segments.join("/")).toLowerCase()
}

if (!repo || !realGh) refuse("the e2e wrapper is not configured")
const [command, sub] = args

switch (command) {
  case "pr":
  case "issue":
  case "run":
  case "workflow":
  case "label":
    if (!targetsRepo()) refuse(`${command} must target the disposable repository`)
    break
  case "repo":
    if (sub !== "view" || !targetsRepo()) refuse("only `gh repo view` of the disposable repository is allowed")
    break
  case "api": {
    const { endpoint, method, fields } = parseApiArgs(args.slice(1))
    if (endpoint === "graphql") {
      checkGraphql(fields)
      break
    }
    const restPath = normalizeRestPath(endpoint)
    if (restPath === "user" && method === "GET") break
    if (!restPath.startsWith(`repos/${repo}/`)) refuse("REST calls must stay under the disposable repository")
    if (method === "DELETE" && restPath.replace(/\/+$/, "") === `repos/${repo}`)
      refuse("deleting the repository is not allowed")
    break
  }
  default:
    refuse(`gh ${command ?? ""} is not available here`)
}

// The keyring item is found only under the operator's real HOME; git that gh runs still reads GIT_CONFIG_GLOBAL.
const env = {
  ...process.env,
  GH_CONFIG_DIR: config,
  GH_PROMPT_DISABLED: "1",
  HOME: process.env.OC_PSTACK_E2E_REAL_HOME ?? process.env.HOME,
} as Record<string, string | undefined>
delete env.GITHUB_TOKEN
delete env.GH_TOKEN
const result = spawnSync(realGh, args, { stdio: "inherit", env })
process.exit(result.status ?? 1)
