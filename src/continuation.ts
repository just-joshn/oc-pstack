/**
 * The pstack continuation: Cursor's `/loop`, rebuilt from native parts (spec section 19).
 *
 *   immediate work remains     `experimental.idle` admits one synthetic continuation
 *   background worker or shell the native notice wakes the session; this hook returns and lets it
 *   time-based heartbeat       a native automation (every, at or cron) that the agent created and recorded
 *   MCP push event             a native event automation, created by the native tool in a local session
 *
 * It keeps pstack's own stop rules, not `/goal`'s: the agent records completion or a genuine dead end with
 * `pstack_run`, and a plateau is a pivot. When a round makes no tool call, the next idle stays quiet until a real
 * state transition, such as new input, a worker report or an automation wake. An active native `/goal` in the same
 * session means another continuation policy already drives it, so this one stands down rather than double-start work.
 */
import { Goal } from "@opencode/schema/goal"
import type { Ctx, RunRecord, RunStore } from "./run-state.js"

export interface IdleWork {
  readonly kind: string
  readonly sessionID: string
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

export class Continuation {
  constructor(
    private readonly ctx: Ctx,
    private readonly store: RunStore,
  ) {}

  /** The `experimental.idle` hook: model work ended and nothing is pending. */
  async idle(sessionID: string, background: readonly IdleWork[]) {
    const mode = await this.store.getMode(sessionID)
    const run = mode?.runID ? await this.store.getRun(mode.runID) : undefined
    if (!run || run.sessionID !== sessionID || run.status !== "active" || !run.wake.idle) return
    if (await this.goalActive(sessionID))
      return this.quiet(run, "a native /goal is active in this session, so the pstack continuation stands down")
    // The session's own job, shell or subagent wakes it with its own notice, and this hook runs again then. A
    // grandchild's work wakes its own parent, never this session, so it is not waited on here.
    if (background.some((work) => work.sessionID === sessionID)) return
    // An unlinked worker reports through a relayed message, which wakes the session the same way.
    const workers = await this.store.listWorkers(run.id)
    if (workers.some((worker) => !worker.linked && worker.parentID === sessionID && ["pending", "placed", "running"].includes(worker.state)))
      return
    if (run.wake.round > 0 && !(await this.progressed(sessionID, run)))
      return this.quiet(run, "the last continuation made no tool call, so this one waits for new input, a report or a heartbeat")
    const next = await this.store.updateRun(
      run.id,
      (current) => ({ ...current, wake: { idle: current.wake.idle, round: current.wake.round + 1, last: Date.now() } }),
      run,
    )
    if (!next) return
    await this.ctx.session.synthetic({
      sessionID,
      text: continuationText(next),
      description: "pstack: continue the run",
      metadata: { source: "oc-pstack", runID: next.id, round: next.wake.round },
    })
  }

  private async quiet(run: RunRecord, reason: string) {
    if (run.wake.quiet === reason) return
    await this.store.updateRun(run.id, (current) => ({ ...current, wake: { ...current.wake, quiet: reason } }), run)
  }

  private async goalActive(sessionID: string) {
    try {
      const goal = await this.ctx.rpc(Goal.Definition).get({ sessionID })
      return isRecord(goal) && goal.status === "active"
    } catch {
      return false
    }
  }

  /** Whether the model called a tool since the run's last continuation, which is what counts as a state transition. */
  private async progressed(sessionID: string, run: RunRecord) {
    const messages = await this.ctx.session.context({ sessionID })
    const start = messages.findLastIndex(
      (message) => message.type === "synthetic" && isRecord(message.metadata) && message.metadata.source === "oc-pstack" && message.metadata.runID === run.id,
    )
    return (
      start === -1 ||
      messages.slice(start + 1).some((message) => message.type === "assistant" && message.content.some((part) => part.type === "tool"))
    )
  }

