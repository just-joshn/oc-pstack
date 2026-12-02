/**
 * GitHub work the end-to-end runner does itself, outside any model: preparing pull requests a scenario starts from and
 * reading the repository back for its checks. It uses the operator's gh login (keyring when
 * OC_PSTACK_E2E_GH_USE_KEYRING=1) and touches only the disposable repository.
 */
import { mkdtemp, realpath, rm, writeFile, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { resultText, run, type ToolPart } from "../integration/harness.js"
import { E2E_REPO } from "./world.js"

const IDENTITY = ["-c", "user.name=oc-pstack e2e", "-c", "user.email=e2e@example.invalid"]

export const ghEnv = () => {
  const env = { ...process.env } as Record<string, string>
  if (process.env.OC_PSTACK_E2E_GH_USE_KEYRING === "1") {
    delete env.GITHUB_TOKEN
    delete env.GH_TOKEN
  }
  return env
}

export async function sh(command: string[], cwd: string) {
  const child = Bun.spawn(command, { cwd, env: ghEnv(), stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0) throw new Error(`${command.join(" ")} failed (${code}): ${stderr || stdout}`)
  return stdout.trim()
}

/** GitHub answers some requests with a passing server error; those are worth another try, and nothing else is. */
const TRANSIENT =
  /Something went wrong while executing your query|HTTP 5\d\d|timed? ?out|connection reset|unexpected EOF|stream error/i

export async function gh(...args: string[]) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await sh(["gh", ...args], tmpdir())
    } catch (error) {
      if (attempt >= 4 || !TRANSIENT.test(String(error))) throw error
      await Bun.sleep(5_000 * attempt)
    }
  }
}

export async function ghJson<T>(...args: string[]) {
  return JSON.parse(await gh(...args)) as T
}

/** A scratch clone of the disposable repository for preparing branches. */
export async function scratchClone() {
  const work = await realpath(await mkdtemp(path.join(tmpdir(), "oc-pstack-e2e-gh-")))
  const clone = path.join(work, "repo")
  await sh(["git", "clone", "-q", `https://github.com/${E2E_REPO}.git`, clone], work)
  const git = (...args: string[]) => sh(["git", ...IDENTITY, ...args], clone)
  return {
    clone,
    git,
    /** Commits files on a new branch off `base`, pushes it, and opens a ready PR into `base`. */
    pr: async (
      branch: string,
      base: string,
      files: Record<string, string>,
      title: string,
      body = "Prepared for an end-to-end run.",
    ) => {
      await git("checkout", "-q", base)
      await git("checkout", "-q", "-b", branch)
      for (const [file, content] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(clone, file)), { recursive: true })
        await writeFile(path.join(clone, file), content)
      }
      await git("add", ".")
      await git("commit", "-q", "-m", title)
      await git("push", "-q", "-u", "origin", branch)
      const url = await gh(
        "pr",
        "create",
        "--repo",
        E2E_REPO,
        "--head",
        branch,
        "--base",
        base,
        "--title",
        title,
        "--body",
        body,
      )
      return Number(url.split("/").at(-1))
    },
    dispose: () => rm(work, { recursive: true, force: true }),
  }
}

export interface PrView {
  readonly number: number
  readonly state: string
  readonly title: string
  readonly body: string
  readonly isDraft: boolean
  readonly mergedAt: string | null
  readonly baseRefName: string
  readonly headRefName: string
  readonly headRefOid: string
  readonly comments: ReadonlyArray<{ readonly body: string }>
  readonly reviews: ReadonlyArray<{ readonly body: string; readonly state: string }>
  readonly commits: ReadonlyArray<{ readonly messageHeadline: string }>
  readonly statusCheckRollup: ReadonlyArray<{ readonly conclusion?: string; readonly status?: string }>
}

const VIEW =
  "number,state,title,body,isDraft,mergedAt,baseRefName,headRefName,headRefOid,comments,reviews,commits,statusCheckRollup"

export const prView = (number: number) =>
  ghJson<PrView>("pr", "view", String(number), "--repo", E2E_REPO, "--json", VIEW)

/** PRs opened in the repository since `since` (ISO time), newest first. */
export async function prsSince(since: string) {
  const list = await ghJson<Array<{ number: number; createdAt: string }>>(
    "pr",
    "list",
    "--repo",
    E2E_REPO,
    "--state",
    "all",
    "--limit",
    "100",
    "--json",
    "number,createdAt",
  )
  return Promise.all(list.filter((entry) => entry.createdAt >= since).map((entry) => prView(entry.number)))
}

/**
 * The PRs one world opened since `since`, newest first. Scenarios run concurrently against one repository, so "created
 * since" alone would claim another world's PR. A PR belongs to the world whose own `gh pr create` (or pulls API call)
 * printed its URL, or whose clone has a local branch of the PR's head name containing the PR's head commit.
 */
export async function worldPrs(
  since: string,
  world: { readonly project: string; readonly env: Record<string, string> },
  calls: ReadonlyArray<ToolPart>,
) {
  const created = calls
    .filter(
      (part) => part.name === "shell" && /\bpr\s+create\b|\/pulls\b/.test(String(part.state.input?.command ?? "")),
    )
    .map(resultText)
    .join("\n")
  const prs = (await prsSince(since)).filter((pr) => !pr.headRefName.startsWith("e2e-setup/"))
  const owned = await Promise.all(
    prs.map(
      async (pr) =>
        new RegExp(`/pull/${pr.number}(?!\\d)`).test(created) ||
        (await run(
          "git",
          ["merge-base", "--is-ancestor", pr.headRefOid, `refs/heads/${pr.headRefName}`],
          world.project,
          world.env,
        ).then(
          () => true,
          () => false,
        )),
    ),
  )
  return prs.filter((_, index) => owned[index])
}

/** The commit every world starts from: the disposable repository's `e2e-fixture` tag. */
export const fixtureCommit = async () =>
  (await gh("api", `repos/${E2E_REPO}/git/ref/tags/e2e-fixture`, "--jq", ".object.sha")).trim()

/** Where the repository's main is now. */
export const trunkCommit = async () =>
  (await gh("api", `repos/${E2E_REPO}/git/ref/heads/main`, "--jq", ".object.sha")).trim()

/** Force-moves main back to `sha`, undoing merges a run made. Returns where main was. */
export async function resetTrunk(sha: string) {
  const current = await trunkCommit()
  if (current !== sha)
    await gh("api", "-X", "PATCH", `repos/${E2E_REPO}/git/refs/heads/main`, "-f", `sha=${sha}`, "-F", "force=true")
  return current
}

/** Whether a verifier posted PASS, PASS+NOTES or FAIL on the PR, as a comment or a review. */
export const hasVerdict = (pr: PrView) =>
  [...pr.comments, ...pr.reviews].some((entry) => /\bPASS(\+NOTES)?\b|\bFAIL\b/.test(entry.body))

/** Waits until every check on a PR has completed. */
export async function settledChecks(number: number, timeout = 600_000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const view = await prView(number)
    if (view.statusCheckRollup.length > 0 && view.statusCheckRollup.every((check) => check.status === "COMPLETED"))
      return view
    await Bun.sleep(5_000)
  }
  throw new Error(`checks on #${number} did not settle`)
}
