/** The run store (spec section 9): records, stale-decision fencing, session-to-run lookup, grants and cleanup. */
import { expect, test } from "bun:test"
import { boot, keys, RunStore, type WorkerRecord } from "../../plugins/pstack/src/run-state.js"
import { fakeCtx, MemoryStorage } from "./fakes.js"

const worker = (runID: string, id: string, parentID: string, extra: Partial<WorkerRecord> = {}): WorkerRecord => ({
  id,
  runID,
  parentID,
  agent: "general",
  description: "worker",
  placement: "here",
  linked: true,
  state: "running",
  created: 1,
  updated: 1,
  ...extra,
})

test("a decision made on stale run state is dropped instead of overwriting the newer state", async () => {
  const store = new RunStore(new MemoryStorage())
  const run = await store.createRun("ses_owner", { goal: "g" })
  const paused = await store.updateRun(run.id, (current) => ({ ...current, status: "paused" }))
  expect(paused?.status).toBe("paused")
  // A loop that read the run before the pause tries to bump its round.
  expect(
    await store.updateRun(run.id, (current) => ({ ...current, wake: { ...current.wake, round: 9 } }), run),
  ).toBeUndefined()
  expect((await store.getRun(run.id))?.wake.round).toBe(0)
  expect(await store.updateRun("run_missing", (current) => current)).toBeUndefined()
})

test("a session's run is found through its mode, its worker record, its metadata or its ancestors", async () => {
  const storage = new MemoryStorage()
  const store = new RunStore(storage)
  const run = await store.createRun("ses_owner")
  await store.putMode("ses_owner", { mode: "one-shot", runID: run.id })
  await store.putWorker(worker(run.id, "ses_worker", "ses_owner"))
  const { ctx } = fakeCtx({
    storage,
    sessions: [
      { id: "ses_owner" },
      { id: "ses_worker", parentID: "ses_owner" },
      { id: "ses_grandchild", parentID: "ses_worker" },
      { id: "ses_marked", metadata: { pstack: { runID: run.id } } },
      { id: "ses_stranger" },
    ],
  })
  for (const sessionID of ["ses_owner", "ses_worker", "ses_grandchild", "ses_marked"])
    expect((await store.runForSession(ctx, sessionID))?.id, sessionID).toBe(run.id)
  expect(await store.runForSession(ctx, "ses_stranger")).toBeUndefined()
  expect(await store.runForSession(ctx, "ses_gone")).toBeUndefined()
  // A new process starts with an empty index and still finds the worker by scanning.
  expect((await new RunStore(storage as never).workerForSession("ses_worker"))?.runID).toBe(run.id)
})

test("clearing a mode with no run removes its record", async () => {
  const storage = new MemoryStorage()
  const store = new RunStore(storage)
  await store.putMode("ses_a", { mode: "persistent" })
  expect(storage.data.has(keys.mode("ses_a"))).toBe(true)
  await store.putMode("ses_a", { mode: null })
  expect(storage.data.has(keys.mode("ses_a"))).toBe(false)
})

test("fresh spawns share a new run after the old run closes", async () => {
  const store = new RunStore(new MemoryStorage())
  const old = await store.ensureRun("ses_owner")
  await store.putMode("ses_owner", { mode: "one-shot", runID: old.id })
  await store.updateRun(old.id, (run) => ({ ...run, status: "complete" }))
  const [first, second] = await Promise.all([store.ensureRun("ses_owner"), store.ensureRun("ses_owner")])
  expect(first).toEqual(second)
  expect(first.id).not.toBe(old.id)
  expect(first.status).toBe("active")
  expect(await store.getMode("ses_owner")).toMatchObject({ mode: null, runID: first.id })
  expect((await store.getRun(old.id))?.status).toBe("complete")
})

test("grants carry the process that recorded them, and revoking is idempotent", async () => {
  const store = new RunStore(new MemoryStorage())
  const run = await store.createRun("ses_owner")
  await store.addGrant(run.id, { action: "merge", items: ["#1"], sessionID: "ses_owner", granted: 1, boot: boot() })
  await store.addGrant(run.id, {
    action: "merge",
    items: ["#2"],
    sessionID: "ses_owner",
    granted: 2,
    boot: "earlier-process",
  })
  await store.revokeGrants(run.id)
  const first = await store.getGrants(run.id)
  expect(first.grants.every((grant) => grant.revoked !== undefined)).toBe(true)
  await store.revokeGrants(run.id)
  expect(await store.getGrants(run.id)).toEqual(first)
  expect(first.grants.map((grant) => grant.boot)).toEqual([boot(), "earlier-process"])
})

