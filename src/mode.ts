/**
 * Poteto mode as a session-scoped state (spec section 5).
 *
 *   /poteto-mode <task>   admits the task with the poteto-mode skill attached and opens a run. The plugin keeps
 *                         the mode in force through that run's follow-ups and stops at the run's end.
 *   /poteto-mode --on     puts the skill in the session's instructions (`pstack-mode`) until --off.
 *   /poteto-mode --off    removes it; OpenCode tells the model at the next step that it no longer applies.
 *
 * The parent keeps its own agent and model. Attachments and the delivery mode pass through untouched. The role
 * lines ride in a second entry (`pstack-models`), the always-applied model rule of spec section 2.
 */
import path from "node:path"
import { Message } from "@opencode/ai"
import { Skill } from "@opencode/plugin"
import { requireTodo } from "./models.js"
import type { CommandInput, CommandSpec, VendoredSkill } from "./resources.js"
import { type Ctx, OPEN_STATUSES, type RunRecord, type RunStore } from "./run-state.js"

export const MODE_ENTRY = "pstack-mode"
export const MODELS_ENTRY = "pstack-models"

const USAGE = "Usage: /poteto-mode <task> | /poteto-mode --on [task] | /poteto-mode --off [message]"

export type ModeArgs = { readonly kind: "on" | "off" | "task" | "empty"; readonly rest: string }

