import { afterEach, beforeEach, test, describe } from "node:test";
import { expect } from "expect";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PACKAGE_ROOT } from "../paths.ts";

const audit = path.join(
  PACKAGE_ROOT,
  "skills/poteto-mode/scripts/worktree-audit.sh",
);

let root: string;
let repo: string;
let remote: string;
let bin: string;
let env: Record<string, string>;

const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", ["-C", cwd, ...args], { env });
  if (result.status !== 0)
    throw new Error(result.stderr.toString(), { cause: result.error });
  return result.stdout.toString().trim();
};
const runAudit = (...args: string[]) =>
  spawnSync("bash", [audit, ...args, repo], { env });
const row = (output: string, worktree: string) =>
  output.split("\n").find((line) => line.endsWith(`\t${worktree}`)) ??
  `no row for ${worktree}\n${output}`;

async function forge(
  prs: { number: number; state: string; headRefName: string }[],
) {
  await writeFile(
    path.join(bin, "gh"),
    `#!/bin/sh\necho '${JSON.stringify(prs)}'\n`,
    { mode: 0o755 },
  );
}

await describe("worktree-audit", async () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "pstack-audit-")));
    repo = path.join(root, "repo");
    remote = path.join(root, "remote.git");
    bin = path.join(root, "bin");
    env = {
      HOME: root,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
    };
    await mkdir(repo);
    await mkdir(bin);
    await writeFile(path.join(bin, "origin"), "#!/bin/sh\nexit 1\n", {
      mode: 0o755,
    });
    await forge([]);
    git(repo, "init", "-q", "-b", "local");
    git(repo, "init", "-q", "--bare", "-b", "integration", remote);
    git(repo, "commit", "-q", "--allow-empty", "-m", "fixture");
    git(repo, "remote", "add", "forge", remote);
    git(repo, "push", "-q", "-u", "forge", "HEAD:refs/heads/integration");
    git(repo, "remote", "set-head", "forge", "integration");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  await test("a worktree with a recent OpenCode session from the inventory is held for review", async () => {
    const worktree = path.join(root, "recent");
    git(repo, "worktree", "add", "-q", "-b", "recent", worktree);
    const sessions = path.join(root, "sessions.json");
    await writeFile(
      sessions,
      JSON.stringify({
        sessions: [],
        workers: [],
        lastSessionUpdated: { [worktree]: Date.now() },
      }),
    );
    const output = runAudit(
      "-b",
      "forge/integration",
      "--sessions-json",
      sessions,
    ).stdout.toString();
    expect(row(output, worktree)).toContain("\tverify-recent-chat\t");
  });

  const inventoryBucket = async (
    worktree: string,
    inventory: Record<string, unknown>,
  ) => {
    const sessions = path.join(root, "sessions.json");
    await writeFile(
      sessions,
      JSON.stringify({ sessions: [], workers: [], ...inventory }),
    );
    const output = runAudit(
      "-b",
      "forge/integration",
      "--sessions-json",
      sessions,
    ).stdout.toString();
    return row(output, worktree);
  };

  await test("a recent session recorded under a symlink alias holds the real worktree", async () => {
    const worktree = path.join(root, "aliased");
    git(repo, "worktree", "add", "-q", "-b", "aliased", worktree);
    const alias = path.join(root, "alias");
    await symlink(worktree, alias);
    const line = await inventoryBucket(worktree, {
      lastSessionUpdated: { [alias]: Date.now() },
    });
    expect(line).toContain("\tverify-recent-chat\t");
  });

  await test("an active session in the inventory holds a worktree whose last update is old", async () => {
    const worktree = path.join(root, "busy");
    git(repo, "worktree", "add", "-q", "-b", "busy", worktree);
    const line = await inventoryBucket(worktree, {
      sessions: [
        { id: "ses_a", directory: worktree, updated: 1, active: true },
      ],
      lastSessionUpdated: { [worktree]: 1 },
    });
    expect(line).toContain("\tverify-recent-chat\t");
  });

  for (const state of ["pending", "placed", "running"]) {
    await test(`a ${state} worker in the inventory holds its worktree`, async () => {
      const worktree = path.join(root, "worker");
      git(repo, "worktree", "add", "-q", "-b", "worker", worktree);
      const line = await inventoryBucket(worktree, {
        workers: [{ id: "ses_w", directory: worktree, state }],
      });
      expect(line).toContain("\tverify-recent-chat\t");
    });
  }

  await test("an idle old session does not hold a worktree", async () => {
    const worktree = path.join(root, "stale");
    git(repo, "worktree", "add", "-q", "-b", "stale", worktree);
    const line = await inventoryBucket(worktree, {
      sessions: [
        { id: "ses_a", directory: worktree, updated: 1, active: false },
      ],
      workers: [{ id: "ses_w", directory: worktree, state: "idle" }],
      lastSessionUpdated: { [worktree]: 1 },
    });
    expect(line).not.toContain("verify-recent-chat");
  });
});
