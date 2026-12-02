/**
 * Scoped permission rules and explicit grants (spec section 27).
 *
 * Root autonomy stays as upstream wrote it: reversible work proceeds and no new gate is added to the operator's bar.
 * This module adds only what the playbooks rely on and the agent cannot enforce on itself:
 *
 *   - Workers never show the operator a question (worker.md). They hold and report to their parent.
 *   - A held or stopped run's workers make zero writes until the operator releases them.
 *   - A grant is recorded only after the operator approves it in a native permission prompt, so an agent cannot
 *     approve itself. A configured deny stays final; OpenCode never runs this hook for one.
 *
 * Permission rules and this hook are not a sandbox. Real trust boundaries need external isolation.
 */
import path from "node:path"
import { Schema } from "effect"
import type { ToolContext } from "@opencode/plugin/promise/tool"
import { canonicalPath } from "./models.js"
import { boot, type Ctx, RELEASE_ACTION, type RunRecord, type RunStore, workerBoundary } from "./run-state.js"

export const GRANT_ACTION = "pstack_grant"

/**
 * OpenCode tools that change state without requesting a permission, so `permission.hook("evaluate")` never sees them.
 * Denied via session rules for read-only judges and enforced dynamically in `tool.hook("execute.before")` for held,
 * stopped, completed, and read-only workers.
 */
export const UNCHECKED_WRITE_ACTIONS = [
  "opencode_worktree_create",
  "opencode_session_rename",
  "opencode_session_move",
  "opencode_session_interrupt",
  "opencode_artifact_create",
  "opencode_artifact_update",
  "opencode_artifact_delete",
  "automation_create",
  "automation_pause",
  "automation_resume",
  "automation_delete",
  "browser",
  "cd",
  "machine_unforward",
  "console_watch_watch",
  "console_watch_unwatch",
] as const

/** Cross-session transcript readers that call no permission check and could break Arena/Eval judge blinding. */
export const BLINDING_READ_ACTIONS = ["opencode_session_search", "opencode_session_read"] as const

const UNCHECKED_WRITE_SET: ReadonlySet<string> = new Set(UNCHECKED_WRITE_ACTIONS)
const BLINDING_READ_SET: ReadonlySet<string> = new Set(BLINDING_READ_ACTIONS)

/** What a held worker may still do: read, search, plan its report, and send that report. */
const HOLD_ALLOWED: ReadonlySet<string> = new Set([
  "read",
  "glob",
  "grep",
  "skill",
  "todowrite",
  "external_directory",
  "pstack_run",
])
const READ_ONLY = new Set(["read", "glob", "grep", "skill", "todowrite", "external_directory"])

const isMachinePath = (value: string) => /^[A-Za-z0-9_.-]+:/.test(value) && !/^[A-Za-z]:[\\/]/.test(value)

