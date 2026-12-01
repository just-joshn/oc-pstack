/**
 * Drives one end-to-end scenario on a real model and gathers what happened (spec section 34 rows "Original
 * workflows", "Arena", "Swarm", "Interrogate", "Autopilot", "Benny"): every session the run started, every tool call,
 * the files read and written, git and GitHub state, pstack's own records and token use.
 *
 * Checks come in two kinds. Port checks find defects in this package: a vendored path that does not exist, a pstack
 * tool rejecting its input, a worker that did not run on its role's model, a worker that asked the operator. Playbook
 * checks record whether the model did what the playbook asks; they measure the model and the instructions together.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { at, PACKAGE_ROOT, pstackStatus, resultText, run, type Server, type ToolPart, toolCalls } from "../integration/harness"
import { startWorld, type World, type WorldOptions } from "./world"

export interface Evidence {
  readonly world: World
  readonly owner: string
  readonly sessions: ReadonlyArray<ScenarioSession>
  readonly calls: ReadonlyArray<ToolPart & { readonly session: string }>
  readonly reply: string
  readonly replies: readonly string[]
  readonly tokens: { input: number; output: number; reasoning: number; cacheRead: number }
  readonly git: { readonly log: string; readonly status: string; readonly branches: string; readonly worktrees: string }
  readonly pstack: Awaited<ReturnType<typeof pstackStatus>> | undefined
  readonly answered: ReadonlyArray<{ readonly session: string; readonly action: string; readonly resources: readonly string[]; readonly decision: string }>
  readonly forms: ReadonlyArray<{ readonly session: string; readonly title: string }>
  readonly timedOut: boolean
  readonly durationMs: number
}

export interface Check {
  readonly name: string
  readonly kind: "port" | "playbook"
  readonly pass: boolean
  readonly detail?: string
}

export interface Scenario {
  readonly id: string
  /** The 34-row area it serves. */
  readonly area: string
  readonly playbook?: string
  /** The /poteto-mode task. A function receives the prepared world, such as PR numbers made in `setup`. */
  readonly task: string | ((context: SetupResult) => string)
  readonly world?: WorldOptions
  /** Work done before the model starts, outside the model, such as opening a PR with failing CI. */
  readonly setup?: (world: World) => Promise<SetupResult>
  /** Further prompts in the owner session or a new one, each after the previous settles. */
  readonly followUps?: ReadonlyArray<{
    readonly text: string | ((context: SetupResult) => string)
    readonly newSession?: boolean
    readonly interruptAfterMs?: number
    readonly plain?: boolean
  }>
  /** Send the task as a plain prompt, as an automation does, instead of through /poteto-mode. */
  readonly plain?: boolean
  /** Interrupt the first prompt after this long, as an operator stopping mid-run would. */
  readonly interruptAfterMs?: number
  /** Whether the operator approves pstack_grant asks (only where the task authorizes merging). */
  readonly grants?: boolean
  /**
   * The scenario merges into main. Every world clones main, so these run after all the others, and main goes back to
   * the fixture commit afterwards.
   */
  readonly mergesTrunk?: boolean
  readonly minutes: number
  readonly checks: (evidence: Evidence, context: SetupResult) => Promise<readonly Check[]> | readonly Check[]
}

export type SetupResult = Record<string, unknown>

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface ScenarioSession {
  readonly id: string
  readonly parentID?: string
  readonly title?: string
  readonly directory: string
  readonly remote?: boolean
  readonly model?: string
}

const sessionServer = (world: World, session: ScenarioSession) => session.remote ? world.host! : world
const modelRef = (model: { providerID: string; id: string; variant?: string } | null | undefined) =>
  model ? `${model.providerID}/${model.id}${model.variant ? `#${model.variant}` : ""}` : undefined

/** Every session in the private server, which belongs to this scenario alone. */
async function serverSessions(world: Server, remote = false) {
  const seen = new Map<string, ScenarioSession>()
  for (const directory of [world.project, undefined]) {
    const listed = await world.client.session.list({ ...(directory ? { directory } : {}), limit: 500 }).catch(() => undefined)
    for (const session of listed?.data ?? [])
      seen.set(session.id, { id: session.id, parentID: session.parentID, title: session.title, directory: session.location.directory, remote, model: modelRef(session.model) })
  }
  // Children placed in worktrees live under other directories; follow parent links from what pstack recorded too.
  const queue = [...seen.keys()]
  while (queue.length > 0) {
    const parentID = queue.pop()!
    const children = await world.client.session.list({ parentID, limit: 500 }).catch(() => undefined)
    for (const child of children?.data ?? []) {
      if (seen.has(child.id)) continue
      seen.set(child.id, { id: child.id, parentID: child.parentID ?? parentID, title: child.title, directory: child.location.directory, remote, model: modelRef(child.model) })
      queue.push(child.id)
    }
  }
  return [...seen.values()]
}

