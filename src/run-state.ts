/**
 * Plugin storage and session metadata (spec section 9). These record names are this plugin's, not V2 APIs.
 *
 *   session:<id>:mode          one-shot or persistent mode, run ID, pinned upstream revision
 *   run:<id>                   goal, playbook path, done predicate, scope, phase, checkpoint, wake policy
 *   run:<id>:worker:<id>       native session ID, parent, host, role, model, brief, branch, exact SHA, state
 *   run:<id>:verdict:<id>      covered patch, head, independent verifier and evidence
 *   run:<id>:automation:<id>   native automation ID, purpose, lifecycle
 *   run:<id>:grant             explicit scoped approvals, revocable
 *
 * `ctx.storage` is plugin-scoped JSON without compare-and-set, so every loop-driven write re-reads first and applies
 * only to the state it was decided on, the way OpenCode's own goal plugin does. The session transcript stays in
 * OpenCode's history; this store holds pointers and lifecycle, not the run's story.
 */
import { randomUUID } from "node:crypto"
import type { Plugin } from "@opencode/plugin"
import type { ToolContext } from "@opencode/plugin/promise/tool"
import { Schema } from "effect"

export type Ctx = Plugin.Context

/** The upstream commit every vendored instruction comes from. */
export const UPSTREAM_REVISION = "eb55343ae3a4756eb49fee9367d1e870992414b4"

/**
 * Identifies this server process, so state an earlier process left behind is recognizable. OpenCode re-evaluates a
 * plugin's module when its files change, and may load it once per location, so a module-level random ID would change
 * without a restart. The process ID and the process start time do not.
 */
export const boot = () => `${process.pid}-${Math.round(performance.timeOrigin)}`

export type Mode = "one-shot" | "persistent"

export interface ModeRecord {
  readonly mode: Mode | null
  readonly runID?: string
  readonly revision: string
  readonly updated: number
}

export const RUN_STATUSES = ["active", "paused", "blocked", "held", "complete", "stopped"] as const
export type RunStatus = (typeof RUN_STATUSES)[number]
export const OPEN_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>(["active", "paused", "blocked", "held"])

export interface RunRecord {
  readonly id: string
  /** The session that owns the playbook, the todo list and every spawn. */
  readonly sessionID: string
  readonly status: RunStatus
  readonly reason?: string
  readonly goal?: string
  readonly playbook?: string
  readonly predicate?: string
  readonly scope?: string
  readonly phase?: string
  readonly checkpoint?: string
  readonly trail?: string
  readonly wake: {
    readonly idle: boolean
    readonly round: number
    /** Why the last idle wake stayed quiet, when it did. */
    readonly quiet?: string
    readonly last?: number
  }
  readonly boot: string
  readonly revision: string
  readonly created: number
  readonly updated: number
}

export type Placement = "here" | "worktree" | "directory" | "independent" | "host"
export type WorkerState = "pending" | "placed" | "running" | "idle" | "failed" | "interrupted" | "lost" | "removed"

export interface WorkerRecord {
  /** The worker's session ID, on this server or on its host. */
  readonly id: string
  readonly runID: string
  /** The session that spawned it and receives its reports. */
  readonly parentID: string
  readonly agent: string
  readonly description: string
  readonly role?: string
  readonly seat?: number
  /** The model the session actually runs on, read back after creation. */
  readonly model?: string
  readonly notes?: readonly string[]
  readonly placement: Placement
  /** True for a native child of `parentID`, whose reports OpenCode delivers itself. */
  readonly linked: boolean
  readonly host?: { readonly name: string; readonly url: string }
  readonly directory?: string
  readonly sha?: string
  readonly createdWorktree?: boolean
  readonly state: WorkerState
  /** Why a worker was removed or lost. */
  readonly reason?: string
  /** The server process that created the record; a pending record from an earlier one is an interrupted spawn. */
  readonly boot?: string
  readonly stuckAfter?: string
  /** What the worker reports into the run: its decision trail, phase and latest checkpoint, such as a head SHA. */
  readonly trail?: string
  readonly phase?: string
  readonly checkpoint?: string
  /** Rounds already relayed to the parent, by their idle message ID, so a report is delivered once. */
  readonly relayed?: readonly string[]
  readonly created: number
  readonly updated: number
}

