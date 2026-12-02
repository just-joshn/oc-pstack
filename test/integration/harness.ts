/**
 * Starts a private OpenCode server for one test file: its own HOME and XDG directories, a throwaway git project, and
 * a loopback port. The plugin is installed the way the README says, in the (isolated) global opencode.jsonc, so every
 * location, worktrees included, loads it. By default the only provider is a local scripted endpoint. The opt-in
 * end-to-end runner can select a live model explicitly. Nothing touches the user's real OpenCode setup.
 */
import { type ChildProcess, spawn } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { OpenCode } from "@opencode/client"
import { type ScriptedModel, scriptedProvider, startScriptedModel } from "./scripted-model.js"

/** The repository: tests, fixtures, scripts and the design live here. */
export const REPO_ROOT = path.resolve(import.meta.dir, "..", "..")
/** The opencode-pstack plugin package. */
export const PACKAGE_ROOT = path.join(REPO_ROOT, "plugins", "pstack")

export type Client = ReturnType<typeof OpenCode.make>

export interface Server {
  readonly root: string
  readonly home: string
  readonly project: string
  readonly configFile: string
  readonly env: Record<string, string>
  readonly client: Client
  readonly baseUrl: string
  readonly password: string
  readonly model: ScriptedModel
  readonly logs: () => string
  /** Stops the server process but keeps its directories, so `restart` can bring the same state back. */
  readonly kill: () => Promise<void>
  readonly restart: () => Promise<Server>
  readonly stop: () => Promise<void>
}

async function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      server.close(() =>
        typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port")),
      )
    })
  })
}

export async function run(command: string, args: string[], cwd: string, env: Record<string, string>) {
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] })
  let output = ""
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()))
  child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()))
  const code = await new Promise<number | null>((resolve) => child.on("exit", resolve))
  if (code !== 0) throw new Error(`${command} ${args.join(" ")} exited ${code}: ${output}`)
  return output.trim()
}

export interface StartOptions {
  /** The plugin entry in `plugins`: a path, or an object with options. Defaults to this checkout. */
  readonly plugin?: unknown
  readonly experimental?: Record<string, unknown>
  /** Extra top-level config, merged over the defaults. */
  readonly config?: Record<string, unknown>
  /** Files to write under the isolated home before the server starts, such as the role file. */
  readonly homeFiles?: Record<string, string>
  /** Files committed into the project before the server starts, such as a project skill that collides. */
  readonly projectFiles?: Record<string, string>
  /** Extra variables for the server process, given the fixture's root folder. */
  readonly env?: (root: string) => Record<string, string>
  /** Opt-in live model for end-to-end tests. Otherwise the server uses only the local scripted provider. */
  readonly model?: string
  /**
   * Run the server as the environment's own background service (`opencode service start`) instead of `opencode serve`,
   * the way a desktop install runs it, so `opencode api` in a model's shell reaches the session's own server.
   */
  readonly service?: boolean
  /** Extra global git configuration, given the fixture's root folder, such as a scoped credential helper. */
  readonly gitconfig?: (root: string) => string
  /** Clone this repository URL as the project instead of starting an empty one. */
  readonly clone?: string
  /** Runs once the fixture's root folder exists, before any git command, such as to write helper scripts. */
  readonly prepare?: (root: string) => Promise<void>
}

interface Prepared {
  readonly root: string
  readonly home: string
  readonly project: string
  readonly configFile: string
  readonly env: Record<string, string>
  readonly model: ScriptedModel
  readonly service: boolean
}

