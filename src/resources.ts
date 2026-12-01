/**
 * Registers the vendored skills, agents and commands with native transforms (spec sections 2 and 3).
 *
 * Files in an npm package are not discovered on their own, so each `SKILL.md` and agent file is read from this
 * package and added under its real path, which keeps every relative reference in the upstream text working. An ID
 * that another source already defines keeps that definition, and the collision is reported instead of overwritten.
 * The Benny pack is never registered.
 */
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Agent, Model, Skill } from "@opencode/plugin"
import { formatRef, type ModelRef, type Role } from "./models.js"
import type { Ctx } from "./run-state.js"

/** This package's root: the parent of `src/`. */
export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

export interface VendoredSkill {
  readonly id: string
  readonly name: string
  readonly description?: string
  /** False when upstream sets `disable-model-invocation: true`: hidden from the catalog, loadable by ID. */
  readonly autoinvoke: boolean
  readonly path: string
  readonly content: string
}

export interface VendoredAgent {
  readonly id: string
  readonly name: string
  readonly description?: string
  /** The upstream `model:` value, a Cursor slug such as `claude-opus-5-5-xhigh-fast` or the alias `fast`. */
  readonly model?: string
  readonly path: string
  readonly body: string
}

type FrontmatterValue = string | boolean | readonly unknown[]

/**
 * Splits YAML frontmatter from a Markdown body. Handles the subset the vendored files use: plain, single- and
 * double-quoted scalars, folded and literal block scalars, flow sequences and booleans.
 */
export function parseFrontmatter(text: string): { data: Record<string, FrontmatterValue>; body: string } {
  const lines = text.split("\n")
  if (lines[0]?.trimEnd() !== "---") return { data: {}, body: text }
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === "---")
  if (end === -1) return { data: {}, body: text }
  const data: Record<string, FrontmatterValue> = {}
  for (let index = 1; index < end; index++) {
    const line = lines[index]!
    const match = /^([A-Za-z0-9_-]+):(.*)$/.exec(line)
    if (!match) continue
    const key = match[1]!
    const raw = match[2]!.trim()
    const block = /^([>|])([+-]?)$/.exec(raw)
    if (block) {
      const collected: string[] = []
      while (index + 1 < end && (/^\s/.test(lines[index + 1]!) || lines[index + 1]!.trim() === "")) collected.push(lines[++index]!)
      const indent = Math.min(...collected.filter((entry) => entry.trim() !== "").map((entry) => entry.length - entry.trimStart().length))
      const content = collected.map((entry) => entry.slice(Number.isFinite(indent) ? indent : 0))
      let value = block[1] === "|" ? content.join("\n") : foldLines(content)
      value = block[2] === "-" ? value.replace(/\n+$/, "") : `${value.replace(/\n+$/, "")}\n`
      data[key] = value
      continue
    }
    data[key] = scalar(raw)
  }
  return { data, body: lines.slice(end + 1).join("\n") }
}

function foldLines(lines: readonly string[]) {
  let result = ""
  for (const line of lines) {
    if (line.trim() === "") result += "\n"
    else result += result === "" || result.endsWith("\n") ? line.trim() : ` ${line.trim()}`
  }
  return result
}

function scalar(raw: string): FrontmatterValue {
  if (raw === "true") return true
  if (raw === "false") return false
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try {
      return JSON.parse(raw) as string
    } catch {
      return raw.slice(1, -1)
    }
  }
  if (raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replaceAll("''", "'")
  if (raw.startsWith("[") && raw.endsWith("]")) {
    try {
      return JSON.parse(raw) as unknown[]
    } catch {
      return raw
    }
  }
  return raw
}

const text = (value: FrontmatterValue | undefined) => (typeof value === "string" && value.trim() !== "" ? value : undefined)

