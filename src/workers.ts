/**
 * Native child placement and lifecycle (spec section 8).
 *
 * `pstack_spawn` adds the two things the native `subagent` tool lacks: the operator's role model, and placement in a
 * separate checkout before the first productive prompt. Every first prompt still goes through the native tool,
 * called from this tool, so OpenCode's own depth, agent-mode, permission and background-job rules apply unchanged.
 *
 *   here        native `subagent` with the role's model
 *   worktree    linked child created without a prompt, moved into a new native worktree, HEAD checked, then the
 *               native tool admits the brief as the child's first prompt
 *   directory   the same, into a checkout the caller prepared (for example with copied uncommitted changes)
 *   independent fallback when the linked move cannot be confirmed: a session created at the target location, whose
 *               result this plugin relays to the parent once, by event, because it is not a native child
 *   host        a session on a provisioned remote OpenCode server, relayed the same way
 */
import { createHash, randomBytes } from "node:crypto"
import { execFile } from "node:child_process"
import { realpath } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { OpenCode } from "@opencode/client"
import type { ToolContext } from "@opencode/plugin/promise/tool"
import { Effect, Schema } from "effect"
import {
  catalogFrom,
  EFFORTS,
  formatRef,
  type ModelRef,
  readRoleFile,
  type Resolved,
  ResolveError,
  resolveRole,
  ROLES,
  type Role,
  roleFilePath,
} from "./models.js"
import { boot, type Ctx, type RunRecord, type RunStore, type WorkerRecord, type WorkerState } from "./run-state.js"

const exec = promisify(execFile)

/** The line the native tool puts before a new child's brief; children this plugin creates get the same line. */
export const SUBAGENT_PREAMBLE = "You are a subagent spawned by another session."

export interface HostOption {
  readonly name: string
  readonly url: string
  /** The checkout on that host that workers start from. */
  readonly directory: string
  readonly headers?: Readonly<Record<string, string>>
}

export interface WorkerOptions {
  readonly hosts: readonly HostOption[]
  /** Mirrors `experimental.subagent_depth` for sessions OpenCode does not link as children. Defaults to 1. */
  readonly subagentDepth: number
}

export function parseWorkerOptions(options: Readonly<Record<string, unknown>>): WorkerOptions {
  const hosts = Array.isArray(options.hosts) ? options.hosts : []
  const parsed: HostOption[] = []
  for (const host of hosts) {
    if (typeof host !== "object" || host === null) continue
    const entry = host as Record<string, unknown>
    if (typeof entry.name !== "string" || typeof entry.url !== "string" || typeof entry.directory !== "string") continue
    const headers =
      typeof entry.headers === "object" && entry.headers !== null
        ? Object.fromEntries(Object.entries(entry.headers).filter((pair): pair is [string, string] => typeof pair[1] === "string"))
        : undefined
    parsed.push({ name: entry.name, url: entry.url, directory: entry.directory, ...(headers ? { headers } : {}) })
  }
  const depth = typeof options.subagent_depth === "number" && Number.isInteger(options.subagent_depth) && options.subagent_depth > 0 ? options.subagent_depth : 1
  return { hosts: parsed, subagentDepth: depth }
}

// ------------------------------------------------------------------------------------------------- identifiers

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

/** OpenCode's sortable identifier layout: 12 hex digits of time and counter, then 14 base62 characters. */
function identifier(timestamp: number, suffix: Uint8Array, descending: boolean) {
  const current = BigInt(timestamp) * 0x1000n + 1n
  const value = descending ? ~current : current
  const time = Array.from({ length: 6 }, (_, index) =>
    Number((value >> BigInt(40 - 8 * index)) & 0xffn)
      .toString(16)
      .padStart(2, "0"),
  ).join("")
  return time + Array.from(suffix.subarray(0, 14), (byte) => ALPHABET[byte % 62]).join("")
}

/** A session ID recorded before creation, so a retry after a crash adopts the session instead of making another. */
export const newSessionID = () => `ses_${identifier(Date.now(), randomBytes(14), true)}`

/**
 * A message ID derived from the event it reports. Every plugin instance computes the same ID, and the session inbox
 * keeps the first item with an ID, so a relayed report lands once however many locations observe the event.
 */
export function relayMessageID(created: number, seed: string) {
  return `msg_${identifier(created, createHash("sha256").update(seed).digest(), false)}`
}

// ------------------------------------------------------------------------------------------------- helpers

async function git(cwd: string, args: readonly string[]) {
  const { stdout } = await exec("git", ["-C", cwd, ...args], { timeout: 60_000 })
  return stdout.trim()
}

const canonical = async (directory: string) => realpath(directory).catch(() => path.resolve(directory))

/**
 * Runs another registered tool as part of this call, with the same checks as a model call. pstack's tools declare no
 * output schema, so their results carry the child's sessionID and status in metadata and content only.
 */