  /** Checks that the automation exists in this project before the run takes responsibility for disarming it. */
  async record(run: RunRecord, automationID: string, purpose: string) {
    const automations = await this.ctx.experimental.automation.list({ sessionID: run.sessionID })
    if (!automations.some((automation) => automation.id === automationID))
      throw new Error(`No automation ${automationID} in this project. Create it with automation_create first.`)
    const now = Date.now()
    await this.store.putAutomation(run.id, { id: automationID, purpose, state: "armed", created: now, updated: now })
  }

  async disarmOne(run: RunRecord, automationID: string, reason: string) {
    const automations = await this.store.listAutomations(run.id)
    const automation = automations.find((entry) => entry.id === automationID)
    if (!automation) throw new Error(`Run ${run.id} has no recorded automation ${automationID}.`)
    await this.ctx.experimental.automation.delete({ automationID }).catch(() => undefined)
    await this.store.putAutomation(run.id, { ...automation, state: "disarmed", reason, updated: Date.now() })
  }

  /** Deletes the run's armed automations and turns its idle continuation off. Deleting a session does not do this. */
  async disarm(run: RunRecord, reason: string) {
    for (const automation of await this.store.listAutomations(run.id)) {
      if (automation.state !== "armed") continue
      await this.ctx.experimental.automation.delete({ automationID: automation.id }).catch(() => undefined)
      await this.store.putAutomation(run.id, { ...automation, state: "disarmed", reason, updated: Date.now() })
    }
    if (run.wake.idle) await this.store.updateRun(run.id, (current) => ({ ...current, wake: { ...current.wake, idle: false } }))
  }

  /** A deleted session stops its runs and their scheduled wakes, so nothing wakes a session that is gone. */
  async sessionDeleted(sessionID: string) {
    const mode = await this.store.getMode(sessionID)
    const owned = (await this.store.allRuns()).filter((run) => run.sessionID === sessionID || run.id === mode?.runID)
    for (const run of owned) {
      await this.disarm(run, "its session was deleted")
      if (run.status !== "complete" && run.status !== "stopped")
        await this.store.updateRun(run.id, (current) => ({ ...current, status: "stopped", reason: "its session was deleted" }))
    }
    await this.store.removeMode(sessionID)
  }

  /** Startup: stop runs whose session is gone and mark automations that no longer exist. Held runs stay held. */
  async reconcile() {
    const runs = await this.store.allRuns()
    for (const run of runs) {
      const session = await this.ctx.session.get({ sessionID: run.sessionID }).catch(() => undefined)
      if (!session) {
        await this.sessionDeleted(run.sessionID)
        continue
      }
      const recorded = (await this.store.listAutomations(run.id)).filter((automation) => automation.state === "armed")
      if (recorded.length === 0) continue
      // A failed listing proves nothing, so the records stay as they are until a listing succeeds.
      const listed = await this.ctx.experimental.automation.list({ sessionID: run.sessionID }).catch(() => undefined)
      if (!listed) continue
      const existing = new Set(listed.map((automation) => automation.id))
      for (const automation of recorded)
        if (!existing.has(automation.id))
          await this.store.putAutomation(run.id, { ...automation, state: "disarmed", reason: "it no longer exists", updated: Date.now() })
    }
    return runs
  }
}

export function continuationText(run: RunRecord) {
  return [
    `<pstack-continuation run="${run.id}" round="${run.wake.round}">`,
    "This pstack run is still active, and its done predicate is not recorded as met.",
    ...(run.goal ? [`Goal: ${run.goal}`] : []),
    ...(run.playbook ? [`Playbook: ${run.playbook}`] : []),
    ...(run.predicate ? [`Done predicate: ${run.predicate}`] : []),
    ...(run.phase ? [`Phase: ${run.phase}`] : []),
    "Take the next atomic step the playbook calls for, verify it against the predicate, and append its row to the decision trail.",
    "When the predicate holds on the real artifact, record that with pstack_run (complete, with the evidence). At a genuine dead end, record it with pstack_run (block, with the reason). A plateau is not a stop: pivot past it, and never relax the predicate.",
    "</pstack-continuation>",
  ].join("\n")
}
