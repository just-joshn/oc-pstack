/** Regression tests for role instruction refresh error handling and enrollment retention in `ModeController`. */
import { expect, test } from "bun:test"
import { ModeController, MODELS_ENTRY } from "../../plugins/pstack/src/mode.js"
import { RunStore, type Ctx } from "../../plugins/pstack/src/run-state.js"
import { MemoryStorage } from "./fakes.js"

const sessionNotFound = (sessionID: string) =>
  Object.assign(new Error(`Session not found: ${sessionID}`), {
    _tag: "SessionNotFoundError",
    sessionID,
  })

function setupMode(onPut: (input: { sessionID: string; key: string; value: string }) => Promise<void>) {
  const storage = new MemoryStorage()
  const store = new RunStore(storage)
  let models = "initial models"
  const ctx = {
    storage,
    session: {
      instructions: {
        entry: {
          put: onPut,
          remove: async () => {},
        },
      },
    },
  }
  const mode = new ModeController(ctx as unknown as Ctx, {
    store,
    modelsText: async () => models,
    onRunClosed: async () => {},
  })
  return {
    storage,
    store,
    mode,
    setModels: (next: string) => {
      models = next
    },
  }
}

test("refreshModelsEntries retains enrollment and surfaces actual errors on transient failures", async () => {
  const puts: Array<{ sessionID: string; value: string }> = []
  const transient = Object.assign(new Error("temporarily unavailable"), { _tag: "ServiceUnavailableError" })
  let failSkillSession = false

  const { mode, setModels } = setupMode(async ({ sessionID, key, value }) => {
    expect(key).toBe(MODELS_ENTRY)
    if (sessionID === "ses_skill" && failSkillSession) throw transient
    puts.push({ sessionID, value })
  })

  await mode.ensureModelsEntry("ses_skill")
  await mode.ensureModelsEntry("ses_healthy")
  puts.length = 0

  failSkillSession = true
  setModels("v2 models")
  await expect(mode.refreshModelsEntries()).rejects.toBe(transient)
  // The healthy session still refreshed during the partial failure.
  expect(puts).toEqual([{ sessionID: "ses_healthy", value: "v2 models" }])

  // Enrollment for ses_skill was retained, so a later refresh updates it once the transient fault clears.
  failSkillSession = false
  puts.length = 0
  setModels("v3 models")
  await mode.refreshModelsEntries()
  expect(puts.toSorted((a, b) => a.sessionID.localeCompare(b.sessionID))).toEqual([
    { sessionID: "ses_healthy", value: "v3 models" },
    { sessionID: "ses_skill", value: "v3 models" },
  ])
})

test("refreshModelsEntries unenrolls sessions confirmed SessionNotFoundError without failing", async () => {
  const puts: Array<{ sessionID: string; value: string }> = []
  let gone = false

  const { mode, setModels } = setupMode(async ({ sessionID, value }) => {
    if (sessionID === "ses_gone" && gone) throw sessionNotFound(sessionID)
    puts.push({ sessionID, value })
  })

  await mode.ensureModelsEntry("ses_gone")
  await mode.ensureModelsEntry("ses_alive")
  puts.length = 0

  gone = true
  setModels("v2 models")
  await mode.refreshModelsEntries()
  expect(puts).toEqual([{ sessionID: "ses_alive", value: "v2 models" }])

  // ses_gone was unenrolled after SessionNotFoundError and is not retried.
  puts.length = 0
  setModels("v3 models")
  await mode.refreshModelsEntries()
  expect(puts).toEqual([{ sessionID: "ses_alive", value: "v3 models" }])
})

test("refreshModelsEntries surfaces non-not-found failures for stored mode sessions and ignores SessionNotFoundError", async () => {
  const nonTagged = new Error("Session not found without tag")
  let failure: unknown = nonTagged
  const { store, mode, setModels } = setupMode(async ({ sessionID }) => {
    if (sessionID === "ses_mode") throw failure
  })
  await store.putMode("ses_mode", { mode: "persistent" })
  setModels("v2 models")

  await expect(mode.refreshModelsEntries()).rejects.toBe(nonTagged)

  failure = sessionNotFound("ses_mode")
  await expect(mode.refreshModelsEntries()).resolves.toBeUndefined()
})

test("refreshModelsEntries surfaces AggregateError when multiple sessions fail transiently and keeps all enrolled", async () => {
  const errA = Object.assign(new Error("timeout A"), { _tag: "ServiceUnavailableError" })
  const errB = new Error("network B")
  let fail = false
  const puts: string[] = []
  const { mode, setModels } = setupMode(async ({ sessionID }) => {
    if (fail && sessionID === "ses_a") throw errA
    if (fail && sessionID === "ses_b") throw errB
    puts.push(sessionID)
  })

  await mode.ensureModelsEntry("ses_a")
  await mode.ensureModelsEntry("ses_b")
  puts.length = 0

  fail = true
  setModels("v2 models")
  const caught = await mode.refreshModelsEntries().catch((error: unknown) => error)
  expect(caught).toBeInstanceOf(AggregateError)
  expect((caught as AggregateError).errors).toEqual([errA, errB])

  fail = false
  setModels("v3 models")
  await mode.refreshModelsEntries()
  expect(puts).toEqual(["ses_a", "ses_b"])
})

test("a session given the role entry is still refreshed by the next process after a restart", async () => {
  const puts: Array<{ sessionID: string; value: string }> = []
  const before = setupMode(async ({ sessionID, value }) => {
    puts.push({ sessionID, value })
  })
  // A pstack skill without poteto mode: no mode record, only the role entry.
  await before.mode.ensureModelsEntry("ses_skill_only")
  expect(await before.store.getMode("ses_skill_only")).toBeUndefined()

  const after = new ModeController(
    {
      storage: before.storage,
      session: {
        instructions: {
          entry: {
            put: async (input: { sessionID: string; value: string }) => {
              puts.push({ sessionID: input.sessionID, value: input.value })
            },
          },
        },
      },
    } as unknown as Ctx,
    { store: new RunStore(before.storage), modelsText: async () => "v2 models", onRunClosed: async () => {} },
  )
  puts.length = 0
  await after.refreshModelsEntries()
  expect(puts).toEqual([{ sessionID: "ses_skill_only", value: "v2 models" }])
})