export interface VerdictRecord {
  readonly id: string
  readonly patch: string
  readonly head: string
  readonly verifier: string
  readonly result: "PASS" | "PASS+NOTES" | "FAIL"
  readonly evidence: string
  readonly sessionID: string
  readonly created: number
}

export interface AutomationRecord {
  readonly id: string
  readonly purpose: string
  readonly state: "armed" | "disarmed"
  readonly reason?: string
  readonly created: number
  readonly updated: number
}

export interface Grant {
  readonly action: string
  readonly items: readonly string[]
  readonly note?: string
  readonly sessionID: string
  readonly granted: number
  readonly revoked?: number
  /** The server process that recorded it. A grant from an earlier process is reconfirmed before use. */
  readonly boot: string
}

export interface GrantRecord {
  readonly grants: readonly Grant[]
}

export const keys = {
  mode: (sessionID: string) => `session:${sessionID}:mode`,
  run: (runID: string) => `run:${runID}`,
  worker: (runID: string, workerID: string) => `run:${runID}:worker:${workerID}`,
  workers: (runID: string) => `run:${runID}:worker:`,
  verdict: (runID: string, id: string) => `run:${runID}:verdict:${id}`,
  verdicts: (runID: string) => `run:${runID}:verdict:`,
  automation: (runID: string, id: string) => `run:${runID}:automation:${id}`,
  automations: (runID: string) => `run:${runID}:automation:`,
  grant: (runID: string) => `run:${runID}:grant`,
}

export const newRunID = () => `run_${Date.now().toString(36)}${randomUUID().replaceAll("-", "").slice(0, 10)}`

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

type Storage = Ctx["storage"]
type JsonValue = Parameters<Storage["set"]>[1]

const toJson = (value: object) => JSON.parse(JSON.stringify(value)) as JsonValue

export class RunStore {
  /** Worker session ID to its run, so session-scoped hooks find a worker without scanning. */
  private readonly workerIndex = new Map<string, { runID: string; workerID: string }>()

  constructor(private readonly storage: Storage) {}

  private async read<T>(key: string): Promise<T | undefined> {
    const value = await this.storage.get(key)
    return isRecord(value) ? (value as T) : undefined
  }

  private write(key: string, value: object) {
    return this.storage.set(key, toJson(value))
  }

  async scan<T>(prefix: string): Promise<Array<{ key: string; value: T }>> {
    const entries: Array<{ key: string; value: T }> = []
    let after: string | undefined
    do {
      const page = await this.storage.scan({ prefix, limit: 200, ...(after ? { after } : {}) })
      for (const entry of page.entries) if (isRecord(entry.value)) entries.push({ key: entry.key, value: entry.value as T })
      after = page.next
    } while (after !== undefined)
    return entries
  }

  getMode(sessionID: string) {
    return this.read<ModeRecord>(keys.mode(sessionID))
  }

  async putMode(sessionID: string, record: Omit<ModeRecord, "revision" | "updated">) {
    const value: ModeRecord = { ...record, revision: UPSTREAM_REVISION, updated: Date.now() }
    if (value.mode === null && value.runID === undefined) return this.storage.remove(keys.mode(sessionID))
    return this.write(keys.mode(sessionID), value)
  }

  removeMode(sessionID: string) {
    return this.storage.remove(keys.mode(sessionID))
  }

  getRun(runID: string) {
    return this.read<RunRecord>(keys.run(runID))
  }

