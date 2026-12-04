import { test } from "node:test";
import { expect } from "expect";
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
import { parse } from "yaml";
import {
  loadAgents,
  loadSkills,
  parseFrontmatter,
} from "../../plugins/pstack/src/resources.ts";
import { PACKAGE_ROOT } from "../paths.ts";

await test("the frontmatter reader matches direct YAML parsing on every vendored skill and agent", async () => {
  const skills = (
    await readdir(path.join(PACKAGE_ROOT, "skills"), { withFileTypes: true })
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(PACKAGE_ROOT, "skills", entry.name, "SKILL.md"));
  const agents = (await readdir(path.join(PACKAGE_ROOT, "agents")))
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(PACKAGE_ROOT, "agents", name));
  const files = [...skills, ...agents];
  expect(skills).not.toHaveLength(0);
  expect(agents).not.toHaveLength(0);
  for (const file of files) {
    const source = await readFile(file, "utf8");
    const block = /^---\n([\s\S]*?)\n---\n/.exec(source);
    if (block?.[1] === undefined)
      throw new Error(`Missing frontmatter in ${file}`);
    const expected: unknown = parse(block[1]);
    const { data, body } = parseFrontmatter(source);
    expect(data).toEqual(expected);
    expect(body).toBe(source.slice(block[0].length));
  }
});

await test("folded and literal block scalars keep YAML's chomping", () => {
  const source =
    "---\nfolded: >-\n  one\n  two\n\n  three\nliteral: |\n  keep\n  lines\nquoted: 'it''s'\nlist: [\"a\", \"b\"]\nflag: true\n---\nbody\n";
  const { data, body } = parseFrontmatter(source);
  expect(data).toEqual({
    folded: "one two\nthree",
    literal: "keep\nlines\n",
    quoted: "it's",
    list: ["a", "b"],
    flag: true,
  });
  expect(body).toBe("body\n");
});

await test("the loaders return every vendored skill and native agent profile", async () => {
  const [skills, agents] = await Promise.all([
    loadSkills(PACKAGE_ROOT),
    loadAgents(PACKAGE_ROOT),
  ]);
  expect(skills.map((skill) => skill.id).toSorted()).toEqual(
    (await readdir(path.join(PACKAGE_ROOT, "skills"), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .toSorted(),
  );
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
  for (const { config } of agents) {
    expect(config.mode).toBe("subagent");
    expect(config.model).toBeUndefined();
    expect(config.permissions).toContainEqual({
      action: "question",
      resource: "*",
      effect: "deny",
    });
  }
});

await test("skill IDs use the directory, and native metadata takes precedence over the compatibility flag", async () => {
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
