/** The idle continuation's decisions (spec section 19), against a context whose transcript the test controls. */
import { expect, test } from "bun:test"
import { Message } from "@opencode/ai"
import type { SessionContext } from "@opencode/plugin/promise/session"
import { Continuation, continuationText } from "../../plugins/pstack/src/continuation.js"
import { RunStore } from "../../plugins/pstack/src/run-state.js"
import { type FakeMessage, fakeCtx, MemoryStorage } from "./fakes.js"

async function setup(
  options: { readonly armed?: boolean; readonly messages?: FakeMessage[]; readonly goal?: string } = {},
) {
  const storage = new MemoryStorage()
  const store = new RunStore(storage)
  const created = await store.createRun("ses_owner", { goal: "ship it", predicate: "CI is green", phase: "verify" })
  await store.putMode("ses_owner", { mode: "one-shot", runID: created.id })
  const run = (await store.updateRun(created.id, (current) => ({
    ...current,
    wake: { ...current.wake, idle: options.armed ?? true },
  })))!
  const fake = fakeCtx({
    storage,
    sessions: [{ id: "ses_owner" }],
    messages: { ses_owner: options.messages ?? [] },
    ...(options.goal ? { goals: { ses_owner: { status: options.goal } } } : {}),
    automations: [
      {
        id: "aut_a",
        sessionID: "ses_owner",
        trigger: { type: "every" },
        action: { type: "prompt", to: { session: "ses_owner" } },
      },
    ],
  })
  return { ...fake, store, run, continuation: new Continuation(fake.ctx, store) }
}

const toolRound: FakeMessage = { type: "assistant", content: [{ type: "tool" }] }
const textRound: FakeMessage = { type: "assistant", content: [{ type: "text" }] }

test("an armed run gets one continuation per state transition", async () => {
  const { continuation, synthetic, store, run, messages } = await setup()
  await Promise.all([continuation.idle("ses_owner", []), continuation.idle("ses_owner", [])])
  expect(synthetic).toHaveLength(1)
  expect(synthetic[0]!.text).toBe(continuationText({ ...run, wake: { ...run.wake, round: 1 } }))
  expect(synthetic[0]!.metadata).toMatchObject({ source: "pstack", runID: run.id, round: 1 })

  // The round answered with text only: nothing moved, so the next idle stays quiet.
  messages.ses_owner!.push(textRound)
  await continuation.idle("ses_owner", [])
  expect(synthetic).toHaveLength(1)
  expect((await store.getRun(run.id))?.wake.quiet).toContain("made no tool call")

  // A tool call is a transition: the next idle continues.
  messages.ses_owner!.push(toolRound)
  await continuation.idle("ses_owner", [])
  expect(synthetic).toHaveLength(2)
  expect((await store.getRun(run.id))?.wake.round).toBe(2)
})

test("nothing is admitted while the session's own work will wake it, or an unlinked worker will report", async () => {
  const own = await setup()
  await own.continuation.idle("ses_owner", [{ kind: "shell", sessionID: "ses_owner" }])
  expect(own.synthetic).toHaveLength(0)
  // A grandchild's work wakes its own parent, not this session.
  await own.continuation.idle("ses_owner", [{ kind: "subagent", sessionID: "ses_grandchild" }])
  expect(own.synthetic).toHaveLength(1)

  const unlinked = await setup()
  await unlinked.store.putWorker({
    id: "ses_remote",
    runID: unlinked.run.id,
    parentID: "ses_owner",
    agent: "general",
    description: "remote",
    placement: "host",
    linked: false,
    host: { name: "box", url: "https://box" },
    state: "running",
    created: 1,
    updated: 1,
  })
  await unlinked.continuation.idle("ses_owner", [])
  expect(unlinked.synthetic).toHaveLength(0)
})

test("an unarmed, closed or foreign run is never continued, and an active /goal takes precedence", async () => {
  const unarmed = await setup({ armed: false })
  await unarmed.continuation.idle("ses_owner", [])
  expect(unarmed.synthetic).toHaveLength(0)

  const paused = await setup()
  await paused.store.updateRun(paused.run.id, (current) => ({ ...current, status: "paused" }))
  await paused.continuation.idle("ses_owner", [])
  expect(paused.synthetic).toHaveLength(0)

  const goal = await setup({ goal: "active" })
  await goal.continuation.idle("ses_owner", [])
  expect(goal.synthetic).toHaveLength(0)
  expect((await goal.store.getRun(goal.run.id))?.wake.quiet).toBe(
    "a native /goal is active in this session, so the pstack continuation stands down",
  )

  const pausedGoal = await setup({ goal: "paused" })
  await pausedGoal.continuation.idle("ses_owner", [])
  expect(pausedGoal.synthetic).toHaveLength(1)
})

