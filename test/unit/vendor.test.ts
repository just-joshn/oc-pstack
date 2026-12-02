import { afterAll, beforeAll, expect, test } from "bun:test"
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..", "..")
let copy: string

async function vendor(root: string) {
  const child = Bun.spawn(["bun", path.join(root, "scripts", "vendor.ts")], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, output: `${stdout}${stderr}` }
}

/** Applies a change to the copy, runs the generator, and puts the original bytes back. */
async function mutated(file: string, change: (text: string) => string) {
  const target = path.join(copy, file)
  const original = await readFile(target)
  await writeFile(target, change(original.toString("utf8")))
  try {
    return await vendor(copy)
  } finally {
    await writeFile(target, original)
  }
}

beforeAll(async () => {
  copy = await mkdtemp(path.join(await realpath(tmpdir()), "oc-pstack-vendor-"))
  const skip = new Set(["node_modules", ".git", ".tmp", "test"])
  await cp(ROOT, copy, {
    recursive: true,
    filter: (source) => !skip.has(path.relative(ROOT, source).split(path.sep)[0]!),
  })
}, 60_000)

afterAll(async () => {
  if (copy) await rm(copy, { recursive: true, force: true })
})

test("the pinned snapshot generates the shipped resource tree", async () => {
  const result = await vendor(copy)
  expect(result.code, result.output).toBe(0)
  expect(await readFile(path.join(copy, "plugins/pstack/skills/poteto-mode/SKILL.md"), "utf8")).toContain(
    "pstack_spawn",
  )
}, 60_000)

test("drift in the pinned snapshot is caught by its blob hash", async () => {
  const result = await mutated("upstream/snapshot/pstack/skills/why/SKILL.md", (text) => text.replace("why", "Why"))
  expect(result.code).toBe(1)
  expect(result.output).toContain("pstack/skills/why/SKILL.md: snapshot bytes do not match pinned blob")
}, 60_000)

test("a substitution whose match count changed is caught", async () => {
  const result = await mutated("upstream/substitutions.yaml", (text) =>
    text.replace(
      "  - id: poteto-mode.kickoff-agents\n    file: pstack/skills/poteto-mode/SKILL.md\n    count: 1",
      "  - id: poteto-mode.kickoff-agents\n    file: pstack/skills/poteto-mode/SKILL.md\n    count: 2",
    ),
  )
  expect(result.code).toBe(1)
  expect(result.output).toContain("rule poteto-mode.kickoff-agents expected 2 match(es), found 1")
}, 60_000)

test("a Cursor-specific token no reviewed entry covers is caught", async () => {
  const entry =
    '  - file: pstack/skills/poteto-help/SKILL.md\n    count: 1\n    why: "Provenance: the public upstream original is the unadapted Cursor file."\n    match: |-\n      Its upstream original, written for Cursor, is\n'
  const result = await mutated("upstream/substitutions.yaml", (text) => {
    expect(text).toContain(entry)
    return text.replace(entry, "")
  })
  expect(result.code).toBe(1)
  expect(result.output).toContain("plugins/pstack/skills/poteto-help/SKILL.md")
}, 60_000)
