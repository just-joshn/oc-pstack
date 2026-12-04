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
const refs = () =>
  git(repo, "for-each-ref", "--format=%(refname) %(objectname)");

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
    root = await realpath(await mkdtemp(path.join(tmpdir(), "pstack audit ")));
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

  await test("the audit resolves the configured remote's base without fetching or writing refs", () => {
    const worktree = path.join(root, "worktree");
    git(repo, "worktree", "add", "-q", "-b", "local-review", worktree);
    git(worktree, "push", "-q", "-u", "forge", "HEAD:refs/heads/review");
    git(repo, "remote", "add", "other", path.join(root, "unreachable.git"));
    const before = refs();

    const result = runAudit();
    expect(result.stderr.toString()).toContain(
      "MERGED checks against forge/integration",
    );
    expect(result.stdout.toString()).toContain(
      "# base: refs/remotes/forge/integration",
    );
    expect(row(result.stdout.toString(), worktree)).toContain(
      "\tYES\tclean\tpushed\t",
    );
    expect(row(result.stdout.toString(), worktree)).toContain("\tsafe\t");

    const missing = runAudit("-b", "forge/missing");
    expect(missing.status).not.toBe(0);
    expect(missing.stderr.toString()).toContain(
      "base ref not found: refs/remotes/forge/missing (the audit does not fetch",
    );
    expect(refs()).toBe(before);

    git(repo, "config", "--unset", "branch.local.remote");
    const ambiguous = runAudit();
    expect(ambiguous.status).not.toBe(0);
    expect(ambiguous.stderr.toString()).toContain("pass -b <actual-base-ref>");
  });

  await test("untracked scratch and a closed, unmerged PR are never bucketed safe", async () => {
    const scratch = path.join(root, "scratch");
    const closed = path.join(root, "closed");
    git(repo, "worktree", "add", "-q", "-b", "scratchy", scratch);
    await writeFile(path.join(scratch, "notes.txt"), "keep me");
    git(repo, "worktree", "add", "-q", "-b", "abandoned", closed);
    git(closed, "commit", "-q", "--allow-empty", "-m", "not merged");
    await forge([{ number: 7, state: "CLOSED", headRefName: "abandoned" }]);

    const output = runAudit("-b", "forge/integration").stdout.toString();
    expect(row(output, scratch)).toContain("\tscratch:1\t");
    expect(row(output, scratch)).toContain("\thold-scratch\t");
    expect(row(output, closed)).toContain("\t#7/closed\t");
    expect(row(output, closed)).toContain("\treview\t");

    await forge([{ number: 7, state: "MERGED", headRefName: "abandoned" }]);
    expect(
      row(runAudit("-b", "forge/integration").stdout.toString(), closed),
    ).toContain("\tsafe\t");
  });

  await test("an active session or a live worker marks its checkout in use, matched by canonical path", async () => {
    const busy = path.join(root, "busy");
    const working = path.join(root, "working");
    const finished = path.join(root, "finished");
    for (const [worktree, branch] of [
      [busy, "busy"],
      [working, "working"],
      [finished, "finished"],
    ] as const)
      git(repo, "worktree", "add", "-q", "-b", branch, worktree);
    const alias = path.join(root, "alias");
    await symlink(root, alias);
    const sessions = path.join(root, "sessions.json");
    await writeFile(
      sessions,
      JSON.stringify({
        sessions: [
          {
            id: "ses_a",
            directory: path.join(alias, "busy"),
            active: true,
            updated: 0,
          },
        ],
        workers: [
          {
            id: "ses_w",
            directory: path.join(alias, "working"),
            state: "idle",
          },
          { id: "ses_r", directory: finished, state: "removed" },
        ],
        lastSessionUpdated: {},
      }),
    );

    const output = runAudit(
      "-b",
      "forge/integration",
      "--sessions-json",
      sessions,
    ).stdout.toString();
    expect(row(output, busy)).toContain("\thold-in-use\t");
    expect(row(output, working)).toContain("\thold-in-use\t");
    expect(row(output, finished)).toContain("\tsafe\t");
  });

  await test("a recent session recorded under another spelling of the path still counts", async () => {
    const worktree = path.join(root, "recent");
    git(repo, "worktree", "add", "-q", "-b", "recent", worktree);
    const alias = path.join(root, "alias");
    await symlink(root, alias);
    const sessions = path.join(root, "sessions.json");
    await writeFile(
      sessions,
      JSON.stringify({
        sessions: [],
        workers: [],
        lastSessionUpdated: { [path.join(alias, "recent")]: Date.now() },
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
});
