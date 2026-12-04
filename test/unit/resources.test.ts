import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  loadAgents,
  loadSkills,
  PACKAGE_ROOT,
  parseFrontmatter,
} from "../../plugins/pstack/src/resources.js";

async function vendoredFiles() {
  const skills = (
    await readdir(path.join(PACKAGE_ROOT, "skills"), { withFileTypes: true })
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(PACKAGE_ROOT, "skills", entry.name, "SKILL.md"));
  const agents = (await readdir(path.join(PACKAGE_ROOT, "agents")))
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(PACKAGE_ROOT, "agents", name));
  return [...skills, ...agents];
}

test("the frontmatter reader matches a full YAML parser on every vendored skill and agent", async () => {
  const files = await vendoredFiles();
  expect(files.length).toBe(63 + 2);
  for (const file of files) {
    const source = await readFile(file, "utf8");
    const block = /^---\n([\s\S]*?)\n---\n/.exec(source);
    expect(block, file).not.toBeNull();
    const expected = Bun.YAML.parse(block![1]!) as Record<string, unknown>;
    const { data, body } = parseFrontmatter(source);
    expect(data, file).toEqual(expected);
    expect(body, file).toBe(source.slice(block![0].length));
  }
});

test("folded and literal block scalars keep YAML's chomping", () => {
  const source =
    "---\nfolded: >-\n  one\n  two\n\n  three\nliteral: |\n  keep\n  lines\nquoted: 'it''s'\nlist: [\"a\", \"b\"]\nflag: true\n---\nbody\n";
  const { data, body } = parseFrontmatter(source);
  expect<unknown>(data).toEqual(Bun.YAML.parse(source.split("---\n")[1]!));
  expect(body).toBe("body\n");
});

test("the loaders return every vendored skill and native agent profile", async () => {
  const [skills, agents] = await Promise.all([loadSkills(), loadAgents()]);
  expect(skills).toHaveLength(63);
  expect(skills.some((skill) => skill.id === "create-skill")).toBe(true);
  expect(skills.find((skill) => skill.id === "poteto-mode")).toMatchObject({
    autoinvoke: false,
    name: "poteto-mode",
  });
  expect(
    skills.find((skill) => skill.id === "setup-pstack")?.autoinvoke,
  ).not.toBe(false);
  expect(
    skills.every(
      (skill) =>
        skill.path === path.join(PACKAGE_ROOT, "skills", skill.id, "SKILL.md"),
    ),
  ).toBe(true);
  expect(agents.map((agent) => agent.id).toSorted()).toEqual([
    "comment-sicko",
    "poteto-agent",
  ]);
  for (const { id, config } of agents) {
    expect(config.mode, id).toBe("subagent");
    expect(config.model, id).toBeUndefined();
    expect(config.permissions, id).toContainEqual({
      action: "question",
      resource: "*",
      effect: "deny",
    });
  }
});

test("skill IDs use the directory, and native metadata takes precedence over the compatibility flag", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pstack-skills-"));
  const fixtures = {
    hidden:
      "---\nname: Display Name\ndescription: Use for audits\nmetadata:\n  opencode/autoinvoke: false\n---\nInstructions.\n",
    visible:
      '---\ndisable-model-invocation: true\nmetadata: {"opencode/autoinvoke": true}\n---\nInstructions.\n',
    bare: "Instructions.\n",
  };
  try {
    for (const [id, content] of Object.entries(fixtures)) {
      const directory = path.join(root, "skills", id);
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, "SKILL.md"), content);
    }
    const [bare, hidden, visible] = await loadSkills(root);
    expect(bare).toMatchObject({
      id: "bare",
      name: "bare",
      content: fixtures.bare,
    });
    expect(bare?.description).toBeUndefined();
    expect(hidden).toMatchObject({
      id: "hidden",
      name: "Display Name",
      autoinvoke: false,
      content: fixtures.bare,
    });
    expect(visible).toMatchObject({
      id: "visible",
      name: "visible",
      autoinvoke: true,
      content: fixtures.bare,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