async function prepare(options: StartOptions): Promise<Prepared> {
  // OpenCode discovers skills and config in every ancestor of a project, so a fixture under the real home would read
  // the user's own `.claude`, `.agents` and `.opencode` folders. The fixture must live outside it.
  const base = await realpath(process.env.OC_PSTACK_TEST_TMP ?? tmpdir())
  const realHome = await realpath(homedir())
  if (base === realHome || base.startsWith(`${realHome}${path.sep}`))
    throw new Error(
      `OC_PSTACK_TEST_TMP (${base}) is inside the real home directory; use a directory outside ${realHome}.`,
    )
  // macOS tmpdir() sits behind a symlink, and OpenCode reports canonical paths.
  const root = await realpath(await mkdtemp(path.join(base, "oc-pstack-it-")))
  await options.prepare?.(root)
  const home = path.join(root, "home")
  const project = path.join(root, "project")
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    TMPDIR: path.join(root, "tmp"),
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
    GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    ...options.env?.(root),
  }
  for (const directory of [
    env.XDG_CONFIG_HOME!,
    env.XDG_DATA_HOME!,
    env.XDG_STATE_HOME!,
    env.XDG_CACHE_HOME!,
    env.TMPDIR!,
    project,
  ])
    await mkdir(directory, { recursive: true })
  await writeFile(env.GIT_CONFIG_GLOBAL!, `[init]\n\tdefaultBranch = main\n${options.gitconfig?.(root) ?? ""}`)
  for (const [file, content] of Object.entries(options.homeFiles ?? {})) {
    await mkdir(path.dirname(path.join(home, file)), { recursive: true })
    await writeFile(path.join(home, file), content)
  }
  if (options.clone) {
    await rm(project, { recursive: true, force: true })
    await run("git", ["clone", "-q", options.clone, project], root, env)
  } else {
    await run("git", ["init", "-q", "-b", "main"], project, env)
    await writeFile(path.join(project, "README.md"), "fixture\n")
  }
  for (const [file, content] of Object.entries(options.projectFiles ?? {})) {
    await mkdir(path.dirname(path.join(project, file)), { recursive: true })
    await writeFile(path.join(project, file), content)
  }
  if (!options.clone || Object.keys(options.projectFiles ?? {}).length > 0) {
    await run("git", ["add", "."], project, env)
    await run("git", ["commit", "-q", "-m", options.clone ? "fixture files" : "init"], project, env)
  }
  const model = await startScriptedModel()
  const provider = options.model?.split("/", 1)[0] ?? "scripted"
  const configFile = path.join(env.XDG_CONFIG_HOME!, "opencode", "opencode.jsonc")
  await mkdir(path.dirname(configFile), { recursive: true })
  await writeFile(
    configFile,
    JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        plugins: [options.plugin ?? PACKAGE_ROOT],
        model: options.model ?? "scripted/test",
        ...(options.model ? {} : { providers: scriptedProvider(model.baseURL) }),
        policies: [
          { action: "provider.use", resource: "*", effect: "deny" },
          { action: "provider.use", resource: provider, effect: "allow" },
        ],
        experimental: { todo: true, subagent_depth: 2, ...options.experimental },
        ...options.config,
      },
      null,
      2,
    ),
  )
  return { root, home, project, configFile, env, model, service: options.service ?? false }
}

async function launchService(prepared: Prepared): Promise<Server> {
  const port = await freePort()
  await run("opencode", ["service", "set", "port", String(port)], prepared.project, prepared.env)
  await run("opencode", ["service", "start"], prepared.project, prepared.env)
  const state = JSON.parse(
    await readFile(path.join(prepared.env.XDG_STATE_HOME!, "opencode", "service.json"), "utf8"),
  ) as { url: string; password: string; pid: number }
  const client = OpenCode.make({
    baseUrl: state.url,
    headers: { authorization: `Basic ${btoa(`opencode:${state.password}`)}` },
  })
  const stopService = async () => {
    await run("opencode", ["service", "stop"], prepared.project, prepared.env).catch(() => undefined)
    // A service that does not stop in time is ended by its process ID, so no daemon outlives the test.
    try {
      process.kill(state.pid, 0)
      process.kill(state.pid, "SIGTERM")
    } catch {
      // The service already exited.
    }
  }
  const logs = () => {
    try {
      const directory = path.join(prepared.env.XDG_DATA_HOME!, "opencode", "log")
      return readdirSync(directory)
        .map((file) => readFileSync(path.join(directory, file), "utf8"))
        .join("\n")
    } catch {
      return ""
    }
  }
  const server: Server = {
    ...prepared,
    client,
    baseUrl: state.url,
    password: state.password,
    logs,
    kill: stopService,
    restart: async () => {
      await stopService()
      return launchService(prepared)
    },
    stop: async () => {
      await stopService()
      await prepared.model.close()
      if (process.env.OC_PSTACK_KEEP_TMP !== "1") await rm(prepared.root, { recursive: true, force: true })
    },
  }
  return server
}