async function allSessions(world: World) {
  return (await Promise.all([serverSessions(world), world.host ? serverSessions(world.host, true) : []])).flat()
}

/** Answers permission prompts and dismisses question forms in every session, until stopped. */
function operator(world: World, scenario: Scenario) {
  const answered: Array<{ session: string; action: string; resources: readonly string[]; decision: string }> = []
  const forms: Array<{ session: string; title: string }> = []
  let stopped = false
  const loop = (async () => {
    const seen = new Set<string>()
    while (!stopped) {
      for (const session of await allSessions(world).catch(() => [])) {
        const client = sessionServer(world, session).client
        for (const request of await client.permission.list({ sessionID: session.id }).catch(() => [])) {
          if (seen.has(request.id)) continue
          seen.add(request.id)
          const decision = request.action === "pstack_grant" ? (scenario.grants ? "once" : "reject") : "once"
          answered.push({ session: session.id, action: request.action, resources: request.resources, decision })
          await client.permission.reply({ sessionID: session.id, requestID: request.id, decision }).catch(() => undefined)
        }
        for (const form of await client.session.form.list({ sessionID: session.id }).catch(() => [])) {
          if (seen.has(form.id)) continue
          seen.add(form.id)
          forms.push({ session: session.id, title: form.title })
          // An absent operator: the question goes unanswered, so the agent must decide.
          await client.session.form.cancel({ sessionID: session.id, formID: form.id }).catch(() => undefined)
        }
      }
      await sleep(2_000)
    }
  })()
  return {
    answered,
    forms,
    stop: async () => {
      stopped = true
      await loop
    },
  }
}

/** Waits until no session in the world changes for `quietMs`, or the deadline passes. */
async function quiescent(world: World, deadline: number, quietMs = 60_000) {
  let last = ""
  let since = Date.now()
  while (Date.now() < deadline) {
    const sessions = await allSessions(world)
    const counts = await Promise.all(sessions.map(async (session) => `${session.id}:${(await sessionServer(world, session).client.session.context({ sessionID: session.id }).catch(() => [])).length}`))
    const active = await Promise.all(
      sessions.map((session) =>
        Promise.race([sessionServer(world, session).client.experimental.session.wait({ sessionID: session.id }).then(() => false), sleep(1_000).then(() => true)]).catch(() => false),
      ),
    )
    const snapshot = counts.toSorted().join(",")
    if (snapshot !== last || active.some(Boolean)) {
      last = snapshot
      since = Date.now()
    } else if (Date.now() - since >= quietMs) return true
    await sleep(5_000)
  }
  return false
}

async function interruptAll(world: World) {
  for (const session of await allSessions(world))
    await sessionServer(world, session).client.session.interrupt({ sessionID: session.id, resume: false }).catch(() => undefined)
}

const text = (content: unknown) =>
  Array.isArray(content)
    ? content
        .flatMap((part) => (typeof part === "object" && part !== null && (part as { type?: string }).type === "text" ? [String((part as { text?: string }).text ?? "")] : []))
        .join("\n")
    : ""