test("closing a run deletes its recorded automations and disarms its idle wake", async () => {
  const { continuation, store, run, deleted, automations } = await setup()
  await continuation.record(run, "aut_a", "heartbeat")
  await expect(continuation.record(run, "aut_missing", "ghost")).rejects.toThrow(
    "No automation aut_missing owned by this session",
  )
  await continuation.disarm((await store.getRun(run.id))!, "run complete")
  expect(deleted).toEqual(["aut_a"])
  expect(automations).toEqual([])
  expect(await store.listAutomations(run.id)).toMatchObject([
    { id: "aut_a", state: "disarmed", reason: "run complete" },
  ])
  expect((await store.getRun(run.id))?.wake.idle).toBe(false)
})

test("a native wake already queued before a hold cannot cause a tool call", async () => {
  const { continuation, store, run } = await setup()
  await continuation.record(run, "aut_a", "heartbeat")
  const turn = () =>
    ({
      sessionID: "ses_owner",
      messages: [
        {
          ...Message.user("Work forward from this tick."),
          metadata: { "pstack-wake": { runID: run.id, automationID: "aut_a" } },
        },
      ],
      tools: { shell: { description: "Run shell", input: { type: "object" } } },
    }) as unknown as SessionContext
  const active = turn()
  await continuation.checkQueuedWake(active)
  expect(Object.keys(active.tools)).toEqual(["shell"])

  await store.updateRun(run.id, (current) => ({ ...current, status: "held" }))
  const held = turn()
  await continuation.checkQueuedWake(held)
  expect(Object.keys(held.tools)).toEqual([])
  expect(JSON.stringify(held.messages)).toContain("This queued pstack wake was cancelled")
}, 10_000)

test("a continuation round that has started keeps its steps and tools after its run closes or its wake turns off", async () => {
  // OpenCode runs the context hook again for each tool-driven step of the same round.
  const steps = [
    Message.assistant([{ type: "tool-call", id: "call_1", name: "pstack_run", input: { action: "complete" } }]),
    Message.tool({ id: "call_1", name: "pstack_run", result: { type: "text", value: "Recorded." } }),
  ]
  const round = (wake: Record<string, unknown>) =>
    ({
      sessionID: "ses_owner",
      messages: [{ ...Message.user("Work forward from this tick."), metadata: wake }, ...steps],
      tools: { shell: { description: "Run shell", input: { type: "object" } } },
    }) as unknown as SessionContext

  const timer = await setup()
  await timer.continuation.record(timer.run, "aut_a", "heartbeat")
  const ticked = round({ "pstack-wake": { runID: timer.run.id, automationID: "aut_a" } })
  const completed = await timer.store.updateRun(timer.run.id, (current) => ({ ...current, status: "complete" }))
  await timer.continuation.disarm(completed!, "run complete")
  const before = JSON.stringify(ticked.messages)
  await timer.continuation.checkQueuedWake(ticked)
  expect(JSON.stringify(ticked.messages)).toBe(before)
  expect(Object.keys(ticked.tools)).toEqual(["shell"])

  const idle = await setup()
  const continued = round({ source: "pstack", runID: idle.run.id, round: 1 })
  await idle.store.updateRun(idle.run.id, (current) => ({ ...current, wake: { ...current.wake, idle: false } }))
  await idle.continuation.checkQueuedWake(continued)
  expect(continued.messages).toHaveLength(3)
  expect(Object.keys(continued.tools)).toEqual(["shell"])
}, 10_000)

test("the continuation names the run, its goal, predicate and phase, and pstack's own stop rules", () => {
  const text = continuationText({
    id: "run_x",
    sessionID: "ses_owner",
    status: "active",
    goal: "ship it",
    predicate: "CI is green",
    phase: "verify",
    playbook: "playbooks/shipping.md",
    wake: { idle: true, round: 3 },
    boot: "b",
    revision: "r",
    created: 1,
    updated: 1,
  })
  expect(text.split("\n")[0]).toBe('<pstack-continuation run="run_x" round="3">')
  for (const line of [
    "Goal: ship it",
    "Playbook: playbooks/shipping.md",
    "Done predicate: CI is green",
    "Phase: verify",
  ])
    expect(text).toContain(line)
  expect(text).toContain("A plateau is not a stop: pivot past it, and never relax the predicate.")
  expect(text.endsWith("</pstack-continuation>")).toBe(true)
})
