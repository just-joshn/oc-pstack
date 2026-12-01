/**
 * Setup's report of OpenCode features pstack relies on (spec sections 7 and 9; section 34 row "Native todo"), on a
 * server where the todo tool and automations are off.
 */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { at, call, promptAndWait, resultText, type Server, startServer, toolCalls } from "./harness"

let server: Server

beforeAll(async () => {
  server = await startServer({ experimental: { todo: false }, config: { automations: false } })
}, 120_000)

afterAll(async () => {
  await server?.stop()
})

test("detect names each missing feature and the setting that turns it on", async () => {
  const session = await server.client.session.create({ ...at(server), title: "features" })
  await promptAndWait(server, session.id, call("pstack_models", { action: "detect" }))
  const [detect] = await toolCalls(server, session.id, "pstack_models")
  expect(detect?.state.status).toBe("completed")
  expect(detect?.state.metadata?.missing).toEqual(["todowrite", "automation_create"])
  const text = resultText(detect!)
  expect(text).toContain("- todowrite: set experimental.todo to true in opencode.json(c)")
  expect(text).toContain("- automation_create: automations are off (top-level automations: false)")
  // The tool really is absent from what the model is offered.
  const offered = server.model.requests.at(-1)?.tools?.map((tool) => tool.function.name) ?? []
  expect(offered).not.toContain("todowrite")
}, 60_000)
