import { Schema } from "effect"
import { canonicalPath } from "./models.js"
import type { Ctx, RunStore } from "./run-state.js"
import { isBusy, type Workers } from "./workers.js"

const HistoryInput = Schema.Struct({
  action: Schema.Literals(["list", "context", "worktrees"]),
  sessionID: Schema.optionalKey(Schema.String).annotate({
    description:
      "For context: a session in the requested directory or a known worker of this run or a prior run in that directory.",
  }),
  directory: Schema.optionalKey(Schema.String).annotate({
    description: "For list/context: an exact directory returned by worktrees. Defaults to the caller's location.",
  }),
  search: Schema.optionalKey(Schema.String).annotate({ description: "For list: filter the scoped sessions by title." }),
})

export function registerHistoryTool(ctx: Ctx, store: RunStore, workers: Workers) {
  return ctx.tool.transform((editor) => {
    editor.add({
      name: "history",
      description: [
        "Read OpenCode's real session records in the calling project. list returns session IDs, directories and times; context returns the selected transcript with tool records.",
        "worktrees refreshes the native worktree inventory and identifies recent and active sessions and their worker descendants. Cross-check it against Git and operator-pinned sessions before deciding what is safe to remove.",
      ].join("\n"),
      input: HistoryInput,
      options: { namespace: "pstack", codemode: false },
      execute: async (input, context) => {
        const caller = await ctx.session.get({ sessionID: context.sessionID })
        const projectID = caller.projectID
        const directory = input.directory ?? caller.location.directory
        await ctx.permission.assert({
          sessionID: context.sessionID,
          agent: context.agent,
          source: { type: "tool", messageID: context.messageID, id: context.id },
          action: "pstack_history",
          resources: [directory],
          save: [directory],
        })
        if (input.action === "worktrees") {
          await ctx.worktree.refresh({ projectID })
          const inventory = await ctx.worktree.list({ projectID })
          const sessions = []
          let cursor: string | undefined
          do {
            const page = await ctx.session.list({
              project: projectID,
              archived: false,
              limit: 100,
              ...(cursor ? { cursor } : {}),
            })
            sessions.push(
              ...page.data.map((session) => ({
                id: session.id,
                title: session.title,
                directory: session.location.directory,
                parentID: session.parentID,
                updated: session.time.updated,
                active: isBusy(session.time),
              })),
            )
            cursor = page.cursor.next ?? undefined
          } while (cursor)
          // A worktree's parent can live in a different directory, or be archived while a worker still lives.
          const sessionIDs = new Set(sessions.map((session) => session.id))
          const allRuns = await store.allRuns()
          const runs = []
          for (const run of allRuns) {
            if (sessionIDs.has(run.sessionID)) {
              runs.push(run)
              continue
            }
            const owner = await ctx.session.get({ sessionID: run.sessionID }).catch(() => undefined)
            if (owner?.projectID === projectID) runs.push(run)
          }
          const recorded = (await Promise.all(runs.map((run) => store.listWorkers(run.id)))).flat()
          const recent = new Map<string, number>()
          for (const session of sessions)
            recent.set(session.directory, Math.max(recent.get(session.directory) ?? 0, session.updated))
          return {
            content: JSON.stringify({
              worktrees: inventory,
              sessions,
              workers: recorded.map(({ id, parentID, directory, state, host }) => ({
                id,
                parentID,
                directory,
                state,
                host: host?.name,
              })),
              lastSessionUpdated: Object.fromEntries(recent),
            }),
          }
        }
        if (input.action === "context" && input.sessionID) {
          const worker = await store.workerForSession(input.sessionID)
          if (worker?.host) {
            const run = await store.getRun(worker.runID)
            const owner = run ? await ctx.session.get({ sessionID: run.sessionID }).catch(() => undefined) : undefined
            if (worker.parentID !== caller.id && owner?.projectID !== projectID)
              throw new Error("The host session was not recorded by this project.")
            if (input.directory && input.directory !== worker.directory)
              throw new Error("The host worker is at a different directory.")
            return { content: JSON.stringify(await workers.remoteContext(worker)) }
          }
        }
        const canonicalDirectory = await canonicalPath(directory)
        const canonicalCaller = await canonicalPath(caller.location.directory)
        let scopedDirectory = directory
        if (canonicalDirectory !== canonicalCaller) {
          let inventory = await ctx.worktree.list({ projectID })
          let match = (
            await Promise.all(
              inventory.map(async (entry) => ({ entry, canonical: await canonicalPath(entry.directory) })),
            )
          ).find((item) => item.canonical === canonicalDirectory)?.entry
          if (!match) {
            await ctx.worktree.refresh({ projectID })
            inventory = await ctx.worktree.list({ projectID })
            match = (
              await Promise.all(
                inventory.map(async (entry) => ({ entry, canonical: await canonicalPath(entry.directory) })),
              )
            ).find((item) => item.canonical === canonicalDirectory)?.entry
          }
          if (!match) throw new Error("The directory is not a recorded checkout of the calling project.")
          scopedDirectory = match.directory
        }
        if (input.action === "list") {
          const page = await ctx.session.list({
            project: projectID,
            directory: scopedDirectory,
            order: "desc",
            limit: 50,
            ...(input.search ? { search: input.search } : {}),
          })
          return {
            content: JSON.stringify({
              data: page.data.filter(
                (session) => session.projectID === projectID && session.location.directory === scopedDirectory,
              ),
            }),
          }
        }
        if (!input.sessionID) throw new Error("context needs a sessionID.")
        const run = await store.runForSession(ctx, caller.id)
        const worker =
          (run ? await store.getWorker(run.id, input.sessionID) : undefined) ??
          (await store.workerForSession(input.sessionID))
        let recorded = worker !== undefined && (worker.parentID === caller.id || run?.sessionID === caller.id)
        if (!recorded && worker) {
          const workerRun = await store.getRun(worker.runID)
          const workerOwner = workerRun
            ? await ctx.session.get({ sessionID: workerRun.sessionID }).catch(() => undefined)
            : undefined
          if (workerOwner?.projectID === projectID) recorded = true
        }
        const session = await ctx.session.get({ sessionID: input.sessionID })
        const related = session.parentID === caller.id || recorded
        const sameDir = (await canonicalPath(session.location.directory)) === canonicalDirectory
        if ((!recorded && session.projectID !== projectID) || (!related && !sameDir))
          throw new Error("The session is outside the calling project's requested directory and recorded workers.")
        return { content: JSON.stringify(await ctx.session.context({ sessionID: session.id })) }
      },
    })
  })
}
