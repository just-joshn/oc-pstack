/**
 * Vendored resource loading (spec sections 2 and 3): the runtime frontmatter reader agrees with a full YAML parser on
 * every shipped skill and agent, and the loaders see what upstream ships.
 */
import { expect, test } from "bun:test"
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { loadAgents, loadSkills, PACKAGE_ROOT, parseFrontmatter } from "../../src/resources"

const FIELDS = ["name", "description", "disable-model-invocation", "model"] as const

async function vendoredFiles() {
  const skills = (await readdir(path.join(PACKAGE_ROOT, "skills"), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(PACKAGE_ROOT, "skills", entry.name, "SKILL.md"))
  const agents = (await readdir(path.join(PACKAGE_ROOT, "agents"))).filter((name) => name.endsWith(".md")).map((name) => path.join(PACKAGE_ROOT, "agents", name))
  return [...skills, ...agents]
}

test("the frontmatter reader matches a full YAML parser on every vendored skill and agent", async () => {
  const files = await vendoredFiles()
  expect(files.length).toBe(78 + 4)
  for (const file of files) {
    const source = await readFile(file, "utf8")
    const block = /^---\n([\s\S]*?)\n---\n/.exec(source)
    expect(block, file).not.toBeNull()
    const expected = Bun.YAML.parse(block![1]!) as Record<string, unknown>
    const { data, body } = parseFrontmatter(source)
    for (const field of FIELDS) {
      const want = expected[field]
      if (want === undefined) expect(data[field], `${file} ${field}`).toBeUndefined()
      else expect(data[field], `${file} ${field}`).toEqual(want as never)
    }
    expect(body, file).toBe(source.slice(block![0].length))
  }
})

test("folded and literal block scalars keep YAML's chomping", () => {
  const source = "---\nfolded: >-\n  one\n  two\n\n  three\nliteral: |\n  keep\n  lines\nquoted: 'it''s'\nlist: [\"a\", \"b\"]\nflag: true\n---\nbody\n"
  const { data, body } = parseFrontmatter(source)
  expect(data).toEqual(Bun.YAML.parse(source.split("---\n")[1]!) as never)
  expect(body).toBe("body\n")
})

test("the loaders return every vendored skill and agent, with upstream's model-invocation flag", async () => {
  const [skills, agents] = await Promise.all([loadSkills(), loadAgents()])
  expect(skills).toHaveLength(78)
  expect(skills.some((skill) => skill.id === "create-skill")).toBe(true)
  expect(skills.find((skill) => skill.id === "poteto-mode")).toMatchObject({ autoinvoke: false, name: "poteto-mode" })
  expect(skills.find((skill) => skill.id === "setup-pstack")?.autoinvoke).toBe(true)
  expect(skills.every((skill) => skill.path === path.join(PACKAGE_ROOT, "skills", skill.id, "SKILL.md"))).toBe(true)
  expect(agents.map((agent) => agent.id).toSorted()).toEqual(["ci-watcher", "comment-sicko", "poteto-agent", "thermo-nuclear-code-quality-review"])
  // The Cursor slug stays data; registration resolves a role model instead of passing it through.
  expect(agents.find((agent) => agent.id === "poteto-agent")?.model).toBe("claude-opus-5-5-xhigh-fast")
})
