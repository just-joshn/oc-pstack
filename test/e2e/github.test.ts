/**
 * The vendored PR watcher against live GitHub (spec section 22; section 34 row "PR lifecycle"). Opt-in: it runs only
 * when OC_PSTACK_E2E_GITHUB_REPO names a disposable repository (owner/name) seeded by `seed-repo.ts`, whose main has the
 * calc fixture and a CI workflow. It opens real pull requests, merges the queued pair into a temporary base branch,
 * and cleans up its branches.
 *
 *   OC_PSTACK_E2E_GITHUB_REPO=owner/name node --test --test-timeout=1800000 test/e2e/github.test.ts
 *
 * Set OC_PSTACK_E2E_GH_USE_KEYRING=1 to drop GITHUB_TOKEN and GH_TOKEN from child processes, so `gh` and git use the
 * keyring login instead of a narrower token in the environment. The watcher runs from a temporary copy of its scripts
 * folder, the way an installed package runs it, and installs its own pinned dependencies there.
 */
import {
  after as afterAll,
  before as beforeAll,
  describe,
  test,
} from "node:test";
import { expect } from "expect";
import { cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PACKAGE_ROOT } from "../integration/harness.ts";
import { capture } from "../process.ts";

const REPO = process.env["OC_PSTACK_E2E_GITHUB_REPO"] ?? "";
const [OWNER = "", NAME = ""] = REPO.split("/");
const IDENTITY = [
  "-c",
  "user.name=oc-pstack e2e",
  "-c",
  "user.email=e2e@example.invalid",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function required<T>(value: T | null | undefined): T {
  if (value === undefined || value === null)
    throw new Error("expected a value");
  return value;
}

const env = () => {
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined) values[key] = value;
  if (process.env["OC_PSTACK_E2E_GH_USE_KEYRING"] === "1") {
    delete values["GITHUB_TOKEN"];
    delete values["GH_TOKEN"];
  }
  return values;
};

async function exec(command: [string, ...string[]], cwd: string) {
  const { stdout, stderr, code } = await capture(command, { cwd, env: env() });
  return { stdout: stdout.trim(), stderr: stderr.trim(), code };
}

async function must(command: [string, ...string[]], cwd: string) {
  const result = await exec(command, cwd);
  if (result.code !== 0)
    throw new Error(
      `${command.join(" ")} failed (${String(result.code)}): ${result.stderr || result.stdout}`,
    );
  return result.stdout;
}

let work: string;
let clone: string;
let watcher: string;
const prefix = `e2e-${Date.now().toString(36)}`;
const opened: number[] = [];
const branches: string[] = [];

const gh = (...args: string[]) => must(["gh", ...args], work);
const git = (...args: string[]) => must(["git", ...IDENTITY, ...args], clone);

async function stackPr(
  name: string,
  base: string,
  files: Record<string, string>,
) {
  const branch = `${prefix}/${name}`;
  await git("checkout", "-q", base);
  await git("checkout", "-q", "-b", branch);
  for (const [file, content] of Object.entries(files))
    await writeFile(path.join(clone, file), content);
  await git("add", ".");
  await git("commit", "-q", "-m", `${name}: ${Object.keys(files).join(", ")}`);
  await git("push", "-q", "-u", "origin", branch);
  branches.push(branch);
  const url = await gh(
    "pr",
    "create",
    "--repo",
    REPO,
    "--head",
    branch,
    "--base",
    base,
    "--title",
    `${prefix} ${name}`,
    "--body",
    "Disposable e2e PR.",
  );
  const number = Number(url.split("/").at(-1));
  opened.push(number);
  return { number, branch };
}

async function pushChange(
  branch: string,
  files: Record<string, string>,
  message: string,
) {
  await git("checkout", "-q", branch);
  for (const [file, content] of Object.entries(files))
    await writeFile(path.join(clone, file), content);
  await git("add", ".");
  await git("commit", "-q", "-m", message);
  await git("push", "-q", "origin", branch);
}

interface PullRequestView {
  state: string;
  mergedAt: string | null;
  updatedAt: string;
  comments: unknown[];
  mergeable: string;
  statusCheckRollup: { status?: string; conclusion?: string }[];
}

const isCheck = (
  value: unknown,
): value is { status?: string; conclusion?: string } =>
  isRecord(value) &&
  (value["status"] === undefined || typeof value["status"] === "string") &&
  (value["conclusion"] === undefined ||
    typeof value["conclusion"] === "string");