  async createRun(sessionID: string, fields: Partial<Pick<RunRecord, "goal" | "playbook" | "predicate" | "scope" | "phase">> = {}) {
    const now = Date.now()
    const run: RunRecord = {
      id: newRunID(),
      sessionID,
      status: "active",
      ...fields,
      wake: { idle: false, round: 0 },
      boot: boot(),
      revision: UPSTREAM_REVISION,
      created: now,
      updated: now,
    }
    await this.write(keys.run(run.id), run)
    return run
  }

  /**
   * Applies `change` to the run as it is now. Returns undefined when the run is gone or `expected` no longer
   * matches, so a decision made on stale state is dropped instead of overwriting a newer one.
   */
  async updateRun(runID: string, change: (run: RunRecord) => RunRecord, expected?: Pick<RunRecord, "updated" | "status">) {
    const current = await this.getRun(runID)
    if (!current) return undefined
    if (expected && (current.updated !== expected.updated || current.status !== expected.status)) return undefined
    const next = { ...change(current), id: current.id, updated: Math.max(Date.now(), current.updated + 1) }
    await this.write(keys.run(runID), next)
    return next
  }

  /** The run a session belongs to: its own mode record, its worker record, or the nearest ancestor's run. */
  async runForSession(ctx: Ctx, sessionID: string): Promise<RunRecord | undefined> {
    let current: string | undefined = sessionID
    for (let depth = 0; current !== undefined && depth < 16; depth++) {
      const mode = await this.getMode(current)
      if (mode?.runID) {
        const run = await this.getRun(mode.runID)
        if (run) return run
      }
      const worker = await this.workerForSession(current)
      if (worker) return this.getRun(worker.runID)
      const session: Awaited<ReturnType<Ctx["session"]["get"]>> | undefined = await ctx.session
        .get({ sessionID: current })
        .catch(() => undefined)
      const marker = session?.metadata?.["oc-pstack"]
      if (isRecord(marker) && typeof marker.runID === "string") return this.getRun(marker.runID)
      current = session?.parentID ?? undefined
    }
    return undefined
  }

  async putWorker(worker: WorkerRecord) {
    this.workerIndex.set(worker.id, { runID: worker.runID, workerID: worker.id })
    await this.write(keys.worker(worker.runID, worker.id), worker)
  }

  getWorker(runID: string, workerID: string) {
    return this.read<WorkerRecord>(keys.worker(runID, workerID))
  }

  async updateWorker(runID: string, workerID: string, change: (worker: WorkerRecord) => WorkerRecord) {
    const current = await this.getWorker(runID, workerID)
    if (!current) return undefined
    const next = { ...change(current), id: current.id, runID: current.runID, updated: Date.now() }
    await this.putWorker(next)
    return next
  }

  async listWorkers(runID: string) {
    return (await this.scan<WorkerRecord>(keys.workers(runID))).map((entry) => entry.value)
  }

  /** The worker record of a session, from the index or, after a restart or in another location, a scan. */
  async workerForSession(sessionID: string): Promise<WorkerRecord | undefined> {
    const indexed = this.workerIndex.get(sessionID)
    if (indexed) return this.getWorker(indexed.runID, indexed.workerID)
    for (const entry of await this.scan<WorkerRecord>("run:")) {
      if (!entry.key.includes(":worker:")) continue
      this.workerIndex.set(entry.value.id, { runID: entry.value.runID, workerID: entry.value.id })
    }
    const found = this.workerIndex.get(sessionID)
    return found ? this.getWorker(found.runID, found.workerID) : undefined
  }

  async putVerdict(runID: string, verdict: VerdictRecord) {
    await this.write(keys.verdict(runID, verdict.id), verdict)
  }

  async listVerdicts(runID: string) {
    return (await this.scan<VerdictRecord>(keys.verdicts(runID))).map((entry) => entry.value)
  }

  async putAutomation(runID: string, automation: AutomationRecord) {
    await this.write(keys.automation(runID, automation.id), automation)
  }

