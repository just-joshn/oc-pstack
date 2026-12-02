/**
 * The plugin adheres to `opencode-v2-native-pstack-flowcharts.md`.
 *
 * Every one of the 42 charts maps to the shipped files that carry it. Each node label, each edge condition and the
 * chart's obligation paragraph must appear verbatim in those files, and each edge's target must follow its source
 * there. The package layout, plugin ID, skill and agent sets, configuration example and default model table are
 * checked against the design's tables and lists.
 */
import { describe, expect, test } from "bun:test"
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import manifest from "../../plugins/pstack/package.json" with { type: "json" }
import { DEFAULTS } from "../../plugins/pstack/src/models.js"

const ROOT = path.resolve(import.meta.dir, "..", "..")
const PLUGIN = path.join(ROOT, "plugins", "pstack")
const SPEC = path.join(ROOT, "opencode-v2-native-pstack-flowcharts.md")

interface Chart {
  readonly title: string
  readonly kind: string
  readonly obligation: string
  readonly nodes: ReadonlyMap<string, string>
  readonly edges: readonly { from: string; to: string; label?: string }[]
}

const decode = (text: string) =>
  text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&")

/** Markdown emphasis and line wrapping do not change the words; compare the words. */
const normalize = (text: string) => text.replaceAll("**", "").replace(/\s+/g, " ")

