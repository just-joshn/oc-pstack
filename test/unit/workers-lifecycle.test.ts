/**
 * Worker placement and lifecycle paths OpenCode 2.4.3 never takes on its own (spec sections 8 and 35): a move it admits
 * but does not apply in time, a move it refuses, a round that ends before its record exists, and a spawn a restart cut
 * short. The context is a fake whose sessions and transcripts the test controls; checkouts are real git worktrees.
 */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { boot, type Ctx, RunStore, type WorkerRecord } from "../../plugins/pstack/src/run-state.js"
import { finishedRound, relayMessageID, type TranscriptMessage, Workers } from "../../plugins/pstack/src/workers.js"
import { MemoryStorage } from "./fakes.js"

let root: string
let project: string
let savedConfigHome: string | undefined
let worktrees = 0

async function git(cwd: string, ...args: string[]) {
  const child = Bun.spawn(["git", "-C", cwd, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
  })
  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed`)
  return out.trim()
}

beforeAll(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "oc-pstack-lifecycle-")))
  project = path.join(root, "project")
  await Bun.write(path.join(project, "README.md"), "fixture\n")
  await git(project, "init", "-q", "-b", "main")
  await git(project, "-c", "user.email=t@example.invalid", "-c", "user.name=t", "add", ".")
  await git(project, "-c", "user.email=t@example.invalid", "-c", "user.name=t", "commit", "-q", "-m", "init")
  // The role file is read from XDG_CONFIG_HOME; point it at an empty folder, never the user's own.
  savedConfigHome = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = path.join(root, "config")
})

afterAll(async () => {
  if (savedConfigHome === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = savedConfigHome
  await rm(root, { recursive: true, force: true })
})

type Move = "apply" | "never" | "refuse" | "cancel"

function world(move: Move) {
  const controller = new AbortController()
  const storage = new MemoryStorage()
  const store = new RunStore(storage)
  const sessions = new Map<string, Record<string, unknown>>()
  const transcripts: Record<string, TranscriptMessage[]> = {}
  const log = {
    created: [] as Array<Record<string, unknown>>,
    removed: [] as string[],
    moved: [] as Array<{ sessionID: string; directory: string }>,
    prompted: [] as Array<{ sessionID: string; text: string }>,
    synthetic: [] as Array<{ sessionID: string; id?: string; text: string }>,
    tools: [] as Array<{ name: string; input: Record<string, unknown> }>,
    worktreesRemoved: [] as string[],
    /** The request options each placement call received, by call. */
    options: [] as Array<{ call: string; signal: AbortSignal | undefined }>,
  }
  sessions.set("ses_parent", {
    id: "ses_parent",
    projectID: "prj",
    location: { directory: project },
    permissions: [{ action: "shell", resource: "*", effect: "ask" }],
  })
  const ctx = {
    storage,
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        const session = sessions.get(sessionID)
        if (!session) throw new Error(`Session not found: ${sessionID}`)
        return session
      },
      create: async (input: Record<string, unknown>, options?: { signal?: AbortSignal }) => {
        log.created.push(input)
        log.options.push({ call: "session.create", signal: options?.signal })
        const parent = input.parentID ? sessions.get(input.parentID as string) : undefined
        const session = {
          id: input.id,
          projectID: "prj",
          ...(input.parentID ? { parentID: input.parentID } : {}),
          location: (input.location as object | undefined) ??
            (parent?.location as object | undefined) ?? { directory: project },
          ...(input.model ? { model: input.model } : {}),
        }
        sessions.set(input.id as string, session)
        transcripts[input.id as string] = []
        return session
      },
      remove: async ({ sessionID }: { sessionID: string }) => {
        log.removed.push(sessionID)
        sessions.delete(sessionID)
      },
      move: async (input: { sessionID: string; directory: string }, options?: { signal?: AbortSignal }) => {
        log.moved.push(input)
        log.options.push({ call: "session.move", signal: options?.signal })
        if (move === "refuse") throw new Error("Directory does not exist")
        if (move === "cancel") controller.abort(new Error("The caller cancelled placement"))
        if (move === "apply")
          sessions.set(input.sessionID, { ...sessions.get(input.sessionID), location: { directory: input.directory } })
      },
      prompt: async (input: { sessionID: string; text: string }) => {
        log.prompted.push(input)
        transcripts[input.sessionID]?.push({ id: `msg_user_${log.prompted.length}`, type: "user" })
      },
      context: async ({ sessionID }: { sessionID: string }) => {
        if (!sessions.has(sessionID)) throw new Error(`Session not found: ${sessionID}`)
        return transcripts[sessionID] ?? []
      },
      synthetic: async (input: { sessionID: string; id?: string; text: string }) => {
        log.synthetic.push(input)
      },
    },
    worktree: {
      create: async (_: unknown, options?: { signal?: AbortSignal }) => {
        log.options.push({ call: "worktree.create", signal: options?.signal })
        const directory = path.join(root, `wt-${++worktrees}`)
        await git(project, "worktree", "add", "-q", "-b", `wt-${worktrees}`, directory)
        return { directory }
      },
      remove: async ({ directory }: { directory: string }) => {
        log.worktreesRemoved.push(directory)
      },
    },
    permission: { assert: async () => {} },
    agent: { get: async () => ({ data: { mode: "subagent" } }) },
    model: { list: async () => ({ data: [] }) },
  } as unknown as Ctx
  const context = {
    signal: controller.signal,
    sessionID: "ses_parent",
    agent: "build",
    messageID: "msg_parent",
    id: "call_1",
    tool: {
      call: (name: string, input: Record<string, unknown>) => {
        log.tools.push({ name, input })
        const sessionID = (input.sessionID as string | undefined) ?? "ses_native_child"
        if (!sessions.has(sessionID)) {
          sessions.set(sessionID, {
            id: sessionID,
            projectID: "prj",
            parentID: "ses_parent",
            location: { directory: project },
          })
          transcripts[sessionID] ??= []
        }
        return Effect.succeed({
          content: [{ type: "text", text: `started ${sessionID}` }],
          metadata: { sessionID, status: "running" },
        })
      },
    },
  } as never
  const workers = () =>
    new Workers(ctx, {
      store,
      options: { hosts: [], subagentDepth: 2 },
      ensureRun: (sessionID) => store.createRun(sessionID),
      location: async (_, agentID) => ({
        agent: (await ctx.agent.get({ agentID })).data,
        models: await ctx.model.list(),
      }),
      moveTimeout: 300,
    })
  return { store, sessions, transcripts, log, ctx, context, workers }
}

const finished = (reply: string, idle: string, outcome = "succeeded", error?: string): TranscriptMessage[] => [
  { id: `${idle}_reply`, type: "assistant", content: [{ type: "text", text: reply }] },
  {
    id: idle,
    type: "idle",
    time: { created: 1_796_000_000_000 },
    outcome,
    ...(error ? { error: { message: error } } : {}),
  },
]

const spawnInput = (extra: Record<string, unknown> = {}) =>
  ({ agent: "general", description: "placed worker", prompt: "do the task", ...extra }) as never

test("a confirmed move places the linked child, then the native tool admits its brief", async () => {
  const w = world("apply")
  const result = (await w.workers().spawn(spawnInput({ worktree: true }), w.context)) as {
    metadata: Record<string, unknown>
  }
  const child = w.log.created[0]!
  expect(child.parentID).toBe("ses_parent")
  expect(w.log.moved).toEqual([{ sessionID: child.id as string, directory: result.metadata.directory as string }])
  expect(w.log.tools).toEqual([
    {
      name: "subagent",
      input: {
        agent: "general",
        description: "placed worker",
        prompt: expect.stringMatching(
          /^Read .+\/worker\.md before anything else\.\nYou are a subagent spawned by another session\.\ndo the task$/,
        ),
        sessionID: child.id,
      },
    },
  ])
  expect(w.log.removed).toEqual([])
  const record = await w.store.workerForSession(child.id as string)
  expect(record).toMatchObject({ placement: "worktree", linked: true, state: "running", boot: boot() })
})

test("cancelling a pending placement removes the prepared child and never admits its brief", async () => {
  const w = world("cancel")
  await expect(w.workers().spawn(spawnInput({ worktree: true }), w.context)).rejects.toThrow()
  expect(w.log.removed).toEqual([w.log.moved[0]!.sessionID])
  expect(w.log.worktreesRemoved).toEqual([w.log.moved[0]!.directory])
  expect(w.log.tools).toHaveLength(0)
  expect(w.log.prompted).toHaveLength(0)
})

test("a move OpenCode admits but does not apply in time falls back to an independent session at the target", async () => {
  const w = world("never")
  const result = (await w.workers().spawn(spawnInput({ worktree: true }), w.context)) as {
    metadata: Record<string, unknown>
    content: string
  }
  const [linked, independent] = w.log.created
  const target = result.metadata.directory as string
  // The linked child is removed before it ever got a brief, so a late move cannot start a second copy.
  expect(w.log.removed).toEqual([linked!.id as string])
  expect(w.log.tools).toEqual([])
  expect(await w.store.workerForSession(linked!.id as string)).toMatchObject({
    state: "removed",
    reason: "its move into the checkout was not confirmed in time",
  })
  // The independent session starts at the target with the parent's rules plus the checkout rules, and no parent link.
  expect(independent!.parentID).toBeUndefined()
  expect(independent!.location).toEqual({ directory: target })
  expect(independent!.metadata).toEqual({
    pstack: {
      runID: result.metadata.runID,
      parentID: "ses_parent",
      ownerID: "ses_parent",
      depth: 1,
      remote: false,
      readOnly: false,
      directory: target,
    },
  })
  expect(independent!.permissions).toEqual([
    { action: "shell", resource: "*", effect: "ask" },
    { action: "question", resource: "*", effect: "deny" },
  ])
  expect(w.log.prompted).toEqual([
    {
      sessionID: independent!.id as string,
      text: expect.stringMatching(
        /^Read .+\/worker\.md before anything else\.\nYou are a subagent spawned by another session\.\ndo the task$/,
      ),
    },
  ])
  expect(await w.store.workerForSession(independent!.id as string)).toMatchObject({
    placement: "independent",
    linked: false,
    state: "running",
    directory: target,
  })
  expect(result.content).toContain("because its linked move could not be confirmed")
  expect(w.log.worktreesRemoved).toEqual([])
})

test("placement passes the tool's cancellation signal to the session requests its cleanup can undo", async () => {
  const w = world("apply")
  await w.workers().spawn(spawnInput({ worktree: true }), w.context)
  const signal = (w.context as unknown as { signal: AbortSignal }).signal
  expect(w.log.options).toEqual([
    // A cancelled create could leave a worktree whose directory pstack never learns, so it checks the signal around it.
    { call: "worktree.create", signal: undefined },
    { call: "session.create", signal },
    { call: "session.move", signal },
  ])
})

test("a move OpenCode refuses fails the spawn, removes the child and the worktree it created, and starts nothing", async () => {
  const w = world("refuse")
  await expect(w.workers().spawn(spawnInput({ worktree: true }), w.context)).rejects.toThrow(
    "OpenCode could not place the worker in",
  )
  const [child] = w.log.created
  expect(w.log.created).toHaveLength(1)
  expect(w.log.removed).toEqual([child!.id as string])
  expect(w.log.worktreesRemoved).toHaveLength(1)
  expect(w.log.prompted).toEqual([])
  expect(w.log.tools).toEqual([])
  expect(await w.store.workerForSession(child!.id as string)).toMatchObject({
    state: "removed",
    reason: "OpenCode refused the placement",
  })
})

test("a ref that does not resolve fails before creating a worktree, and a wrong SHA removes the created worktree", async () => {
  const w = world("apply")
  await expect(w.workers().spawn(spawnInput({ worktree: true, ref: "no-such-ref" }), w.context)).rejects.toThrow(
    "no-such-ref does not resolve to a commit",
  )
  expect(w.log.worktreesRemoved).toHaveLength(0)
  expect(w.log.created).toEqual([])
  await expect(w.workers().spawn(spawnInput({ worktree: true, sha: "0".repeat(40) }), w.context)).rejects.toThrow(
    "expected 0000000000000000000000000000000000000000",
  )
  expect(w.log.worktreesRemoved).toHaveLength(1)
  expect(w.log.created).toEqual([])
})

test("an independent worker's rounds reach its parent exactly once, however many times they are observed", async () => {
  const w = world("never")
  const workers = w.workers()
  await workers.spawn(spawnInput({ worktree: true }), w.context)
  const worker = w.log.created[1]!.id as string
  const record = (await w.store.workerForSession(worker))!
  const event = (type: string, id: string) => ({ id, created: 1_796_000_000_500, type, data: { sessionID: worker } })

  await workers.onEvent(event("session.execution.started", "evt_1"))
  w.transcripts[worker]!.push(...finished("first report", "msg_idle_1"))
  await workers.onEvent(event("session.execution.succeeded", "evt_2"))
  await workers.onEvent(event("session.execution.succeeded", "evt_2"))
  // A new process reconciles the same records: nothing is delivered twice.
  await w.workers().reconcile([(await w.store.getRun(record.runID))!])
  expect(w.log.synthetic).toHaveLength(1)
  expect(w.log.synthetic[0]).toMatchObject({
    sessionID: "ses_parent",
    id: relayMessageID(1_796_000_000_000, `${record.runID}:${worker}:msg_idle_1`),
    text: `<pstack-worker-result session="${worker}" state="idle">\nfirst report\n</pstack-worker-result>`,
  })

  // A follow-up round, then a failed one, each reported once with its own state.
  w.transcripts[worker]!.push({ id: "msg_user_2", type: "user" }, ...finished("second report", "msg_idle_2"))
  await workers.onEvent(event("session.execution.started", "evt_3"))
  await workers.onEvent(event("session.execution.succeeded", "evt_4"))
  w.transcripts[worker]!.push(
    { id: "msg_user_3", type: "synthetic" },
    ...finished("", "msg_idle_3", "failed", "provider overloaded"),
  )
  await workers.onEvent(event("session.execution.started", "evt_5"))
  await workers.onEvent(event("session.execution.failed", "evt_6"))
  expect(w.log.synthetic.map((message) => message.text)).toEqual([
    `<pstack-worker-result session="${worker}" state="idle">\nfirst report\n</pstack-worker-result>`,
    `<pstack-worker-result session="${worker}" state="idle">\nsecond report\n</pstack-worker-result>`,
    `<pstack-worker-result session="${worker}" state="failed">\n(The worker ended without a reply.)\n(The round ended with an error: provider overloaded)\n</pstack-worker-result>`,
  ])
  expect((await w.store.workerForSession(worker))?.state).toBe("failed")
})

test("a round that finished while no process watched is relayed when the next one starts", async () => {
  const w = world("never")
  await w.workers().spawn(spawnInput({ worktree: true }), w.context)
  const worker = w.log.created[1]!.id as string
  w.transcripts[worker]!.push(...finished("done while down", "msg_idle_down"))
  const record = (await w.store.workerForSession(worker))!
  await w.workers().reconcile([(await w.store.getRun(record.runID))!])
  await w.workers().reconcile([(await w.store.getRun(record.runID))!])
  expect(w.log.synthetic.map((message) => message.text)).toEqual([
    `<pstack-worker-result session="${worker}" state="idle">\ndone while down\n</pstack-worker-result>`,
  ])
})

test("a placed child's move round never counts as the worker's, and its brief's round does", async () => {
  const w = world("apply")
  const workers = w.workers()
  const store = w.store
  const run = await store.createRun("ses_parent")
  const pending: WorkerRecord = {
    id: "ses_placed",
    runID: run.id,
    parentID: "ses_parent",
    agent: "general",
    description: "placed",
    placement: "worktree",
    linked: true,
    boot: boot(),
    state: "pending",
    created: 1,
    updated: 1,
  }
  await store.putWorker(pending)
  await workers.onEvent({
    id: "evt_a",
    created: 1,
    type: "session.execution.started",
    data: { sessionID: "ses_placed" },
  })
  await workers.onEvent({
    id: "evt_b",
    created: 2,
    type: "session.execution.succeeded",
    data: { sessionID: "ses_placed" },
  })
  expect((await store.workerForSession("ses_placed"))?.state).toBe("pending")
  await store.updateWorker(run.id, "ses_placed", (current) => ({ ...current, state: "running" }))
  await workers.onEvent({
    id: "evt_c",
    created: 3,
    type: "session.execution.succeeded",
    data: { sessionID: "ses_placed" },
  })
  expect((await store.workerForSession("ses_placed"))?.state).toBe("idle")
})

test("a native child that finished before spawn returned is recorded as finished, not running", async () => {
  const w = world("apply")
  const context = {
    ...(w.context as object),
    tool: {
      call: (_: string, input: { sessionID: string }) => {
        w.transcripts[input.sessionID] = [{ id: "msg_u", type: "user" }, ...finished("quick", "msg_idle_quick")]
        return Effect.succeed({ content: "started", metadata: { sessionID: input.sessionID, status: "running" } })
      },
    },
  }
  await w.workers().spawn(spawnInput({ readOnly: true }), context as never)
  expect((await w.store.workerForSession(w.log.created[0]!.id as string))?.state).toBe("idle")
})

test("a read-only worker's session denies the OpenCode tools that change state without requesting a permission", async () => {
  const caller = [
    { action: "shell", resource: "*", effect: "ask" },
    { action: "question", resource: "*", effect: "deny" },
  ]
  const judge = world("apply")
  await judge.workers().spawn(spawnInput({ readOnly: true }), judge.context)
  const rules = judge.log.created[0]!.permissions as Array<Record<string, string>>
  expect(rules.slice(0, 2)).toEqual(caller)
  // The permission hook never sees these tools. A deny rule on a tool's action removes it, directly and in Code Mode.
  for (const action of [
    "opencode_worktree_create",
    "opencode_session_rename",
    "opencode_session_move",
    "opencode_session_interrupt",
    "opencode_artifact_create",
    "automation_create",
    "browser",
    "cd",
    "machine_unforward",
    "console_watch_watch",
    "console_watch_unwatch",
    "opencode_session_search",
    "opencode_session_read",
  ])
    expect(rules).toContainEqual({ action, resource: "*", effect: "deny" })

  const writer = world("apply")
  await writer.workers().spawn(spawnInput({ worktree: true }), writer.context)
  expect(writer.log.created[0]!.permissions).toEqual(caller)
})

test("a refused native subagent call reaches OpenCode as the same error, so a plain rejection still ends the step", async () => {
  const w = world("apply")
  // OpenCode recognizes a plain rejection by this object, not by its message.
  const declined = Object.assign(new Error("The user rejected this tool call."), { _tag: "Permission.DeclinedError" })
  const context = { ...(w.context as object), tool: { call: () => Effect.die(declined) } }
  const outcome = await w
    .workers()
    .spawn(spawnInput({ readOnly: true }), context as never)
    .then(
      () => "resolved",
      (error: unknown) => error,
    )
  expect(outcome).toBe(declined)
})

test("the next process removes a spawn an earlier one cut short before the brief, and leaves one in flight alone", async () => {
  const w = world("apply")
  const run = await w.store.createRun("ses_parent")
  const base = {
    runID: run.id,
    parentID: "ses_parent",
    agent: "general",
    description: "d",
    placement: "worktree" as const,
    linked: true,
    created: 1,
    updated: 1,
  }
  w.sessions.set("ses_orphan", {
    id: "ses_orphan",
    projectID: "prj",
    parentID: "ses_parent",
    location: { directory: project },
  })
  w.sessions.set("ses_inflight", {
    id: "ses_inflight",
    projectID: "prj",
    parentID: "ses_parent",
    location: { directory: project },
  })
  w.transcripts.ses_orphan = []
  w.transcripts.ses_inflight = []
  await w.store.putWorker({
    ...base,
    id: "ses_orphan",
    state: "placed",
    boot: "earlier-process",
    createdWorktree: true,
    directory: path.join(root, "orphan-wt"),
  })
  await w.store.putWorker({ ...base, id: "ses_inflight", state: "pending", boot: boot() })
  await w.store.putWorker({ ...base, id: "ses_gone", state: "running", boot: "earlier-process" })
  await w.workers().reconcile([run])
  expect(w.log.removed).toEqual(["ses_orphan"])
  expect(w.log.worktreesRemoved).toEqual([path.join(root, "orphan-wt")])
  expect(await w.store.workerForSession("ses_orphan")).toMatchObject({
    state: "removed",
    reason: "its spawn was interrupted before the brief",
  })
  expect((await w.store.workerForSession("ses_inflight"))?.state).toBe("pending")
  expect(await w.store.workerForSession("ses_gone")).toMatchObject({ state: "lost", reason: "its session is gone" })
})

test("a finished round is the first idle after the newest prompt, with the reply before it", () => {
  const moveOnly: TranscriptMessage[] = [
    { id: "m1", type: "location-switched" },
    { id: "m2", type: "idle", outcome: "succeeded", time: { created: 1 } },
  ]
  expect(finishedRound(moveOnly)).toBeUndefined()
  const running: TranscriptMessage[] = [
    ...moveOnly,
    { id: "m3", type: "user" },
    { id: "m4", type: "assistant", content: [{ type: "text", text: "working" }] },
  ]
  expect(finishedRound(running)).toBeUndefined()
  const done: TranscriptMessage[] = [
    ...running,
    { id: "m5", type: "idle", outcome: "succeeded", time: { created: 5 } },
    { id: "m6", type: "idle", outcome: "succeeded", time: { created: 6 } },
  ]
  expect(finishedRound(done)).toEqual({ id: "m5", created: 5, state: "idle", reply: "working" })
  const interrupted: TranscriptMessage[] = [
    ...done,
    { id: "m7", type: "synthetic" },
    { id: "m8", type: "idle", outcome: "interrupted", time: { created: 8 } },
  ]
  expect(finishedRound(interrupted)).toEqual({ id: "m8", created: 8, state: "interrupted", reply: "" })
})
