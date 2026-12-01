/**
 * oc-pstack: the native OpenCode V2 server part of pstack (spec sections 3 and 4).
 *
 * Setup registers the vendored skills, agents and commands, the pstack tools, the session and permission hooks and
 * the status RPC, subscribes to the server's event stream, and reconciles stored runs, workers and automations in
 * the background. OpenCode replays transforms on reload; it does not rerun setup. Unloading disposes every
 * registration, and the returned cleanup aborts the event subscription and remote watches.
 */
import { Plugin } from "@opencode/plugin"
import { Authorization } from "./authorization.js"
import { Continuation } from "./continuation.js"
import { ModeController } from "./mode.js"
import { catalogFrom, type ModelRef, readRoleFile, registerModelsTool, resolveRole, roleFilePath } from "./models.js"
import {
  type CommandSpec,
  describeCollisions,
  findCollisions,
  loadAgents,
  loadSkills,
  registerAgents,
  registerCommands,
  registerSkills,
  skillCommand,
} from "./resources.js"
import { PstackRpc } from "./rpc.js"
import { OPEN_STATUSES, registerRunTool, type RunRecord, RunStore } from "./run-state.js"
import { parseWorkerOptions, Workers } from "./workers.js"

const WATCHED = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.deleted",
  "model.updated",
] as const

const HOLD_NOTICE = (run: RunRecord) =>
  `The operator put pstack run ${run.id} on ${run.status === "stopped" ? "stop" : "hold"}${run.reason ? ` (${run.reason})` : ""}. Make zero writes from now on: no edits, commits, pushes, merges or spawns. Report where you stand, keep your brief, and wait for the operator to release the run.`