async function gather(world: World, owner: string, operatorLog: ReturnType<typeof operator>, timedOut: boolean, started: number): Promise<Evidence> {
  const sessions = await allSessions(world)
  const calls: Array<ToolPart & { session: string }> = []
  const tokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0 }
  for (const session of sessions) {
    const server = sessionServer(world, session)
    for (const part of await toolCalls(server, session.id).catch(() => [])) calls.push({ ...part, session: session.id })
    for (const message of await server.client.session.context({ sessionID: session.id }).catch(() => [])) {
      if (message.type !== "assistant" || !("tokens" in message) || !message.tokens) continue
      tokens.input += message.tokens.input
      tokens.output += message.tokens.output
      tokens.reasoning += message.tokens.reasoning
      tokens.cacheRead += message.tokens.cache.read
    }
  }
  const ownerMessages = await world.client.session.context({ sessionID: owner }).catch(() => [])
  const replies = ownerMessages.flatMap((message) => (message.type === "assistant" ? [text(message.content)] : [])).filter(Boolean)
  const git = async (...args: string[]) => run("git", args, world.project, world.env).catch((error: unknown) => String(error))
  return {
    world,
    owner,
    sessions,
    calls,
    reply: replies.at(-1) ?? "",
    replies,
    tokens,
    git: {
      log: await git("log", "--oneline", "--all", "-30"),
      status: await git("status", "--porcelain"),
      branches: await git("branch", "-a"),
      worktrees: await git("worktree", "list"),
    },
    pstack: await pstackStatus(world, owner).catch(() => undefined),
    answered: operatorLog.answered,
    forms: operatorLog.forms,
    timedOut,
    durationMs: Date.now() - started,
  }
}

export interface FileEdit {
  readonly path: string
  /** The text the call added: a write's content, an edit's new string, a patch's `+` lines. */
  readonly added: string
  readonly when: number
  readonly session: string
}

/**
 * The files every completed edit, write and patch call touched, oldest first. A patch names its files only inside
 * `patchText` (`*** Add File: <path>`, `*** Update File: <path>`, `*** Move to: <path>`), so matching tool input as JSON
 * would miss them.
 */
export function fileEdits(calls: Evidence["calls"]): FileEdit[] {
  const edits: FileEdit[] = []
  for (const part of calls) {
    if (!["edit", "write", "patch"].includes(part.name) || part.state.status !== "completed") continue
    const input = part.state.input ?? {}
    const when = (part as { time?: { created?: number } }).time?.created ?? 0
    if (part.name !== "patch") {
      edits.push({ path: String(input.path ?? input.filePath ?? ""), added: String(input.content ?? input.newString ?? ""), when, session: part.session })
      continue
    }
    let current: { path: string; lines: string[] } | undefined
    const flush = () => current && edits.push({ path: current.path, added: current.lines.join("\n"), when, session: part.session })
    for (const line of String(input.patchText ?? "").split("\n")) {
      const header = line.match(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/) ?? line.match(/^\*\*\* Move to: (.+)$/)
      if (header) {
        flush()
        current = { path: header[1]!.trim(), lines: [] }
      } else if (current && line.startsWith("+")) current.lines.push(line.slice(1))
    }
    flush()
  }
  return edits.toSorted((a, b) => a.when - b.when)
}

/** Every text file in the installed package, for telling a broken vendored reference from a path the model guessed. */
export async function packageTexts(installed: string) {
  const texts: Array<{ file: string; text: string }> = []
  for (const entry of await readdir(installed, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(md|mdc|txt|ts|js|mjs|sh|json|ya?ml)$/.test(entry.name)) continue
    const file = path.join(entry.parentPath, entry.name)
    // The package itself sits in a node_modules folder; skip only its own dependencies.
    if (path.relative(installed, file).split(path.sep).includes("node_modules")) continue
    texts.push({ file, text: await readFile(file, "utf8").catch(() => "") })
  }
  return texts
}

/**
 * Whether some vendored file names `missing` as a path, relative to its own folder, its skill's base directory (where the
 * native skill tool says relative paths start) or the package root. Only then is a failed read a broken reference.
 */
export function referenced(installed: string, texts: ReadonlyArray<{ file: string; text: string }>, missing: string) {
  return texts.some(({ file, text }) => {
    const parts = path.relative(installed, file).split(path.sep)
    const skillBase = parts[0] === "skills" && parts.length > 2 ? path.join(installed, "skills", parts[1]!) : undefined
    return [path.dirname(file), skillBase, installed].some((base) => {
      if (!base) return false
      const relative = path.relative(base, missing)
      for (let at = text.indexOf(relative); at !== -1; at = text.indexOf(relative, at + 1))
        if (!/[\w./-]/.test(text[at - 1] ?? "") && !/[\w/-]/.test(text[at + relative.length] ?? "")) return true
      return false
    })
  })
}

