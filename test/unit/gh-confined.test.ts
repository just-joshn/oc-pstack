import { test } from "node:test";
import { expect } from "expect";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { REPO_ROOT } from "../paths.ts";

const watcherQueries = [
  ...readFileSync(
    path.join(
      REPO_ROOT,
      "plugins/pstack/skills/poteto-mode/scripts/watch-pr/github.ts",
    ),
    "utf8",
  ).matchAll(/^export const \w+_QUERY =\n {2}(".*");$/gm),
].map((match) => {
  const source = match[1];
  if (source === undefined) throw new Error("watcher query has no source");
  const query: unknown = JSON.parse(source);
  if (typeof query !== "string")
    throw new Error("watcher query is not a string");
  return query;
});

const wrapper = path.join(REPO_ROOT, "test/e2e/gh-confined.ts");
const fakeGh = path.join(
  mkdtempSync(path.join(tmpdir(), "gh-confined-")),
  "gh",
);
writeFileSync(
  fakeGh,
  '#!/bin/sh\necho "GH_REPO=${GH_REPO-unset}"\nprintf "%s\\n" "$@"\n',
);
chmodSync(fakeGh, 0o755);

function runConfined(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, [wrapper, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      OC_PSTACK_E2E_REPO: "acme/disposable",
      OC_PSTACK_E2E_REAL_GH: fakeGh,
      OC_PSTACK_E2E_GH_CONFIG: "/tmp/gh-config",
      ...env,
    },
  });
  const [repoEnv, ...forwarded] = result.stdout.trimEnd().split("\n");
  return { ...result, repoEnv, forwarded };
}

const graphql = (query: string, ...fields: string[]) => [
  "api",
  "graphql",
  "-f",
  `query=${query}`,
  ...fields.flatMap((field) => ["-f", field]),
];
const scoped = ["owner=acme", "repo=disposable"];

await test("gh-confined allows valid calls to the disposable repository", () => {
  expect(watcherQueries).toHaveLength(3);
  const allowed: string[][] = [
    ["api", "repos/acme/disposable/pulls"],
    ["api", "user"],
    graphql(
      "query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){name}}",
      ...scoped,
    ),
    graphql('{repository(owner:"acme",name:"disposable"){name}}'),
    ...watcherQueries.map((query) => [
      ...graphql(query, ...scoped),
      "-F",
      "pr=1",
    ]),
  ];
  for (const args of allowed) expect(runConfined(args).status).toBe(0);
});

await test("gh-confined pins every repository command to the disposable repository, whatever -R form came first", () => {
  for (const args of [
    ["pr", "merge", "1", "-Rvictim/private"],
    ["pr", "list"],
  ]) {
    const result = runConfined(args, { GH_REPO: "victim/private" });
    expect(result.status).toBe(0);
    expect(result.repoEnv).toBe("GH_REPO=unset");
    expect(result.forwarded.slice(-2)).toEqual(["--repo", "acme/disposable"]);
  }
  expect(runConfined(["pr", "create", "--", "extra"]).forwarded).toEqual([
    "pr",
    "create",
    "--repo",
    "acme/disposable",
    "--",
    "extra",
  ]);
  // gh repo view takes one repository, so a second positional makes the real gh fail instead of switching targets.
  expect(runConfined(["repo", "view", "victim/private"]).forwarded).toEqual([
    "repo",
    "view",
    "acme/disposable",
    "victim/private",
  ]);
  expect(
    runConfined(["repo", "view", "acme/disposable", "--json", "name"])
      .forwarded,
  ).toEqual(["repo", "view", "acme/disposable", "--json", "name"]);
});

await test("gh-confined refuses REST escapes, flag spoofing, other repositories, and unscoped GraphQL", () => {
  const cases: string[][] = [
    ["api", "repos/acme/disposable/../../victim/private/issues"],
    ["api", "repos/acme/disposable/%2e%2e/%2e%2e/victim/private/issues"],
    ["api", "-H", "repos/acme/disposable/x", "/user/repos"],
    ["api", "--hostname", "evil.example", "repos/acme/disposable/pulls"],
    ["api", "--input", "body.json", "graphql"],
    ["api", "-XPOST", "repos/acme/disposable/forks"],
    [
      "api",
      "-X",
      "POST",
      "repos/acme/disposable/transfer",
      "-f",
      "new_owner=victim",
    ],
    [
      "api",
      "graphql",
      "-F",
      "query=@/etc/passwd",
      ...scoped.flatMap((field) => ["-f", field]),
    ],
    graphql(
      'query{repository(owner:"victim",name:"private"){name}}',
      ...scoped,
    ),
    graphql("query{viewer{login}}", ...scoped),
    graphql(
      "query($owner:String!,$repo:String!,$o:String!,$n:String!){repository(owner:$o,name:$n){id}}",
      ...scoped,
      "o=victim",
      "n=private",
    ),
    graphql(
      "query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){owner{repositories(first:100){nodes{name}}}}}",
      ...scoped,
    ),
    graphql(
      "query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){owner{repository(name:$repo){id}}}}",
      ...scoped,
    ),
    graphql(
      'query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){id} other: resource(url:"https://github.com/victim/private"){url}}',
      ...scoped,
    ),
    graphql(
      "query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){id} # {\n viewer{login}}",
      ...scoped,
    ),
    graphql(
      "query($owner:String!,$repo:String!){...Escape} fragment Escape on Query{viewer{login}}",
      ...scoped,
    ),
    [
      "api",
      "graphql",
      "-f",
      "query={repository(owner:$owner,name:$o){id}}",
      "-f",
      "owner=acme",
      "-fo=private",
    ],
    ["pr", "view", "https://github.com/victim/private/pull/1"],
    ["pr", "view", "https://www.github.com/victim/private/pull/1"],
    ["pr", "list", "--repo", "acme/disposable", "--repo", "victim/private"],
    ["issue", "transfer", "1", "victim/private"],
    ["issue", "develop", "1", "--branch-repo", "victim/private"],
    ["label", "clone", "victim/private"],
    ["repo", "fork"],
  ];
  for (const args of cases) {
    const result = runConfined(args);
    expect({ args, status: result.status }).toEqual({ args, status: 4 });
    expect(result.stderr).toContain("refused:");
  }
});