export default Plugin.define({
  id: "oc-pstack",
  async setup(ctx) {
    const store = new RunStore(ctx.storage)
    const [skills, agents] = await Promise.all([loadSkills(), loadAgents()])
    const potetoMode = skills.find((skill) => skill.id === "poteto-mode")
    if (!potetoMode) throw new Error("oc-pstack is missing skills/poteto-mode/SKILL.md")
    const pstackSkills = new Set(skills.map((skill) => skill.id))
    const options = parseWorkerOptions(ctx.options)

    // ---- role models for agent profiles: poteto-agent defaults to the code role's model, as upstream's does
    let agentModels = new Map<string, ModelRef>()
    const refreshAgentModels = async () => {
      const [roleFile, models] = await Promise.all([readRoleFile(roleFilePath()), ctx.model.list().catch(() => undefined)])
      if (!models) return
      const catalog = catalogFrom(models.data)
      const next = new Map<string, ModelRef>()
      if (agents.some((agent) => agent.id === "poteto-agent")) {
        const resolved = resolveRole({ role: "feature, refactoring", roleFile, catalog })
        if (resolved.ref) next.set("poteto-agent", resolved.ref)
      }
      const changed = next.size !== agentModels.size || [...next].some(([id, ref]) => JSON.stringify(agentModels.get(id)) !== JSON.stringify(ref))
      agentModels = next
      if (changed) await ctx.agent.reload()
    }

    // ---- state and controllers
    const continuation = new Continuation(ctx, store)
    const authorization = new Authorization(ctx, store)
    const modelsText = async () => {
      const roleFile = await readRoleFile(roleFilePath())
      if (!roleFile.exists)
        return `No pstack role file exists at ${roleFile.path}, so every role uses its skill default until /setup-pstack writes one. pstack_spawn resolves a role to a model on this server when you pass role.`
      const lines = Object.entries(roleFile.roles).map(([role, values]) => `${role}: ${values!.join(", ")}`)
      return [
        `pstack role models, from ${roleFile.path} (revision ${roleFile.revision}${roleFile.budget ? `, budget ${roleFile.budget}` : ""}). These lines override the skill defaults. A role with no line keeps its default. pstack_spawn resolves a role to a model on this server when you pass role.`,
        ...lines,
      ].join("\n")
    }
    const mode = new ModeController(ctx, {
      store,
      skill: potetoMode,
      modelsText,
      onRunClosed: (run) => continuation.disarm(run, `run ${run.status}`),
    })
    const ensureRun = async (sessionID: string) => {
      const run = await store.createRun(sessionID)
      const current = await store.getMode(sessionID)
      await store.putMode(sessionID, { mode: current?.mode ?? null, runID: run.id })
      await mode.ensureModelsEntry(sessionID).catch(() => undefined)
      return run
    }
    const workers = new Workers(ctx, { store, options, ensureRun })

    // ---- resources
    await registerSkills(ctx, skills)
    await registerAgents(ctx, agents, (agent) => agentModels.get(agent.id))
    // `/poteto-mode` has its own executor. Every other skill, `/setup-pstack` included, gets the slash command Cursor
    // gives it, which admits the arguments with the skill attached.
    const existingCommands = new Set((await ctx.command.list()).data.map((command) => command.name))
    const commands: CommandSpec[] = [mode.command(), ...skills.filter((skill) => skill.id !== potetoMode.id).map((skill) => skillCommand(ctx, skill))]
    await registerCommands(ctx, commands, existingCommands)
    // Collisions are read from the final registries at the caller's location, after every source's transform ran.
    const collisionsAt = async (sessionID?: string) => {
      const directory = sessionID ? (await ctx.session.get({ sessionID }).catch(() => undefined))?.location.directory : undefined
      return findCollisions(ctx, { skills, agents, commands }, directory)
    }

    // ---- tools
    await workers.registerTool()
    await registerRunTool(ctx, store, {
      opened: (run) => mode.ensureModelsEntry(run.sessionID),
      closed: async (run) => {
        await continuation.disarm(run, `run ${run.status}`)
        if (!OPEN_STATUSES.has(run.status)) await mode.endRun(run)
      },
      held: async (run) => {
        await store.revokeGrants(run.id)
        for (const worker of await store.listWorkers(run.id)) {
          if (worker.host || !["running", "idle", "placed"].includes(worker.state)) continue
          await ctx.session.synthetic({ sessionID: worker.id, text: HOLD_NOTICE(run), description: "pstack: hold" }).catch(() => undefined)
        }
      },
      recordAutomation: (run, automationID, purpose) => continuation.record(run, automationID, purpose),
      disarmAutomation: (run, automationID, reason) => continuation.disarmOne(run, automationID, reason),
      forget: (sessionID) => authorization.forget(sessionID),
    })
    await registerModelsTool(ctx, {
      written: async () => {
        await refreshAgentModels()
        await mode.refreshModelsEntries()
      },
      notes: async (sessionID) => describeCollisions(await collisionsAt(sessionID)),
    })
    await authorization.registerGrantTool()

    // ---- hooks
    await ctx.session.hook("experimental.idle", (event) => continuation.idle(event.sessionID, event.background))
    await ctx.session.hook("context", (event) => mode.contextHook(event))
    await ctx.session.hook("fork", (event) => mode.forkHook(event.sessionID))
    await ctx.session.hook("prompt", async (event) => {
      if (event.prompt.skills?.some((skill) => pstackSkills.has(skill.id))) await mode.ensureModelsEntry(event.sessionID)
    })
    await ctx.tool.hook("execute.after", async (event) => {
      if (event.tool !== "skill" || event.status !== "completed") return
      const id = typeof event.input === "object" && event.input !== null ? (event.input as { id?: unknown }).id : undefined
      if (typeof id === "string" && pstackSkills.has(id)) await mode.ensureModelsEntry(event.sessionID)
    })
    await ctx.permission.hook("evaluate", (event) => authorization.evaluate(event))

    // ---- read-only status
    await ctx.rpc.register(PstackRpc, {
      status: async (input) => {
        const { sessionID } = input as { sessionID: string }
        const record = await store.getMode(sessionID)
        const run = await store.runForSession(ctx, sessionID)
        const [runWorkers, automations, verdicts, grants, collisions] = await Promise.all([
          run ? store.listWorkers(run.id) : [],
          run ? store.listAutomations(run.id) : [],
          run ? store.listVerdicts(run.id) : [],
          run ? store.getGrants(run.id) : { grants: [] },
          collisionsAt(sessionID),
        ])
        return JSON.parse(
          JSON.stringify({
            mode: record ?? null,
            run: run ?? null,
            workers: runWorkers,
            automations,
            verdicts,
            grants: grants.grants,
            collisions,
          }),
        )
      },
    })

    // ---- events: worker lifecycle, relays for unlinked workers, deleted sessions, catalog changes
    const controller = new AbortController()
    void (async () => {
      for await (const event of ctx.event.subscribe({ types: [...WATCHED], signal: controller.signal })) {
        try {
          if (event.type === "model.updated") {
            await refreshAgentModels()
            continue
          }
          await workers.onEvent(event)
          if (event.type === "session.deleted") {
            await continuation.sessionDeleted(event.data.sessionID)
            authorization.forget(event.data.sessionID)
          }
        } catch (error) {
          console.warn("oc-pstack: event handling failed", event.type, error)
        }
      }
    })().catch((error: unknown) => {
      if (!controller.signal.aborted) console.warn("oc-pstack: event subscription ended", error)
    })

    // ---- reconcile what an earlier process left: gone sessions, missing automations, remote watches
    void (async () => {
      await refreshAgentModels()
      const runs = await continuation.reconcile()
      await workers.reconcile(runs.filter((run) => OPEN_STATUSES.has(run.status)))
      const collisions = describeCollisions(await collisionsAt())
      if (collisions.length > 0) console.warn(`oc-pstack: ${collisions.join("; ")}`)
    })().catch((error: unknown) => console.warn("oc-pstack: reconciliation failed", error))

    return () => {
      controller.abort()
      workers.dispose()
    }
  },
})
