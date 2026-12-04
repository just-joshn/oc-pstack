import { test } from "node:test";
import { expect } from "expect";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Skill } from "@opencode/plugin";
import { ConfigAgent } from "@opencode/schema/config/agent";
import { Session } from "@opencode/schema";
import { Schema } from "effect";
import {
  assertSkill,
  describeCollisions,
  findCollisions,
  loadAgents,
  loadCommandFiles,
  loadSkills,
  parseFrontmatter,
  registerAgents,
  registerCommands,
  registerSkills,
  skillCommand,
  skillRefused,
  SkillUnavailableError,
  withPromptText,
  type CommandInput,
  type CommandSpec,
  type VendoredAgent,
} from "../../plugins/pstack/src/resources.ts";
import { fakeCtx } from "./fakes.ts";
import { PACKAGE_ROOT } from "../paths.ts";

async function inTemp<T>(body: (root: string) => Promise<T>) {
  const root = await mkdtemp(path.join(tmpdir(), "pstack-resources-"));
  try {
    return await body(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function put(root: string, relative: string, content: string) {
  const file = path.join(root, relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

function skillInfo(
  id: string,
  file = `/pkg/skills/${id}/SKILL.md`,
  description?: string,
): Skill.Info {
  return {
    id: Skill.ID.make(id),
    name: Skill.Name.make(id),
    path: Skill.Info.fields.path.make(file),
    content: "body",
    ...(description === undefined ? {} : { description }),
  };
}

const decodeAgent = Schema.decodeUnknownSync(ConfigAgent.Info);
const vendored = (
  id: string,
  config: Record<string, unknown>,
): VendoredAgent => ({ id, config: decodeAgent(config) });

const noop = () => Promise.resolve();

await test("text without a closed frontmatter block is all body", () => {
  expect(parseFrontmatter("just text\n")).toEqual({
    data: {},
    body: "just text\n",
  });
  expect(parseFrontmatter("---\nname: open\nno closing fence\n")).toEqual({
    data: {},
    body: "---\nname: open\nno closing fence\n",
  });
});

await test("frontmatter accepts a BOM, CRLF line endings, an empty block and a comment-only block", () => {
  expect(parseFrontmatter("﻿---\r\nname: x\r\n---\r\nbody\r\n")).toEqual({
    data: { name: "x" },
    body: "body\r\n",
  });
  expect(parseFrontmatter("---\n---\nbody")).toEqual({
    data: {},
    body: "body",
  });
  expect(parseFrontmatter("---\n# only a comment\n---\nbody")).toEqual({
    data: {},
    body: "body",
  });
});

await test("frontmatter that is not a YAML mapping is refused", () => {
  expect(() => parseFrontmatter("---\n- a\n- b\n---\nbody")).toThrow(
    "Markdown frontmatter must be a YAML mapping",
  );
  expect(() => parseFrontmatter("---\njust a string\n---\nbody")).toThrow(
    "Markdown frontmatter must be a YAML mapping",
  );
});

await test("loadSkills skips hidden folders, node_modules, files and folders without a SKILL.md", async () => {
  await inTemp(async (root) => {
    await put(root, "skills/real/SKILL.md", "---\nname: Real\n---\nok\n");
    await put(root, "skills/.hidden/SKILL.md", "hidden\n");
    await put(root, "skills/node_modules/SKILL.md", "deps\n");
    await put(root, "skills/loose.md", "not a skill folder\n");
    await mkdir(path.join(root, "skills", "empty"), { recursive: true });
    const skills = await loadSkills(root);
    expect(skills.map((skill) => skill.id)).toEqual(["real"]);
    expect(skills[0]?.name).toBe("Real");
    expect(skills[0]?.path).toBe(path.join(root, "skills", "real", "SKILL.md"));
  });
});

await test("loadSkills fails loudly on a SKILL.md it cannot read or whose name is not a string", async () => {
  await inTemp(async (root) => {
    await mkdir(path.join(root, "skills", "broken", "SKILL.md"), {
      recursive: true,
    });
    await expect(loadSkills(root)).rejects.toMatchObject({ code: "EISDIR" });
  });
  await inTemp(async (root) => {
    await put(root, "skills/typed/SKILL.md", "---\nname: 42\n---\nbody\n");
    await expect(loadSkills(root)).rejects.toThrow(
      "skill name and description must be strings when present",
    );
  });
  await inTemp(async (root) => {
    await put(
      root,
      "skills/typed/SKILL.md",
      "---\ndescription: [a]\n---\nbody\n",
    );
    await expect(loadSkills(root)).rejects.toThrow(
      "skill name and description must be strings when present",
    );
  });
});

await test("skill autoinvoke reads every boolean spelling OpenCode accepts, and ignores unknown ones", async () => {
  const meta = (value: string) => `metadata: {"opencode/autoinvoke": ${value}}`;
  const cases: [string, string, boolean | undefined][] = [
    ["yes", meta('" Yes "'), true],
    ["on", meta('"ON"'), true],
    ["one", meta('"1"'), true],
    ["numone", meta("1"), true],
    ["no", meta('"no"'), false],
    ["off", meta('"Off"'), false],
    ["zero", meta('"0"'), false],
    ["numzero", meta("0"), false],
    ["strfalse", meta('"false"'), false],
    ["nativebool", meta("false"), false],
    ["unknown", meta('"maybe"'), undefined],
    ["legacy", "disable-model-invocation: yes", false],
    ["legacyfalse", "disable-model-invocation: false", undefined],
    ["legacyjunk", "disable-model-invocation: perhaps", undefined],
    ["metaoverrides", `disable-model-invocation: true\n${meta('"yes"')}`, true],
    [
      "junkfallsback",
      `disable-model-invocation: true\n${meta('"maybe"')}`,
      false,
    ],
    ["scalarmeta", "metadata: text\ndisable-model-invocation: true", false],
  ];
  await inTemp(async (root) => {
    for (const [id, line] of cases)
      await put(root, `skills/${id}/SKILL.md`, `---\n${line}\n---\nbody\n`);
    const skills = new Map<string, Skill.Info>(
      (await loadSkills(root)).map((skill) => [skill.id, skill]),
    );
    for (const [id, , expected] of cases) {
      const skill = skills.get(id);
      expect([id, skill?.autoinvoke]).toEqual([id, expected]);
      if (expected === undefined)
        expect(skill).not.toHaveProperty("autoinvoke");
    }
  });
});

await test("loadAgents names an agent after its frontmatter or its file, decodes its config, and ignores other files", async () => {
  await inTemp(async (root) => {
    await put(
      root,
      "agents/b-file.md",
      "---\nname: renamed\nmode: subagent\nhidden: true\nmodel: acme/big-model#high\ndescription: A helper\n---\n\n  Do the work.  \n\n",
    );
    await put(root, "agents/a-file.md", "No frontmatter at all.\n");
    await put(root, "agents/notes.txt", "ignored");
    const agents = await loadAgents(root);
    expect(agents.map((agent) => agent.id)).toEqual(["a-file", "renamed"]);
    expect(agents[0]?.config.system).toBe("No frontmatter at all.");
    expect(agents[1]?.config).toMatchObject({
      mode: "subagent",
      hidden: true,
      description: "A helper",
      system: "Do the work.",
      model: { providerID: "acme", model: "big-model", variant: "high" },
    });
  });
});

await test("loadAgents rejects a profile whose settings are invalid", async () => {
  await inTemp(async (root) => {
    await put(root, "agents/bad.md", "---\nmode: sometimes\n---\nbody\n");
    await expect(loadAgents(root)).rejects.toThrow();
  });
});

await test("loadCommandFiles maps each command file to its skill and refuses one that names none", async () => {
  await inTemp(async (root) => {
    await put(root, "commands/zeta.md", "---\nskill: zeta-skill\n---\ntext\n");
    await put(root, "commands/alpha.md", "---\nskill: alpha\n---\ntext\n");
    await put(root, "commands/readme.txt", "ignored");
    expect(await loadCommandFiles(root)).toEqual([
      { name: "alpha", skill: "alpha" },
      { name: "zeta", skill: "zeta-skill" },
    ]);
  });
  await inTemp(async (root) => {
    await put(root, "commands/orphan.md", "---\ndescription: x\n---\ntext\n");
    await expect(loadCommandFiles(root)).rejects.toThrow(
      "a command file names its skill",
    );
  });
});

await test("every packaged command file points at a packaged skill", async () => {
  const [commands, skills] = await Promise.all([
    loadCommandFiles(PACKAGE_ROOT),
    loadSkills(PACKAGE_ROOT),
  ]);
  const ids = new Set<string>(skills.map((skill) => skill.id));
  expect(commands.length).toBeGreaterThan(0);
  expect(commands.filter((command) => !ids.has(command.skill))).toEqual([]);
});

/** The slice of OpenCode's skill editor that `registerSkills` uses, over a plain registry. */
function skillRegistryCtx(initial: Skill.Info[]) {
  const registry = new Map<string, Skill.Info>(
    initial.map((skill) => [skill.id, skill]),
  );
  const ctx = Object.assign(fakeCtx({}).ctx, {
    skill: {
      transform: (
        apply: (editor: {
          get: (id: string) => Skill.Info | undefined;
          add: (skill: Skill.Info) => void;
        }) => void,
      ) => {
        apply({
          get: (id) => registry.get(id),
          add: (skill) => {
            registry.set(skill.id, skill);
          },
        });
        return Promise.resolve();
      },
    },
  });
  return { ctx, registry };
}

await test("registerSkills adds new skills and leaves a different definition of the same ID alone", async () => {
  const mine = skillInfo("mine");
  const theirs = skillInfo("shared", "/project/skills/shared/SKILL.md");
  const ours = skillInfo("shared", "/pkg/skills/shared/SKILL.md");
  const same = skillInfo("same");
  const { ctx, registry } = skillRegistryCtx([theirs, same]);
  await registerSkills(ctx, [mine, ours, same]);
  expect(registry.get("mine")).toBe(mine);
  expect(registry.get("shared")).toBe(theirs);
  expect(registry.get("same")).toBe(same);
});

interface AgentEditor {
  get: (id: string) => Record<string, unknown> | undefined;
  update: (id: string, change: (info: Record<string, unknown>) => void) => void;
}

/** A minimal agent editor: `update` materializes the empty request and permission lists OpenCode starts from. */
function agentRegistryCtx(existing: Record<string, Record<string, unknown>>) {
  const agents = new Map(Object.entries(existing));
  const ctx = Object.assign(fakeCtx({}).ctx, {
    agent: {
      transform: (apply: (editor: AgentEditor) => void) => {
        apply({
          get: (id) => agents.get(id),
          update: (id, change) => {
            const info = agents.get(id) ?? {
              request: { headers: {}, body: {} },
              permissions: [],
            };
            change(info);
            agents.set(id, info);
          },
        });
        return Promise.resolve();
      },
    },
  });
  return { ctx, agents };
}

await test("registerAgents applies a bundled profile's settings, permissions and request overlay, and skips disabled or taken IDs", async () => {
  const { ctx, agents } = agentRegistryCtx({
    taken: { description: "user" },
  });
  await registerAgents(
    ctx,
    [
      vendored("full", {
        mode: "subagent",
        description: "Full",
        system: "Prompt",
        permissions: [{ action: "question", resource: "*", effect: "deny" }],
        request: { headers: { "x-pstack": "1" }, body: { seed: 7 } },
        model: { providerID: "acme", model: "big", variant: "high" },
      }),
      vendored("no-variant", {
        model: { providerID: "acme", model: "small" },
      }),
      vendored("plain", { description: "Plain" }),
      vendored("off", { disabled: true, description: "Off" }),
      vendored("taken", { description: "Bundled" }),
    ],
    () => undefined,
  );
  expect(agents.get("full")).toMatchObject({
    mode: "subagent",
    description: "Full",
    system: "Prompt",
    permissions: [{ action: "question", resource: "*", effect: "deny" }],
    request: { headers: { "x-pstack": "1" }, body: { seed: 7 } },
    model: { providerID: "acme", id: "big", variant: "high" },
  });
  expect(agents.get("no-variant")?.["model"]).toMatchObject({
    providerID: "acme",
    id: "small",
  });
  expect(agents.get("no-variant")?.["model"]).not.toHaveProperty("variant");
  expect(agents.get("plain")).not.toHaveProperty("model");
  expect(agents.has("off")).toBe(false);
  expect(agents.get("taken")).toEqual({ description: "user" });
});

await test("registerAgents prefers the model the role file picks over the profile's own model", async () => {
  const { ctx, agents } = agentRegistryCtx({});
  const seen: string[] = [];
  await registerAgents(
    ctx,
    [
      vendored("picked", { model: { providerID: "acme", model: "own" } }),
      vendored("bare", {}),
    ],
    (agent) => {
      seen.push(agent.id);
      return agent.id === "picked"
        ? { providerID: "anthropic", id: "claude-opus-5-5", variant: "xhigh" }
        : undefined;
    },
  );
  expect(seen).toEqual(["picked", "bare"]);
  expect(agents.get("picked")?.["model"]).toMatchObject({
    providerID: "anthropic",
    id: "claude-opus-5-5",
    variant: "xhigh",
  });
  expect(agents.get("bare")).not.toHaveProperty("model");
});

interface AddedCommand {
  name: string;
  description?: string;
  execute: CommandSpec["execute"];
}

function commandRegistryCtx() {
  const added: AddedCommand[] = [];
  const ctx = Object.assign(fakeCtx({}).ctx, {
    command: {
      transform: (
        apply: (editor: { add: (command: AddedCommand) => void }) => void,
      ) => {
        apply({ add: (command) => added.push(command) });
        return Promise.resolve();
      },
    },
  });
  return { ctx, added };
}

await test("registerCommands skips names another source owns and only describes commands that have a description", async () => {
  const { ctx, added } = commandRegistryCtx();
  const owned = await registerCommands(
    ctx,
    [
      { name: "mine", description: "Mine", execute: noop },
      { name: "undescribed", execute: noop },
      { name: "blank", description: "", execute: noop },
      { name: "taken", description: "Ours", execute: noop },
    ],
    new Set(["taken"]),
  );
  expect(owned.map((spec) => spec.name)).toEqual([
    "mine",
    "undescribed",
    "blank",
  ]);
  expect(added).toEqual([
    { name: "mine", description: "Mine", execute: noop },
    { name: "undescribed", execute: noop },
    { name: "blank", execute: noop },
  ]);
});

function registryListCtx(listed: {
  skills: { id: string; path: string }[];
  agents: { id: string; system?: string }[];
  commands: { name: string; description?: string }[];
}) {
  const locations: unknown[] = [];
  const ctx = Object.assign(fakeCtx({}).ctx, {
    skill: {
      list: (at: unknown) => {
        locations.push(at);
        return Promise.resolve({ data: listed.skills });
      },
    },
    agent: { list: () => Promise.resolve({ data: listed.agents }) },
    command: { list: () => Promise.resolve({ data: listed.commands }) },
  });
  return { ctx, locations };
}

await test("findCollisions reports only definitions that differ from what pstack ships", async () => {
  const { ctx, locations } = registryListCtx({
    skills: [
      { id: "same", path: "/pkg/skills/same/SKILL.md" },
      { id: "moved", path: "/elsewhere/moved/SKILL.md" },
      { id: "unrelated", path: "/x" },
    ],
    agents: [
      { id: "twin", system: "shipped" },
      { id: "forked", system: "rewritten" },
    ],
    commands: [
      { name: "kept", description: "Same text" },
      { name: "changed", description: "Other text" },
      { name: "bare" },
    ],
  });
  const collisions = await findCollisions(
    ctx,
    {
      skills: [skillInfo("same"), skillInfo("moved"), skillInfo("absent")],
      agents: [
        vendored("twin", { system: "shipped" }),
        vendored("forked", { system: "shipped" }),
        vendored("absent", { system: "shipped" }),
      ],
      commands: [
        { name: "kept", description: "Same text", execute: noop },
        { name: "changed", description: "Our text", execute: noop },
        { name: "bare", description: "Now described", execute: noop },
        { name: "absent", execute: noop },
      ],
    },
    "/repo",
  );
  expect(collisions).toEqual({
    skills: ["moved"],
    agents: ["forked"],
    commands: ["changed", "bare"],
  });
  expect(locations).toEqual([{ location: { directory: "/repo" } }]);
});

await test("findCollisions lists the default location when no directory is given", async () => {
  const { ctx, locations } = registryListCtx({
    skills: [],
    agents: [],
    commands: [],
  });
  const empty = { skills: [], agents: [], commands: [] };
  expect(await findCollisions(ctx, empty)).toEqual(empty);
  expect(await findCollisions(ctx, empty, "")).toEqual(empty);
  expect(locations).toEqual([undefined, undefined]);
});

await test("describeCollisions words each kind of collision and says nothing when there are none", () => {
  expect(describeCollisions({ skills: [], agents: [], commands: [] })).toEqual(
    [],
  );
  expect(
    describeCollisions({
      skills: ["a", "b"],
      agents: ["c"],
      commands: ["d"],
    }),
  ).toEqual([
    "Skills whose active definition comes from another source: a, b",
    "Agents with a system prompt from another source: c",
    "Commands whose active definition comes from another source: d",
  ]);
  expect(
    describeCollisions({ skills: [], agents: ["only"], commands: [] }),
  ).toEqual(["Agents with a system prompt from another source: only"]);
});

function skillGateCtx(options: {
  listed?: readonly string[];
  deny?: Error;
  location?: { directory: string };
}) {
  const asserted: unknown[] = [];
  const listed: unknown[] = [];
  const prompts: Record<string, unknown>[] = [];
  const { ctx } = fakeCtx({});
  Object.assign(ctx, {
    skill: {
      list: (at: unknown) => {
        listed.push(at);
        return Promise.resolve({
          data: (options.listed ?? ["wanted"]).map((id) => ({ id })),
        });
      },
    },
    permission: {
      assert: (input: unknown) => {
        if (options.deny) return Promise.reject(options.deny);
        asserted.push(input);
        return Promise.resolve();
      },
    },
  });
  Object.assign(ctx.session, {
    get: ({ sessionID }: { sessionID: string }) =>
      Promise.resolve({
        id: sessionID,
        location: options.location ?? { directory: "/workspace" },
      }),
    prompt: (input: Record<string, unknown>) => {
      prompts.push(input);
      return Promise.resolve();
    },
  });
  return { ctx, asserted, listed, prompts };
}

await test("assertSkill checks the session's location and asks for the skill permission with a saved grant", async () => {
  const { ctx, asserted, listed } = skillGateCtx({
    location: { directory: "/other" },
  });
  await assertSkill(ctx, "ses_a", "wanted");
  expect(listed).toEqual([{ location: { directory: "/other" } }]);
  expect(asserted).toEqual([
    {
      sessionID: "ses_a",
      action: "skill",
      resources: ["wanted"],
      save: ["wanted"],
    },
  ]);
});

await test("assertSkill refuses a skill that is not listed before asking for permission, and passes a permission denial through", async () => {
  const missing = skillGateCtx({ listed: ["other"] });
  const failure = await assertSkill(missing.ctx, "ses_a", "wanted").then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(SkillUnavailableError);
  if (!(failure instanceof Error)) throw new Error("expected an Error");
  expect(failure.message).toBe(
    'Skill "wanted" is not available at this session\'s location.',
  );
  expect(missing.asserted).toEqual([]);

  const denial = new Error("denied");
  const denied = skillGateCtx({ deny: denial });
  await expect(assertSkill(denied.ctx, "ses_a", "wanted")).rejects.toBe(denial);
});

await test("skillRefused recognizes an unavailable skill and each permission outcome, wrapped or plain, and nothing else", () => {
  expect(skillRefused(new SkillUnavailableError("gone"))).toBe(true);
  for (const tag of [
    "Permission.BlockedError",
    "Permission.CorrectedError",
    "Permission.DeclinedError",
  ]) {
    expect(skillRefused({ _tag: tag })).toBe(true);
    expect(skillRefused({ _tag: "Tool.Error", error: { _tag: tag } })).toBe(
      true,
    );
  }
  expect(skillRefused(new Error("outage"))).toBe(false);
  expect(skillRefused({ _tag: "Tool.Error", error: { _tag: "Other" } })).toBe(
    false,
  );
  expect(skillRefused({ _tag: 7 })).toBe(false);
  expect(skillRefused({ error: "text" })).toBe(false);
  expect(skillRefused(null)).toBe(false);
  expect(skillRefused("Permission.BlockedError")).toBe(false);
});

const mentionAt = (start: number, end: number) => ({
  start,
  end,
  text: "mention",
});

await test("withPromptText keeps attachments and their mentions only while the text is unchanged", () => {
  const prompt: CommandInput["prompt"] = {
    text: "original",
    files: [
      {
        uri: "file:///a.ts",
        source: { type: "inline" },
        name: "a.ts",
        description: "the file",
        mention: mentionAt(0, 3),
      },
      { uri: "file:///b.ts" },
    ],
    agents: [{ name: "reviewer", mention: mentionAt(4, 8) }],
    skills: [
      { id: Skill.ID.make("deslop"), mention: mentionAt(9, 12) },
      { id: Skill.ID.make("plain") },
    ],
  };

  expect(withPromptText(prompt, "original")).toEqual({
    text: "original",
    files: [
      {
        uri: "file:///a.ts",
        source: { type: "inline" },
        name: "a.ts",
        description: "the file",
        mention: mentionAt(0, 3),
      },
      { uri: "file:///b.ts" },
    ],
    agents: [{ name: "reviewer", mention: mentionAt(4, 8) }],
    skills: [{ id: "deslop", mention: mentionAt(9, 12) }, { id: "plain" }],
  });

  expect(withPromptText(prompt, "rewritten")).toEqual({
    text: "rewritten",
    files: [
      {
        uri: "file:///a.ts",
        source: { type: "inline" },
        name: "a.ts",
        description: "the file",
      },
      { uri: "file:///b.ts" },
    ],
    agents: [{ name: "reviewer" }],
    skills: [{ id: "deslop" }, { id: "plain" }],
  });

  expect(withPromptText({ text: "original" }, "x")).toEqual({
    text: "x",
    files: undefined,
    agents: undefined,
    skills: undefined,
  });
});

const invocation = (
  text: string,
  extra: { skills?: string[]; delivery?: "steer" | "queue" } = {},
): CommandInput => ({
  sessionID: Session.ID.make("ses_a"),
  prompt: {
    text,
    ...(extra.skills
      ? { skills: extra.skills.map((id) => ({ id: Skill.ID.make(id) })) }
      : {}),
  },
  delivery: extra.delivery ?? "steer",
});

await test("skillCommand names the command after the skill and shows the first line of its description, capped at 160 characters", () => {
  const { ctx } = skillGateCtx({});
  expect(skillCommand(ctx, skillInfo("plain"))).not.toHaveProperty(
    "description",
  );
  const multi = skillInfo("multi", undefined, "First line\nSecond line");
  expect(skillCommand(ctx, multi)).toMatchObject({
    name: "multi",
    description: "First line",
  });
  const long = skillInfo("long", undefined, "x".repeat(300));
  expect(skillCommand(ctx, long).description).toBe("x".repeat(160));
  const blank = skillInfo("blank", undefined, "");
  expect(skillCommand(ctx, blank)).not.toHaveProperty("description");
});

await test("running a skill command checks the skill, then prompts with it attached and the user's text", async () => {
  const { ctx, prompts, asserted } = skillGateCtx({ listed: ["audit"] });
  const spec = skillCommand(ctx, skillInfo("audit"));
  await spec.execute(
    invocation("check the repo", { skills: ["other"], delivery: "queue" }),
  );
  expect(asserted).toHaveLength(1);
  expect(prompts).toEqual([
    {
      text: "check the repo",
      files: undefined,
      agents: undefined,
      skills: [{ id: "other" }, { id: "audit" }],
      sessionID: "ses_a",
      delivery: "queue",
    },
  ]);
});

await test("a skill command with no text sends its own slash name and does not attach the skill twice", async () => {
  const { ctx, prompts } = skillGateCtx({ listed: ["audit"] });
  const spec = skillCommand(ctx, skillInfo("audit"));
  await spec.execute(invocation("  \n", { skills: ["audit"] }));
  expect(prompts[0]).toMatchObject({
    text: "/audit",
    skills: [{ id: "audit" }],
  });
});

await test("a skill command stops before prompting when the skill is unavailable", async () => {
  const { ctx, prompts } = skillGateCtx({ listed: [] });
  const spec = skillCommand(ctx, skillInfo("audit"));
  await expect(spec.execute(invocation("go"))).rejects.toBeInstanceOf(
    SkillUnavailableError,
  );
  expect(prompts).toEqual([]);
});

await test("a skill command with no attachments attaches only its own skill", async () => {
  const { ctx, prompts } = skillGateCtx({ listed: ["audit"] });
  const spec = skillCommand(ctx, skillInfo("audit"));
  await spec.execute(invocation("look around"));
  expect(prompts[0]).toMatchObject({
    text: "look around",
    skills: [{ id: "audit" }],
  });
});
