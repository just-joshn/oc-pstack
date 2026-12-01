/**
 * The source lock (spec section 1 and section 34 row "Source lock"): the shipped tree is exactly the pinned upstream
 * snapshot after the recorded substitutions, and `--check` catches each kind of drift. The negative controls run in a
 * temporary copy of the package, never in the checkout.
 */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { chmod, cp, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..", "..")
let copy: string

async function check(root: string) {
  const child = Bun.spawn(["bun", path.join(root, "scripts", "vendor.ts"), "--check"], { cwd: root, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { code, output: `${stdout}${stderr}` }
}

/** Applies a change to the copy, runs the check, and puts the original bytes back. */
async function mutated(file: string, change: (text: string) => string) {
  const target = path.join(copy, file)
  const original = await readFile(target)
  await writeFile(target, change(original.toString("utf8")))
  try {
    return await check(copy)
  } finally {
    await writeFile(target, original)
  }
}

beforeAll(async () => {
  copy = await mkdtemp(path.join(await realpath(tmpdir()), "oc-pstack-vendor-"))
  const skip = new Set(["node_modules", ".git", ".tmp", "test"])
  await cp(ROOT, copy, { recursive: true, filter: (source) => !skip.has(path.relative(ROOT, source).split(path.sep)[0]!) })
}, 60_000)

afterAll(async () => {
  if (copy) await rm(copy, { recursive: true, force: true })
})

test("the checkout's shipped tree verifies against the pinned snapshot and every substitution", async () => {
  const result = await check(ROOT)
  expect(result.code, result.output).toBe(0)
  expect(result.output).toContain("verified: 613 verbatim, 52 adapted, 6 excluded, 218 substitutions")
}, 60_000)

test("a copy verifies too, so each negative control below isolates its own change", async () => {
  expect((await check(copy)).code).toBe(0)
}, 60_000)

test("a hand edit to a shipped file is caught", async () => {
  const adapted = await mutated("skills/setup-pstack/SKILL.md", (text) => text.replace("pstack_models", "pstack_modelz"))
  expect(adapted.code).toBe(1)
  expect(adapted.output).toContain("skills/setup-pstack/SKILL.md: differs from the vendored build")
  const verbatim = await mutated("skills/principle-laziness-protocol/SKILL.md", (text) => `${text}\n`)
  expect(verbatim.output).toContain("skills/principle-laziness-protocol/SKILL.md: differs from the vendored build")
}, 60_000)

test("a file the build does not produce is caught", async () => {
  const extra = path.join(copy, "skills", "poteto-mode", "playbooks", "unreviewed.md")
  await writeFile(extra, "# not upstream\n")
  try {
    const result = await check(copy)
    expect(result.code).toBe(1)
    expect(result.output).toContain("skills/poteto-mode/playbooks/unreviewed.md: not produced by the vendored build")
  } finally {
    await rm(extra)
  }
}, 60_000)

test("drift in the pinned snapshot is caught by its blob hash", async () => {
  const result = await mutated("upstream/snapshot/pstack/skills/why/SKILL.md", (text) => text.replace("why", "Why"))
  expect(result.code).toBe(1)
  expect(result.output).toContain("pstack/skills/why/SKILL.md: snapshot bytes do not match pinned blob")
}, 60_000)

test("a substitution whose match count changed is caught", async () => {
  const result = await mutated("upstream/substitutions.yaml", (text) =>
    text.replace("  - id: poteto-mode.kickoff-agents\n    file: pstack/skills/poteto-mode/SKILL.md\n    count: 1", "  - id: poteto-mode.kickoff-agents\n    file: pstack/skills/poteto-mode/SKILL.md\n    count: 2"),
  )
  expect(result.code).toBe(1)
  expect(result.output).toContain("rule poteto-mode.kickoff-agents expected 2 match(es), found 1")
}, 60_000)

test("a Cursor-specific token no reviewed entry covers is caught", async () => {
  const entry = "  - file: pstack/skills/poteto-help/SKILL.md\n    count: 1\n    why: \"Provenance: the public upstream original is the unadapted Cursor file.\"\n    match: |-\n      Its upstream original, written for Cursor, is\n"
  const result = await mutated("upstream/substitutions.yaml", (text) => {
    expect(text).toContain(entry)
    return text.replace(entry, "")
  })
  expect(result.code).toBe(1)
  expect(result.output).toContain("skills/poteto-help/SKILL.md")
}, 60_000)

test("a changed file mode is caught", async () => {
  const script = path.join(copy, "skills", "poteto-mode", "scripts", "watch-pr", "watch-pr")
  const before = (await stat(script)).mode
  await chmod(script, 0o644)
  try {
    const result = await check(copy)
    expect(result.code).toBe(1)
    expect(result.output).toContain("skills/poteto-mode/scripts/watch-pr/watch-pr: file mode differs from upstream")
  } finally {
    await chmod(script, before)
  }
}, 60_000)

test("the recorded inventory going stale is caught", async () => {
  const result = await mutated("upstream/revisions.json", (text) => text.replace(/"disposition": "verbatim"/, '"disposition": "adapted"'))
  expect(result.code).toBe(1)
  expect(result.output).toContain("upstream/revisions.json files[] is stale")
}, 60_000)