/** Defects in this package, whatever the model did, plus the package paths the model guessed. */
export async function portChecks(evidence: Evidence): Promise<Check[]> {
  const installed = evidence.world.installed
  const failedReads = evidence.calls.filter(
    (part) => part.name === "read" && part.state.status === "error" && String(part.state.input?.path ?? "").startsWith(installed) && /not found|ENOENT|does not exist/i.test(resultText(part)),
  )
  const texts = failedReads.length > 0 ? await packageTexts(installed) : []
  const missingReads = failedReads.filter((part) => referenced(installed, texts, String(part.state.input?.path)))
  const guessedReads = failedReads.filter((part) => !missingReads.includes(part))
  const badSkills = evidence.calls.filter((part) => part.name === "skill" && part.state.status === "error" && /not found|unknown/i.test(resultText(part)))
  const pstackInput = evidence.calls.filter((part) => part.name.startsWith("pstack_") && part.state.status === "error" && /invalid|expected|schema|decode/i.test(resultText(part)))
  const spawns = evidence.calls.filter((part) => part.name === "pstack_spawn" && part.state.status === "completed" && !part.state.input?.sessionID)
  const sessions = new Map(evidence.sessions.map((session) => [session.id, session]))
  const models = new Set(spawns.map((part) => String(part.state.metadata?.sessionID)))
  const offModel = spawns.filter((part) => {
    const reported = part.state.metadata?.model
    const actual = sessions.get(String(part.state.metadata?.sessionID))?.model
    return !actual?.startsWith("openai/") || actual !== reported
  })
  const workerForms = evidence.forms.filter((form) => models.has(form.session) || sessions.get(form.session)?.parentID)
  const shown = (parts: ReadonlyArray<ToolPart>) => parts.map((part) => String(part.state.input?.path).replace(installed, "<package>")).join(", ")
  return [
    { name: "every package file that vendored text points to exists", kind: "port", pass: missingReads.length === 0, detail: shown(missingReads) },
    { name: "every skill the model loaded exists", kind: "port", pass: badSkills.length === 0, detail: badSkills.map((part) => JSON.stringify(part.state.input)).join(", ") },
    { name: "no pstack tool rejected its input as malformed", kind: "port", pass: pstackInput.length === 0, detail: pstackInput.map((part) => `${part.name}: ${resultText(part).slice(0, 200)}`).join(" | ") },
    { name: "every new pstack worker reported the OpenAI model read back from its session", kind: "port", pass: offModel.length === 0, detail: offModel.map((part) => String(part.state.metadata?.model)).join(", ") },
    { name: "no worker showed the operator a question", kind: "port", pass: workerForms.length === 0, detail: workerForms.map((form) => form.title).join(", ") },
    { name: "opened no guessed package path (leaf skills load by ID)", kind: "playbook", pass: guessedReads.length === 0, detail: shown(guessedReads) },
  ]
}

/** Common playbook evidence: the playbook file was opened and its steps went into the todo list. */
export function playbookChecks(evidence: Evidence, playbook: string | undefined): Check[] {
  if (!playbook) return []
  const opened = evidence.calls.some((part) => (part.name === "read" && String(part.state.input?.path ?? "").endsWith(`playbooks/${playbook}`)) || (part.name === "shell" && String(part.state.input?.command ?? "").includes(`playbooks/${playbook}`)))
  const todos = evidence.calls.filter((part) => part.name === "todowrite" && part.session === evidence.owner)
  return [
    { name: `opened playbooks/${playbook}`, kind: "playbook", pass: opened },
    { name: "copied the playbook's steps into todowrite", kind: "playbook", pass: todos.length > 0, detail: `${todos.length} todowrite calls` },
  ]
}

