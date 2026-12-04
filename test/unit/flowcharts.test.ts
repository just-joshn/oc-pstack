import { describe, test } from "node:test";
import { expect } from "expect";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import manifest from "../../plugins/pstack/package.json" with { type: "json" };
import revisions from "../../upstream/revisions.json" with { type: "json" };
import { DEFAULTS } from "../../plugins/pstack/src/models.ts";
import { PACKAGE_ROOT as PLUGIN, REPO_ROOT } from "../paths.ts";

const SPEC = path.join(REPO_ROOT, "opencode-v2-native-pstack-flowcharts.md");

interface Chart {
  readonly title: string;
  readonly kind: string;
  readonly obligation: string;
  readonly nodes: ReadonlyMap<string, string>;
  readonly edges: readonly { from: string; to: string; label?: string }[];
}

const decode = (text: string) =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");

const normalize = (text: string) =>
  text.replaceAll("**", "").replace(/\s+/g, " ");

function capture(match: RegExpExecArray, index: number): string {
  const value = match[index];
  if (value === undefined)
    throw new Error(`Missing capture group ${String(index)} in ${match[0]}`);
  return value;
}

function isDefaultRole(role: string): role is keyof typeof DEFAULTS {
  return Object.hasOwn(DEFAULTS, role);
}

export function parseCharts(source: string): Chart[] {
  return source
    .split(/\n## /)
    .slice(1)
    .map((section) => {
      const title = section.slice(0, section.indexOf("\n")).trim();
      const paragraph = /\n\*\*([^*]+?)\.\*\* (.+)\n/.exec(section);
      if (!paragraph) throw new Error(`${title}: no obligation paragraph`);
      const block = /```mermaid\n([\s\S]*?)```/.exec(section);
      if (!block) throw new Error(`${title}: no flowchart`);
      const nodes = new Map<string, string>();
      const edges: { from: string; to: string; label?: string }[] = [];
      for (const line of capture(block, 1)
        .split("\n")
        .map((item) => item.trim())) {
        const edge = /^(n_\w+) -->(?:\|"(.*)"\|)? (n_\w+)$/.exec(line);
        if (edge) {
          const label = edge[2];
          edges.push({
            from: capture(edge, 1),
            to: capture(edge, 3),
            ...(label === undefined || label === ""
              ? {}
              : { label: decode(label) }),
          });
          continue;
        }
        const node = /^(n_\w+)[[{]"(.*)"[\]}]$/.exec(line);
        if (node) nodes.set(capture(node, 1), decode(capture(node, 2)));
      }
      return {
        title,
        kind: capture(paragraph, 1),
        obligation: capture(paragraph, 2).trim(),
        nodes,
        edges,
      };
    });
}

const POTETO = "skills/poteto-mode/SKILL.md";
const playbook = (name: string) => [`skills/poteto-mode/playbooks/${name}.md`];
const skill = (name: string) => [`skills/${name}/SKILL.md`];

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
  "Executable watch-pr entry and policy": [
    "skills/poteto-mode/references/watch-pr.md",
  ],
  "Executable watcher: terminal and polling results": [
    "skills/poteto-mode/references/watch-pr.md",
  ],
  "Dormant benny automation pack · OpenCode V2": [
    "automations/benny/FOR_AGENTS.md",
  ],
};

const source = await readFile(SPEC, "utf8");
const charts = parseCharts(source);

async function carried(chart: Chart) {
  const files = CHART_FILES[chart.title];
  if (!files) throw new Error(`No mapping for chart ${chart.title}`);
  const texts = await Promise.all(
    files.map((file) => readFile(path.join(PLUGIN, file), "utf8")),
  );
  return normalize(texts.join("\n"));
}

await test("the design has 42 charts, 361 nodes and 366 transitions", () => {
  expect(charts).toHaveLength(42);
  expect(charts.reduce((sum, chart) => sum + chart.nodes.size, 0)).toBe(361);
  expect(charts.reduce((sum, chart) => sum + chart.edges.length, 0)).toBe(366);
  expect(Object.keys(CHART_FILES).toSorted()).toEqual(
    charts.map((chart) => chart.title).toSorted(),
  );
});

await describe("every chart is carried verbatim by its shipped files", async () => {
  for (const chart of charts)
    await test(chart.title, async () => {
      const text = await carried(chart);
      const missing: string[] = [];
      if (!text.includes(normalize(chart.obligation)))
        missing.push(`obligation: ${chart.obligation}`);
      for (const [id, label] of chart.nodes)
        if (!text.includes(normalize(label))) missing.push(`${id}: ${label}`);
      for (const edge of chart.edges) {
        for (const end of [edge.from, edge.to])
          if (!chart.nodes.has(end))
            missing.push(`edge to unknown node ${end}`);
        if (
          edge.label !== undefined &&
          edge.label !== "" &&
          !text.includes(normalize(edge.label))
        )
          missing.push(`${edge.from} -> ${edge.to}: ${edge.label}`);
      }
      expect(missing).toEqual([]);
    });
});

