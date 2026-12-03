import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import path from "node:path"

const wrapper = path.resolve(import.meta.dir, "..", "e2e", "gh-confined.ts")

function runConfined(args: string[]) {
  return spawnSync("bun", [wrapper, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      OC_PSTACK_E2E_REPO: "acme/disposable",
      OC_PSTACK_E2E_REAL_GH: "/usr/bin/true",
      OC_PSTACK_E2E_GH_CONFIG: "/tmp/gh-config",
    },
  })
}

test("gh-confined allows valid calls to the disposable repository", () => {
  expect(runConfined(["api", "repos/acme/disposable/pulls"]).status).toBe(0)
  expect(runConfined(["api", "user"]).status).toBe(0)
  expect(
    runConfined([
      "api",
      "graphql",
      "-f",
      "query=query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){name}}",
      "-f",
      "owner=acme",
      "-f",
      "repo=disposable",
    ]).status,
  ).toBe(0)
})

test("gh-confined refuses REST path traversal, flag spoofing, external URLs, and unscoped GraphQL", () => {
  const cases: string[][] = [
    ["api", "repos/acme/disposable/../../victim/private/issues"],
    ["api", "repos/acme/disposable/%2e%2e/%2e%2e/victim/private/issues"],
    ["api", "-H", "repos/acme/disposable/x", "/user/repos"],
    ["api", "--hostname", "evil.example", "repos/acme/disposable/pulls"],
    ["api", "--input", "body.json", "graphql"],
    ["api", "graphql", "-F", "query=@/etc/passwd", "-f", "owner=acme", "-f", "repo=disposable"],
    [
      "api",
      "graphql",
      "-f",
      'query=query{repository(owner:"victim",name:"private"){name}}',
      "-f",
      "owner=acme",
      "-f",
      "repo=disposable",
    ],
    ["api", "graphql", "-f", "query=query{viewer{login}}", "-f", "owner=acme", "-f", "repo=disposable"],
    ["pr", "view", "https://github.com/victim/private/pull/1"],
    ["pr", "list", "--repo", "acme/disposable", "--repo", "victim/private"],
  ]
  for (const args of cases) {
    const result = runConfined(args)
    expect(result.status).toBe(4)
    expect(result.stderr).toContain("refused:")
  }
})
