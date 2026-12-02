import { Schema } from "effect"
import type { Ctx, RunStore } from "./run-state.js"
import type { Workers } from "./workers.js"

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
                active: (session.time.busy ?? 0) > (session.time.idle ?? 0),
              })),
            )
            cursor = page.cursor.next ?? undefined
          } while (cursor)
          // A worktree's parent can live in a different directory. Include all known workers of this project's roots.
          const sessionIDs = new Set(sessions.map((session) => session.id))
          const runs = (await store.allRuns()).filter((run) => sessionIDs.has(run.sessionID))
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
            if (
              worker.parentID !== caller.id &&
              (owner?.projectID !== projectID || owner.location.directory !== caller.location.directory)
            )
              throw new Error("The host session was not recorded by this project and directory.")
            if (input.directory && input.directory !== worker.directory)
              throw new Error("The host worker is at a different directory.")
            return { content: JSON.stringify(await workers.remoteContext(worker)) }
          }
        }
        if (directory !== caller.location.directory) {
          const inventory = await ctx.worktree.list({ projectID })
          if (!inventory.some((entry) => entry.directory === directory))
            throw new Error("The directory is not a recorded checkout of the calling project.")
        }
        if (input.action === "list") {
          const page = await ctx.session.list({
            project: projectID,
            directory,
            order: "desc",
            limit: 50,
            ...(input.search ? { search: input.search } : {}),
          })
          return {
            content: JSON.stringify({
              data: page.data.filter(
                (session) => session.projectID === projectID && session.location.directory === directory,
              ),
            }),
          }
        }
        if (!input.sessionID) throw new Error("context needs a sessionID.")
        const run = await store.runForSession(ctx, caller.id)
        const worker = run ? await store.getWorker(run.id, input.sessionID) : undefined
        const recorded = worker !== undefined && (worker.parentID === caller.id || run?.sessionID === caller.id)
        const session = await ctx.session.get({ sessionID: input.sessionID })
        const related = session.parentID === caller.id || recorded
        if ((!recorded && session.projectID !== projectID) || (!related && session.location.directory !== directory))
          throw new Error("The session is outside the calling project's requested directory and recorded workers.")
        return { content: JSON.stringify(await ctx.session.context({ sessionID: session.id })) }
      },
    })
  })
}