await describe("each chart's unconditional forward transitions keep their order", async () => {
  for (const chart of charts) {
    if (chart.title.startsWith("Playbook routing")) continue;
    await test(chart.title, async () => {
      const text = await carried(chart);
      const labelOf = (id: string) => {
        const label = chart.nodes.get(id);
        if (label === undefined)
          throw new Error(`${chart.title}: no node ${id}`);
        return label;
      };
      const at = (id: string) => text.indexOf(normalize(labelOf(id)));
      const order = [...chart.nodes.keys()];
      const wrong = chart.edges
        .filter(
          (edge) =>
            (edge.label === undefined || edge.label === "") &&
            order.indexOf(edge.to) === order.indexOf(edge.from) + 1,
        )
        .filter((edge) => at(edge.to) < at(edge.from))
        .map((edge) => `${edge.from} -> ${edge.to}`);
      expect(wrong).toEqual([]);
    });
  }
});

const listed = (heading: string) => {
  const start = source.indexOf(heading);
  const end = source.indexOf("\n### ", start + heading.length);
  return [...source.slice(start, end).matchAll(/^- \[\/?([\w-]+)\]/gm)].map(
    (match) => capture(match, 1),
  );
};

await test("the package layout, ID and manifest are the design's", async () => {
  expect(manifest.name).toBe("@justjoshn/opencode-pstack");
  expect(manifest.license).toBe("MIT");
  expect(manifest.exports["."]).toBe("./index.ts");
  const entries = new Set(await readdir(PLUGIN));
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
    expect(entries.has(entry)).toBe(true);
  expect(await readFile(path.join(PLUGIN, "index.ts"), "utf8")).toContain(
    'Plugin.define({ id: "pstack", setup })',
  );
  for (const file of ["SKILL.md", "worker.md"])
    expect(
      await readFile(path.join(PLUGIN, "skills/poteto-mode", file), "utf8"),
    ).toBeTruthy();
  for (const directory of ["playbooks", "references", "scripts"])
    expect(
      await readdir(path.join(PLUGIN, "skills/poteto-mode", directory)),
    ).not.toHaveLength(0);
});

await test("the package ships exactly the indexed skills, the 24 principle leaves and the bundled dependencies", async () => {
  const leaves = listed("### 24 principle leaves");
  const index = listed("### Standalone skill index");
  expect(leaves).toHaveLength(24);
  expect(index).toHaveLength(36);
  const bundled = ["control-ui", "control-cli", "deslop", "create-skill"];
  const shipped = (
    await readdir(path.join(PLUGIN, "skills"), { withFileTypes: true })
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect(shipped.toSorted()).toEqual(
    [...new Set([...leaves, ...index, ...bundled])].toSorted(),
  );
});

await test("commands are the explicit same-session commands for the indexed skills and deslop", async () => {
  const index = listed("### Standalone skill index");
  const commands = (await readdir(path.join(PLUGIN, "commands"))).map((file) =>
    path.basename(file, ".md"),
  );
  expect(commands.toSorted()).toEqual([...index, "deslop"].toSorted());
});

await test("agents are poteto-agent, comment-sicko and the role variants", async () => {
  const agents = (await readdir(path.join(PLUGIN, "agents")))
    .map((file) => path.basename(file, ".md"))
    .toSorted();
  expect(agents).toEqual(["comment-sicko", "poteto-agent"]);
});

await test("documentation carries the native local configuration example verbatim", async () => {
  const exampleMatch =
    /### Native local configuration example[^\n]*\n\n```json\n([\s\S]*?)```/.exec(
      source,
    );
  if (exampleMatch === null)
    throw new Error("the design has no native local configuration example");
  const example = capture(exampleMatch, 1);
  for (const file of [
    path.join(PLUGIN, "README.md"),
    path.join(PLUGIN, "docs", "guide", "01-setup.md"),
  ])
    expect(await readFile(file, "utf8")).toContain(example);
});

await test("the default role table is the design's policy table", () => {
  const table = source.slice(
    source.indexOf("### Default model configuration"),
    source.indexOf("### 24 principle leaves"),
  );
  const rows = [...table.matchAll(/^\| ([a-z][^|]*?) +\| `([^`]+)` +\|/gm)].map(
    (row) =>
      ({
        role: capture(row, 1).trim(),
        values: capture(row, 2).split(", "),
      }) as const,
  );
  expect(rows).toHaveLength(9);
  for (const { role, values } of rows) {
    if (!isDefaultRole(role)) throw new Error(`Unknown default role ${role}`);
    expect(DEFAULTS[role]).toEqual(values);
  }
});

await test("the design cites the pinned upstream commit and pstack version", () => {
  const cited = new Set(
    [
      ...source.matchAll(
        /github\.com\/cursor\/plugins\/(?:blob|commit)\/([0-9a-f]+)/g,
      ),
    ].map((match) => capture(match, 1)),
  );
  expect([...cited]).toEqual([revisions.upstream.commit]);
  expect(source).toContain(
    `Cursor pstack ${revisions.upstream.components.pstack.version}`,
  );
});