  async listAutomations(runID: string) {
    return (await this.scan<AutomationRecord>(keys.automations(runID))).map((entry) => entry.value)
  }

  async getGrants(runID: string): Promise<GrantRecord> {
    return (await this.read<GrantRecord>(keys.grant(runID))) ?? { grants: [] }
  }

  async addGrant(runID: string, grant: Grant) {
    const current = await this.getGrants(runID)
    await this.write(keys.grant(runID), { grants: [...current.grants, grant] })
  }

  /** Revokes every live grant of the run. A held, stopped or forked run never keeps an operator's approval. */
  async revokeGrants(runID: string) {
    const current = await this.getGrants(runID)
    const now = Date.now()
    if (current.grants.every((grant) => grant.revoked !== undefined)) return
    await this.write(keys.grant(runID), {
      grants: current.grants.map((grant) => (grant.revoked === undefined ? { ...grant, revoked: now } : grant)),
    })
  }

  /** Every run and its records, for startup reconciliation. */
  async allRuns() {
    return (await this.scan<RunRecord>("run:"))
      .filter((entry) => /^run:[^:]+$/.test(entry.key))
      .map((entry) => entry.value)
  }

  async allModes() {
    return (await this.scan<ModeRecord>("session:"))
      .filter((entry) => entry.key.endsWith(":mode"))
      .map((entry) => ({ sessionID: entry.key.slice("session:".length, -":mode".length), record: entry.value }))
  }

  async deleteRun(runID: string) {
    for (const entry of await this.scan<unknown>(`run:${runID}:`)) await this.storage.remove(entry.key)
    await this.storage.remove(keys.run(runID))
    for (const [sessionID, indexed] of this.workerIndex) if (indexed.runID === runID) this.workerIndex.delete(sessionID)
  }
}

// ------------------------------------------------------------------------------------------------- pstack_run

export const RUN_ACTIONS = [
  "start",
  "update",
  "status",
  "wake",
  "automation",
  "verdict",
  "pause",
  "resume",
  "block",
  "complete",
  "stop",
  "hold",
  "release",
] as const

export const RunInput = Schema.Struct({
  action: Schema.Literals(RUN_ACTIONS).annotate({
    description: [
      "start: open a run for this session; a /poteto-mode task already has one, so record its goal and predicate with update instead. update: record goal, playbook, predicate, scope, phase, checkpoint or trail (a worker records its own).",
      "status: the run, its workers, automations, verdicts and grants. wake: arm or disarm the idle continuation (idle).",
      "automation: record a native automation you created (automation, purpose), or disarm one (disarm). verdict: record an independent verifier's verdict.",
      "pause, resume, block (dead end, with reason), complete (predicate met, with evidence in reason), stop, hold (zero writes for workers), release.",
    ].join(" "),
  }),
  run: Schema.optionalKey(Schema.String).annotate({ description: "The run ID. Defaults to this session's run." }),
  goal: Schema.optionalKey(Schema.String),
  playbook: Schema.optionalKey(Schema.String).annotate({ description: "The playbook file the run follows." }),
  predicate: Schema.optionalKey(Schema.String).annotate({ description: "The checkable done predicate." }),
  scope: Schema.optionalKey(Schema.String),
  phase: Schema.optionalKey(Schema.String),
  checkpoint: Schema.optionalKey(Schema.String).annotate({ description: "Where things stand, such as a code-ready head SHA." }),
  trail: Schema.optionalKey(Schema.String).annotate({ description: "Path of the show-me-your-work decision trail." }),
  idle: Schema.optionalKey(Schema.Boolean).annotate({ description: "For wake: continue the run each time it goes idle with work left." }),
  automation: Schema.optionalKey(Schema.String).annotate({ description: "A native automation ID (aut_...)." }),
  purpose: Schema.optionalKey(Schema.String),
  disarm: Schema.optionalKey(Schema.Boolean),
  patch: Schema.optionalKey(Schema.String).annotate({ description: "For verdict: the git patch-id the verdict covers." }),
  head: Schema.optionalKey(Schema.String).annotate({ description: "For verdict: the head SHA the verifier ran." }),
  verifier: Schema.optionalKey(Schema.String).annotate({ description: "For verdict: the verifier's session ID. Never the author." }),
  result: Schema.optionalKey(Schema.Literals(["PASS", "PASS+NOTES", "FAIL"])),
  evidence: Schema.optionalKey(Schema.String),
  reason: Schema.optionalKey(Schema.String),
})
export type RunInput = typeof RunInput.Type