async function callTool(context: ToolContext, name: string, input: Record<string, unknown>) {
  try {
    return await Effect.runPromise(context.tool.call(name, input))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message)
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

function sessionIDOf(result: { readonly output?: unknown; readonly metadata?: Readonly<Record<string, unknown>> }) {
  const fromMetadata = result.metadata?.sessionID
  if (typeof fromMetadata === "string") return fromMetadata
  if (isRecord(result.output) && typeof result.output.sessionID === "string") return result.output.sessionID
  return undefined
}

const contentText = (content: unknown) =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.flatMap((part) => (isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("\n")
      : ""

/** The last assistant text of a session, which is what a native report carries. */
export function lastReply(messages: ReadonlyArray<{ readonly type: string; readonly content?: unknown }>) {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!
    if (message.type !== "assistant" || !Array.isArray(message.content)) continue
    const text = message.content
      .flatMap((part: unknown) => (isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []))
      .join("\n")
      .trim()
    if (text !== "") return text
  }
  return ""
}

const toRef = (model: { readonly id: string; readonly providerID: string; readonly variant?: string } | undefined): ModelRef | undefined =>
  model ? { providerID: model.providerID, id: model.id, ...(model.variant ? { variant: model.variant } : {}) } : undefined

// ------------------------------------------------------------------------------------------------- tool

export const SpawnInput = Schema.Struct({
  agent: Schema.String.annotate({
    description: "The subagent to run: poteto-agent, general, explore, comment-sicko, or another subagent-mode agent.",
  }),
  description: Schema.String.annotate({ description: "A short 3-5 word label for the task, shown to the user." }),
  prompt: Schema.String.annotate({
    description: "The complete, standalone kickoff. Its first line is `Read <path>/worker.md before anything else.`",
  }),
  role: Schema.optionalKey(Schema.Literals(ROLES)).annotate({
    description: "The pstack role whose line in the role file picks the model, such as bug-fix or swarm workers.",
  }),
  seat: Schema.optionalKey(Schema.Int).annotate({
    description: "For a panel role (arena runners, arena cross-judge pool, interrogate reviewers): the 1-based entry in its list.",
  }),
  effort: Schema.optionalKey(Schema.Literals(EFFORTS)).annotate({
    description: "The level this job needs, at most xhigh. Ignored for panel seats, which keep their listed level.",
  }),
  model: Schema.optionalKey(Schema.String).annotate({
    description: "Only a model the user named, or a model race's arm: provider/model#variant. It overrides role.",
  }),
  sessionID: Schema.optionalKey(Schema.String).annotate({
    description: "Continue an existing child where it already runs, for state that is costly to move. Omit to start fresh.",
  }),
  worktree: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Place the child in a new native worktree before its first prompt.",
  }),
  name: Schema.optionalKey(Schema.String).annotate({ description: "Name for the new worktree." }),
  directory: Schema.optionalKey(Schema.String).annotate({
    description: "Place the child in this existing checkout of the same repository, such as a worktree you prepared.",
  }),
  host: Schema.optionalKey(Schema.String).annotate({
    description: "Run on this provisioned remote OpenCode host, named in the plugin's hosts option.",
  }),
  ref: Schema.optionalKey(Schema.String).annotate({
    description: "The branch, tag or SHA the placed child starts from. Its HEAD is checked before the first prompt.",
  }),
  stuckAfter: Schema.optionalKey(Schema.String).annotate({
    description: "How long, from past runs of its kind, before a supervisor should treat it as stuck, such as \"40 minutes\".",
  }),
  run: Schema.optionalKey(Schema.String).annotate({ description: "The pstack run ID from your brief. Defaults to this session's run." }),
})
export type SpawnInput = typeof SpawnInput.Type

export interface WorkerDeps {
  readonly store: RunStore
  readonly options: WorkerOptions
  /** Opens a run for a session that spawns outside one, so its workers have a record. */
  readonly ensureRun: (sessionID: string) => Promise<RunRecord>
  /** How long a linked child's move may take to show before the independent-session fallback. Defaults to 15 s. */
  readonly moveTimeout?: number
}

export class Workers {
  private readonly remote = new Map<string, { readonly controller: AbortController; readonly listening: Promise<void> }>()

  constructor(
    private readonly ctx: Ctx,
    private readonly deps: WorkerDeps,
  ) {}

  registerTool() {
    return this.ctx.tool.transform((editor) => {
      editor.namespace({ name: "pstack", description: "pstack runs, workers, role models and grants." })
      editor.add({
        name: "spawn",
        description: [
          "Spawns a pstack worker in a child session, on the model its pstack role names, optionally placed in a separate checkout or on a remote host before its first prompt.",
          "Workers always run in the background: the call returns a sessionID at once, and the report arrives as a message when the worker goes idle. DO NOT sleep, poll, or duplicate its work.",
          "Spawn parallel workers with several calls in one message. Pass the returned sessionID to send a running or finished worker a follow-up.",
        ].join("\n"),
        input: SpawnInput,
        options: { namespace: "pstack", codemode: false },
        execute: (input, context) => this.spawn(input, context),
      })
    })
  }