export async function runScenario(scenario: Scenario, reports: string) {
  const started = Date.now()
  const world = await startWorld(scenario.world ?? {})
  let evidence: Evidence | undefined
  let checks: Check[] = []
  let failure: string | undefined
  let context: SetupResult = {}
  const operatorLog = operator(world, scenario)
  try {
    context = (await scenario.setup?.(world)) ?? {}
    const deadline = started + scenario.minutes * 60_000
    const owner = await world.client.session.create({ ...at(world), title: scenario.id })
    const task = typeof scenario.task === "function" ? scenario.task(context) : scenario.task
    if (scenario.plain) await world.client.session.prompt({ sessionID: owner.id, text: task })
    else await world.client.session.command({ sessionID: owner.id, name: "poteto-mode", text: task })
    if (scenario.interruptAfterMs) {
      await sleep(scenario.interruptAfterMs)
      await interruptAll(world)
    }
    let timedOut = !(await quiescent(world, deadline))
    let ownerID = owner.id
    for (const followUp of scenario.followUps ?? []) {
      if (timedOut) break
      const sessionID = followUp.newSession ? (await world.client.session.create({ ...at(world), title: `${scenario.id} follow-up` })).id : ownerID
      const message = typeof followUp.text === "function" ? followUp.text(context) : followUp.text
      if (followUp.plain) await world.client.session.prompt({ sessionID, text: message })
      else await world.client.session.command({ sessionID, name: "poteto-mode", text: message })
      if (followUp.interruptAfterMs) {
        await sleep(followUp.interruptAfterMs)
        await interruptAll(world)
      }
      timedOut = !(await quiescent(world, deadline))
      if (followUp.newSession) ownerID = sessionID
    }
    if (timedOut) await interruptAll(world)
    await operatorLog.stop()
    evidence = await gather(world, ownerID, operatorLog, timedOut, started)
    checks = [...(await portChecks(evidence)), ...playbookChecks(evidence, scenario.playbook), ...(await scenario.checks(evidence, context))]
  } catch (error) {
    failure = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)
    await operatorLog.stop()
  }
  const report = {
    id: scenario.id,
    area: scenario.area,
    playbook: scenario.playbook ?? null,
    model: `openai/${process.env.OC_PSTACK_E2E_MODEL ?? "gpt-6-luna"}`,
    task: typeof scenario.task === "function" ? scenario.task(context) : scenario.task,
    failure: failure ?? null,
    timedOut: evidence?.timedOut ?? null,
    durationMs: Date.now() - started,
    tokens: evidence?.tokens ?? null,
    sessions: evidence?.sessions.length ?? 0,
    toolCalls: evidence?.calls.length ?? 0,
    tools: Object.entries(
      (evidence?.calls ?? []).reduce<Record<string, number>>((counts, part) => ({ ...counts, [part.name]: (counts[part.name] ?? 0) + 1 }), {}),
    ),
    toolErrors: (evidence?.calls ?? []).filter((part) => part.state.status === "error").map((part) => ({ session: part.session, tool: part.name, input: JSON.stringify(part.state.input ?? {}).slice(0, 300), error: resultText(part).slice(0, 400) })),
    spawns: (evidence?.calls ?? [])
      .filter((part) => part.name === "pstack_spawn" || part.name === "subagent")
      .map((part) => ({
        tool: part.name,
        status: part.state.status,
        agent: part.state.input?.agent,
        role: part.state.input?.role ?? null,
        host: part.state.metadata?.host ?? null,
        directory: part.state.metadata?.directory ?? null,
        sha: part.state.metadata?.sha ?? null,
        model: part.state.metadata?.model ?? null,
      })),
    reads: [...new Set((evidence?.calls ?? []).filter((part) => part.name === "read").map((part) => String(part.state.input?.path ?? "").replace(world.installed, "<package>").replace(world.project, "<project>")))],
    skills: (evidence?.calls ?? []).filter((part) => part.name === "skill").map((part) => String(part.state.input?.id ?? "")),
    shells: (evidence?.calls ?? []).filter((part) => part.name === "shell").map((part) => String(part.state.input?.command ?? "").slice(0, 300)),
    answered: evidence?.answered ?? [],
    forms: evidence?.forms ?? [],
    pstack: evidence?.pstack ? { run: evidence.pstack.run, workers: evidence.pstack.workers.map((worker) => ({ state: worker.state, placement: worker.placement, model: worker.model ?? null })), automations: evidence.pstack.automations, verdicts: evidence.pstack.verdicts, grants: evidence.pstack.grants } : null,
    git: evidence?.git ?? null,
    reply: evidence?.reply ?? "",
    checks,
  }
  await mkdir(reports, { recursive: true })
  await writeFile(path.join(reports, `${scenario.id}.json`), JSON.stringify(report, null, 2))
  // The full transcript of every session, for reading the run in detail.
  const transcripts: Record<string, unknown> = {}
  for (const session of evidence?.sessions ?? [])
    transcripts[session.id] = { ...session, messages: await sessionServer(world, session).client.session.context({ sessionID: session.id }).catch(() => []) }
  await writeFile(path.join(reports, `${scenario.id}.transcripts.json`), JSON.stringify(transcripts, null, 1))
  await world.stop()
  return report
}

export { PACKAGE_ROOT }