export async function loadSkills(root = PACKAGE_ROOT): Promise<VendoredSkill[]> {
  const directory = path.join(root, "skills")
  const entries = await readdir(directory, { withFileTypes: true })
  const skills: VendoredSkill[] = []
  for (const entry of entries.filter((item) => item.isDirectory()).toSorted((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name, "SKILL.md")
    const source = await readFile(file, "utf8").catch(() => undefined)
    if (source === undefined) continue
    const { data, body } = parseFrontmatter(source)
    const description = text(data.description)
    skills.push({
      id: entry.name,
      name: text(data.name) ?? entry.name,
      ...(description ? { description } : {}),
      autoinvoke: data["disable-model-invocation"] !== true,
      path: file,
      content: body,
    })
  }
  return skills
}

export async function loadAgents(root = PACKAGE_ROOT): Promise<VendoredAgent[]> {
  const directory = path.join(root, "agents")
  const entries = await readdir(directory, { withFileTypes: true })
  const agents: VendoredAgent[] = []
  for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith(".md")).toSorted((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name)
    const { data, body } = parseFrontmatter(await readFile(file, "utf8"))
    const id = text(data.name) ?? entry.name.slice(0, -".md".length)
    const description = text(data.description)
    const model = text(data.model)
    agents.push({ id, name: id, ...(description ? { description } : {}), ...(model ? { model } : {}), path: file, body: body.trim() })
  }
  return agents
}

/**
 * Registers each vendored skill under its real path. A skill another source added first keeps its definition. A source
 * whose transform runs later, such as project skill discovery, replaces ours, so the other definition wins in either
 * order; `findCollisions` reads the final registry to report it.
 */
export function registerSkills(ctx: Ctx, skills: readonly VendoredSkill[]) {
  return ctx.skill.transform((editor) => {
    for (const skill of skills) {
      const existing = editor.get(skill.id)
      if (existing && existing.path !== skill.path) continue
      editor.add({
        id: Skill.ID.make(skill.id),
        name: Skill.Name.make(skill.name),
        ...(skill.description ? { description: skill.description } : {}),
        ...(skill.autoinvoke ? {} : { autoinvoke: false }),
        path: Skill.Info.fields.path.make(skill.path),
        content: skill.content,
      })
    }
  })
}

/** Workers never show the operator a question (worker.md); every pstack agent profile denies the tool. */
const WORKER_RULES = [{ action: "question", resource: "*", effect: "deny" }] as const
/** Comment Sicko removes comments and names targets. It does not delegate. */
const EXTRA_RULES: Readonly<Record<string, ReadonlyArray<{ action: string; resource: string; effect: "deny" }>>> = {
  "comment-sicko": [{ action: "subagent", resource: "*", effect: "deny" }],
}

export interface RoleProfile {
  readonly role: Role
  readonly seat: number
  readonly model?: ModelRef
}

export const roleAgentID = (agent: string, role: Role, seat: number) =>
  `pstack-${agent}-${role.replaceAll(/[^a-z0-9-]+/g, "-")}-${seat}`
export const roleAgentDescription = (agent: string, role: Role, seat: number) =>
  `pstack ${role} seat ${seat} using ${agent}`

/**
 * Registers each upstream agent file as a V2 subagent profile. Its body becomes the system prompt, as a Markdown
 * agent's does. `modelFor` supplies the resolved role model, never the raw Cursor slug.
 */
