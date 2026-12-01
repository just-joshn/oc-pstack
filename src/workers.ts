/**
 * Native child placement and lifecycle (spec section 8).
 *
 * `pstack_spawn` adds the two things the native `subagent` tool lacks: the operator's role model, and placement in a
 * separate checkout before the first productive prompt. Linked children use the native subagent tool.
 * Independent and remote sessions use the native session API after checking the caller's subagent permission and depth.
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
import { realpath, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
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
  vendorOf,
} from "./models.js"
import { PACKAGE_ROOT, roleAgentDescription, roleAgentID } from "./resources.js"
import { PstackRpc, release } from "./rpc.js"
import { boot, type Ctx, reportedProgress, type RunRecord, type RunStore, type WorkerRecord, type WorkerState, workerBoundary, workerScope } from "./run-state.js"

const exec = promisify(execFile)

export const WORKER_RULES_PATH = path.join(PACKAGE_ROOT, "skills", "poteto-mode", "worker.md")

function kickoff(prompt: string, workerRules = WORKER_RULES_PATH) {
  const body = prompt.replace(/^Read .*\/worker\.md before anything else\.(?:\r?\n|$)/, "")
  return `Read ${workerRules} before anything else.\nYou are a subagent spawned by another session.\n${body}`
}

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

/** A session ID recorded before creation, so reconciliation can find an interrupted spawn. */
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

