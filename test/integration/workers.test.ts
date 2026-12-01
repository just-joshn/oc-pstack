/**
 * Worker placement and lifecycle through `pstack_spawn` (spec section 8; section 34 rows "Worker placement" and
 * "Worker lifecycle"). A second private server plays the provisioned remote host. Both use the scripted model.
 */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { access, mkdir, realpath } from "node:fs/promises"
import path from "node:path"
import { renderRoleFile } from "../../src/models"
import { at, call, eventually, PACKAGE_ROOT, promptAndWait, pstackStatus, resultText, run, type Server, settle, startServer, texts, toolCalls } from "./harness"

const ROLES: Record<string, string[]> = {
  "feature, refactoring": ["scripted/tiered#xhigh"],
  "bug-fix": ["scripted/tiered#high"],
  "perf-issue": ["scripted/tiered#high"],
  hillclimb: ["scripted/tiered#high"],
  "judgment and prose": ["scripted/tiered#medium"],
  "arena runners": ["scripted/tiered#xhigh", "inherit-parent"],
  "arena cross-judge pool": ["scripted/tiered#high", "auto"],
  "swarm workers": ["scripted/tiered#medium"],
  "interrogate reviewers": ["scripted/tiered#high", "inherit-parent"],
}

let host: Server
let server: Server

beforeAll(async () => {
  host = await startServer()
  server = await startServer({
    plugin: {
      package: PACKAGE_ROOT,
      options: {
        subagent_depth: 1,
        hosts: [{ name: "box", url: host.baseUrl, directory: host.project, headers: { authorization: `Basic ${btoa(`opencode:${host.password}`)}` } }],
      },
    },
    homeFiles: { ".config/opencode/pstack-models.md": renderRoleFile("large", ROLES) },
  })
}, 180_000)

afterAll(async () => {
  await server?.stop()
  await host?.stop()
})

const newSession = (title: string) => server.client.session.create({ ...at(server), title })
const exists = (file: string) => access(file).then(
  () => true,
  () => false,
)
const git = (cwd: string, ...args: string[]) => run("git", args, cwd, server.env)

/**
 * Messages delivered into a session that carry a report containing `token`. The session's own assistant messages are
 * left out: a spawn call's input and result quote the brief and name the report tag.
 */
async function reports(target: Server, sessionID: string, token: string, tag: string) {
  return (await texts(target, sessionID)).filter((message) => message.type !== "assistant" && message.text.includes(tag) && message.text.includes(token))
}

test("a role spawn runs the native subagent on the role's model and reports back exactly once", async () => {
  const owner = await newSession("role worker")
  const token = "alpha-report-7f3"
  await promptAndWait(server, owner.id, call("pstack_spawn", { agent: "general", description: "role worker", role: "bug-fix", prompt: `REPLY ${token}` }))
  const spawn = (await toolCalls(server, owner.id, "pstack_spawn"))[0]!
  expect(spawn.state.status, resultText(spawn)).toBe("completed")
  const worker = String(spawn.state.metadata?.sessionID)
  await settle(server, [owner.id, worker])

  expect(spawn.state.metadata?.model).toBe("scripted/tiered#high")
  expect(resultText(spawn)).toContain("Model: scripted/tiered#high (from role file: scripted/tiered#high)")
  const child = await server.client.session.get({ sessionID: worker })
  expect(child.parentID).toBe(owner.id)
  expect(child.model).toMatchObject({ providerID: "scripted", id: "tiered", variant: "high" })
  const first = (await server.client.session.context({ sessionID: worker })).find((message) => message.type === "user")
  expect(first && "text" in first ? first.text : "").toContain(token)

  expect(await reports(server, owner.id, token, "<background-result")).toHaveLength(1)
  const status = await pstackStatus(server, owner.id)
  expect(status.workers.find((entry) => entry.id === worker)).toMatchObject({ state: "idle", placement: "here", linked: true, model: "scripted/tiered#high" })
}, 90_000)