async function launch(prepared: Prepared): Promise<Server> {
  if (prepared.service) return launchService(prepared)
  const port = await freePort()
  let output = ""
  const child: ChildProcess = spawn(
    "opencode",
    ["serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs"],
    {
      cwd: prepared.project,
      env: prepared.env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  )
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()))
  child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()))
  const exited = new Promise<void>((resolve) => child.on("exit", () => resolve()))
  const password = await new Promise<string>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 60_000)
    const check = () => {
      const match = /server password (\S+)/.exec(output)
      if (match) {
        clearTimeout(deadline)
        resolve(match[1]!)
      } else setTimeout(check, 100)
    }
    check()
    child.on("exit", (code) => reject(new Error(`server exited ${code}:\n${output}`)))
  })
  const baseUrl = `http://127.0.0.1:${port}`
  const client = OpenCode.make({ baseUrl, headers: { authorization: `Basic ${btoa(`opencode:${password}`)}` } })
  const kill = async () => {
    if (child.exitCode === null) child.kill("SIGTERM")
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5_000))])
  }
  const server: Server = {
    ...prepared,
    client,
    baseUrl,
    password,
    logs: () => output,
    kill,
    restart: async () => {
      await kill()
      return launch(prepared)
    },
    stop: async () => {
      await kill()
      await prepared.model.close()
      if (process.env.OC_PSTACK_KEEP_TMP !== "1") await rm(prepared.root, { recursive: true, force: true })
    },
  }
  return server
}

export async function startServer(options: StartOptions = {}): Promise<Server> {
  return launch(await prepare(options))
}

/** Waits for a condition without a fixed sleep: checks until it holds or the timeout passes. */
export async function eventually<T>(check: () => Promise<T | undefined>, timeout = 30_000, interval = 200): Promise<T> {
  const deadline = Date.now() + timeout
  let last: unknown
  while (Date.now() < deadline) {
    try {
      const value = await check()
      if (value !== undefined) return value
    } catch (error) {
      last = error
    }
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  throw new Error(
    `condition not met within ${timeout}ms${last ? `: ${last instanceof Error ? last.message : String(last)}` : ""}`,
  )
}

export const at = (server: Server, directory = server.project) => ({ location: { directory } })

/** Sends a prompt and waits until the session's agent has finished with it. */
export async function promptAndWait(
  server: Server,
  sessionID: string,
  text: string,
  extra: Record<string, unknown> = {},
) {
  await server.client.session.prompt({ sessionID, text, ...extra })
  await server.client.experimental.session.wait({ sessionID })
}

/** The texts of every tool result and assistant reply in a session, in order. */
export async function transcript(server: Server, sessionID: string) {
  return server.client.session.context({ sessionID })
}

/** A `CALL` line for the scripted model. */
export const call = (tool: string, input: unknown) => `CALL ${tool} ${JSON.stringify(input)}`

export interface ToolPart {
  readonly type: "tool"
  readonly id: string
  readonly name: string
  readonly state: {
    readonly status: string
    readonly input?: Record<string, unknown>
    readonly content?: ReadonlyArray<{ readonly type: string; readonly text?: string }>
    readonly error?: unknown
    readonly metadata?: Record<string, unknown>
  }
}

/** Every tool call the session's assistant made, optionally only one tool's, in order. */
export async function toolCalls(server: Server, sessionID: string, name?: string): Promise<ToolPart[]> {
  const messages = await server.client.session.context({ sessionID })
  return messages.flatMap((message) =>
    message.type === "assistant"
      ? (message.content as unknown as ReadonlyArray<{ readonly type: string; readonly name?: string }>).filter(
          (part): part is ToolPart => part.type === "tool" && (name === undefined || part.name === name),
        )
      : [],
  )
}

/** A tool call's result text, with its error when it failed. */
export const resultText = (part: ToolPart) =>
  [
    ...(part.state.content ?? []).map((content) => content.text ?? ""),
    part.state.error === undefined ? "" : JSON.stringify(part.state.error),
  ]
    .filter(Boolean)
    .join("\n")

/** Every message's text in a session, by type, for counting deliveries. */
export async function texts(server: Server, sessionID: string) {
  const messages = await server.client.session.context({ sessionID })
  return messages.map((message) => ({
    type: message.type,
    text: "text" in message && typeof message.text === "string" ? message.text : JSON.stringify(message),
  }))
}

export type Decision = "once" | "always" | "reject"

/**
 * Sends a prompt and answers each permission request the session raises with `decide`, until the session is idle.
 * Returns every request it answered.
 */
export async function promptAnswering(
  server: Server,
  sessionID: string,
  text: string,
  decide: (request: { readonly action: string; readonly resources: readonly string[] }) => Decision,
  watch: readonly string[] = [],
) {
  await server.client.session.prompt({ sessionID, text })
  return answerUntilIdle(server, sessionID, decide, watch)
}

/** Answers permission requests in `sessionID` and any `watch` sessions until `sessionID` is idle. */
export async function answerUntilIdle(
  server: Server,
  sessionID: string,
  decide: (request: { readonly action: string; readonly resources: readonly string[] }) => Decision,
  watch: readonly string[] = [],
) {
  let done = false
  const waiting = server.client.experimental.session.wait({ sessionID }).finally(() => {
    done = true
  })
  const answered: Array<{
    readonly sessionID: string
    readonly action: string
    readonly resources: readonly string[]
    readonly decision: Decision
  }> = []
  const seen = new Set<string>()
  while (!done) {
    for (const target of [sessionID, ...watch]) {
      for (const request of await server.client.permission.list({ sessionID: target })) {
        if (seen.has(request.id)) continue
        seen.add(request.id)
        const decision = decide(request)
        answered.push({ sessionID: target, action: request.action, resources: request.resources, decision })
        await server.client.permission.reply({ sessionID: target, requestID: request.id, decision })
      }
    }
    await Promise.race([waiting.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 150))])
  }
  await waiting
  return answered
}

