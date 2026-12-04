#!/usr/bin/env node
/**
 * Seeds a disposable GitHub repository with the end-to-end fixture (`test/fixtures/e2e-repo.json`): one commit on main,
 * tagged `e2e-fixture`, which every world starts from and the playbook runner resets main to. The repository must
 * already exist and be one you can throw away; its main is replaced.
 *
 *   gh repo create <owner>/<name> --private
 *   OC_PSTACK_E2E_GITHUB_REPO=<owner>/<name> OC_PSTACK_E2E_GH_USE_KEYRING=1 node test/e2e/seed-repo.ts [--yes]
 *
 * Without --yes it refuses to replace a main that already has commits. `--remote <url>` pushes somewhere else, such as a
 * local bare repository, to try the script without GitHub. Pushes use the operator's own git credentials.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sh } from "./github-ops.ts";

const IDENTITY = [
  "-c",
  "user.name=oc-pstack e2e",
  "-c",
  "user.email=e2e@example.invalid",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function main(argv: string[]) {
  const repo = process.env["OC_PSTACK_E2E_GITHUB_REPO"] ?? "";
  const remote = argv.includes("--remote")
    ? (argv[argv.indexOf("--remote") + 1] ?? "")
    : repo
      ? `https://github.com/${repo}.git`
      : "";
  if (!remote)
    throw new Error(
      "Set OC_PSTACK_E2E_GITHUB_REPO to the disposable repository (owner/name), or pass --remote <url>.",
    );
  const parsed: unknown = JSON.parse(
    await readFile(
      path.join(import.meta.dirname, "..", "fixtures", "e2e-repo.json"),
      "utf8",
    ),
  );
  if (!isRecord(parsed)) throw new Error("The fixture is not a JSON object.");
  const files: Record<string, string> = {};
  for (const [file, content] of Object.entries(parsed)) {
    if (typeof content !== "string")
      throw new Error(`The fixture file ${file} is not text.`);
    files[file] = content;
  }
  const work = await mkdtemp(path.join(tmpdir(), "oc-pstack-e2e-seed-"));
  try {
    const existing = await sh(
      ["git", "ls-remote", remote, "refs/heads/main"],
      work,
    ).catch((error: unknown) => {
      throw new Error(
        `cannot reach ${remote}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    if (existing && !argv.includes("--yes"))
      throw new Error(
        `${remote} already has a main (${existing.split(/\s/, 1).join("")}). Pass --yes to replace it with the fixture.`,
      );
    const git = (...args: string[]) => sh(["git", ...IDENTITY, ...args], work);
    await git("init", "-q", "-b", "main");
    for (const [file, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(work, file)), { recursive: true });
      await writeFile(path.join(work, file), content);
    }
    await git("add", ".");
    await git("commit", "-q", "-m", "end-to-end fixture");
    await git("tag", "e2e-fixture");
    await git("push", "-q", "--force", remote, "main", "refs/tags/e2e-fixture");
    const head = await git("rev-parse", "HEAD");
    console.log(
      `seeded ${remote}: main and e2e-fixture at ${head} (${String(Object.keys(files).length)} files)`,
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (import.meta.main) await main(process.argv.slice(2));
