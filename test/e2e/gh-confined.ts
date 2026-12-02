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

const repo = (process.env.OC_PSTACK_E2E_REPO ?? "").toLowerCase()
const realGh = process.env.OC_PSTACK_E2E_REAL_GH ?? ""
const config = process.env.OC_PSTACK_E2E_GH_CONFIG ?? ""
const args = process.argv.slice(2)

function refuse(reason: string): never {
  process.stderr.write(`gh (e2e): refused: ${reason}. This environment only reaches ${repo}.\n`)
  process.exit(4)
}

function flag(names: readonly string[]) {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!
    for (const name of names) {
      if (arg === name) return args[index + 1]
      if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1)
    }
  }
  return undefined
}

function originRepo() {
  const result = spawnSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" })
  const match = /github\.com[:/]([^/]+\/[^/.\s]+?)(?:\.git)?\s*$/i.exec(result.stdout ?? "")
  return match?.[1]?.toLowerCase()
}

function targetsRepo() {
  const explicit = flag(["--repo", "-R"])
  if (explicit !== undefined) return explicit.toLowerCase().replace(/^https:\/\/github\.com\//, "") === repo
  return originRepo() === repo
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
    const endpoint = args.slice(1).find((arg) => !arg.startsWith("-") && !/^[A-Za-z]+=/.test(arg)) ?? ""
    if (endpoint === "graphql") {
      const fields = args.filter((arg) => /^(query|owner|repo|name)=/.test(arg))
      const query = fields.find((field) => field.startsWith("query="))?.slice("query=".length) ?? ""
      if (/\bmutation\b/i.test(query)) refuse("GraphQL mutations are not allowed; use gh pr or gh issue")
      const owner = fields.find((field) => field.startsWith("owner="))?.slice("owner=".length)
      const name = fields.find((field) => /^(repo|name)=/.test(field))?.replace(/^(repo|name)=/, "")
      if (`${owner}/${name}`.toLowerCase() !== repo)
        refuse("GraphQL queries must name the disposable repository as owner and repo")
      break
    }
    const path = endpoint.replace(/^\//, "").toLowerCase()
    const method = (flag(["--method", "-X"]) ?? "GET").toUpperCase()
    if (path === "user" && method === "GET") break
    if (!path.startsWith(`repos/${repo}/`)) refuse("REST calls must stay under the disposable repository")
    if (method === "DELETE" && path.replace(/\/+$/, "") === `repos/${repo}`)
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