test("a worktree spawn places the linked child before its first prompt, closed to the parent checkout", async () => {
  const owner = await newSession("placed")
  const token = "placed-report-91c"
  const brief = [
    call("shell", { command: "pwd && git rev-parse HEAD && git branch --show-current" }),
    call("write", { path: path.join(server.project, "escape.txt"), content: "no" }),
    call("write", { path: "own.txt", content: "yes" }),
    `REPLY ${token}`,
  ].join("\n")
  await promptAndWait(server, owner.id, call("pstack_spawn", { agent: "general", description: "placed worker", role: "bug-fix", worktree: true, name: "placed-check", prompt: brief }))
  const spawn = (await toolCalls(server, owner.id, "pstack_spawn"))[0]!
  expect(spawn.state.status, resultText(spawn)).toBe("completed")
  const worker = String(spawn.state.metadata?.sessionID)
  const directory = String(spawn.state.metadata?.directory)
  const sha = String(spawn.state.metadata?.sha)
  await settle(server, [owner.id, worker])

  expect(directory).not.toBe(server.project)
  expect(sha).toBe(await git(server.project, "rev-parse", "HEAD"))
  const child = await server.client.session.get({ sessionID: worker })
  expect(child.parentID).toBe(owner.id)
  expect(await realpath(child.location.directory)).toBe(directory)

  // The child's first productive step already ran in the worktree, at the recorded SHA.
  const [shell, escape, own] = await toolCalls(server, worker)
  expect(shell?.name).toBe("shell")
  const shellText = resultText(shell!)
  expect(shellText).toContain(sha)
  expect(shellText).toContain(path.basename(directory))
  // It works on its own branch, not the parent's.
  const branch = shellText.trim().split("\n").at(-1)!.trim()
  expect(branch).not.toBe("")
  expect(branch).not.toBe(await git(server.project, "branch", "--show-current"))
  // An edit in the parent checkout is denied; its own checkout stays writable.
  expect(escape?.state.status).toBe("error")
  expect(resultText(escape!)).toContain("Permission denied: edit")
  expect(await exists(path.join(server.project, "escape.txt"))).toBe(false)
  expect(own?.state.status, resultText(own!)).toBe("completed")
  expect(await exists(path.join(directory, "own.txt"))).toBe(true)
  expect(await git(server.project, "status", "--porcelain")).toBe("")

  // Moving the child before its first prompt sent the parent nothing; only the finished round reports.
  expect(await reports(server, owner.id, token, "<background-result")).toHaveLength(1)
  expect((await texts(server, owner.id)).filter((message) => message.type !== "assistant" && message.text.includes("<background-result"))).toHaveLength(1)
  const status = await pstackStatus(server, owner.id)
  expect(status.workers.find((entry) => entry.id === worker)).toMatchObject({ state: "idle", placement: "worktree", linked: true, directory, sha })
}, 120_000)

test("a directory spawn checks the prepared checkout and its ref before anything starts", async () => {
  const prepared = path.join(path.dirname(server.project), "prepared")
  await git(server.project, "worktree", "add", "-q", "-b", "prepared", prepared)
  const unrelated = path.join(path.dirname(server.project), "unrelated")
  await mkdir(unrelated, { recursive: true })
  await git(unrelated, "init", "-q")
  await git(unrelated, "commit", "-q", "--allow-empty", "-m", "other")

  const owner = await newSession("directory")
  await promptAndWait(
    server,
    owner.id,
    [
      call("pstack_spawn", { agent: "general", description: "prepared", directory: prepared, ref: "main", prompt: "REPLY prepared-report" }),
      call("pstack_spawn", { agent: "general", description: "bad ref", directory: prepared, ref: "no-such-ref", prompt: "REPLY never" }),
      call("pstack_spawn", { agent: "general", description: "unrelated", directory: unrelated, prompt: "REPLY never" }),
      call("pstack_spawn", { agent: "general", description: "two places", directory: prepared, worktree: true, prompt: "REPLY never" }),
    ].join("\n"),
  )
  const [ok, badRef, foreign, both] = await toolCalls(server, owner.id, "pstack_spawn")
  expect(ok?.state.status, resultText(ok!)).toBe("completed")
  expect(ok?.state.metadata?.directory).toBe(await realpath(prepared))
  expect(ok?.state.metadata?.sha).toBe(await git(server.project, "rev-parse", "main"))
  expect(badRef?.state.status).toBe("error")
  expect(resultText(badRef!)).toContain("no-such-ref does not resolve to a commit")
  expect(foreign?.state.status).toBe("error")
  expect(resultText(foreign!)).toContain("is not a checkout of this repository")
  expect(both?.state.status).toBe("error")
  expect(resultText(both!)).toContain("Choose one placement")
  await settle(server, [owner.id, String(ok!.state.metadata?.sessionID)])
  // Only the started worker has a record; refused spawns left nothing behind.
  const status = await pstackStatus(server, owner.id)
  expect(status.workers.map((entry) => entry.placement)).toEqual(["directory"])
}, 120_000)

test("a failed worker round is recorded as failed", async () => {
  const owner = await newSession("failing worker")
  await promptAndWait(server, owner.id, call("pstack_spawn", { agent: "general", description: "failing worker", prompt: "SCRIPTED-ERROR" }))
  const spawn = (await toolCalls(server, owner.id, "pstack_spawn"))[0]!
  const worker = String(spawn.state.metadata?.sessionID)
  await settle(server, [owner.id, worker])
  const status = await pstackStatus(server, owner.id)
  expect(status.workers.find((entry) => entry.id === worker)?.state).toBe("failed")
}, 90_000)