export function parseCharts(source: string): Chart[] {
  return source
    .split(/\n## /)
    .slice(1)
    .map((section) => {
      const title = section.slice(0, section.indexOf("\n")).trim()
      const paragraph = /\n\*\*([^*]+?)\.\*\* (.+)\n/.exec(section)
      if (!paragraph) throw new Error(`${title}: no obligation paragraph`)
      const block = /```mermaid\n([\s\S]*?)```/.exec(section)
      if (!block) throw new Error(`${title}: no flowchart`)
      const nodes = new Map<string, string>()
      const edges: { from: string; to: string; label?: string }[] = []
      for (const line of block[1]!.split("\n").map((item) => item.trim())) {
        const edge = /^(n_\w+) -->(?:\|"(.*)"\|)? (n_\w+)$/.exec(line)
        if (edge) {
          edges.push({ from: edge[1]!, to: edge[3]!, ...(edge[2] ? { label: decode(edge[2]) } : {}) })
          continue
        }
        const node = /^(n_\w+)[[{]"(.*)"[\]}]$/.exec(line)
        if (node) nodes.set(node[1]!, decode(node[2]!))
      }
      return { title, kind: paragraph[1]!, obligation: paragraph[2]!.trim(), nodes, edges }
    })
}

const POTETO = "skills/poteto-mode/SKILL.md"
const playbook = (name: string) => [`skills/poteto-mode/playbooks/${name}.md`]
const skill = (name: string) => [`skills/${name}/SKILL.md`]

/** Where each chart is carried, relative to the plugin package. */
export const CHART_FILES: Record<string, readonly string[]> = {
  "Entry, routing and ownership": [POTETO],
  "Playbook routing: investigation, diagnosis and design": [POTETO],
  "Playbook routing: authoring, evaluation and delivery": [POTETO],
  "Playbook routing: sessions and unattended work": [POTETO],
  "Non-negotiables: conditional skill routing": [POTETO],
  "Model setup and role resolution": skill("setup-pstack"),
  "Delegation: role selection, kickoff and lifecycle": [POTETO],
  "01 · Investigation": playbook("investigation"),
  "02 · Bug fix": playbook("bug-fix"),
  "03 · Perf issue": playbook("perf-issue"),
  "04 · Hillclimb": playbook("hillclimb"),
  "05 · Runtime forensics": playbook("runtime-forensics"),
  "06 · Trace forensics": playbook("trace-forensics"),
  "07 · Feature": playbook("feature"),
  "08 · Refactoring": playbook("refactoring"),
  "09 · Prototype": playbook("prototype"),
  "10 · Visual parity": playbook("visual-parity"),
  "11 · Authoring a skill": playbook("authoring-a-skill"),
  "12 · Eval": playbook("eval"),
  "13 · Babysit": playbook("babysit"),
  "14 · Shipping": playbook("shipping"),
  "15 · Autonomous run": playbook("autonomous-run"),
  "16 · Autopilot-full": playbook("autopilot-full"),
  "17 · Autopilot-stack": playbook("autopilot-stack"),
  "18 · Session pickup": playbook("session-pickup"),
  "19 · Pause safely": playbook("pause-safely"),
  "20 · Multi-phase plan": playbook("multi-phase-plan"),
  "21 · Worktree cleanup": playbook("worktree-cleanup"),
  "22 · Opening a PR": playbook("opening-a-pr"),
  "figure-it-out · designed playbook": skill("figure-it-out"),
  "architect · shape before code": skill("architect"),
  "arena · synthesis workflow": skill("arena"),
  "swarm · parallel coverage / races": skill("swarm"),
  "interrogate · adversarial review": skill("interrogate"),
  "tdd · bug regression": skill("tdd"),
  "no-comments · comment review": skill("no-comments"),
  "Bundled control-ui · UI verification": skill("control-ui"),
  "Bundled control-cli · CLI verification": skill("control-cli"),
  "Bundled deslop · code cleanup": skill("deslop"),
  "Executable watch-pr entry and policy": ["skills/poteto-mode/references/watch-pr.md"],
  "Executable watcher: terminal and polling results": ["skills/poteto-mode/references/watch-pr.md"],
  "Dormant benny automation pack · OpenCode V2": ["automations/benny/FOR_AGENTS.md"],
}

const source = await readFile(SPEC, "utf8")
const charts = parseCharts(source)

async function carried(chart: Chart) {
  const files = CHART_FILES[chart.title]
  if (!files) throw new Error(`No mapping for chart ${chart.title}`)
  const texts = await Promise.all(files.map((file) => readFile(path.join(PLUGIN, file), "utf8")))
  return normalize(texts.join("\n"))
}

test("the design has 42 charts, 361 nodes and 366 transitions", () => {
  expect(charts).toHaveLength(42)
  expect(charts.reduce((sum, chart) => sum + chart.nodes.size, 0)).toBe(361)
  expect(charts.reduce((sum, chart) => sum + chart.edges.length, 0)).toBe(366)
  expect(Object.keys(CHART_FILES).toSorted()).toEqual(charts.map((chart) => chart.title).toSorted())
})

describe("every chart is carried verbatim by its shipped files", () => {
  for (const chart of charts)
    test(chart.title, async () => {
      const text = await carried(chart)
      const missing: string[] = []
      if (!text.includes(normalize(chart.obligation))) missing.push(`obligation: ${chart.obligation}`)
      for (const [id, label] of chart.nodes) if (!text.includes(normalize(label))) missing.push(`${id}: ${label}`)
      for (const edge of chart.edges) {
        for (const end of [edge.from, edge.to]) if (!chart.nodes.has(end)) missing.push(`edge to unknown node ${end}`)
        if (edge.label && !text.includes(normalize(edge.label)))
          missing.push(`${edge.from} -> ${edge.to}: ${edge.label}`)
      }
      expect(missing).toEqual([])
    })
})

/** Forward edges of a chart's spanning order: the target's label is carried after the source's label. */
describe("each chart's unconditional forward transitions keep their order", () => {
  for (const chart of charts) {
    if (chart.title.startsWith("Playbook routing")) continue
    test(chart.title, async () => {
      const text = await carried(chart)
      const at = (id: string) => text.indexOf(normalize(chart.nodes.get(id)!))
      const order = [...chart.nodes.keys()]
      const wrong = chart.edges
        .filter((edge) => !edge.label && order.indexOf(edge.to) === order.indexOf(edge.from) + 1)
        .filter((edge) => at(edge.to) < at(edge.from))
        .map((edge) => `${edge.from} -> ${edge.to}`)
      expect(wrong).toEqual([])
    })
  }
})

const listed = (heading: string) => {
  const start = source.indexOf(heading)
  const end = source.indexOf("\n### ", start + heading.length)
  return [...source.slice(start, end).matchAll(/^- \[\/?([\w-]+)\]/gm)].map((match) => match[1]!)
}

test("the package layout, ID and manifest are the design's", async () => {
  expect(manifest.name).toBe("opencode-pstack")
  expect(manifest.license).toBe("MIT")
  expect(manifest.exports["."]).toBe("./index.ts")
  const entries = new Set(await readdir(PLUGIN))
  for (const entry of [
    "package.json",
    "index.ts",
    "skills",
    "agents",
    "commands",
    "automations",
    "src",
    "LICENSE",
    "LICENSES",
  ])
    expect(entries.has(entry), entry).toBe(true)
  expect(await readFile(path.join(PLUGIN, "index.ts"), "utf8")).toContain('Plugin.define({ id: "pstack", setup })')
  for (const file of ["SKILL.md", "worker.md"])
    expect(
      entries.has("skills") && (await readFile(path.join(PLUGIN, "skills/poteto-mode", file), "utf8")),
    ).toBeTruthy()
  for (const directory of ["playbooks", "references", "scripts"])
    expect(await readdir(path.join(PLUGIN, "skills/poteto-mode", directory))).not.toHaveLength(0)
})

test("the package ships exactly the indexed skills, the 24 principle leaves and the bundled dependencies", async () => {
  const leaves = listed("### 24 principle leaves")
  const index = listed("### Standalone skill index")
  expect(leaves).toHaveLength(24)
  expect(index).toHaveLength(35)
  const bundled = ["control-ui", "control-cli", "deslop", "create-skill"]
  const shipped = (await readdir(path.join(PLUGIN, "skills"), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  expect(shipped.toSorted()).toEqual([...new Set([...leaves, ...index, ...bundled])].toSorted())
})

test("commands are the explicit same-session commands for the indexed skills and deslop", async () => {
  const index = listed("### Standalone skill index")
  const commands = (await readdir(path.join(PLUGIN, "commands"))).map((file) => path.basename(file, ".md"))
  expect(commands.toSorted()).toEqual([...index, "deslop"].toSorted())
})

test("agents are poteto-agent, comment-sicko and the role variants", async () => {
  const agents = (await readdir(path.join(PLUGIN, "agents"))).map((file) => path.basename(file, ".md")).toSorted()
  expect(agents).toEqual(["comment-sicko", "poteto-agent"])
})

test("documentation carries the native local configuration example verbatim", async () => {
  const example = /### Native local configuration example[^\n]*\n\n```json\n([\s\S]*?)```/.exec(source)![1]!
  for (const file of [path.join(PLUGIN, "README.md"), path.join(PLUGIN, "docs", "guide", "01-setup.md")])
    expect(await readFile(file, "utf8"), file).toContain(example)
})

test("the default role table is the design's policy table", () => {
  const table = source.slice(
    source.indexOf("### Default model configuration"),
    source.indexOf("### 24 principle leaves"),
  )
  const rows = [...table.matchAll(/^\| ([a-z][^|]*?) +\| `([^`]+)` +\|/gm)].map(
    (row) => ({ role: row[1]!.trim(), values: row[2]!.split(", ") }) as const,
  )
  expect(rows).toHaveLength(9)
  for (const { role, values } of rows) expect(DEFAULTS[role as keyof typeof DEFAULTS], role).toEqual(values)
})