test("scans page through every record, and deleting a run removes all of its keys", async () => {
  const storage = new MemoryStorage()
  const store = new RunStore(storage)
  const run = await store.createRun("ses_owner")
  const other = await store.createRun("ses_other")
  for (let index = 0; index < 450; index++)
    await store.putWorker(worker(run.id, `ses_w${String(index).padStart(4, "0")}`, "ses_owner"))
  await store.putVerdict(run.id, {
    id: "v1",
    patch: "p",
    head: "h",
    verifier: "ses_v",
    result: "PASS",
    evidence: "e",
    sessionID: "ses_owner",
    created: 1,
  })
  await store.putAutomation(run.id, { id: "aut_1", purpose: "p", state: "armed", created: 1, updated: 1 })
  expect(await store.listWorkers(run.id)).toHaveLength(450)
  expect((await store.allRuns()).map((entry) => entry.id).toSorted()).toEqual([run.id, other.id].toSorted())
  await store.deleteRun(run.id)
  expect([...storage.data.keys()].filter((key) => key.startsWith(`run:${run.id}`))).toEqual([])
  expect(await store.getRun(other.id)).toBeDefined()
  expect(await store.workerForSession("ses_w0001")).toBeUndefined()
})

test("worker lookup finds workers written by another RunStore instance without scanning on indexed hits", async () => {
  const storage = new MemoryStorage()
  let scans = 0
  const originalScan = storage.scan.bind(storage)
  storage.scan = async (options) => {
    scans++
    return originalScan(options)
  }
  const storeA = new RunStore(storage)
  const storeB = new RunStore(storage)
  const run = await storeA.createRun("ses_owner")

  // An earlier miss on storeB must not suppress finding a worker written afterwards through storeA.
  expect(await storeB.workerForSession("ses_missing")).toBeUndefined()
  await storeA.putWorker(worker(run.id, "ses_cross", "ses_owner"))
  expect((await storeB.workerForSession("ses_cross"))?.runID).toBe(run.id)

  // Subsequent lookups on either store hit the index without scanning storage again.
  const scansBeforeHit = scans
  expect((await storeA.workerForSession("ses_cross"))?.runID).toBe(run.id)
  expect((await storeB.workerForSession("ses_cross"))?.runID).toBe(run.id)
  expect(scans).toBe(scansBeforeHit)

  // Deleting the run on storeA also stops storeB from returning a stale record.
  await storeA.deleteRun(run.id)
  expect(await storeB.workerForSession("ses_cross")).toBeUndefined()
})

test("concurrent worker lookups do not return false negatives when scans overlap with writes", async () => {
  const storage = new MemoryStorage()
  const storeA = new RunStore(storage)
  const run = await storeA.createRun("ses_owner")
  await storeA.putWorker(worker(run.id, "ses_existing", "ses_owner"))

  let scans = 0
  let releaseFirstScan!: () => void
  const firstScanBlocked = new Promise<void>((resolve) => {
    releaseFirstScan = resolve
  })
  let firstScanStarted!: () => void
  const waitFirstScanStarted = new Promise<void>((resolve) => {
    firstScanStarted = resolve
  })
  const originalScan = storage.scan.bind(storage)
  storage.scan = async (options) => {
    scans++
    const result = await originalScan(options)
    if (scans === 1) {
      firstScanStarted()
      await firstScanBlocked
    }
    return result
  }

  const storeB = new RunStore(storage)
  const lookupExisting = storeB.workerForSession("ses_existing")
  await waitFirstScanStarted

  // Concurrent lookup for an already-stored worker shares the in-flight scan, while a worker written
  // after the first scan already read storage is still found once the in-flight scan finishes.
  const lookupExistingConcurrent = storeB.workerForSession("ses_existing")
  await storeA.putWorker(worker(run.id, "ses_written_mid_scan", "ses_owner"))
  const lookupMidScanWrite = storeB.workerForSession("ses_written_mid_scan")

  releaseFirstScan()
  expect((await lookupExisting)?.id).toBe("ses_existing")
  expect((await lookupExistingConcurrent)?.id).toBe("ses_existing")
  expect((await lookupMidScanWrite)?.id).toBe("ses_written_mid_scan")
})