  private async resolve(input: SpawnInput, parent: ModelRef | undefined): Promise<Resolved> {
    const [roleFile, models] = await Promise.all([readRoleFile(roleFilePath()), this.ctx.model.list()])
    try {
      return resolveRole({
        ...(input.role ? { role: input.role as Role } : {}),
        ...(input.seat !== undefined ? { seat: input.seat } : {}),
        ...(input.effort ? { effort: input.effort } : {}),
        ...(input.model ? { model: input.model } : {}),
        roleFile,
        catalog: catalogFrom(models.data),
        ...(parent ? { parent } : {}),
      })
    } catch (error) {
      if (error instanceof ResolveError) throw new Error(`pstack_spawn could not pick a model: ${error.message}`)
      throw error
    }
  }

  async spawn(input: SpawnInput, context: ToolContext) {
    const caller = await this.ctx.session.get({ sessionID: context.sessionID })
    const run = input.run ? await this.deps.store.getRun(input.run) : await this.deps.store.runForSession(this.ctx, caller.id)
    if (input.run && !run) throw new Error(`No pstack run ${input.run}.`)
    const owner = run ?? (await this.deps.ensureRun(caller.id))
    const placements = [input.host, input.directory, input.worktree ? "worktree" : undefined].filter(Boolean)
    if (placements.length > 1) throw new Error("Choose one placement: host, directory, or worktree.")
    if (input.sessionID && placements.length > 0)
      throw new Error("A follow-up reaches the child where it already runs. Omit host, directory and worktree with sessionID.")
    const resolved = await this.resolve(input, toRef(caller.model))
    const model = resolved.ref ? formatRef(resolved.ref) : undefined

    if (input.host) return this.spawnOnHost(input, context, caller, owner, resolved)
    if (input.directory || input.worktree) return this.spawnPlaced(input, context, caller, owner, resolved)

    const existing = input.sessionID ? await this.deps.store.getWorker(owner.id, input.sessionID) : undefined
    if (existing && !existing.linked) return this.followUpUnlinked(existing, input, caller.id)
    // A follow-up's record already exists, so it is running before its round starts and every event of the round applies.
    if (existing) await this.setState(existing, "running")
    let result
    try {
      result = await callTool(context, "subagent", {
        agent: input.agent,
        description: input.description,
        prompt: input.prompt,
        ...(model ? { model } : {}),
        ...(input.sessionID ? { sessionID: input.sessionID } : {}),
      })
    } catch (error) {
      if (existing) await this.setState(existing, existing.state)
      throw error
    }
    const childID = sessionIDOf(result)
    if (!childID) return { content: contentText(result.content), ...(result.metadata ? { metadata: result.metadata } : {}) }
    const effective = await this.readBack(childID)
    const now = Date.now()
    const details = {
      agent: input.agent,
      description: input.description,
      ...(input.role ? { role: input.role } : {}),
      ...(input.seat !== undefined ? { seat: input.seat } : {}),
      ...(effective ? { model: effective } : {}),
      notes: resolved.notes,
      ...(input.stuckAfter ? { stuckAfter: input.stuckAfter } : {}),
    }
    if (existing) await this.deps.store.updateWorker(existing.runID, existing.id, (current) => ({ ...current, ...details }))
    else {
      await this.deps.store.putWorker({
        id: childID,
        runID: owner.id,
        parentID: caller.id,
        placement: "here",
        linked: true,
        boot: boot(),
        state: "running",
        created: now,
        updated: now,
        ...details,
      })
      // A new child's record exists only once the native tool returns, so a round that already finished left only
      // its idle message. The record starts from the transcript instead of staying running.
      const round = finishedRound(await this.ctx.session.context({ sessionID: childID }).catch(() => []))
      if (round) await this.deps.store.updateWorker(owner.id, childID, (current) => (current.state === "running" ? { ...current, state: round.state } : current))
    }
    return {
      metadata: { ...result.metadata, runID: owner.id, model: effective ?? null },
      content: [contentText(result.content), this.summary(owner, resolved, effective)].filter(Boolean).join("\n\n"),
    }
  }

  private summary(run: RunRecord, resolved: Resolved, effective: string | undefined, placement?: string) {
    return [
      `pstack run: ${run.id}`,
      `Model: ${effective ?? "the agent's configured model, else the parent's"}${resolved.value ? ` (from ${resolved.source}: ${resolved.value})` : ""}`,
      ...(placement ? [`Placement: ${placement}`] : []),
      ...resolved.notes.map((note) => `Note: ${note}`),
    ].join("\n")
  }

  /** "Read back effective worker model and record evidence." */
  private async readBack(sessionID: string) {
    const session = await this.ctx.session.get({ sessionID }).catch(() => undefined)
    return session?.model ? formatRef(toRef(session.model)!) : undefined
  }

  private setState(worker: Pick<WorkerRecord, "runID" | "id">, state: WorkerState, reason?: string) {
    return this.deps.store.updateWorker(worker.runID, worker.id, (current) => ({ ...current, state, ...(reason ? { reason } : {}) }))
  }

  private async depthOf(sessionID: string) {
    let depth = 0
    let current = await this.ctx.session.get({ sessionID })
    while (current.parentID && depth < 64) {
      depth++
      current = await this.ctx.session.get({ sessionID: current.parentID })
    }
    return depth
  }