export interface RunHooks {
  /** A run opened: the session gets the role lines. */
  readonly opened: (run: RunRecord) => Promise<void>
  /** A run left `active`: its wakes are disarmed, and a one-shot mode ends with a closed run. */
  readonly closed: (run: RunRecord) => Promise<void>
  /** A hold or stop: grants are revoked and each live worker gets the zero-writes order. */
  readonly held: (run: RunRecord) => Promise<void>
  readonly recordAutomation: (run: RunRecord, automationID: string, purpose: string) => Promise<void>
  readonly disarmAutomation: (run: RunRecord, automationID: string, reason: string) => Promise<void>
  readonly forget: (sessionID?: string) => void
}

const RUN_FIELDS = ["goal", "playbook", "predicate", "scope", "phase", "checkpoint", "trail"] as const
const WORKER_FIELDS = ["phase", "checkpoint", "trail"] as const

function pick<K extends string>(input: Partial<Record<K, string | undefined>>, fields: readonly K[]) {
  const picked: Partial<Record<K, string>> = {}
  for (const field of fields) {
    const value = input[field]
    if (value !== undefined) picked[field] = value
  }
  return picked
}

export function describeRun(run: RunRecord) {
  return [
    `Run ${run.id} (${run.status}${run.reason ? `: ${run.reason}` : ""}), owned by session ${run.sessionID}`,
    ...RUN_FIELDS.flatMap((field) => (run[field] ? [`${field}: ${run[field]}`] : [])),
    `idle continuation: ${run.wake.idle ? "armed" : "off"}, round ${run.wake.round}${run.wake.quiet ? ` (quiet: ${run.wake.quiet})` : ""}`,
  ].join("\n")
}