const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`
const FULL_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/

const QUESTION_DENY = { action: "question", resource: "*", effect: "deny" } as const
const DURATION_MS: Readonly<Record<string, number>> = { second: 1_000, minute: 60_000, hour: 3_600_000, day: 86_400_000 }

function deadline(stuckAfter: string | undefined, now: number) {
  if (!stuckAfter) return {}
  const match = /^(\d+(?:\.\d+)?)\s+(second|minute|hour|day)s?$/i.exec(stuckAfter.trim())
  const delta = match ? Number(match[1]) * DURATION_MS[match[2]!.toLowerCase()]! : 0
  if (!(delta > 0) || now + delta >= 8.64e15) throw new Error('stuckAfter must be a positive duration, such as "40 minutes".')
  return { stuckAfter, deadline: now + delta }
}

function workerMarker(runID: string, parentID: string, readOnly: boolean, directory?: string) {
  return { "oc-pstack": { runID, parentID, readOnly, ...(directory ? { directory } : {}) } }
}

/** Treat HTTPS and SSH spellings of the same origin alike, ignoring user info. */
function repositoryKey(origin: string) {
  const normalize = (name: string) => name.replace(/\/+$/, "").replace(/\.git$/, "")
  if (origin.includes("://")) {
    const url = new URL(origin)
    if (url.protocol === "file:") return normalize(decodeURIComponent(url.pathname))
    return `${url.host.toLowerCase()}${normalize(url.pathname)}`
  }
  const scp = /^(?:[^@/:]+@)?([^/:]+):(.+)$/.exec(origin)
  if (scp) return `${scp[1]!.toLowerCase()}/${normalize(scp[2]!)}`
  return normalize(origin)
}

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
    description: "A model the user named, a race arm, or a source-defined exception: provider/model#variant. Outside a panel, use Fable only if the user named it for this task or two Opus 5.5 xhigh runs of the same brief failed the check. This field overrides role.",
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
    description: "Run on a provisioned remote OpenCode host. Use auto for the first configured host or supply its name. Requires a pushed ref and full SHA; no local fallback.",
  }),
  ref: Schema.optionalKey(Schema.String).annotate({
    description: "The branch, tag or SHA the placed child starts from. Its HEAD is checked before the first prompt.",
  }),
  sha: Schema.optionalKey(Schema.String).annotate({
    description: "The exact expected commit SHA. Required with host, together with the pushed ref.",
  }),
  readOnly: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Restrict the worker to read/search tools. Required for a judge; shell, writes, subagents and MCP are denied.",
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

interface Checkout {
  readonly directory: string
  readonly sha?: string
  readonly branch?: string
  readonly created: boolean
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
          "Spawns a pstack worker on its role's model. Writable local workers get an independent checkout by default. A remote worker needs a provisioned host, pushed ref and full SHA.",
          "Workers always run in the background: the call returns a sessionID at once, and the report arrives as a message when the worker goes idle. DO NOT sleep, poll, or duplicate its work.",
          "Spawn parallel workers with several calls in one message. Pass the returned sessionID to send a running or finished worker a follow-up.",
        ].join("\n"),
        input: SpawnInput,
        options: { namespace: "pstack", codemode: false },
        execute: (input, context) => this.spawn(input, context),
      })
    })
  }

  private async resolve(
    input: SpawnInput,
    parent: ModelRef | undefined,
    models = this.ctx.model.list(),
  ): Promise<Resolved> {
    const [roleFile, available] = await Promise.all([readRoleFile(), models])
    try {
      const catalog = catalogFrom(available.data)
      const resolved = resolveRole({
        ...(input.role ? { role: input.role as Role } : {}),
        ...(input.seat !== undefined ? { seat: input.seat } : {}),
        ...(input.effort ? { effort: input.effort } : {}),
        ...(input.model ? { model: input.model } : {}),
        roleFile,
        catalog,
        ...(parent ? { parent } : {}),
      })
      if (input.role === "arena cross-judge pool") {
        const vendor = (ref: ModelRef | undefined) =>
          ref ? catalog.find((model) => model.providerID === ref.providerID && model.id === ref.id)?.vendor ?? vendorOf(ref) : "unknown"
        const judge = vendor(resolved.ref)
        const owner = vendor(parent)
        if (judge === "unknown" || owner === "unknown" || judge === owner)
          throw new ResolveError("The judge must have a confirmed different model vendor from the parent. Try the next eligible seat or skip Phase C and disclose why.")
      }
      if (resolved.source === "parent" && resolved.ref && !catalog.some((entry) =>
        entry.providerID === resolved.ref!.providerID && entry.id === resolved.ref!.id &&
        (!resolved.ref!.variant || entry.variants.includes(resolved.ref!.variant)),
      )) throw new ResolveError(`The parent's model ${formatRef(resolved.ref)} is not available at the worker's location.`)
      return resolved
    } catch (error) {
      if (error instanceof ResolveError) throw new Error(`pstack_spawn could not pick a model: ${error.message}`)
      throw error
    }
  }

  async spawn(input: SpawnInput, context: ToolContext) {
    const caller = await this.ctx.session.get({ sessionID: context.sessionID })
    if (input.stuckAfter) deadline(input.stuckAfter, Date.now()) // Reject before creating a run, session or checkout.
    const scope = await workerBoundary(this.ctx, this.deps.store, caller)
    if (scope?.held) throw new Error("The worker is held; no workers can start or resume.")
    let run = await this.deps.store.runForSession(this.ctx, caller.id)
    const marker = workerScope(caller.metadata)
    if (!run && marker?.depth && marker.runID)
      run = await this.deps.store.mirrorRun(marker.runID, marker.ownerID ?? marker.parentID)
    if (input.run && input.run !== run?.id)
      throw new Error(input.sessionID ? `Session ${input.sessionID} is not a worker of the current session.` : `Session ${caller.id} is not part of pstack run ${input.run}.`)
    const owner = run ?? (await this.deps.ensureRun(caller.id))
    if (owner.status !== "active") throw new Error(`Run ${owner.id} is ${owner.status}; no workers can start or resume.`)
    if (owner.mirrored) await this.assertDepth(caller.id)
    const placements = [input.host, input.directory, input.worktree ? "worktree" : undefined].filter(Boolean)
    if (placements.length > 1) throw new Error("Choose one placement: host, directory, or worktree.")
    if (input.sessionID && placements.length > 0)
      throw new Error("A follow-up reaches the child where it already runs. Omit host, directory and worktree with sessionID.")
    const existing = input.sessionID ? await this.deps.store.getWorker(owner.id, input.sessionID) : undefined
    if (input.sessionID) {
      if (!existing || existing.parentID !== caller.id) throw new Error(`Session ${input.sessionID} is not a worker of the current session.`)
      if (!existing.linked) return this.followUpUnlinked(existing, input, owner, context)
    }
    if (existing) {
      if (existing.state === "lost" || existing.state === "removed") throw new Error(`Worker ${existing.id} is ${existing.state}. Start a fresh one.`)
      await this.setState(existing, "running")
      try {
        const child = await this.ctx.session.get({ sessionID: existing.id })
        let agent = child.agent ?? existing.agent
        // A removed seat cannot prevent follow-up to a previously created child. Keep its model on the base profile.
        if (agent !== existing.agent) {
          await this.assertSubagent(context, existing.agent)
          if (!(await this.ctx.agent.get({ agentID: agent }).catch(() => undefined))) {
            agent = existing.agent
            await this.ctx.session.switchAgent({ sessionID: existing.id, agent })
          }
        }
        await this.assertActive(owner, caller.id)
        const result = await callTool(context, "subagent", {
          agent,
          description: input.description,
          prompt: input.prompt,
          sessionID: existing.id,
        })
        return { content: contentText(result.content), metadata: { ...result.metadata, runID: owner.id, model: existing.model ?? null } }
      } catch (error) {
        await this.setState(existing, existing.state)
        throw error
      }
    }
    const readOnly = input.role === "arena cross-judge pool" || input.readOnly === true
    const configured = { ...input, readOnly, worktree: input.worktree || (!readOnly && !input.host && !input.directory) }
    if (configured.host) return this.spawnOnHost(configured, context, caller, owner)
    if (configured.directory || configured.worktree) return this.spawnPlaced(configured, context, caller, owner)
    const resolved = await this.resolve(configured, toRef(caller.model))
    return this.spawnHere(configured, context, caller, owner, resolved)
  }

  private async spawnHere(input: SpawnInput, context: ToolContext, caller: Awaited<ReturnType<Ctx["session"]["get"]>>, run: RunRecord, resolved: Resolved) {
    const childID = newSessionID()
    const now = Date.now()
    const record: WorkerRecord = {
      id: childID,
      runID: run.id,
      parentID: caller.id,
      agent: input.agent,
      description: input.description,
      ...(input.role ? { role: input.role } : {}),
      ...(input.seat !== undefined ? { seat: input.seat } : {}),
      notes: resolved.notes,
      ...(input.readOnly ? { readOnly: true } : {}),
      ...deadline(input.stuckAfter, now),
      placement: "here",
      linked: true,
      boot: boot(),
      state: "pending",
      created: now,
      updated: now,
    }
    await this.deps.store.putWorker(record)
    let result
    try {
      const base = (await this.ctx.agent.get({ agentID: input.agent })).data
      if (base.mode === "primary") throw new Error(`${input.agent} cannot run as a subagent.`)
      const agent = await this.nativeAgent(input)
      if (agent !== input.agent) await this.assertSubagent(context, input.agent)
      const model = resolved.ref ?? base.model ?? caller.model
      await this.ctx.session.create({
        id: childID,
        parentID: caller.id,
        title: input.description,
        agent,
        ...(model ? { model } : {}),
        metadata: workerMarker(run.id, caller.id, input.readOnly ?? false),
        permissions: [...(caller.permissions ?? []), QUESTION_DENY],
      })
      await this.assertActive(run, caller.id)
      await this.setState(record, "running")
      result = await callTool(context, "subagent", {
        agent,
        description: input.description,
        prompt: kickoff(input.prompt),
        sessionID: childID,
      })
    } catch (error) {
      await this.ctx.session.remove({ sessionID: childID }).catch(() => undefined)
      await this.setState(record, "removed", "the native subagent could not start")
      throw error
    }
    const effective = await this.readBack(childID)
    const round = finishedRound(await this.ctx.session.context({ sessionID: childID }).catch(() => []))
    await this.deps.store.updateWorker(run.id, childID, (current) => ({
      ...current,
      ...(effective ? { model: effective } : {}),
      ...(current.state === "running" && round ? { state: round.state } : {}),
    }))
    return {
      metadata: { ...result.metadata, runID: run.id, model: effective ?? null },
      content: [contentText(result.content), this.summary(run, resolved, effective)].filter(Boolean).join("\n\n"),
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

  private async nativeAgent(input: SpawnInput, lookup = (agentID: string) => this.ctx.agent.get({ agentID })) {
    if (!input.role || input.model) return input.agent
    const seat = input.seat ?? 1
    const id = roleAgentID(input.agent, input.role, seat)
    const profile = await lookup(id).catch(() => undefined)
    return profile?.data.hidden && profile.data.description === roleAgentDescription(input.agent, input.role, seat) ? id : input.agent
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
    return depth + (workerScope(current.metadata)?.depth ?? 0)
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
  private async checkout(input: SpawnInput, caller: { readonly projectID: string; readonly location: { readonly directory: string } }): Promise<Checkout> {
    const parent = await git(caller.location.directory, ["rev-parse", "--show-toplevel"]).catch(() => undefined)
    if (!parent) {
      if (!input.directory || input.role !== "arena runners" || input.ref || input.sha)
        throw new Error("A writable worker needs a Git checkout, or an explicitly prepared temporary output directory for Arena.")
      const directory = await realpath(path.resolve(caller.location.directory, input.directory))
      const temporaryRoots = await Promise.all([tmpdir(), "/tmp"].map(canonical))
      const isTemporary = temporaryRoots.some((root) => {
        const relative = path.relative(root, directory)
        return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
      })
      const isRepository = await git(directory, ["rev-parse", "--show-toplevel"]).then(() => true, () => false)
      if (!isTemporary || isRepository || directory === caller.location.directory || !(await stat(directory)).isDirectory())
        throw new Error("Choose a separate Arena output directory under the system temporary directory, outside any Git checkout.")
      return { directory, created: false }
    }
    const parentRoot = await canonical(parent)
    let directory: string
    let created = false
    if (input.directory) {
      directory = await canonical(await git(path.resolve(caller.location.directory, input.directory), ["rev-parse", "--show-toplevel"]))
      if (directory === parentRoot) throw new Error("The prepared directory is the caller's own checkout. Choose an independent worktree.")
      const [common, parentCommon] = await Promise.all([
        git(directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
        git(caller.location.directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
      ])
      if ((await canonical(common)) !== (await canonical(parentCommon)))
        throw new Error(`${directory} is not a checkout of this repository.`)
    } else {
      const worktree = await this.ctx.worktree.create({ projectID: caller.projectID, from: parentRoot, ...(input.name ? { name: input.name } : {}) })
      directory = await canonical(worktree.directory)
      created = true
    }
    try {
      if (input.ref) {
        const sha = await git(directory, ["rev-parse", "--verify", "--end-of-options", `${input.ref}^{commit}`]).catch(() => {
          throw new Error(`${input.ref} does not resolve to a commit in ${directory}. Fetch it first.`)
        })
        const head = await git(directory, ["rev-parse", "HEAD"])
        if (head !== sha) {
          if (!created) throw new Error(`${directory} is at ${head}, not ${input.ref} (${sha}).`)
          await git(directory, ["checkout", "--quiet", "--detach", sha])
        }
      }
      const sha = await git(directory, ["rev-parse", "HEAD"])
      if (input.sha && input.sha !== sha) throw new Error(`${directory} is at ${sha}, expected ${input.sha}.`)
      let branch = await git(directory, ["branch", "--show-current"])
      if (created && !branch && !input.readOnly) {
        branch = `pstack/${newSessionID().slice(4)}`
        await git(directory, ["switch", "--quiet", "-c", branch])
      }
      return { directory, sha, branch, created }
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

  private async spawnPlaced(input: SpawnInput, context: ToolContext, caller: Awaited<ReturnType<Ctx["session"]["get"]>>, run: RunRecord) {
    await this.assertSubagent(context, input.agent)
    const place = await this.checkout(input, caller)
    if (!place.sha) {
      await this.ctx.permission.assert({
        sessionID: context.sessionID,
        agent: context.agent,
        source: { type: "tool", messageID: context.messageID, id: context.id },
        action: "external_directory",
        resources: [`${place.directory}/*`],
        save: [`${place.directory}/*`],
      })
    }
    let resolved: Resolved
    try {
      resolved = await this.resolve(input, toRef(caller.model), this.ctx.model.list({ location: { directory: place.directory } }))
    } catch (error) {
      await this.removeWorktree(caller.projectID, place)
      throw error
    }
    const model = resolved.ref
    const agent = await this.nativeAgent(input)
    // Preserve the user's rules, including a deny in the worker's own directory. The permission hook adds isolation.
    const permissions = [...(caller.permissions ?? []), QUESTION_DENY]
    if (!place.sha) return this.spawnIndependent(input, caller, run, resolved, place, permissions)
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
      ...(place.branch ? { branch: place.branch } : {}),
      ...(input.ref ? { ref: input.ref } : {}),
      ...(place.sha ? { sha: place.sha } : {}),
      ...(input.readOnly ? { readOnly: true } : {}),
      createdWorktree: place.created,
      boot: boot(),
      state: "pending",
      ...deadline(input.stuckAfter, now),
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
        agent,
        ...(model ? { model } : {}),
        metadata: workerMarker(run.id, caller.id, input.readOnly ?? false, place.directory),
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
      await this.assertActive(run, caller.id)
      // The native tool checks depth, agent mode and permission, then admits the brief and starts the job.
      result = await callTool(context, "subagent", {
        agent,
        description: input.description,
        prompt: kickoff(input.prompt),
        sessionID: childID,
      })
    } catch (error) {
      await abandon("the native subagent tool refused the brief")
      await this.removeWorktree(caller.projectID, place)
      throw error
    }
    const effective = await this.readBack(childID)
    if (effective) await this.deps.store.updateWorker(run.id, childID, (worker) => ({ ...worker, model: effective }))
    return {
      metadata: { ...result.metadata, runID: run.id, directory: place.directory, branch: place.branch, sha: place.sha, model: effective ?? null },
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
    place: Checkout,
    permissions: ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>,
  ) {
    await this.assertDepth(caller.id)
    // A newly created location can have a cold agent registry until its first turn.
    const destination = await this.ctx.agent.get({ agentID: input.agent, location: { directory: place.directory } }).catch(() => undefined)
    const agent = destination?.data ?? (await this.ctx.agent.get({ agentID: input.agent })).data
    if (agent.mode === "primary") throw new Error(`${input.agent} cannot run as a subagent.`)
    const reason = place.sha ? "its linked move could not be confirmed" : "it has a separate temporary output directory"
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
      notes: [...resolved.notes, reason],
      placement: "independent",
      linked: false,
      directory: place.directory,
      ...(place.branch ? { branch: place.branch } : {}),
      ...(input.ref ? { ref: input.ref } : {}),
      ...(place.sha ? { sha: place.sha } : {}),
      ...(input.readOnly ? { readOnly: true } : {}),
      createdWorktree: place.created,
      boot: boot(),
      state: "pending",
      ...deadline(input.stuckAfter, now),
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
        metadata: workerMarker(run.id, caller.id, input.readOnly ?? false, place.directory),
        permissions,
      })
      if ((await canonical(session.location.directory)) !== place.directory)
        throw new Error(`OpenCode placed it at ${session.location.directory}, not ${place.directory}`)
      // Running before the prompt, so the relay sees every event of its round.
      await this.setState({ runID: run.id, id: sessionID }, "running")
      await this.assertActive(run, caller.id)
      await this.ctx.session.prompt({ sessionID, text: kickoff(input.prompt) })
    } catch (error) {
      await this.ctx.session.remove({ sessionID }).catch(() => undefined)
      await this.setState({ runID: run.id, id: sessionID }, "removed", "the independent session could not start")
      throw new Error(`The worker could not start at ${place.directory}: ${errorText(error)}. Nothing was started.`)
    }
    const effective = await this.readBack(sessionID)
    if (effective) await this.deps.store.updateWorker(run.id, sessionID, (worker) => ({ ...worker, model: effective }))
    return {
      metadata: {
        sessionID, status: "running", runID: run.id, directory: place.directory, model: effective ?? null, independent: true,
        ...(place.sha ? { sha: place.sha } : {}),
        ...(place.branch ? { branch: place.branch } : {}),
      },
      content: [
        `The worker is running in an independent session (sessionID: ${sessionID}) at ${place.directory}, because ${reason}.`,
        `You will receive a <pstack-worker-result> message when it goes idle. DO NOT sleep, poll, or duplicate its work.`,
        "To send it a follow-up, call pstack_spawn again with this sessionID.",
        this.summary(run, resolved, effective, place.sha ? `${place.directory} at ${place.sha}` : place.directory),
      ].join("\n"),
    }
  }

  private async followUpUnlinked(worker: WorkerRecord, input: SpawnInput, run: RunRecord, context: ToolContext) {
    if (worker.state === "removed" || worker.state === "lost") throw new Error(`Worker ${worker.id} is ${worker.state}. Start a fresh one.`)
    await this.assertSubagent(context, worker.agent)
    // Running before the prompt, so the relay sees every event of the round.
    await this.setState(worker, "running")
    try {
      if (worker.host) {
        const client = this.remoteClient(worker)
        await this.watchRemote(worker)
        await this.assertActive(run, context.sessionID)
        await client.rpc(PstackRpc).controlWorker({ sessionID: worker.id, runID: worker.runID, action: "resume" }, this.remoteLocation(worker))
        // A hold can arrive while the remote control call was in flight. Restore it before admitting any new brief.
        try {
          await this.assertActive(run, context.sessionID)
        } catch (error) {
          await this.haltWorker(worker, "")
          throw error
        }
        await client.session.prompt({ sessionID: worker.id, text: input.prompt })
      } else {
        await this.assertActive(run, context.sessionID)
        await this.ctx.session.prompt({ sessionID: worker.id, text: input.prompt })
      }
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

  private async spawnOnHost(input: SpawnInput, context: ToolContext, caller: Awaited<ReturnType<Ctx["session"]["get"]>>, run: RunRecord) {
    const host = input.host === "auto" ? this.deps.options.hosts[0] : this.deps.options.hosts.find((entry) => entry.name === input.host)
    if (!host)
      throw new Error(
        this.deps.options.hosts.length === 0
          ? "BLOCKED: No remote OpenCode host is configured for this required placement."
          : `BLOCKED: No host named ${input.host}. Configured: ${this.deps.options.hosts.map((entry) => entry.name).join(", ")}.`,
      )
    await this.assertSubagent(context, input.agent)
    await this.assertDepth(caller.id)
    if (!input.ref || !input.sha || !FULL_SHA.test(input.sha))
      throw new Error("BLOCKED: A remote worker needs a pushed ref and the full expected commit SHA.")
    const ref = input.ref.startsWith("refs/") ? input.ref : `refs/heads/${input.ref}`
    await git(caller.location.directory, ["check-ref-format", ref]).catch(() => {
      throw new Error("BLOCKED: The requested remote ref is not a valid Git ref.")
    })
    const origin = await git(caller.location.directory, ["remote", "get-url", "origin"]).catch(() => {
      throw new Error("BLOCKED: The parent repository needs an origin to verify the host checkout.")
    })
    const client = this.client(host)
    const sessionID = newSessionID()
    let place: { projectID: string; directory: string } | undefined
    try {
      const at = { location: { directory: host.directory } }
      const [info, location] = await Promise.all([
        client.server.info(),
        client.location.get(at),
      ])
      if (info.version !== this.ctx.app.version) throw new Error("the host must run the same OpenCode version")
      await this.fetchRemoteRef(client, location.directory, origin, ref, input.sha)
      const worktree = await client.worktree.create({
        projectID: location.project.id,
        from: location.directory,
        branch: input.sha,
        ...(input.name ? { name: input.name } : {}),
      })
      const directory = worktree.directory
      place = { projectID: location.project.id, directory }
      const options = { location: { directory } }
      const now = Date.now()
      await this.deps.store.putWorker({
        id: sessionID,
        runID: run.id,
        parentID: caller.id,
        agent: input.agent,
        description: input.description,
        ...(input.role ? { role: input.role } : {}),
        ...(input.seat !== undefined ? { seat: input.seat } : {}),
        ...(input.readOnly ? { readOnly: true } : {}),
        placement: "host",
        linked: false,
        host: { name: host.name, url: host.url },
        directory,
        projectID: location.project.id,
        ref,
        sha: input.sha,
        createdWorktree: true,
        boot: boot(),
        state: "pending",
        ...deadline(input.stuckAfter, now),
        created: now,
        updated: now,
      })
      await client.session.create({
        id: sessionID,
        title: input.description,
        location: { directory },
        permissions: [...(caller.permissions ?? []), QUESTION_DENY],
        metadata: {
          "oc-pstack": {
            ...workerMarker(run.id, caller.id, input.readOnly ?? false, directory)["oc-pstack"],
            ownerID: run.sessionID,
            depth: (await this.depthOf(caller.id)) + 1,
          },
        },
      })
      // A read-only shell message activates the target location, without admitting an agent prompt.
      const head = await this.remoteShell(client, sessionID, "git rev-parse --verify HEAD")
      if (head !== input.sha) throw new Error(`the worker's HEAD is ${head}, expected ${input.sha}`)
      const workerRules = await this.hostIdentity(client, directory)
      const models = this.hostModels(client, directory)
      const [agent, resolved, available] = await Promise.all([
        client.agent.get({ agentID: input.agent, ...options }),
        this.resolve(input, toRef(caller.model), models),
        models,
      ])
      if (agent.data.mode === "primary") throw new Error(`${input.agent} cannot run as a subagent`)
      const model = resolved.ref ?? agent.data.model ?? toRef(caller.model)
      if (!model || !catalogFrom(available.data).some((entry) =>
        entry.providerID === model.providerID && entry.id === model.id && (!model.variant || entry.variants.includes(model.variant)),
      )) throw new Error("no confirmed worker model and variant at the host location")
      const nativeAgent = await this.nativeAgent(input, (agentID) => client.agent.get({ agentID, ...options }))
      await client.session.switchAgent({ sessionID, agent: nativeAgent })
      await client.session.switchModel({ sessionID, model })
      // Running and watched before the prompt, so no event of the brief's round goes unseen.
      let branch = await this.remoteShell(client, sessionID, "git branch --show-current")
      if (!branch && !input.readOnly) {
        branch = `pstack/${sessionID.slice(4)}`
        await this.remoteShell(client, sessionID, `git switch --quiet -c ${quote(branch)}`)
      }
      const session = await client.session.get({ sessionID })
      if (session.location.directory !== directory || !session.model || formatRef(session.model) !== formatRef(model))
        throw new Error("the host did not retain the worker's verified location and model")
      const effective = formatRef(session.model)
      const worker = await this.deps.store.updateWorker(run.id, sessionID, (entry) => ({
        ...entry,
        state: "running",
        ...(branch ? { branch } : {}),
        model: effective,
        notes: resolved.notes,
      }))
      if (worker) await this.watchRemote(worker)
      await this.assertActive(run, caller.id)
      const brief = input.prompt.replaceAll(path.dirname(WORKER_RULES_PATH), path.dirname(workerRules))
      await client.session.prompt({ sessionID, text: kickoff(brief, workerRules) })
      return {
        metadata: { sessionID, status: "running", runID: run.id, host: host.name, hostVersion: info.version, directory, branch, sha: head, model: effective },
        content: [
          `The worker is running on host ${host.name} (OpenCode ${info.version}) in ${directory} at ${head}, sessionID ${sessionID}.`,
          "You will receive a <pstack-worker-result> message when it goes idle. DO NOT sleep, poll, or duplicate its work.",
          this.summary(run, resolved, effective, `host ${host.name}: ${directory}`),
        ].join("\n"),
      }
    } catch (error) {
      this.remote.get(sessionID)?.controller.abort()
      await client.session.remove({ sessionID }).catch(() => undefined)
      if (place) await client.worktree.remove({ ...place, force: false }).catch(() => undefined)
      await this.setState({ runID: run.id, id: sessionID }, "removed", "the host could not start it")
      throw new Error(`BLOCKED: Host ${host.name} could not start the worker: ${errorText(error)}`)
    }
  }

  private async assertActive(run: RunRecord, sessionID: string) {
    const current = await this.deps.store.getRun(run.id)
    if (current?.status !== "active") throw new Error(`Run ${run.id} is no longer active.`)
    const caller = await this.ctx.session.get({ sessionID })
    if ((await workerBoundary(this.ctx, this.deps.store, caller))?.held) throw new Error("The spawning worker is held.")
  }

  private async hostIdentity(client: ReturnType<typeof OpenCode.make>, directory: string) {
    const at = { location: { directory } }
    const value = await client.rpc(PstackRpc).identity({}, at)
    if (!isRecord(value) || value.version !== release.version || value.upstream !== release.upstream
      || value.workerProtocol !== release.workerProtocol || typeof value.workerRules !== "string")
      throw new Error("the host location must load the same oc-pstack version, upstream revision and worker protocol")
    return value.workerRules
  }

  /** A fresh location can have an empty catalog until its providers finish loading. */
  private async hostModels(client: ReturnType<typeof OpenCode.make>, directory: string) {
    const started = Date.now()
    while (true) {
      const models = await client.model.list({ location: { directory } })
      if (models.data.length > 0 || Date.now() - started > 15_000) return models
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }

  /** Fetches one ref without touching the host's branch, index or shared FETCH_HEAD. */
  private async fetchRemoteRef(client: ReturnType<typeof OpenCode.make>, directory: string, origin: string, ref: string, sha: string) {
    const sessionID = newSessionID()
    const privateRef = `refs/pstack/placements/${sessionID}`
    await client.session.create({ id: sessionID, title: "pstack placement check", location: { directory } })
    try {
      const remoteOrigin = await this.remoteShell(client, sessionID, "git remote get-url origin")
      if (repositoryKey(origin) !== repositoryKey(remoteOrigin)) throw new Error("the host checkout has a different origin")
      await this.hostIdentity(client, directory)
      const fetched = await this.remoteShell(client, sessionID, [
        "set -e",
        `trap 'git update-ref -d ${privateRef}' EXIT`,
        `GIT_TERMINAL_PROMPT=0 git fetch --quiet --no-tags --no-write-fetch-head --refmap= origin ${quote(`${ref}:${privateRef}`)}`,
        `git rev-parse --verify ${quote(`${privateRef}^{commit}`)}`,
      ].join("\n"))
      if (fetched !== sha) throw new Error(`${ref} is at ${fetched}, expected ${sha}`)
    } finally {
      await client.session.remove({ sessionID }).catch(() => undefined)
    }
  }

  private async remoteShell(client: ReturnType<typeof OpenCode.make>, sessionID: string, command: string) {
    const id = relayMessageID(Date.now(), `${sessionID}:${randomBytes(12).toString("hex")}`)
    await client.session.shell({ sessionID, id, command })
    const messages = await client.session.context({ sessionID })
    const shell = messages.find((message) => message.type === "shell" && message.id === id)
    if (!shell || shell.type !== "shell" || shell.exit !== 0 || !shell.output) throw new Error("remote Git verification failed")
    return shell.output.output.trim()
  }

  private remoteClient(worker: WorkerRecord) {
    const host = this.deps.options.hosts.find((entry) => entry.name === worker.host?.name && entry.url === worker.host?.url)
    if (!host) throw new Error(`Host ${worker.host?.name} for worker ${worker.id} is no longer configured at its original URL.`)
    return this.client(host)
  }

  private remoteLocation(worker: WorkerRecord) {
    if (!worker.directory) throw new Error(`Remote worker ${worker.id} has no recorded location.`)
    return { location: { directory: worker.directory } }
  }

  async remoteContext(worker: WorkerRecord) {
    const api = this.remoteClient(worker).session
    const session = await api.get({ sessionID: worker.id })
    const marker = workerScope(session.metadata)
    if (marker?.runID !== worker.runID || session.location.directory !== worker.directory)
      throw new Error(`Remote session ${worker.id} no longer matches the recorded worker.`)
    return api.context({ sessionID: worker.id })
  }

  /** A host that owns nested sessions keeps their records under the original run ID. */
  private async localTree(parentID: string, runID: string, created = 0) {
    const records = await this.deps.store.listWorkers(runID)
    const selected = new Map<string, WorkerRecord>()
    const queue = [parentID]
    const seen = new Set(queue)
    while (queue.length) {
      const parent = queue.pop()!
      const add = (worker: WorkerRecord) => {
        if (seen.has(worker.id)) return
        seen.add(worker.id)
        selected.set(worker.id, worker)
        if (!worker.host) queue.push(worker.id)
      }
      for (const worker of records) {
        if (worker.parentID === parent && worker.state !== "removed" && worker.state !== "lost") add(worker)
      }
      let cursor: string | undefined
      do {
        const page = await this.ctx.session.list({ parentID: parent, limit: 100, ...(cursor ? { cursor } : {}) })
        for (const session of page.data) {
          if (session.parentID !== parent || session.time.created < created) continue
          const scope = workerScope(session.metadata)
          if (scope?.runID && scope.runID !== runID) continue
          add({
            id: session.id,
            runID,
            parentID: parent,
            agent: session.agent ?? "unknown",
            description: session.title ?? "native child",
            placement: "here",
            linked: true,
            directory: session.location.directory,
            state: (session.time.busy ?? 0) > (session.time.idle ?? 0) ? "running" : "idle",
            created: session.time.created,
            updated: session.time.updated,
          })
        }
        cursor = page.cursor.next ?? undefined
      } while (cursor)
    }
    return [...selected.values()]
  }

  private async assertHostedWorker(sessionID: string, runID: string) {
    const session = await this.ctx.session.get({ sessionID })
    const marker = workerScope(session.metadata)
    if (!marker?.depth || marker.runID !== runID || session.location.directory !== this.ctx.location.directory)
      throw new Error("The session is not a worker of this run at this host location.")
  }

  async hostedTree(sessionID: string, runID: string) {
    await this.assertHostedWorker(sessionID, runID)
    const children = await this.localTree(sessionID, runID)
    const result = await this.refreshRemoteWorkers(children, runID)
    return { workers: [...children, ...result.descendants], unreachable: result.unreachable }
  }

  async controlHostedWorker(input: { sessionID: string; runID: string; action: "hold" | "resume"; notice?: string }) {
    await this.assertHostedWorker(input.sessionID, input.runID)
    await this.deps.store.putWorkerHold(input.sessionID, input.action === "hold")
    if (input.action === "resume") return { failures: [] }
    const [root, children] = await Promise.allSettled([
      this.interruptLocal(input.sessionID, input.notice ?? ""),
      this.localTree(input.sessionID, input.runID).then((tree) => this.haltWorkers(tree, input.notice ?? "")),
    ])
    return {
      failures: [
        ...(root.status === "rejected" ? [`${input.sessionID}: ${errorText(root.reason)}`] : []),
        ...(children.status === "rejected" ? [`${input.sessionID} descendants: ${errorText(children.reason)}`] : children.value),
      ],
    }
  }

  /** Reads only recorded remote sessions, then mirrors their durable progress into the original run. */
  async refreshRemoteProgress(run: RunRecord) {
    return this.refreshRemoteWorkers(await this.deps.store.listWorkers(run.id), run.id)
  }

  private async refreshRemoteWorkers(workers: readonly WorkerRecord[], runID: string) {
    const remote = workers.filter((worker) => worker.host && worker.state !== "removed" && worker.state !== "lost")
    const results = await Promise.allSettled(remote.map(async (worker) => {
      const client = this.remoteClient(worker)
      const session = await client.session.get({ sessionID: worker.id })
      if (workerScope(session.metadata)?.runID !== runID || session.location.directory !== worker.directory)
        throw new Error("wrong remote session")
      const progress = reportedProgress(session.metadata)
      await this.deps.store.updateWorker(runID, worker.id, (current) => {
        if (Object.keys(progress).length === 0) return current
        const next = { ...current, ...progress }
        return JSON.stringify(current) === JSON.stringify(next) ? current : next
      })
      const tree = await client.rpc(PstackRpc).workerTree({ sessionID: worker.id, runID }, this.remoteLocation(worker)) as {
        workers: WorkerRecord[]
        unreachable: string[]
      }
      return {
        descendants: tree.workers.map((child) => ({ ...child, host: child.host ?? worker.host })),
        unreachable: tree.unreachable,
      }
    }))
    return {
      descendants: results.flatMap((result) => result.status === "fulfilled" ? result.value.descendants : []),
      unreachable: results.flatMap((result, index) => result.status === "rejected" ? [remote[index]!.id] : result.value.unreachable),
    }
  }

  /** Prevents new tools on the host before interrupting active work and records the reason without deleting history. */
  async halt(run: RunRecord, notice: string) {
    return this.haltWorkers(await this.localTree(run.sessionID, run.id, run.created), notice)
  }

  private async haltWorkers(workers: readonly WorkerRecord[], notice: string) {
    const results = await Promise.allSettled(workers.map((worker) => this.haltWorker(worker, notice)))
    return results.flatMap((result, index) => result.status === "rejected" ? [`${workers[index]!.id}: ${errorText(result.reason)}`] : result.value)
  }

  private async interruptLocal(sessionID: string, notice: string) {
    await this.ctx.session.interrupt({ sessionID, resume: false })
    if (notice) await this.ctx.session.synthetic({ sessionID, text: notice, description: "pstack: stand down" })
  }

  private async haltWorker(worker: WorkerRecord, notice: string): Promise<readonly string[]> {
    if (!worker.host) {
      await this.interruptLocal(worker.id, notice)
      return []
    }
    const client = this.remoteClient(worker)
    try {
      const result = await client.rpc(PstackRpc).controlWorker({
        sessionID: worker.id, runID: worker.runID, action: "hold", notice,
      }, this.remoteLocation(worker)) as { failures: string[] }
      const jobs = await client.experimental.job.list({ sessionID: worker.id, descendants: true, status: "running" })
      await Promise.all(jobs.map((job) => client.experimental.job.cancel({ id: job.id })))
      return result.failures
    } catch (error) {
      // A cold or unavailable broker must not prevent a best-effort direct interrupt; it still cannot confirm the hold.
      await client.session.interrupt({ sessionID: worker.id, resume: false }).catch(() => undefined)
      throw error
    }
  }

  /**
   * Relays a remote worker's finished rounds to its parent for as long as the plugin runs. Resolves once the watch is
   * listening, after relaying a round that finished while nobody watched, so a caller can prompt without losing one.
   */
  watchRemote(worker: WorkerRecord): Promise<void> {
    const watching = this.remote.get(worker.id)
    if (watching) return watching.listening
    const client = this.remoteClient(worker)
    const controller = new AbortController()
    let ready: () => void = () => {}
    const listening = new Promise<void>((resolve) => (ready = resolve))
    this.remote.set(worker.id, { controller, listening })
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