export function parseModeArgs(text: string): ModeArgs {
  const trimmed = text.trim()
  const flag = /^(--on|--off)(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (flag) return { kind: flag[1] === "--on" ? "on" : "off", rest: (flag[2] ?? "").trim() }
  return trimmed === "" ? { kind: "empty", rest: "" } : { kind: "task", rest: trimmed }
}

type Prompt = CommandInput["prompt"]

const hasAttachments = (prompt: Prompt) =>
  [prompt.files, prompt.agents, prompt.skills].some((items) => items !== undefined && items.length > 0)

export interface ModeDeps {
  readonly store: RunStore
  readonly skill: VendoredSkill
  /** The current role lines, rendered for the `pstack-models` entry. */
  readonly modelsText: () => Promise<string>
  /** Disarms a run's wakes when a newer run or `--off` closes it. */
  readonly onRunClosed: (run: RunRecord) => Promise<void>
}

export class ModeController {
  constructor(
    private readonly ctx: Ctx,
    private readonly deps: ModeDeps,
  ) {}

  /** The persistent entry: the adapted poteto-mode body in the shape the native skill tool returns. */
  modeEntryValue() {
    const skill = this.deps.skill
    return [
      "Poteto mode is on for this session until the user runs `/poteto-mode --off`. Follow the poteto-mode skill below for every task in this session.",
      "",
      `<skill_content name="${skill.name}">`,
      `# Skill: ${skill.name}`,
      "",
      skill.content.trim(),
      "",
      `Base directory for this skill: ${path.dirname(skill.path)}`,
      "Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.",
      "</skill_content>",
    ].join("\n")
  }

  command(): CommandSpec {
    return {
      name: "poteto-mode",
      description: "poteto's agent style for one task, or --on and --off to keep it for the whole session",
      execute: (input) => this.execute(input),
    }
  }

  async execute(input: CommandInput) {
    const args = parseModeArgs(input.prompt.text)
    if (args.kind === "off") return this.turnOff(input, args.rest)
    if (args.kind === "empty" && !hasAttachments(input.prompt)) throw new Error(USAGE)
    await requireTodo(this.ctx)
    if (args.kind === "on") return this.turnOn(input, args.rest)
    return this.startRun(input, args.rest)
  }

  /** Closes the session's open run, if any, before a new one starts. */
  private async supersede(sessionID: string) {
    const mode = await this.deps.store.getMode(sessionID)
    if (!mode?.runID) return mode
    const previous = await this.deps.store.getRun(mode.runID)
    if (previous && OPEN_STATUSES.has(previous.status)) {
      const closed = await this.deps.store.updateRun(previous.id, (run) => ({
        ...run,
        status: "stopped",
        reason: "superseded by a new /poteto-mode run",
        wake: { ...run.wake, idle: false },
      }))
      if (closed) await this.deps.onRunClosed(closed)
    }
    return mode
  }

  /** One task under the mode: a run-scoped record and a durable prompt that carries the skill. */
  private async startRun(input: CommandInput, text: string) {
    const sessionID = input.sessionID
    const mode = await this.supersede(sessionID)
    const persistent = mode?.mode === "persistent"
    const run = await this.deps.store.createRun(sessionID)
    await this.deps.store.putMode(sessionID, { mode: persistent ? "persistent" : "one-shot", runID: run.id })
    await this.ensureModelsEntry(sessionID)
    const skills = input.prompt.skills ?? []
    await this.ctx.session.prompt({
      ...input.prompt,
      sessionID,
      text,
      // Persistent mode already carries the skill in the session's instructions; one copy is enough.
      skills: persistent ? skills : [...skills.filter((skill) => skill.id !== this.deps.skill.id), { id: Skill.ID.make(this.deps.skill.id) }],
      metadata: { "oc-pstack": { runID: run.id, mode: persistent ? "persistent" : "one-shot" } },
      delivery: input.delivery,
    })
  }

  private async turnOn(input: CommandInput, rest: string) {
    const sessionID = input.sessionID
    const mode = await this.deps.store.getMode(sessionID)
    await this.ctx.session.instructions.entry.put({ sessionID, key: MODE_ENTRY, value: this.modeEntryValue() })
    await this.deps.store.putMode(sessionID, { mode: "persistent", ...(mode?.runID ? { runID: mode.runID } : {}) })
    await this.ensureModelsEntry(sessionID)
    if (rest !== "" || hasAttachments(input.prompt)) await this.startRun(input, rest)
  }

  private async turnOff(input: CommandInput, rest: string) {
    const sessionID = input.sessionID
    const mode = await this.deps.store.getMode(sessionID)
    await this.ctx.session.instructions.entry.remove({ sessionID, key: MODE_ENTRY })
    await this.ctx.session.instructions.entry.remove({ sessionID, key: MODELS_ENTRY })
    const run = mode?.runID ? await this.deps.store.getRun(mode.runID) : undefined
    if (run?.status === "active") {
      const paused = await this.deps.store.updateRun(run.id, (current) => ({
        ...current,
        status: "paused",
        reason: "poteto mode was turned off",
        wake: { ...current.wake, idle: false },
      }))
      if (paused) await this.deps.onRunClosed(paused)
    }
    await this.deps.store.putMode(sessionID, { mode: null, ...(run ? { runID: run.id } : {}) })
    if (rest !== "" || hasAttachments(input.prompt))
      await this.ctx.session.prompt({ ...input.prompt, sessionID, text: rest, delivery: input.delivery })
  }

  /** Puts the role lines in the session's instructions. Unchanged text produces no announcement. */
  async ensureModelsEntry(sessionID: string) {
    await this.ctx.session.instructions.entry.put({ sessionID, key: MODELS_ENTRY, value: await this.deps.modelsText() })
  }

  /** After the role file changes, every session with pstack state reads the new lines from its next step. */
  async refreshModelsEntries() {
    const text = await this.deps.modelsText()
    for (const { sessionID, record } of await this.deps.store.allModes()) {
      if (record.mode === null) {
        const run = record.runID ? await this.deps.store.getRun(record.runID) : undefined
        if (!run || !OPEN_STATUSES.has(run.status)) continue
      }
      await this.ctx.session.instructions.entry.put({ sessionID, key: MODELS_ENTRY, value: text }).catch(() => undefined)
    }
  }

  /** The one-shot run boundary: stop applying the mode once its run completes or stops. */
  async endRun(run: RunRecord) {
    const mode = await this.deps.store.getMode(run.sessionID)
    if (mode?.runID !== run.id || mode.mode !== "one-shot") return
    await this.deps.store.putMode(run.sessionID, { mode: null, runID: run.id })
    await this.ctx.session.instructions.entry.remove({ sessionID: run.sessionID, key: MODELS_ENTRY }).catch(() => undefined)
  }

  /**
   * After compaction a one-shot run can lose the skill message. Until the run ends, add a short pointer right after
   * the first message, the compaction summary, without persisting it. It names the skill; it does not copy it.
   */
  async contextHook(event: { readonly sessionID: string; messages: Array<{ readonly role: string; readonly content: unknown }> }) {
    const mode = await this.deps.store.getMode(event.sessionID)
    if (mode?.mode !== "one-shot" || !mode.runID) return
    const run = await this.deps.store.getRun(mode.runID)
    if (!run || !OPEN_STATUSES.has(run.status)) return
    const marker = this.deps.skill.content.trim().split("\n").find((line) => line.startsWith("# ")) ?? `# ${this.deps.skill.name}`
    if (event.messages.some((message) => message.role === "user" && JSON.stringify(message.content).includes(marker))) return
    event.messages.splice(
      Math.min(1, event.messages.length),
      0,
      Message.user(
        `Poteto mode run ${run.id} is still in progress in this session, so its instructions still apply. Load the \`${this.deps.skill.id}\` skill by its ID with the skill tool and keep following it until the run ends.`,
      ) as never,
    )
  }

  /** A fork is a new run. It keeps a persistent mode, never the source's run, grants or wakes. */
  async forkHook(sessionID: string) {
    const session = await this.ctx.session.get({ sessionID })
    const source = session.fork?.sessionID ?? session.parentID
    const sourceMode = source ? await this.deps.store.getMode(source) : undefined
    if (sourceMode?.mode === "persistent") {
      await this.ctx.session.instructions.entry.put({ sessionID, key: MODE_ENTRY, value: this.modeEntryValue() })
      await this.deps.store.putMode(sessionID, { mode: "persistent" })
      await this.ensureModelsEntry(sessionID)
      return
    }
    await this.deps.store.removeMode(sessionID)
    await this.ctx.session.instructions.entry.remove({ sessionID, key: MODE_ENTRY }).catch(() => undefined)
    await this.ctx.session.instructions.entry.remove({ sessionID, key: MODELS_ENTRY }).catch(() => undefined)
  }
}