export function registerRunTool(ctx: Ctx, store: RunStore, hooks: RunHooks) {
  const assert = (context: ToolContext, action: string) =>
    ctx.permission.assert({
      sessionID: context.sessionID,
      agent: context.agent,
      source: { type: "tool", messageID: context.messageID, id: context.id },
      action: "pstack_run",
      resources: [action],
      save: [action],
    })

  const close = async (run: RunRecord, status: RunStatus, reason: string | undefined, context: ToolContext) => {
    const next = await store.updateRun(run.id, (current) => ({
      ...current,
      status,
      ...(reason ? { reason } : {}),
      wake: { ...current.wake, idle: false },
    }))
    if (!next) throw new Error(`Run ${run.id} is gone.`)
    if (status === "held" || status === "stopped") await hooks.held(next)
    await hooks.closed(next)
    hooks.forget()
    return { content: `${describeRun(next)}\nRecorded by session ${context.sessionID}.` }
  }

  const execute = async (input: RunInput, context: ToolContext) => {
    await assert(context, input.action)
    if (input.action === "start") {
      const current = await store.runForSession(ctx, context.sessionID)
      if (current && current.sessionID === context.sessionID && OPEN_STATUSES.has(current.status))
        throw new Error(`Run ${current.id} is still ${current.status} in this session. Complete, stop or pause it, or update it.`)
      const run = await store.createRun(context.sessionID, pick(input, ["goal", "playbook", "predicate", "scope", "phase"]))
      const mode = await store.getMode(context.sessionID)
      await store.putMode(context.sessionID, { mode: mode?.mode ?? null, runID: run.id })
      await hooks.opened(run)
      hooks.forget(context.sessionID)
      return { content: describeRun(run), metadata: { runID: run.id } }
    }

    const run = input.run ? await store.getRun(input.run) : await store.runForSession(ctx, context.sessionID)
    if (!run) throw new Error(input.run ? `No pstack run ${input.run}.` : "No pstack run in this session. Start one with action start.")
    const owner = run.sessionID === context.sessionID
    const worker = owner ? undefined : await store.workerForSession(context.sessionID)

    switch (input.action) {
      case "update": {
        if (owner) {
          const next = await store.updateRun(run.id, (current) => ({ ...current, ...pick(input, RUN_FIELDS) }))
          return { content: describeRun(next ?? run) }
        }
        if (!worker || worker.runID !== run.id) throw new Error(`Session ${context.sessionID} is neither the owner nor a recorded worker of run ${run.id}.`)
        const next = await store.updateWorker(run.id, worker.id, (current) => ({ ...current, ...pick(input, WORKER_FIELDS) }))
        return { content: `Recorded for worker ${worker.id} in run ${run.id}: ${JSON.stringify(pick(next ?? worker, WORKER_FIELDS))}` }
      }
      case "status": {
        const [workers, automations, verdicts, grants] = await Promise.all([
          store.listWorkers(run.id),
          store.listAutomations(run.id),
          store.listVerdicts(run.id),
          store.getGrants(run.id),
        ])
        const lines = [
          describeRun(run),
          `workers: ${workers.length === 0 ? "none" : ""}`,
          ...workers.map(
            (entry) =>
              `- ${entry.id} ${entry.agent} "${entry.description}" ${entry.state}${entry.reason ? ` (${entry.reason})` : ""}, ${entry.placement}${entry.host ? ` on ${entry.host.name}` : ""}${entry.model ? `, ${entry.model}` : ""}${entry.role ? `, role ${entry.role}` : ""}${entry.directory ? `, ${entry.directory}` : ""}${entry.sha ? ` at ${entry.sha}` : ""}${entry.stuckAfter ? `, stuck after ${entry.stuckAfter}` : ""}${entry.phase ? `, phase ${entry.phase}` : ""}${entry.checkpoint ? `, checkpoint ${entry.checkpoint}` : ""}${entry.trail ? `, trail ${entry.trail}` : ""}, updated ${new Date(entry.updated).toISOString()}`,
          ),
          `automations: ${automations.length === 0 ? "none" : ""}`,
          ...automations.map((entry) => `- ${entry.id} ${entry.state}: ${entry.purpose}${entry.reason ? ` (${entry.reason})` : ""}`),
          `verdicts: ${verdicts.length === 0 ? "none" : ""}`,
          ...verdicts.map((entry) => `- ${entry.result} for patch ${entry.patch} at ${entry.head} by ${entry.verifier}: ${entry.evidence}`),
          `grants: ${grants.grants.length === 0 ? "none" : ""}`,
          ...grants.grants.map(
            (grant) =>
              `- ${grant.action}: ${grant.items.join(", ")}${grant.revoked ? " (revoked)" : grant.boot !== boot() ? " (recorded before the server restarted; reconfirm with the operator before relying on it)" : ""}`,
          ),
        ]
        return { content: lines.join("\n"), metadata: { runID: run.id } }
      }
      case "wake": {
        if (!owner) throw new Error("Only the run's owner session arms or disarms its continuation.")
        if (input.idle === undefined) throw new Error("wake needs idle: true or false.")
        if (input.idle && run.status !== "active") throw new Error(`Run ${run.id} is ${run.status}. Resume it before arming its continuation.`)
        const next = await store.updateRun(run.id, (current) => ({ ...current, wake: { idle: input.idle!, round: current.wake.round } }))
        return { content: describeRun(next ?? run) }
      }
      case "automation": {
        if (!input.automation) throw new Error("automation needs the automation ID.")
        if (input.disarm) {
          await hooks.disarmAutomation(run, input.automation, input.reason ?? "disarmed by the run")
          return { content: `Disarmed ${input.automation} for run ${run.id}.` }
        }
        if (!OPEN_STATUSES.has(run.status) || run.status === "held") throw new Error(`Run ${run.id} is ${run.status}; it takes no new wakes.`)
        await hooks.recordAutomation(run, input.automation, input.purpose ?? "wake")
        return { content: `Recorded ${input.automation} for run ${run.id}. It is deleted when the run pauses, stops, holds or completes.` }
      }
      case "verdict": {
        if (!input.patch || !input.head || !input.verifier || !input.result || !input.evidence)
          throw new Error("verdict needs patch, head, verifier, result and evidence.")
        if (input.verifier === context.sessionID) throw new Error("A session cannot record itself as an independent verifier.")
        const verifier = (await store.listWorkers(run.id)).find((entry) => entry.id === input.verifier)
        const id = `${input.patch.slice(0, 16)}-${Date.now().toString(36)}`
        await store.putVerdict(run.id, {
          id,
          patch: input.patch,
          head: input.head,
          verifier: input.verifier,
          result: input.result,
          evidence: input.evidence,
          sessionID: context.sessionID,
          created: Date.now(),
        })
        return {
          content: `Recorded ${input.result} for patch ${input.patch} at ${input.head} in run ${run.id}.${verifier ? "" : ` ${input.verifier} is not a worker this run recorded, so check that it is independent of the author.`}`,
        }
      }
      case "pause":
      case "block":
      case "complete":
      case "stop":
      case "hold": {
        if (!owner) throw new Error(`Only the run's owner session can ${input.action} it.`)
        if (!OPEN_STATUSES.has(run.status)) throw new Error(`Run ${run.id} is already ${run.status}.`)
        if ((input.action === "complete" || input.action === "block") && !input.reason)
          throw new Error(input.action === "complete" ? "complete needs the predicate evidence in reason." : "block needs the dead end in reason.")
        const status: RunStatus = input.action === "pause" ? "paused" : input.action === "block" ? "blocked" : input.action === "complete" ? "complete" : input.action === "stop" ? "stopped" : "held"
        return close(run, status, input.reason, context)
      }
      case "resume": {
        if (!owner) throw new Error("Only the run's owner session resumes it.")
        if (run.status === "held") throw new Error(`Run ${run.id} is held. The operator releases it first.`)
        if (run.status !== "paused" && run.status !== "blocked") throw new Error(`Run ${run.id} is ${run.status}, so it cannot resume.`)
        const next = await store.updateRun(run.id, (current) => ({ ...current, status: "active", reason: input.reason ?? "resumed" }))
        if (next) await hooks.opened(next)
        hooks.forget()
        return { content: describeRun(next ?? run) }
      }
      case "release": {
        if (!owner) throw new Error("Only the run's owner session releases it.")
        if (run.status !== "held") throw new Error(`Run ${run.id} is ${run.status}, not held.`)
        const next = await store.updateRun(run.id, (current) => ({ ...current, status: "paused", reason: input.reason ?? "released by the operator" }))
        hooks.forget()
        return { content: `${describeRun(next ?? run)}\nGrants stay revoked; the operator grants again if the run needs one.` }
      }
    }
  }

  return ctx.tool.transform((editor) => {
    editor.add({
      name: "run",
      description: [
        "Records and controls a pstack run: its goal, playbook, done predicate and checkpoints, its idle continuation and native automations, independent verdicts, and its lifecycle.",
        "The run is the durable record a session pickup or a supervisor reads; the decision trail and git stay authoritative for what happened.",
      ].join("\n"),
      input: RunInput,
      options: { namespace: "pstack", codemode: false },
      execute: (input, context) => execute(input, context),
    })
  })
}
