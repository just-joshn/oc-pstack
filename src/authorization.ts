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
import { Schema } from "effect"
import type { ToolContext } from "@opencode/plugin/promise/tool"
import { boot, type Ctx, OPEN_STATUSES, type RunRecord, type RunStore } from "./run-state.js"

export const GRANT_ACTION = "pstack_grant"

/** What a held worker may still do: read, search, plan its report, and send that report. */
const HOLD_ALLOWED: ReadonlySet<string> = new Set([
  "read",
  "glob",
  "grep",
  "lsp",
  "skill",
  "webfetch",
  "websearch",
  "todowrite",
  "external_directory",
  "pstack_run",
])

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
  private readonly runs = new Map<string, { runID: string | null; at: number }>()

  constructor(
    private readonly ctx: Ctx,
    private readonly store: RunStore,
  ) {}

  private async runOf(sessionID: string): Promise<RunRecord | undefined> {
    const cached = this.runs.get(sessionID)
    if (cached && Date.now() - cached.at < 5_000) return cached.runID ? this.store.getRun(cached.runID) : undefined
    const run = await this.store.runForSession(this.ctx, sessionID)
    this.runs.set(sessionID, { runID: run?.id ?? null, at: Date.now() })
    return run
  }

  /** A session of a pstack run that is not the run's owner: a child the owner or another worker started. */
  async isWorker(sessionID: string) {
    const run = await this.runOf(sessionID)
    if (!run || run.sessionID === sessionID) return false
    if (await this.store.workerForSession(sessionID)) return true
    const session = await this.ctx.session.get({ sessionID }).catch(() => undefined)
    return Boolean(session?.parentID)
  }

  async evaluate(event: PermissionEvaluation) {
    if (event.action === GRANT_ACTION) {
      if (await this.isWorker(event.sessionID)) {
        event.effect = "deny"
        event.message = "A pstack worker cannot ask the operator for a grant. Hold, and report the gate to your parent."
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
    if (!run || (run.status !== "held" && run.status !== "stopped")) return
    if (!(await this.isWorker(event.sessionID))) return
    event.effect = "deny"
    event.message = `pstack run ${run.id} is ${run.status}: zero writes until the operator releases it. Report where you stand and keep your brief.`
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
    const run = input.run ? await this.store.getRun(input.run) : await this.store.runForSession(this.ctx, context.sessionID)
    if (!run) throw new Error("No pstack run in this session. A grant belongs to a run.")
    if (!OPEN_STATUSES.has(run.status) || run.status === "held") throw new Error(`Run ${run.id} is ${run.status}, so it cannot take a grant.`)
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
  action: Schema.String.annotate({ description: "What the operator authorizes, such as \"merge\" or \"force-push with lease\"." }),
  items: Schema.Array(Schema.String).annotate({ description: "Exactly the items the grant covers, such as PR numbers or branches." }),
  note: Schema.optionalKey(Schema.String).annotate({ description: "The operator's words, quoted, when they add a condition." }),
  run: Schema.optionalKey(Schema.String).annotate({ description: "The pstack run ID. Defaults to this session's run." }),
})