const isPullRequestView = (value: unknown): value is PullRequestView =>
  isRecord(value) &&
  typeof value["state"] === "string" &&
  (value["mergedAt"] === null || typeof value["mergedAt"] === "string") &&
  typeof value["updatedAt"] === "string" &&
  Array.isArray(value["comments"]) &&
  typeof value["mergeable"] === "string" &&
  Array.isArray(value["statusCheckRollup"]) &&
  value["statusCheckRollup"].every(isCheck);

async function pr(number: number): Promise<PullRequestView> {
  const value: unknown = JSON.parse(
    await gh(
      "pr",
      "view",
      String(number),
      "--repo",
      REPO,
      "--json",
      "number,state,mergedAt,updatedAt,comments,mergeable,statusCheckRollup",
    ),
  );
  if (!isPullRequestView(value))
    throw new Error(`gh pr view ${String(number)} returned an unknown shape.`);
  return value;
}

/** Waits until GitHub reports the PR's mergeability as this value. A conflicting PR runs no pull_request checks. */
async function mergeability(number: number, wanted: string, timeout = 300_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if ((await pr(number)).mergeable === wanted) return;
    await delay(5_000);
  }
  throw new Error(`#${String(number)} never became ${wanted}`);
}

async function settledChecks(number: number, timeout = 600_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const view = await pr(number);
    const checks = view.statusCheckRollup;
    if (
      checks.length > 0 &&
      checks.every((check) => check.status === "COMPLETED") &&
      view.mergeable !== "UNKNOWN"
    )
      return view;
    await delay(5_000);
  }
  throw new Error(`checks on #${String(number)} did not settle`);
}

interface Verdict {
  readonly kind: string;
  readonly terminal: boolean;
  readonly exitCode?: number;
  readonly [key: string]: unknown;
}

interface Row {
  readonly kind: string;
  readonly context: { readonly number: number };
  readonly ci?: { readonly kind: string };
}

const isRow = (value: unknown): value is Row =>
  isRecord(value) &&
  typeof value["kind"] === "string" &&
  isRecord(value["context"]) &&
  typeof value["context"]["number"] === "number" &&
  (value["ci"] === undefined ||
    (isRecord(value["ci"]) && typeof value["ci"]["kind"] === "string"));

const rowList = (value: unknown): Row[] => {
  if (!Array.isArray(value) || !value.every(isRow))
    throw new Error("The verdict rows are not a list of rows.");
  return value;
};

interface MergedRow {
  readonly context: { readonly number: number };
  readonly mergedAt: string | null;
}

const isMergedRow = (value: unknown): value is MergedRow =>
  isRecord(value) &&
  isRecord(value["context"]) &&
  typeof value["context"]["number"] === "number" &&
  (value["mergedAt"] === null || typeof value["mergedAt"] === "string");

const mergedList = (value: unknown): MergedRow[] => {
  if (!Array.isArray(value) || !value.every(isMergedRow))
    throw new Error("The verdict merges are not a list of merges.");
  return value;
};

const parseVerdict = (line: string): Verdict => {
  const value: unknown = JSON.parse(line);
  if (!isRecord(value)) throw new Error("The watcher printed a non-object.");
  const kind = value["kind"];
  const terminal = value["terminal"];
  const exitCode = value["exitCode"];
  if (
    typeof kind !== "string" ||
    typeof terminal !== "boolean" ||
    (exitCode !== undefined && typeof exitCode !== "number")
  )
    throw new Error("The watcher printed an unknown verdict.");
  return {
    ...value,
    kind,
    terminal,
    ...(typeof exitCode === "number" ? { exitCode } : {}),
  };
};

async function watch(args: string[], timeout = 900_000) {
  const { stdout, stderr, code } = await capture(
    [
      "bun",
      path.join(watcher, "watch-pr", "watch-pr"),
      "--owner",
      OWNER,
      "--repo",
      NAME,
      ...args,
    ],
    {
      cwd: work,
      env: env(),
      timeout,
    },
  );
  const verdicts = stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map(parseVerdict);
  return { code, verdicts, stderr, last: verdicts.at(-1) };
}

