import { test } from "node:test";
import { expect } from "expect";
import type { ToolContext } from "@opencode/plugin/promise/tool";
import { registerHistoryTool } from "../../plugins/pstack/src/history.ts";
import {
  RunStore,
  type Ctx,
  type WorkerRecord,
} from "../../plugins/pstack/src/run-state.ts";
import type { Workers } from "../../plugins/pstack/src/workers.ts";
import { MemoryStorage } from "./fakes.ts";

type HistoryExecute = (
  input: {
    action: "list" | "context" | "worktrees";
    sessionID?: string;
    directory?: string;
    search?: string;
  },
  context: ToolContext,
) => Promise<{ content: string }>;

const sessionNotFound = (sessionID: string) =>
  Object.assign(new Error(`Session not found: ${sessionID}`), {
    _tag: "SessionNotFoundError",
    sessionID,
  });

const toolContext = (sessionID: string): ToolContext =>
  ({
    sessionID,
    agent: "general",
    messageID: "msg_1",
    id: "call_1",
    abort: new AbortController().signal,
  }) as unknown as ToolContext;

const workerRecord = (
  runID: string,
  id: string,
  parentID: string,
  extra: Partial<WorkerRecord> = {},
): WorkerRecord => ({
  id,
  runID,
  parentID,
  agent: "general",
  description: "worker",
  placement: "worktree",
  linked: true,
  directory: "/repo/wt",
  state: "idle",
  created: 1,
  updated: 1,
  ...extra,
});

async function setupHistory(options: {
  readonly sessions: Record<
    string,
    { id: string; projectID: string; directory: string; parentID?: string }
  >;
  readonly onSessionGet?: (sessionID: string) => Promise<never> | undefined;
  readonly remoteContext?: (worker: WorkerRecord) => Promise<unknown>;
}) {
  const storage = new MemoryStorage();
  const store = new RunStore(storage);
  let execute!: HistoryExecute;
  const ctx = {
    storage,
    permission: { assert: async () => {} },
    worktree: {
      refresh: async () => {},
      list: async () => [{ directory: "/repo" }, { directory: "/repo/wt" }],
    },
    session: {
      list: async () => ({
        data: Object.values(options.sessions).map((session) => ({
          id: session.id,
          title: session.id,
          projectID: session.projectID,
          parentID: session.parentID,
          location: { directory: session.directory },
          time: { created: 1, updated: 1 },
        })),
        cursor: { next: null },
      }),
      get: async ({ sessionID }: { sessionID: string }) => {
        const override = options.onSessionGet?.(sessionID);
        if (override) return override;
        const session = options.sessions[sessionID];
        if (!session) throw sessionNotFound(sessionID);
        return {
          id: session.id,
          projectID: session.projectID,
          parentID: session.parentID,
          location: { directory: session.directory },
        };
      },
      context: async () => [{ type: "user", text: "hi" }],
    },
    tool: {
      transform: async (
        cb: (editor: {
          add: (tool: { execute: HistoryExecute }) => void;
        }) => void,
      ) => {
        cb({
          add: (tool) => {
            execute = tool.execute;
          },
        });
      },
    },
  };
  const workers = {
    remoteContext:
      options.remoteContext ?? (async () => [{ type: "user", text: "remote" }]),
  } as unknown as Workers;
  await registerHistoryTool(ctx as unknown as Ctx, store, workers);
  return { store, execute };
}

test("worktrees skips runs whose owner is confirmed SessionNotFoundError and includes project runs", async () => {
  const { store, execute } = await setupHistory({
    sessions: {
      ses_caller: { id: "ses_caller", projectID: "proj_1", directory: "/repo" },
    },
    onSessionGet: (sessionID) => {
      if (sessionID === "ses_archived") {
        return Promise.resolve({
          id: "ses_archived",
          projectID: "proj_1",
          location: { directory: "/repo" },
        }) as unknown as Promise<never>;
      }
      return undefined;
    },
  });
  const archivedRun = await store.createRun("ses_archived");
  await store.putWorker(
    workerRecord(archivedRun.id, "ses_worker_live", "ses_archived"),
  );
  const deletedRun = await store.createRun("ses_deleted");
  await store.putWorker(
    workerRecord(deletedRun.id, "ses_worker_deleted", "ses_deleted"),
  );

  const result = await execute(
    { action: "worktrees" },
    toolContext("ses_caller"),
  );
  const payload = JSON.parse(result.content) as { workers: { id: string }[] };
  expect(payload.workers.map((entry) => entry.id)).toEqual(["ses_worker_live"]);
});

test("worktrees surfaces non-not-found session lookup failures instead of returning a partial inventory", async () => {
  const outage = Object.assign(new Error("database unavailable"), {
    _tag: "ServiceUnavailableError",
  });
  for (const failure of [outage, new Error("Session not found without tag")]) {
    const { store, execute } = await setupHistory({
      sessions: {
        ses_caller: {
          id: "ses_caller",
          projectID: "proj_1",
          directory: "/repo",
        },
      },
      onSessionGet: (sessionID) =>
        sessionID === "ses_archived" ? Promise.reject(failure) : undefined,
    });
    const archivedRun = await store.createRun("ses_archived");
    await store.putWorker(
      workerRecord(archivedRun.id, "ses_worker_live", "ses_archived"),
    );

    await expect(
      execute({ action: "worktrees" }, toolContext("ses_caller")),
    ).rejects.toBe(failure);
  }
});

test("context surfaces non-not-found owner lookup errors for local and remote workers", async () => {
  const outage = Object.assign(new Error("session backend timeout"), {
    _tag: "ServiceUnavailableError",
  });
  const { store, execute } = await setupHistory({
    sessions: {
      ses_caller: { id: "ses_caller", projectID: "proj_1", directory: "/repo" },
      ses_local_worker: {
        id: "ses_local_worker",
        projectID: "proj_other",
        directory: "/elsewhere",
      },
    },
    onSessionGet: (sessionID) =>
      sessionID === "ses_owner_err" ? Promise.reject(outage) : undefined,
  });
  const errRun = await store.createRun("ses_owner_err");
  await store.putWorker(
    workerRecord(errRun.id, "ses_local_worker", "ses_owner_err"),
  );
  await store.putWorker(
    workerRecord(errRun.id, "ses_remote_worker", "ses_owner_err", {
      host: { name: "remote-box", url: "http://remote.invalid" },
    }),
  );

  await expect(
    execute(
      { action: "context", sessionID: "ses_local_worker" },
      toolContext("ses_caller"),
    ),
  ).rejects.toBe(outage);
  await expect(
    execute(
      { action: "context", sessionID: "ses_remote_worker" },
      toolContext("ses_caller"),
    ),
  ).rejects.toBe(outage);

  const missingRun = await store.createRun("ses_missing_owner");
  await store.putWorker(
    workerRecord(missingRun.id, "ses_remote_orphan", "ses_missing_owner", {
      host: { name: "remote-box", url: "http://remote.invalid" },
    }),
  );
  await expect(
    execute(
      { action: "context", sessionID: "ses_remote_orphan" },
      toolContext("ses_caller"),
    ),
  ).rejects.toThrow("The host session was not recorded by this project.");
});