test("a cancelled worker is recorded as interrupted, and a deleted one as removed", async () => {
  const owner = await newSession("cancel")
  await promptAndWait(
    server,
    owner.id,
    [
      call("pstack_spawn", { agent: "general", description: "long worker", prompt: `${call("shell", { command: "sleep 30" })}\nREPLY never` }),
      call("pstack_spawn", { agent: "general", description: "doomed worker", prompt: "REPLY doomed" }),
    ].join("\n"),
  )
  const [long, doomed] = await toolCalls(server, owner.id, "pstack_spawn")
  const longID = String(long!.state.metadata?.sessionID)
  const doomedID = String(doomed!.state.metadata?.sessionID)
  await eventually(async () => ((await toolCalls(server, longID, "shell")).some((part) => part.state.status === "running") ? true : undefined))
  await server.client.session.interrupt({ sessionID: longID })
  await settle(server, [owner.id, longID, doomedID])
  await server.client.session.remove({ sessionID: doomedID })
  const status = await eventually(async () => {
    const current = await pstackStatus(server, owner.id)
    return current.workers.find((entry) => entry.id === doomedID)?.state === "removed" ? current : undefined
  })
  expect(status.workers.find((entry) => entry.id === longID)?.state).toBe("interrupted")
}, 90_000)

test("a remote host worker runs on the host and each report is relayed to its parent exactly once", async () => {
  const owner = await newSession("remote")
  const token = "remote-report-c4e"
  await promptAndWait(server, owner.id, call("pstack_spawn", { agent: "general", description: "remote worker", role: "bug-fix", host: "box", prompt: `REPLY ${token}` }))
  const spawn = (await toolCalls(server, owner.id, "pstack_spawn"))[0]!
  expect(spawn.state.status, resultText(spawn)).toBe("completed")
  const worker = String(spawn.state.metadata?.sessionID)
  expect(spawn.state.metadata?.host).toBe("box")

  // The session lives on the host, at the host's checkout, on the role's model.
  const remote = await host.client.session.get({ sessionID: worker })
  expect(await realpath(remote.location.directory)).toBe(host.project)
  expect(remote.model).toMatchObject({ providerID: "scripted", id: "tiered", variant: "high" })
  await expect(server.client.session.get({ sessionID: worker })).rejects.toBeDefined()

  await eventually(async () => ((await reports(server, owner.id, token, "<pstack-worker-result")).length > 0 ? true : undefined))
  await settle(server, [owner.id])
  await settle(host, [worker])
  const relayed = await reports(server, owner.id, token, "<pstack-worker-result")
  expect(relayed).toHaveLength(1)
  expect(relayed[0]!.text).toContain(`<pstack-worker-result session="${worker}" host="box" state="idle">`)

  // A follow-up reaches the same remote session, and its report is relayed once too.
  const second = "remote-second-d1"
  await promptAndWait(server, owner.id, call("pstack_spawn", { agent: "general", description: "remote worker", sessionID: worker, prompt: `REPLY ${second}` }))
  await eventually(async () => ((await reports(server, owner.id, second, "<pstack-worker-result")).length > 0 ? true : undefined))
  await settle(server, [owner.id])
  expect(await reports(server, owner.id, second, "<pstack-worker-result")).toHaveLength(1)
  expect(await reports(server, owner.id, token, "<pstack-worker-result")).toHaveLength(1)

  // Only the session that spawned it can send it work.
  const runID = (await pstackStatus(server, owner.id)).run!.id
  const stranger = await newSession("stranger")
  await promptAndWait(server, stranger.id, call("pstack_spawn", { agent: "general", description: "hijack", sessionID: worker, run: runID, prompt: "REPLY hijacked" }))
  const hijack = (await toolCalls(server, stranger.id, "pstack_spawn"))[0]!
  expect(hijack.state.status).toBe("error")
  expect(resultText(hijack)).toContain(`Session ${worker} is not a worker of the current session.`)

  // An unknown host is refused with the configured names.
  await promptAndWait(server, owner.id, call("pstack_spawn", { agent: "general", description: "nowhere", host: "nope", prompt: "REPLY never" }))
  const unknown = (await toolCalls(server, owner.id, "pstack_spawn")).at(-1)!
  expect(resultText(unknown)).toContain("No host named nope. Configured: box.")
}, 120_000)

test("an unlinked worker past the configured depth is refused before anything starts", async () => {
  const owner = await newSession("depth")
  const nested = call("pstack_spawn", { agent: "general", description: "too deep", host: "box", prompt: "REPLY never" })
  await promptAndWait(server, owner.id, call("pstack_spawn", { agent: "poteto-agent", description: "nesting worker", prompt: `${nested}\nREPLY nested-done` }))
  const spawn = (await toolCalls(server, owner.id, "pstack_spawn"))[0]!
  expect(spawn.state.status, resultText(spawn)).toBe("completed")
  const worker = String(spawn.state.metadata?.sessionID)
  await settle(server, [owner.id, worker])
  const refused = (await toolCalls(server, worker, "pstack_spawn"))[0]!
  expect(refused.state.status).toBe("error")
  expect(resultText(refused)).toContain("Subagent depth limit reached (1)")
  expect((await host.client.session.list({ directory: host.project })).data.some((session) => session.title === "too deep")).toBe(false)
}, 90_000)