await describe(
  "the PR watcher against a live GitHub repository",
  { skip: REPO.length === 0 },
  async () => {
    beforeAll(
      async () => {
        work = await realpath(
          await mkdtemp(path.join(tmpdir(), "oc-pstack-gh-")),
        );
        clone = path.join(work, "repo");
        await must(
          ["git", "clone", "-q", `https://github.com/${REPO}.git`, clone],
          work,
        );
        watcher = path.join(work, "scripts");
        await cp(
          path.join(PACKAGE_ROOT, "skills", "poteto-mode", "scripts"),
          watcher,
          {
            recursive: true,
            filter: (source) => !source.includes("node_modules"),
          },
        );
      },
      { timeout: 120_000 },
    );

    afterAll(
      async () => {
        for (const number of opened)
          await exec(
            [
              "gh",
              "pr",
              "close",
              String(number),
              "--repo",
              REPO,
              "--delete-branch",
            ],
            work,
          );
        for (const branch of branches)
          await exec(
            ["git", "push", "-q", "origin", "--delete", branch],
            clone,
          );
        if (work) await rm(work, { recursive: true, force: true });
      },
      { timeout: 300_000 },
    );

    let s1: { number: number; branch: string };
    let s2: { number: number; branch: string };
    let s3: { number: number; branch: string };

    await test(
      "status-only reads a three-PR stack bottom to top and changes nothing on GitHub",
      { timeout: 900_000 },
      async () => {
        s1 = await stackPr("s1", "main", { "s1.txt": "one\n" });
        s2 = await stackPr("s2", s1.branch, {
          "s2.txt": "two\n",
          "notes.txt": "shared line from s2\n",
        });
        s3 = await stackPr("s3", s2.branch, { "s3.txt": "three\n" });
        for (const number of [s1.number, s2.number, s3.number])
          await settledChecks(number);
        const before = await Promise.all(
          [s1, s2, s3].map((entry) => pr(entry.number)),
        );

        const result = await watch([
          "--stack",
          "--pr",
          String(s3.number),
          "--status-only",
        ]);
        expect(result.code).toBe(0);
        expect(result.last).toMatchObject({
          kind: "STATUS",
          terminal: true,
          exitCode: 0,
          reason: "status-only",
          mode: "stack",
        });
        const rows = rowList(required(result.last)["rows"]);
        expect(rows.map((row) => row.context.number)).toEqual([
          s1.number,
          s2.number,
          s3.number,
        ]);
        expect(rows.map((row) => row.ci?.kind)).toEqual([
          "ci-clean",
          "ci-clean",
          "ci-clean",
        ]);

        const after = await Promise.all(
          [s1, s2, s3].map((entry) => pr(entry.number)),
        );
        expect(
          after.map((view) => [
            view.updatedAt,
            view.comments.length,
            view.state,
          ]),
        ).toEqual(
          before.map((view) => [
            view.updatedAt,
            view.comments.length,
            view.state,
          ]),
        );
      },
    );

    await test("a clean stack is READY", { timeout: 600_000 }, async () => {
      const result = await watch([
        "--stack",
        "--pr",
        String(s3.number),
        "--interval",
        "5",
        "--timeout",
        "300",
      ]);
      expect(result.last).toMatchObject({
        kind: "READY",
        terminal: true,
        exitCode: 0,
        scope: { kind: "stack" },
      });
    });

    await test(
      "failing CI in the middle of the stack is a BLOCKER on that PR",
      { timeout: 900_000 },
      async () => {
        await pushChange(
          s2.branch,
          {
            "test/broken.test.mjs":
              'import { test } from "node:test"\ntest("broken", () => { throw new Error("deliberately broken") })\n',
          },
          "s2: break a test",
        );
        await settledChecks(s2.number);
        const result = await watch([
          "--stack",
          "--pr",
          String(s3.number),
          "--interval",
          "5",
          "--timeout",
          "300",
        ]);
        expect(result.code).toBe(4);
        expect(result.last).toMatchObject({
          kind: "BLOCKER",
          exitCode: 4,
          blocker: { kind: "failing-checks", pr: { number: s2.number } },
        });
      },
    );

    await test(
      "an upstack conflict outranks the failing CI below it",
      { timeout: 900_000 },
      async () => {
        const c2 = await stackPr("c2", "main", {
          "notes.txt": "shared line\n",
          "test/broken.test.mjs":
            'import { test } from "node:test"\ntest("broken", () => { throw new Error("deliberately broken") })\n',
        });
        const c3 = await stackPr("c3", c2.branch, {
          "notes.txt": "c3 rewrote this line\n",
        });
        await pushChange(
          c2.branch,
          { "notes.txt": "c2 rewrote this line differently\n" },
          "c2: rewrite notes",
        );
        await settledChecks(c2.number);
        await mergeability(c3.number, "CONFLICTING");
        const result = await watch([
          "--stack",
          "--pr",
          String(c3.number),
          "--interval",
          "5",
          "--timeout",
          "300",
        ]);
        expect(result.code).toBe(2);
        expect(result.last).toMatchObject({
          kind: "BLOCKER",
          exitCode: 2,
          blocker: { kind: "merge-conflicts", pr: { number: c3.number } },
        });
      },
    );

    await test(
      "pending checks past the deadline end in TIMEOUT",
      { timeout: 300_000 },
      async () => {
        await pushChange(
          s1.branch,
          { "s1.txt": "one, again\n" },
          "s1: retrigger CI",
        );
        const result = await watch([
          "--pr",
          String(s1.number),
          "--interval",
          "1",
          "--timeout",
          "2",
        ]);
        expect(result.code).toBe(5);
        expect(result.last).toMatchObject({ kind: "TIMEOUT", exitCode: 5 });
      },
    );

    await test(
      "queries that keep failing are retried, then reported as a blocker",
      { timeout: 300_000 },
      async () => {
        const { stdout, code } = await capture(
          [
            "bun",
            path.join(watcher, "watch-pr", "watch-pr"),
            "--owner",
            OWNER,
            "--repo",
            `${NAME}-does-not-exist`,
            "--pr",
            "1",
            "--interval",
            "1",
            "--max-query-errors",
            "2",
          ],
          {
            cwd: work,
            env: env(),
          },
        );
        const verdicts = stdout
          .split("\n")
          .filter((line) => line.startsWith("{"))
          .map(parseVerdict);
        expect(
          verdicts.filter((verdict) => verdict.kind === "RETRY").length,
        ).toBeGreaterThanOrEqual(1);
        expect(verdicts.at(-1)).toMatchObject({
          kind: "BLOCKER",
          exitCode: 7,
          blocker: { kind: "status-query" },
        });
        expect(code).toBe(7);
      },
    );

    await test(
      "a frozen queued stack advances only as GitHub confirms each merge, then completes",
      { timeout: 1_200_000 },
      async () => {
        const base = `${prefix}/queue-base`;
        await git("branch", base, "main");
        await git("push", "-q", "origin", base);
        branches.push(base);
        const q1 = await stackPr("q1", base, {
          [`${prefix}-q1.txt`]: "queue one\n",
        });
        const q2 = await stackPr("q2", q1.branch, {
          [`${prefix}-q2.txt`]: "queue two\n",
        });
        for (const number of [q1.number, q2.number])
          await settledChecks(number);
        const running = watch([
          "--queued-stack",
          "--stack-prs",
          `${String(q1.number)},${String(q2.number)}`,
          "--interval",
          "5",
          "--sweep-interval",
          "10",
          "--timeout",
          "900",
        ]);
        await delay(10_000);
        // The watcher never merges; the operator does, and the watcher confirms each merge from GitHub. As in the
        // Shipping playbook, the next PR's base moves to trunk once the PR below it lands; deleting the merged branch
        // first would close it instead.
        await gh("pr", "merge", String(q1.number), "--repo", REPO, "--merge");
        await gh(
          "pr",
          "edit",
          String(q2.number),
          "--repo",
          REPO,
          "--base",
          base,
        );
        await settledChecks(q2.number);
        await gh("pr", "merge", String(q2.number), "--repo", REPO, "--merge");
        const result = await running;
        const kinds = result.verdicts.map((verdict) => verdict.kind);
        expect(kinds[0]).toBe("QUEUE");
        expect(kinds).toContain("ADVANCE");
        expect(result.last).toMatchObject({
          kind: "COMPLETE",
          terminal: true,
          exitCode: 0,
        });
        const merged = mergedList(required(result.last)["merged"]);
        expect(merged.map((entry) => entry.context.number)).toEqual([
          q1.number,
          q2.number,
        ]);
        for (const number of [q1.number, q2.number])
          expect((await pr(number)).mergedAt).toBe(
            required(merged.find((entry) => entry.context.number === number))
              .mergedAt,
          );
        for (const number of [q1.number, q2.number])
          opened.splice(opened.indexOf(number), 1);
      },
    );
  },
);