export function registerAgents(
  ctx: Ctx,
  agents: readonly VendoredAgent[],
  modelFor: (agent: VendoredAgent) => ModelRef | undefined,
  roleProfiles: () => readonly RoleProfile[],
) {
  return ctx.agent.transform((editor) => {
    for (const agent of agents) {
      if (editor.get(agent.id)) continue
      const model = modelFor(agent)
      editor.update(agent.id, (info) => {
        info.name = Agent.Name.make(agent.name)
        if (agent.description) info.description = agent.description
        info.mode = "subagent"
        info.system = agent.body
        if (model) info.model = Model.Ref.parse(`${model.providerID}/${model.id}${model.variant ? `#${model.variant}` : ""}`)
        info.permissions.push(...WORKER_RULES, ...(EXTRA_RULES[agent.id] ?? []))
      })
    }
    // A hidden variant inherits the exact base profile and permissions. Aliases deliberately have no fixed model.
    const profiles = roleProfiles()
    for (const id of ["general", "poteto-agent", "explore"]) {
      const base = editor.get(id)
      if (!base || base.mode === "primary") continue
      for (const profile of profiles) {
        const variant = roleAgentID(id, profile.role, profile.seat)
        if (editor.get(variant)) continue
        editor.update(variant, (info) => {
          const { id: baseID, name, model, ...settings } = base
          Object.assign(info, settings, {
            mode: "subagent",
            hidden: true,
            description: roleAgentDescription(id, profile.role, profile.seat),
            permissions: [...base.permissions, ...WORKER_RULES],
          })
          if (profile.model) info.model = Model.Ref.parse(formatRef(profile.model))
          else delete info.model
        })
      }
    }
  })
}

export interface CommandSpec {
  readonly name: string
  readonly description?: string
  readonly execute: (input: CommandInput) => Promise<void>
}

export type CommandInput = Parameters<Parameters<Parameters<Ctx["command"]["transform"]>[0]>[0]["add"]>[0]["execute"] extends (
  input: infer I,
) => Promise<void>
  ? I
  : never

/**
 * Registers commands, skipping a name another source already uses. `existing` comes from `ctx.command.list()`; the
 * command editor cannot read entries, so a source registered later wins the same way it does for skills.
 */
export async function registerCommands(ctx: Ctx, specs: readonly CommandSpec[], existing: ReadonlySet<string>) {
  const owned = specs.filter((spec) => !existing.has(spec.name))
  await ctx.command.transform((editor) => {
    for (const spec of owned)
      editor.add({ name: spec.name, ...(spec.description ? { description: spec.description } : {}), execute: spec.execute })
  })
  return owned
}

/** Vendored IDs whose final definition at a location is another source's, which pstack left in place. */
export interface Collisions {
  readonly skills: readonly string[]
  readonly agents: readonly string[]
  readonly commands: readonly string[]
}

/**
 * Reads the final registries, after every source's transform, and names each vendored ID another source defines: a
 * skill at another path, an agent with another system prompt, a command with another description or none of ours.
 */
export async function findCollisions(
  ctx: Ctx,
  vendored: { readonly skills: readonly VendoredSkill[]; readonly agents: readonly VendoredAgent[]; readonly commands: readonly CommandSpec[] },
  directory?: string,
): Promise<Collisions> {
  const at = directory ? { location: { directory } } : undefined
  const [skills, agents, commands] = await Promise.all([ctx.skill.list(at), ctx.agent.list(at), ctx.command.list(at)])
  const skillPaths = new Map(skills.data.map((skill) => [skill.id as string, skill.path as string]))
  const agentSystems = new Map(agents.data.map((agent) => [agent.id as string, agent.system]))
  const commandDescriptions = new Map(commands.data.map((command) => [command.name, command.description]))
  return {
    skills: vendored.skills.filter((skill) => skillPaths.has(skill.id) && skillPaths.get(skill.id) !== skill.path).map((skill) => skill.id),
    agents: vendored.agents.filter((agent) => agentSystems.has(agent.id) && agentSystems.get(agent.id) !== agent.body).map((agent) => agent.id),
    commands: vendored.commands
      .filter((command) => commandDescriptions.has(command.name) && commandDescriptions.get(command.name) !== command.description)
      .map((command) => command.name),
  }
}

export const describeCollisions = (collisions: Collisions) => [
  ...(collisions.skills.length > 0 ? [`Skills another source already defines, which pstack left in place: ${collisions.skills.join(", ")}`] : []),
  ...(collisions.agents.length > 0 ? [`Agents another source already defines, which pstack left in place: ${collisions.agents.join(", ")}`] : []),
  ...(collisions.commands.length > 0 ? [`Commands another source already defines, which pstack left in place: ${collisions.commands.join(", ")}`] : []),
]

/**
 * Cursor offers every skill as a slash command, and the vendored text tells users to type `/how` or `/why`. These
 * commands keep that working: each admits the arguments with the skill attached, the same as mentioning `@<id>`.
 */
export function skillCommand(ctx: Ctx, skill: VendoredSkill): CommandSpec {
  return {
    name: skill.id,
    ...(skill.description ? { description: skill.description.split("\n")[0]!.slice(0, 160) } : {}),
    execute: async (input) => {
      await ctx.session.prompt({
        ...input.prompt,
        sessionID: input.sessionID,
        text: input.prompt.text.trim() === "" ? `/${skill.id}` : input.prompt.text,
        skills: [...(input.prompt.skills ?? []), { id: Skill.ID.make(skill.id) }],
        delivery: input.delivery,
      })
    },
  }
}