  /** OpenCode cannot see a session it does not link as a child, so this applies the same limit itself. */
  private async assertDepth(sessionID: string) {
    const depth = await this.depthOf(sessionID)
    if (depth >= this.deps.options.subagentDepth)
      throw new Error(
        `Subagent depth limit reached (${this.deps.options.subagentDepth}). Raise experimental.subagent_depth and the oc-pstack subagent_depth option together to allow nested workers.`,
      )
  }

  private assertSubagent(context: ToolContext, agent: string) {
    return this.ctx.permission.assert({
      sessionID: context.sessionID,
      agent: context.agent,
      source: { type: "tool", messageID: context.messageID, id: context.id },
      action: "subagent",
      resources: [agent],
      save: [agent],
    })
  }

  /** Removes a worktree this plugin created for a worker that never started. A dirty worktree is kept. */
  private removeWorktree(projectID: string, place: { readonly directory: string; readonly created: boolean }) {
    if (!place.created) return Promise.resolve()
    return this.ctx.worktree.remove({ projectID, directory: place.directory, force: false }).then(
      () => undefined,
      () => undefined,
    )
  }

  /** Creates or validates the checkout and returns it at the requested ref. A worktree it created is removed on failure. */
  private async checkout(input: SpawnInput, caller: { readonly projectID: string; readonly location: { readonly directory: string } }) {
    const parentRoot = await canonical(await git(caller.location.directory, ["rev-parse", "--show-toplevel"]))
    let directory: string
    let created = false
    if (input.directory) {
      directory = await canonical(path.resolve(caller.location.directory, input.directory))
      const [common, parentCommon] = await Promise.all([
        git(directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
        git(caller.location.directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
      ])
      if ((await canonical(common)) !== (await canonical(parentCommon)))
        throw new Error(`${directory} is not a checkout of this repository.`)
    } else {
      const worktree = await this.ctx.worktree.create({ projectID: caller.projectID, ...(input.name ? { name: input.name } : {}) })
      directory = await canonical(worktree.directory)
      created = true
    }
    try {
      if (input.ref) {
        const sha = await git(directory, ["rev-parse", "--verify", `${input.ref}^{commit}`]).catch(() => {
          throw new Error(`${input.ref} does not resolve to a commit in ${directory}. Fetch it first.`)
        })
        const head = await git(directory, ["rev-parse", "HEAD"])
        if (head !== sha) {
          if (!created) throw new Error(`${directory} is at ${head}, not ${input.ref} (${sha}).`)
          await git(directory, ["checkout", "--quiet", "--detach", sha])
        }
      }
      const sha = await git(directory, ["rev-parse", "HEAD"])
      return { directory, sha, created, parentRoot }
    } catch (error) {
      await this.removeWorktree(caller.projectID, { directory, created })
      throw error
    }
  }

  /**
   * Moves a linked child and confirms its location. OpenCode admits a move and applies it at the child's next step, so
   * the location is read back until it matches or the time runs out (false). A move OpenCode refuses outright throws:
   * its destination is unusable, so a session created there would fail the same way.
   */
  private async moveAndConfirm(sessionID: string, directory: string) {
    await this.ctx.session.move({ sessionID, directory })
    const deadline = Date.now() + (this.deps.moveTimeout ?? 15_000)
    while (true) {
      const session = await this.ctx.session.get({ sessionID })
      if ((await canonical(session.location.directory)) === directory) return true
      if (Date.now() >= deadline) return false
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }

  private async spawnPlaced(input: SpawnInput, context: ToolContext, caller: Awaited<ReturnType<Ctx["session"]["get"]>>, run: RunRecord, resolved: Resolved) {
    await this.assertSubagent(context, input.agent)
    const place = await this.checkout(input, caller)
    const model = resolved.ref
    // Child sessions inherit the parent's rules only when given none, so the parent's rules come first. The parent
    // checkout is closed to edits; the child's own checkout stays open even when it sits inside the parent's tree.
    const permissions = [
      ...(caller.permissions ?? []),
      { action: "edit", resource: `${place.parentRoot}/**`, effect: "deny" as const },
      { action: "edit", resource: `${place.directory}/**`, effect: "allow" as const },
    ]
    const childID = newSessionID()
    const now = Date.now()
    // Pending until the brief: the move runs a control-only round of its own, which is not the worker's work.
    await this.deps.store.putWorker({
      id: childID,
      runID: run.id,
      parentID: caller.id,
      agent: input.agent,
      description: input.description,
      ...(input.role ? { role: input.role } : {}),
      ...(input.seat !== undefined ? { seat: input.seat } : {}),
      notes: resolved.notes,
      placement: input.worktree ? "worktree" : "directory",
      linked: true,
      directory: place.directory,
      sha: place.sha,
      createdWorktree: place.created,
      boot: boot(),
      state: "pending",
      ...(input.stuckAfter ? { stuckAfter: input.stuckAfter } : {}),
      created: now,
      updated: now,
    })
    const abandon = async (reason: string) => {
      await this.ctx.session.remove({ sessionID: childID }).catch(() => undefined)
      await this.setState({ runID: run.id, id: childID }, "removed", reason)
    }
    let placed: boolean
    try {
      await this.ctx.session.create({
        id: childID,
        parentID: caller.id,
        title: input.description,
        agent: input.agent,
        ...(model ? { model } : {}),
        metadata: { "oc-pstack": { runID: run.id, role: input.role ?? null, placement: input.worktree ? "worktree" : "directory" } },
        permissions,
      })
      placed = await this.moveAndConfirm(childID, place.directory)
    } catch (error) {
      await abandon("OpenCode refused the placement")
      await this.removeWorktree(caller.projectID, place)
      throw new Error(`OpenCode could not place the worker in ${place.directory}: ${errorText(error)}. Nothing was started.`)
    }
    if (!placed) {
      // The move was admitted but not applied in time. The child is removed before it ever runs a brief, so a late move
      // cannot start a second copy, and the work goes to a session created at the target instead (spec section 35).
      await abandon("its move into the checkout was not confirmed in time")
      try {
        return await this.spawnIndependent(input, caller, run, resolved, place, permissions)
      } catch (error) {
        await this.removeWorktree(caller.projectID, place)
        throw error
      }
    }
    // Running from here, so every event of the brief's round applies to this record.
    await this.setState({ runID: run.id, id: childID }, "running")
    let result
    try {
      // The native tool checks depth, agent mode and permission, then admits the brief and starts the job.
      result = await callTool(context, "subagent", {
        agent: input.agent,
        description: input.description,
        prompt: `${SUBAGENT_PREAMBLE}\n${input.prompt}`,
        sessionID: childID,
        ...(model ? { model: formatRef(model) } : {}),
      })
    } catch (error) {
      await abandon("the native subagent tool refused the brief")
      await this.removeWorktree(caller.projectID, place)
      throw error
    }
    const effective = await this.readBack(childID)
    if (effective) await this.deps.store.updateWorker(run.id, childID, (worker) => ({ ...worker, model: effective }))
    return {
      metadata: { ...result.metadata, runID: run.id, directory: place.directory, sha: place.sha, model: effective ?? null },
      content: [
        contentText(result.content),
        this.summary(run, resolved, effective, `${place.directory} at ${place.sha}${place.created ? " (new native worktree)" : ""}`),
      ]
        .filter(Boolean)
        .join("\n\n"),
    }
  }

  /** Fallback when a linked child's move cannot be confirmed: a session created at the target, relayed by event. */
  private async spawnIndependent(
    input: SpawnInput,
    caller: Awaited<ReturnType<Ctx["session"]["get"]>>,
    run: RunRecord,
    resolved: Resolved,
    place: { readonly directory: string; readonly sha: string; readonly created: boolean },
    permissions: ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>,
  ) {
    await this.assertDepth(caller.id)
    const sessionID = newSessionID()
    const now = Date.now()
    await this.deps.store.putWorker({
      id: sessionID,
      runID: run.id,
      parentID: caller.id,
      agent: input.agent,
      description: input.description,
      ...(input.role ? { role: input.role } : {}),
      ...(input.seat !== undefined ? { seat: input.seat } : {}),
      notes: [...resolved.notes, "the linked move could not be confirmed, so this worker is an independent session"],
      placement: "independent",
      linked: false,
      directory: place.directory,
      sha: place.sha,
      createdWorktree: place.created,
      boot: boot(),
      state: "pending",
      ...(input.stuckAfter ? { stuckAfter: input.stuckAfter } : {}),
      created: now,
      updated: now,
    })
    try {
      const session = await this.ctx.session.create({
        id: sessionID,
        title: input.description,
        agent: input.agent,
        ...(resolved.ref ? { model: resolved.ref } : {}),
        location: { directory: place.directory },
        metadata: { "oc-pstack": { runID: run.id, parentID: caller.id, independent: true } },
        permissions,
      })
      if ((await canonical(session.location.directory)) !== place.directory)
        throw new Error(`OpenCode placed it at ${session.location.directory}, not ${place.directory}`)
      // Running before the prompt, so the relay sees every event of its round.
      await this.setState({ runID: run.id, id: sessionID }, "running")
      await this.ctx.session.prompt({ sessionID, text: `${SUBAGENT_PREAMBLE}\n${input.prompt}` })
    } catch (error) {
      await this.ctx.session.remove({ sessionID }).catch(() => undefined)
      await this.setState({ runID: run.id, id: sessionID }, "removed", "the independent session could not start")
      throw new Error(`The worker could not start at ${place.directory}: ${errorText(error)}. Nothing was started.`)
    }
    const effective = await this.readBack(sessionID)
    if (effective) await this.deps.store.updateWorker(run.id, sessionID, (worker) => ({ ...worker, model: effective }))
    return {
      metadata: { sessionID, status: "running", runID: run.id, directory: place.directory, sha: place.sha, independent: true },
      content: [
        `The worker is running in an independent session (sessionID: ${sessionID}) at ${place.directory}, because its linked move could not be confirmed.`,
        `You will receive a <pstack-worker-result> message when it goes idle. DO NOT sleep, poll, or duplicate its work.`,
        "To send it a follow-up, call pstack_spawn again with this sessionID.",
        this.summary(run, resolved, effective, `${place.directory} at ${place.sha}`),
      ].join("\n"),
    }
  }

  private async followUpUnlinked(worker: WorkerRecord, input: SpawnInput, callerID: string) {
    if (worker.parentID !== callerID) throw new Error(`Session ${worker.id} is not a worker of the current session.`)
    if (worker.state === "removed" || worker.state === "lost") throw new Error(`Worker ${worker.id} is ${worker.state}. Start a fresh one.`)
    // Running before the prompt, so the relay sees every event of the round.
    await this.setState(worker, "running")
    try {
      if (worker.host) {
        const host = this.deps.options.hosts.find((entry) => entry.name === worker.host!.name)
        if (!host) throw new Error(`Host ${worker.host.name} is no longer configured.`)
        await this.watchRemote(worker)
        await this.client(host).session.prompt({ sessionID: worker.id, text: input.prompt })
      } else await this.ctx.session.prompt({ sessionID: worker.id, text: input.prompt })
    } catch (error) {
      await this.setState(worker, worker.state)
      throw error
    }
    return {
      metadata: { sessionID: worker.id, status: "running", runID: worker.runID },
      content: `Sent the follow-up to ${worker.id}. You will receive a <pstack-worker-result> message when it goes idle. DO NOT sleep or poll.`,
    }
  }

  // ----------------------------------------------------------------------------------------------- remote hosts

  private client(host: HostOption) {
    return OpenCode.make({ baseUrl: host.url, ...(host.headers ? { headers: host.headers } : {}) })
  }

  private async spawnOnHost(input: SpawnInput, context: ToolContext, caller: Awaited<ReturnType<Ctx["session"]["get"]>>, run: RunRecord, resolved: Resolved) {
    const host = this.deps.options.hosts.find((entry) => entry.name === input.host)
    if (!host)
      throw new Error(
        this.deps.options.hosts.length === 0
          ? "No remote OpenCode host is configured, so cloud-equivalent isolation is unavailable. Report that, or use worktree as a disclosed local fallback."
          : `No host named ${input.host}. Configured: ${this.deps.options.hosts.map((entry) => entry.name).join(", ")}.`,
      )
    await this.assertSubagent(context, input.agent)
    await this.assertDepth(caller.id)
    const client = this.client(host)
    const info = await client.server.info()
    if (resolved.ref && !(await this.hostHasModel(client, host.directory, resolved.ref)))
      throw new Error(`${formatRef(resolved.ref)} is not available on host ${host.name}.`)
    let directory = host.directory
    if (input.worktree || input.ref) {
      const location = await client.location.get({ location: { directory: host.directory } })
      const worktree = await client.worktree.create({ projectID: location.project.id, ...(input.name ? { name: input.name } : {}) })
      directory = worktree.directory
    }
    const sessionID = newSessionID()
    const now = Date.now()
    await this.deps.store.putWorker({
      id: sessionID,
      runID: run.id,
      parentID: caller.id,
      agent: input.agent,
      description: input.description,
      ...(input.role ? { role: input.role } : {}),
      ...(input.seat !== undefined ? { seat: input.seat } : {}),
      notes: resolved.notes,
      placement: "host",
      linked: false,
      host: { name: host.name, url: host.url },
      directory,
      boot: boot(),
      state: "pending",
      ...(input.stuckAfter ? { stuckAfter: input.stuckAfter } : {}),
      created: now,
      updated: now,
    })
    let sha: string | undefined
    try {
      await client.session.create({
        id: sessionID,
        title: input.description,
        agent: input.agent,
        ...(resolved.ref ? { model: resolved.ref } : {}),
        location: { directory },
        metadata: { "oc-pstack": { runID: run.id, parentID: caller.id, host: host.name } },
      })
      if (input.ref) sha = await this.remoteCheckout(client, sessionID, input.ref)
      // Running and watched before the prompt, so no event of the brief's round goes unseen.
      const worker = await this.deps.store.updateWorker(run.id, sessionID, (current) => ({ ...current, state: "running", ...(sha ? { sha } : {}) }))
      if (worker) await this.watchRemote(worker)
      await client.session.prompt({ sessionID, text: `${SUBAGENT_PREAMBLE}\n${input.prompt}` })
    } catch (error) {
      this.remote.get(sessionID)?.controller.abort()
      await client.session.remove({ sessionID }).catch(() => undefined)
      await this.setState({ runID: run.id, id: sessionID }, "removed", "the host could not start it")
      throw error
    }
    const remote = await client.session.get({ sessionID }).catch(() => undefined)
    const effective = remote?.model ? formatRef(toRef(remote.model)!) : undefined
    if (effective) await this.deps.store.updateWorker(run.id, sessionID, (worker) => ({ ...worker, model: effective }))
    return {
      metadata: { sessionID, status: "running", runID: run.id, host: host.name, hostVersion: info.version ?? null, directory, sha: sha ?? null },
      content: [
        `The worker is running on host ${host.name} (OpenCode ${info.version ?? "unknown version"}) in ${directory}${sha ? ` at ${sha}` : ""}, sessionID ${sessionID}.`,
        "You will receive a <pstack-worker-result> message when it goes idle. DO NOT sleep, poll, or duplicate its work.",
        this.summary(run, resolved, effective, `host ${host.name}: ${directory}`),
      ].join("\n"),
    }
  }

  /**
   * Whether the host can run the model. A host location that just booted lists its models only once its providers
   * load, so an empty or partial catalog is read again for a bounded time before the model counts as missing.
   */
  private async hostHasModel(client: ReturnType<typeof OpenCode.make>, directory: string, ref: ModelRef) {
    const started = Date.now()
    while (true) {
      const models = (await client.model.list({ location: { directory } })).data
      if (models.some((entry) => entry.providerID === ref.providerID && entry.id === ref.id)) return true
      if (Date.now() - started > (models.length === 0 ? 15_000 : 3_000)) return false
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }

  /** Checks out the ref through a remote shell message and returns the verified HEAD. */
  private async remoteCheckout(client: ReturnType<typeof OpenCode.make>, sessionID: string, ref: string) {
    const quoted = `'${ref.replaceAll("'", "'\\''")}'`
    await client.session.shell({
      sessionID,
      command: `git fetch --quiet origin ${quoted} 2>/dev/null; git checkout --quiet --detach ${quoted} && git rev-parse HEAD && git rev-parse ${quoted}^{commit}`,
    })
    const messages = await client.session.context({ sessionID })
    const shell = messages.toReversed().find((message) => message.type === "shell")
    const output = shell && shell.type === "shell" ? (shell.output?.output ?? "") : ""
    const [head, wanted] = output.trim().split(/\s+/)
    if (!head || head !== wanted) throw new Error(`The host could not check out ${ref}: ${output.trim() || "no output"}`)
    return head
  }

  /**
   * Relays a remote worker's finished rounds to its parent for as long as the plugin runs. Resolves once the watch is
   * listening, after relaying a round that finished while nobody watched, so a caller can prompt without losing one.
   */
  watchRemote(worker: WorkerRecord): Promise<void> {
    const watching = this.remote.get(worker.id)
    if (watching) return watching.listening
    const host = worker.host ? this.deps.options.hosts.find((entry) => entry.name === worker.host!.name) : undefined
    if (!host) return Promise.resolve()
    const controller = new AbortController()
    let ready: () => void = () => {}
    const listening = new Promise<void>((resolve) => (ready = resolve))
    this.remote.set(worker.id, { controller, listening })
    const client = this.client(host)
    const transcript = () => client.session.context({ sessionID: worker.id }) as Promise<ReadonlyArray<TranscriptMessage>>
    void (async () => {
      const events = client.event.subscribe({
        types: ["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"],
        signal: controller.signal,
      })
      let connected = false
      for await (const event of events) {
        if (event.type === "server.connected") {
          if (connected) continue
          connected = true
          await this.relayFinished(worker, await transcript()).catch(() => undefined)
          ready()
          continue
        }
        if (event.data.sessionID !== worker.id) continue
        await this.relayFinished(worker, await roundOf(transcript), event)
      }
    })()
      .catch(() => undefined)
      .finally(() => {
        ready()
        if (this.remote.get(worker.id)?.controller === controller) this.remote.delete(worker.id)
      })
    // A stream that never confirms its connection still lets the spawn go on after a bounded wait.
    return Promise.race([listening, new Promise<void>((resolve) => setTimeout(resolve, 10_000))])
  }

  // ----------------------------------------------------------------------------------------------- events

  /** Records a local worker's lifecycle and relays an unlinked worker's rounds. Linked children report natively. */
  async onEvent(event: { readonly id: string; readonly created: number; readonly type: string; readonly data: { readonly sessionID: string } }) {
    const worker = await this.deps.store.workerForSession(event.data.sessionID)
    if (!worker || worker.host) return
    if (event.type === "session.deleted") {
      if (worker.state !== "removed") await this.setState(worker, "removed", "its session was deleted")
      return
    }
    if (!event.type.startsWith("session.execution.")) return
    // A pending record's only round is a placed child's move, which is not the worker's work. A removed or lost worker stays so.
    if (worker.state === "pending" || worker.state === "placed" || worker.state === "removed" || worker.state === "lost") return
    if (event.type === "session.execution.started") {
      // A follow-up, or a notice such as a hold, started a new round.
      if (worker.state !== "running") await this.setState(worker, "running")
      return
    }
    if (worker.linked) {
      await this.deps.store.updateWorker(worker.runID, worker.id, (current) => (current.state === "running" ? { ...current, state: stateFor(event.type) } : current))
      return
    }
    await this.relayFinished(worker, await roundOf(() => this.ctx.session.context({ sessionID: worker.id }) as Promise<ReadonlyArray<TranscriptMessage>>), event)
  }

  /**
   * Delivers the round a worker last finished to its parent, once. The round's idle message ID is the key, so every
   * observer, an event, a reconnecting watch or a restart, computes the same message and the inbox keeps one copy.
   */
  private async relayFinished(worker: WorkerRecord, messages: ReadonlyArray<TranscriptMessage>, event?: { readonly id: string; readonly created: number; readonly type: string }) {
    const round = finishedRound(messages)
    const key = round?.id ?? event?.id
    if (!key) return
    const current = await this.deps.store.getWorker(worker.runID, worker.id)
    if (!current || current.relayed?.includes(key) || current.state === "removed" || current.state === "lost") return
    const state = round?.state ?? stateFor(event!.type)
    const reply = round ? round.reply : lastReply(messages)
    const failure = round?.error ? `\n(The round ended with an error: ${round.error})` : ""
    await this.ctx.session.synthetic({
      sessionID: current.parentID,
      id: relayMessageID(round?.created ?? event!.created, `${current.runID}:${current.id}:${key}`),
      text: [
        `<pstack-worker-result session="${current.id}"${current.host ? ` host="${current.host.name}"` : ""} state="${state}">`,
        `${reply === "" ? "(The worker ended without a reply.)" : reply}${failure}`,
        "</pstack-worker-result>",
      ].join("\n"),
      description: `pstack worker "${current.description}" ${state === "idle" ? "finished" : state}`,
      metadata: { source: "oc-pstack", runID: current.runID, workerID: current.id },
    })
    await this.deps.store.updateWorker(current.runID, current.id, (latest) => ({
      ...latest,
      state,
      relayed: [...(latest.relayed ?? []), key].slice(-50),
    }))
  }

  /**
   * Startup: watch remote workers again, settle local ones from their transcripts, relay an unlinked round that
   * finished while no process watched, and remove a placement an earlier process left half done.
   */
  async reconcile(runs: readonly RunRecord[]) {
    for (const run of runs) {
      for (const worker of await this.deps.store.listWorkers(run.id)) {
        if (worker.host) {
          if (worker.state === "running" || worker.state === "idle") await this.watchRemote(worker)
          continue
        }
        if (worker.state !== "running" && worker.state !== "pending" && worker.state !== "placed") continue
        const exists = await this.ctx.session.get({ sessionID: worker.id }).then(
          () => true,
          () => false,
        )
        const messages = exists
          ? ((await this.ctx.session.context({ sessionID: worker.id }).catch(() => undefined)) as ReadonlyArray<TranscriptMessage> | undefined)
          : undefined
        if (!messages) {
          await this.setState(worker, "lost", "its session is gone")
          continue
        }
        if (worker.state !== "running") {
          // A spawn this process is not running stopped before the brief. Its child never worked, so it goes.
          if (worker.boot === boot()) continue
          await this.ctx.session.remove({ sessionID: worker.id }).catch(() => undefined)
          if (worker.createdWorktree && worker.directory) {
            const session = await this.ctx.session.get({ sessionID: run.sessionID }).catch(() => undefined)
            if (session) await this.removeWorktree(session.projectID, { directory: worker.directory, created: true })
          }
          await this.setState(worker, "removed", "its spawn was interrupted before the brief")
          continue
        }
        if (!worker.linked) await this.relayFinished(worker, messages)
        else {
          const round = finishedRound(messages)
          if (round) await this.deps.store.updateWorker(run.id, worker.id, (current) => (current.state === "running" ? { ...current, state: round.state } : current))
        }
      }
    }
  }

  dispose() {
    for (const watch of this.remote.values()) watch.controller.abort()
    this.remote.clear()
  }
}

function stateFor(type: string): WorkerRecord["state"] {
  if (type === "session.execution.succeeded") return "idle"
  if (type === "session.execution.failed") return "failed"
  if (type === "session.execution.interrupted") return "interrupted"
  return "running"
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String((error as { message: unknown }).message) : String(error))

/** The transcript fields a round's outcome is read from. */
export interface TranscriptMessage {
  readonly id?: string
  readonly type: string
  readonly time?: { readonly created: number }
  readonly outcome?: string
  readonly error?: { readonly message?: string }
  readonly content?: unknown
}

/** Messages that start a round of work: a prompt, a notice, or a skill the session was given. */
const ROUND_STARTS = new Set(["user", "synthetic", "skill"])

/**
 * The round a transcript last finished: the first idle message after the newest prompt, with the reply before it.
 * Undefined while that round runs, and for a session that never had a prompt, such as a placed child whose only round
 * was its move.
 */
export function finishedRound(messages: ReadonlyArray<TranscriptMessage>) {
  let start = -1
  for (let index = messages.length - 1; index >= 0; index--)
    if (ROUND_STARTS.has(messages[index]!.type)) {
      start = index
      break
    }
  if (start === -1) return undefined
  const after = messages.slice(start + 1)
  const end = after.findIndex((message) => message.type === "idle")
  if (end === -1) return undefined
  const idle = after[end]!
  if (!idle.id) return undefined
  return {
    id: idle.id,
    created: idle.time?.created ?? Date.now(),
    state: (idle.outcome === "failed" ? "failed" : idle.outcome === "interrupted" ? "interrupted" : "idle") as WorkerState,
    reply: lastReply(after.slice(0, end)),
    ...(idle.error?.message ? { error: idle.error.message } : {}),
  }
}

/** Reads a transcript until its finished round shows up: an event can arrive a moment before its idle message. */
async function roundOf(read: () => Promise<ReadonlyArray<TranscriptMessage>>) {
  let messages = await read()
  for (let attempt = 0; attempt < 5 && !finishedRound(messages); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    messages = await read()
  }
  return messages
}
