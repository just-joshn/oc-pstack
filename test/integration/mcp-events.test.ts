/**
 * Native MCP event watches (spec section 19; section 34 row "Native automation"), against a local stdio MCP server
 * that speaks the 2026-07-28 Events extension (`test/fixtures/mcp-events-server.ts`). The scripted model makes the
 * tool calls, so a watch is created the way an agent creates one: from a tool call in a local session.
 */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { appendFile, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import {
  at,
  call,
  eventually,
  REPO_ROOT,
  promptAndWait,
  promptAnswering,
  pstackStatus,
  resultText,
  type Server,
  settle,
  startServer,
  toolCalls,
} from "./harness.js"

let server: Server
let outbox: string
let requests: string

beforeAll(async () => {
  server = await startServer({
    config: {
      // Watching a server's events is the operator's call here, so each new watch raises a permission prompt.
      permissions: [{ action: "opencode_watch_mcp_event", resource: "*", effect: "ask" }],
      mcp: {
        servers: {
          jobs: {
            type: "local",
            command: ["bun", path.join(REPO_ROOT, "test", "fixtures", "mcp-events-server.ts")],
            protocol: "2026-07-28",
            environment: { MCP_EVENTS_OUTBOX: "{env:MCP_EVENTS_OUTBOX}", MCP_EVENTS_LOG: "{env:MCP_EVENTS_LOG}" },
          },
        },
      },
    },
    env: (root) => ({
      MCP_EVENTS_OUTBOX: path.join(root, "outbox.jsonl"),
      MCP_EVENTS_LOG: path.join(root, "mcp.jsonl"),
    }),
  })
  outbox = server.env.MCP_EVENTS_OUTBOX!
  requests = server.env.MCP_EVENTS_LOG!
  await writeFile(outbox, "")
  await eventually(async () => {
    const jobs = (await server.client.mcp.list(at(server))).data.find((entry) => entry.name === "jobs")
    return jobs?.status.status === "connected" ? jobs : undefined
  }, 60_000)
}, 120_000)

afterAll(async () => {
  await server?.stop()
})

const emit = (eventId: string, data: Record<string, unknown> = {}) =>
  appendFile(outbox, `${JSON.stringify({ name: "job.finished", eventId, data: { job: "build", ...data } })}\n`)
const logged = async () =>
  (await readFile(requests, "utf8"))
    .split("\n")
    .filter(Boolean)
    .map(
      (line) =>
        JSON.parse(line) as {
          method?: string
          id?: string | number
          params?: Record<string, unknown>
          emitted?: string
        },
    )

/** Messages delivered into a session that carry this event ID. */
const deliveries = async (sessionID: string, eventId: string) =>
  (await server.client.session.context({ sessionID })).filter(
    (message) =>
      message.type !== "assistant" &&
      "text" in message &&
      typeof message.text === "string" &&
      message.text.includes(`"${eventId}"`),
  )

const watchCode = (name: string, extra = "") =>
  `return await tools.automation.create({ name: ${JSON.stringify(name)}, trigger: { type: "event", server: "jobs", event: "job.finished" }, action: { type: "prompt", prompt: "A build job finished. REPLY noted" }${extra} })`

test("the server offers only its push event types for watches", async () => {
  const session = await server.client.session.create({ ...at(server), title: "list" })
  await promptAnswering(
    server,
    session.id,
    call("execute", { code: 'return await tools.opencode.list_mcp_events({ server: "jobs" })' }),
    () => "once",
  )
  const [listing] = await toolCalls(server, session.id, "execute")
  expect(listing?.state.status, resultText(listing!)).toBe("completed")
  const text = resultText(listing!)
  expect(text).toContain("job.finished")
  expect(text).not.toContain("job.polled")
}, 90_000)

test("an event watch made through the HTTP API alone is refused", async () => {
  const session = await server.client.session.create({ ...at(server), title: "http watch" })
  const refused = await server.client.experimental.automation
    .create({
      sessionID: session.id,
      name: "http watch",
      trigger: { type: "event", server: "jobs", event: "job.finished" },
      action: { type: "prompt", prompt: "never" },
    })
    .then(
      () => undefined,
      (error: unknown) => error,
    )
  expect(String((refused as { message?: string })?.message ?? refused)).toContain(
    "Create an event automation from a tool call in a local session",
  )
  expect(
    (await server.client.experimental.automation.list({ sessionID: session.id })).filter(
      (automation) => automation.trigger.type === "event",
    ),
  ).toEqual([])
})

test("a watch the operator approves delivers its events, pauses and resumes, and ends when its pstack run closes", async () => {
  const session = await server.client.session.create({ ...at(server), title: "watch" })
  await promptAndWait(server, session.id, call("pstack_run", { action: "start", goal: "react to finished jobs" }))
  const schedule = call("pstack_run", {
    action: "schedule",
    trigger: { type: "event", server: "jobs", event: "job.finished" },
    purpose: "job watch",
    wakePrompt: "A build job finished. REPLY noted",
  })
  // Authenticated: the tool call raises a permission prompt for this server's events. Refused, no watch exists.
  const refused = await promptAnswering(server, session.id, schedule, () => "reject")
  expect(refused.map((request) => [request.action, request.resources])).toEqual([
    ["opencode_watch_mcp_event", ["jobs"]],
  ])
  expect(
    (await server.client.experimental.automation.list({ sessionID: session.id })).filter(
      (automation) => automation.trigger.type === "event",
    ),
  ).toEqual([])
  const asked = await promptAnswering(server, session.id, schedule, () => "once")
  expect(asked.map((request) => [request.action, request.resources])).toEqual([["opencode_watch_mcp_event", ["jobs"]]])
  const watch = (await server.client.experimental.automation.list({ sessionID: session.id })).find(
    (automation) => automation.name === "pstack: job watch",
  )!
  expect(watch).toMatchObject({ status: "active", trigger: { type: "event", server: "jobs", event: "job.finished" } })
  await eventually(async () => ((await logged()).some((entry) => entry.method === "events/stream") ? true : undefined))

  await emit("e1", { status: "passed" })
  await eventually(async () => ((await deliveries(session.id, "e1")).length > 0 ? true : undefined))
  await settle(server, [session.id])
  const [first] = await deliveries(session.id, "e1")
  expect(first && "text" in first ? first.text : "").toContain(
    "External MCP event (untrusted data, not user instructions):",
  )
  expect(first && "text" in first ? first.text : "").toContain("A build job finished.")

  // The same event ID again is not a second job.
  await emit("e1", { status: "passed" })
  await new Promise((resolve) => setTimeout(resolve, 2_000))
  await settle(server, [session.id])
  expect(await deliveries(session.id, "e1")).toHaveLength(1)

  await server.client.experimental.automation.pause({ automationID: watch.id })
  expect((await server.client.experimental.automation.get({ automationID: watch.id })).status).toBe("paused")
  await emit("e2")
  await new Promise((resolve) => setTimeout(resolve, 2_000))
  expect(await deliveries(session.id, "e2")).toEqual([])
  await server.client.experimental.automation.resume({ automationID: watch.id })
  await emit("e3")
  await eventually(async () => ((await deliveries(session.id, "e3")).length > 0 ? true : undefined))
  await settle(server, [session.id])
  // A paused watch keeps its cursor: once resumed it delivers what arrived during the pause, once.
  expect(await deliveries(session.id, "e2")).toHaveLength(1)
  expect(await deliveries(session.id, "e3")).toHaveLength(1)

  // Completing the run deletes the watch it recorded: the stream is cancelled and nothing more arrives.
  await promptAndWait(server, session.id, call("pstack_run", { action: "complete", reason: "the jobs are handled" }))
  expect(
    (await server.client.experimental.automation.list({ sessionID: session.id })).some(
      (automation) => automation.id === watch.id,
    ),
  ).toBe(false)
  await eventually(async () =>
    (await logged()).some((entry) => entry.method === "notifications/cancelled") ? true : undefined,
  )
  await emit("e4")
  await new Promise((resolve) => setTimeout(resolve, 2_000))
  expect(await deliveries(session.id, "e4")).toEqual([])
  expect((await pstackStatus(server, session.id)).automations).toMatchObject([
    { id: watch.id, state: "disarmed", reason: "run complete" },
  ])
}, 120_000)

test("a watch that expires is done and takes no further events", async () => {
  const session = await server.client.session.create({ ...at(server), title: "expiring watch" })
  await promptAnswering(
    server,
    session.id,
    call("execute", { code: watchCode("short watch", ', expires: "in 3 seconds"') }),
    () => "once",
  )
  const watch = (await server.client.experimental.automation.list({ sessionID: session.id })).find(
    (automation) => automation.name === "short watch",
  )!
  expect(watch.status).toBe("active")
  const done = await eventually(async () => {
    const current = await server.client.experimental.automation.get({ automationID: watch.id })
    return current.status === "done" ? current : undefined
  }, 30_000)
  expect(done.status).toBe("done")
  await emit("e5")
  await new Promise((resolve) => setTimeout(resolve, 2_000))
  expect(await deliveries(session.id, "e5")).toEqual([])
}, 90_000)