/** pstack's read-only status for a session, through the plugin's RPC. */
export async function pstackStatus(server: Server, sessionID: string, directory = server.project) {
  const { PstackRpc } = await import("../../plugins/pstack/src/rpc.js")
  // Plugin RPC is served per location. `opencode serve` defaults to the folder it started in, but a managed background
  // service's default location has no pstack instance, so the call names the session's location.
  return (await server.client.rpc(PstackRpc).status({ sessionID }, { location: { directory } })) as {
    mode: { mode: string | null; runID?: string } | null
    run: {
      id: string
      status: string
      reason?: string
      wake: { idle: boolean; round: number; quiet?: string }
      [key: string]: unknown
    } | null
    workers: Array<{
      id: string
      state: string
      placement: string
      model?: string
      directory?: string
      sha?: string
      linked: boolean
      [key: string]: unknown
    }>
    automations: Array<{ id: string; state: string; reason?: string; purpose: string }>
    verdicts: Array<{ result: string; patch: string; verifier: string }>
    grants: Array<{ action: string; items: string[]; revoked?: number; boot: string }>
    collisions: { skills: string[]; agents: string[]; commands: string[] }
  }
}

/**
 * Waits until every listed session is idle and stays unchanged for a short quiet period, so a background report that
 * wakes a parent after `wait` returned is included.
 */
export async function settle(server: Server, sessionIDs: readonly string[], quiet = 800, timeout = 60_000) {
  const deadline = Date.now() + timeout
  let last = ""
  while (Date.now() < deadline) {
    for (const sessionID of sessionIDs) await server.client.experimental.session.wait({ sessionID })
    const counts = await Promise.all(
      sessionIDs.map(async (sessionID) => (await server.client.session.context({ sessionID })).length),
    )
    const snapshot = counts.join(",")
    if (snapshot === last) return
    last = snapshot
    await new Promise((resolve) => setTimeout(resolve, quiet))
  }
  throw new Error(`sessions did not settle within ${timeout}ms`)
}

/** The model the session's latest assistant turn actually ran on, as `provider/model#variant`. */
export async function ranOn(server: Server, sessionID: string) {
  const messages = await server.client.session.context({ sessionID })
  const last = messages.filter((message) => message.type === "assistant").at(-1)
  if (!last || !("model" in last)) return undefined
  const model = last.model as { readonly providerID: string; readonly id: string; readonly variant?: string }
  return `${model.providerID}/${model.id}${model.variant ? `#${model.variant}` : ""}`
}