async function insideCanonical(directory: string, resource: string) {
  if (isMachinePath(resource)) return false
  const [root, target] = await Promise.all([canonicalPath(directory), canonicalPath(path.resolve(directory, resource))])
  const relative = path.relative(root, target)
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

export interface PermissionEvaluation {
  readonly sessionID: string
  readonly agent?: string
  readonly action: string
  readonly resources: readonly string[]
  effect: "allow" | "ask" | "deny"
  message?: string
}

export class Authorization {
  /** Session to run, cached briefly: a permission check runs for every tool call. */
  private readonly runs = new Map<string, { runID: string; at: number }>()

  constructor(
    private readonly ctx: Ctx,
    private readonly store: RunStore,
  ) {}

  private async runOf(sessionID: string): Promise<RunRecord | undefined> {
    const cached = this.runs.get(sessionID)
    if (cached && Date.now() - cached.at < 5_000) return this.store.getRun(cached.runID)
    const run = await this.store.runForSession(this.ctx, sessionID)
    if (run) this.runs.set(sessionID, { runID: run.id, at: Date.now() })
    return run
  }

  /** A session of a pstack run that is not the run's owner: a child the owner or another worker started. */
  async isWorker(sessionID: string) {
    const session = await this.ctx.session.get({ sessionID }).catch(() => undefined)
    if (await workerBoundary(this.ctx, this.store, session)) return true
    const run = await this.runOf(sessionID)
    if (!run || run.sessionID === sessionID) return false
    if (await this.store.workerForSession(sessionID)) return true
    return Boolean(session?.parentID)
  }

  async evaluate(event: PermissionEvaluation) {
    if (event.effect === "deny") return
    const session = await this.ctx.session.get({ sessionID: event.sessionID }).catch(() => undefined)
    const scope = await workerBoundary(this.ctx, this.store, session)
    if (scope?.readOnly && !READ_ONLY.has(event.action)) {
      event.effect = "deny"
      event.message = "This pstack judge is read-only: no writes, shell, subagents, or MCP tools."
      return
    }
    const directory = scope?.directory
    if (directory && event.action === "edit") {
      const checks = await Promise.all(event.resources.map((resource) => insideCanonical(directory, resource)))
      if (checks.some((ok) => !ok)) {
        event.effect = "deny"
        event.message = `This pstack worker can edit only its own checkout at ${directory}.`
        return
      }
    }
    if (scope?.held && !HOLD_ALLOWED.has(event.action)) {
      event.effect = "deny"
      event.message = "This remote pstack worker is held: zero writes until the operator releases it."
      return
    }
    if (event.action === GRANT_ACTION || event.action === RELEASE_ACTION) {
      if (await this.isWorker(event.sessionID)) {
        event.effect = "deny"
        event.message =
          "A pstack worker cannot ask the operator for a grant or a release. Hold, and report the gate to your parent."
        return
      }
      // Always the operator's call, whatever saved approvals or broad allow rules say.
      event.effect = "ask"
      return
    }
    if (event.action === "question" && (await this.isWorker(event.sessionID))) {
      event.effect = "deny"
      event.message =
        "pstack workers never show the operator a question. Make the choice you can undo and say why, or hold and report to your parent."
      return
    }
    if (HOLD_ALLOWED.has(event.action)) return
    const run = await this.runOf(event.sessionID)
    if (!run || (run.status !== "held" && run.status !== "stopped" && run.status !== "complete")) return
    if (!(await this.isWorker(event.sessionID))) return
    event.effect = "deny"
    event.message = `pstack run ${run.id} is ${run.status}: zero writes until the operator releases it. Report where you stand and keep your brief.`
  }

  /**
   * Dynamic enforcement in `tool.hook("execute.before")` for tools that bypass `permission.assert` (direct and Code
   * Mode), plus checkout-scoped `shell` and `cd` guards for placed workers.
   */
  async checkTool(sessionID: string, tool: string, input: unknown) {
    const session = await this.ctx.session.get({ sessionID }).catch(() => undefined)
    const boundary = await workerBoundary(this.ctx, this.store, session)
    if (boundary?.readOnly && (UNCHECKED_WRITE_SET.has(tool) || BLINDING_READ_SET.has(tool)))
      throw new Error("This pstack judge is read-only: no writes, shell, subagents, session search, or MCP tools.")
    if (boundary?.held && UNCHECKED_WRITE_SET.has(tool))
      throw new Error("This remote pstack worker is held: zero writes until the operator releases it.")
    if (UNCHECKED_WRITE_SET.has(tool)) {
      const run = await this.runOf(sessionID)
      if (
        run &&
        (run.status === "held" || run.status === "stopped" || run.status === "complete") &&
        (await this.isWorker(sessionID))
      )
        throw new Error(
          `pstack run ${run.id} is ${run.status}: zero writes until the operator releases it. Report where you stand and keep your brief.`,
        )
    }
    if (tool === "cd" && boundary?.directory && session) {
      const candidate =
        typeof input === "object" && input !== null
          ? ((input as { path?: unknown; directory?: unknown; dir?: unknown }).path ??
            (input as { directory?: unknown }).directory ??
            (input as { dir?: unknown }).dir)
          : undefined
      if (typeof candidate === "string") {
        const resolved = isMachinePath(candidate) ? candidate : path.resolve(session.location.directory, candidate)
        if (!(await insideCanonical(boundary.directory, resolved)))
          throw new Error(`This pstack worker must stay inside its own checkout at ${boundary.directory}.`)
      }
      return
    }
    if (tool === "shell") await this.checkShell(sessionID, input)
  }

  /** Native shell permission scans commands, but a placed worker also needs a checkout-scoped starting directory. */
  async checkShell(sessionID: string, input: unknown) {
    const session = await this.ctx.session.get({ sessionID }).catch(() => undefined)
    if (!session) return
    const boundary = await workerBoundary(this.ctx, this.store, session)
    if (!boundary?.directory) return
    const workdir =
      typeof input === "object" && input !== null && "workdir" in input && typeof input.workdir === "string"
        ? input.workdir
        : undefined
    const target = workdir === undefined ? session.location.directory : workdir
    const resolved = isMachinePath(target) ? target : path.resolve(session.location.directory, target)
    if (!(await insideCanonical(boundary.directory, resolved)))
      throw new Error(`This pstack worker must start its shell in its own checkout at ${boundary.directory}.`)
  }

  forget(sessionID?: string) {
    if (sessionID) this.runs.delete(sessionID)
    else this.runs.clear()
  }

  registerGrantTool() {
    return this.ctx.tool.transform((editor) => {
      editor.add({
        name: "grant",
        description: [
          "Records the operator's explicit approval for named items, such as the PRs a Shipping or Autopilot run may land, after the operator confirms it in a permission prompt.",
          "A grant covers only its items and action, never protected branches or self-approval. A hold or stop revokes it.",
        ].join("\n"),
        input: GrantInput,
        options: { namespace: "pstack", codemode: false },
        execute: (input, context) => this.grant(input, context),
      })
    })
  }

  private async grant(input: typeof GrantInput.Type, context: ToolContext) {
    if (await this.isWorker(context.sessionID))
      throw new Error("A pstack worker cannot ask the operator for a grant. Hold, and report the gate to your parent.")
    const run = await this.store.runForSession(this.ctx, context.sessionID)
    if (!run) throw new Error("No pstack run in this session. A grant belongs to a run.")
    if (input.run && input.run !== run.id) throw new Error("A grant belongs to the calling session's own run.")
    if (run.status !== "active") throw new Error(`Run ${run.id} is ${run.status}, so it cannot take a grant.`)
    if (input.items.length === 0) throw new Error("Name at least one item the grant covers.")
    await this.ctx.permission.assert({
      sessionID: context.sessionID,
      agent: context.agent,
      source: { type: "tool", messageID: context.messageID, id: context.id },
      action: GRANT_ACTION,
      resources: [...input.items],
      save: [],
      metadata: { run: run.id, action: input.action, ...(input.note ? { note: input.note } : {}) },
    })
    await this.store.addGrant(run.id, {
      action: input.action,
      items: input.items,
      ...(input.note ? { note: input.note } : {}),
      sessionID: context.sessionID,
      granted: Date.now(),
      boot: boot(),
    })
    return { content: `The operator granted ${input.action} for ${input.items.join(", ")} in run ${run.id}.` }
  }
}

export const GrantInput = Schema.Struct({
  action: Schema.String.annotate({
    description: 'What the operator authorizes, such as "merge" or "force-push with lease".',
  }),
  items: Schema.Array(Schema.String).annotate({
    description: "Exactly the items the grant covers, such as PR numbers or branches.",
  }),
  note: Schema.optionalKey(Schema.String).annotate({
    description: "The operator's words, quoted, when they add a condition.",
  }),
  run: Schema.optionalKey(Schema.String).annotate({
    description: "The pstack run ID. Defaults to this session's run.",
  }),
})
