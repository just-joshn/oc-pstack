import { test } from "node:test";
import { expect } from "expect";
import {
  Authorization,
  GRANT_ACTION,
  GrantInput,
  type PermissionEvaluation,
} from "../../plugins/pstack/src/authorization.ts";
import {
  boot,
  errorText,
  RELEASE_ACTION,
  RunStore,
  type RunStatus,
} from "../../plugins/pstack/src/run-state.ts";
import {
  type HarnessSession,
  type PermissionCall,
  toolContext,
  toolHarness,
} from "./recording-context.ts";

type Grant = typeof GrantInput.Type;

async function setup(
  options: {
    readonly sessions?: readonly HarnessSession[];
    readonly status?: RunStatus;
    readonly onPermission?: (call: PermissionCall) => Promise<void> | void;
  } = {},
) {
  const harness = toolHarness({
    sessions: [
      { id: "ses_owner" },
      { id: "ses_worker", parentID: "ses_owner" },
      { id: "ses_plain" },
      ...(options.sessions ?? []),
    ],
    ...(options.onPermission ? { onPermission: options.onPermission } : {}),
  });
  const store = new RunStore(harness.storage);
  const run = await store.createRun("ses_owner");
  await store.putMode("ses_owner", { mode: "one-shot", runID: run.id });
  if (options.status && options.status !== "active")
    await store.updateRun(run.id, (current) => ({
      ...current,
      status: options.status ?? "active",
    }));
  await store.putWorker({
    id: "ses_worker",
    runID: run.id,
    parentID: "ses_owner",
    agent: "general",
    description: "w",
    placement: "here",
    linked: true,
    state: "running",
    created: 1,
    updated: 1,
  });
  const authorization = new Authorization(harness.ctx, store);
  await authorization.registerGrantTool();
  const execute = harness.tool<Grant>();
  return {
    ...harness,
    store,
    run,
    authorization,
    grant: (sessionID: string, input: Grant) =>
      execute(input, toolContext(sessionID)),
  };
}

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return errorText(error);
  }
  throw new Error("Expected the call to be rejected.");
};

async function decide(
  authorization: Authorization,
  sessionID: string,
  action: string,
  effect: PermissionEvaluation["effect"] = "allow",
) {
  const event: PermissionEvaluation = {
    sessionID,
    action,
    resources: ["*"],
    effect,
  };
  await authorization.evaluate(event);
  return { effect: event.effect, message: event.message };
}

await test("a grant is recorded only after the operator approves it, and covers exactly the named items", async () => {
  const { grant, store, run, permissionCalls } = await setup();

  const result = await grant("ses_owner", {
    action: "merge",
    items: ["#12", "#13"],
    note: "only if CI is green",
  });

  expect(result.content).toBe(
    `The operator granted merge for #12, #13 in run ${run.id}.`,
  );
  expect(permissionCalls).toEqual([
    {
      sessionID: "ses_owner",
      agent: "general",
      source: { type: "tool", messageID: "msg_1", id: "call_1" },
      action: GRANT_ACTION,
      resources: ["#12", "#13"],
      save: [],
      metadata: { run: run.id, action: "merge", note: "only if CI is green" },
    },
  ]);
  const { grants } = await store.getGrants(run.id);
  expect(grants).toHaveLength(1);
  expect(grants[0]).toMatchObject({
    action: "merge",
    items: ["#12", "#13"],
    note: "only if CI is green",
    sessionID: "ses_owner",
    boot: boot(),
  });
  expect(grants[0]?.revoked).toBeUndefined();
});

await test("a grant without a note records none, and may name its own run", async () => {
  const { grant, store, run, permissionCalls } = await setup();

  await grant("ses_owner", {
    action: "force-push with lease",
    items: ["feature"],
    run: run.id,
  });
  await grant("ses_owner", {
    action: "merge",
    items: ["#1"],
    run: "",
    note: "",
  });

  expect(permissionCalls.map((call) => call.metadata)).toEqual([
    { run: run.id, action: "force-push with lease" },
    { run: run.id, action: "merge" },
  ]);
  const { grants } = await store.getGrants(run.id);
  expect(grants.map((entry) => entry.action)).toEqual([
    "force-push with lease",
    "merge",
  ]);
  for (const entry of grants) expect("note" in entry).toBe(false);
});

await test("a grant is refused for workers, sessions without a run, other runs, closed runs and empty item lists", async () => {
  const { grant, store, run, permissionCalls } = await setup();
  const request: Grant = { action: "merge", items: ["#1"] };

  expect(await rejection(grant("ses_worker", request))).toBe(
    "A pstack worker cannot ask the operator for a grant. Hold, and report the gate to your parent.",
  );
  expect(await rejection(grant("ses_plain", request))).toBe(
    "No pstack run in this session. A grant belongs to a run.",
  );
  expect(
    await rejection(grant("ses_owner", { ...request, run: "run_other" })),
  ).toBe("A grant belongs to the calling session's own run.");
  expect(await rejection(grant("ses_owner", { ...request, items: [] }))).toBe(
    "Name at least one item the grant covers.",
  );
  await store.updateRun(run.id, (current) => ({
    ...current,
    status: "paused",
  }));
  expect(await rejection(grant("ses_owner", request))).toBe(
    `Run ${run.id} is paused, so it cannot take a grant.`,
  );
  expect(permissionCalls).toEqual([]);
  expect((await store.getGrants(run.id)).grants).toEqual([]);
});

await test("a grant the operator declines is not recorded", async () => {
  const { grant, store, run } = await setup({
    onPermission: () => {
      throw new Error("The operator declined.");
    },
  });

  expect(
    await rejection(grant("ses_owner", { action: "merge", items: ["#1"] })),
  ).toBe("The operator declined.");
  expect((await store.getGrants(run.id)).grants).toEqual([]);
});

await test("an approval that arrives after the run was held is not recorded", async () => {
  const interference: { hold?: () => Promise<unknown> } = {};
  const { grant, store, run } = await setup({
    onPermission: async () => {
      await interference.hold?.();
    },
  });
  interference.hold = () =>
    store.updateRun(run.id, (current) => ({ ...current, status: "held" }));

  expect(
    await rejection(grant("ses_owner", { action: "merge", items: ["#1"] })),
  ).toBe(`Run ${run.id} is no longer active; the approval was not recorded.`);
  expect((await store.getGrants(run.id)).grants).toEqual([]);
});

await test("a read-only judge may only read, wherever it sits in the session tree", async () => {
  const { authorization } = await setup({
    sessions: [
      {
        id: "ses_judge",
        parentID: "ses_owner",
        metadata: { pstack: { parentID: "ses_owner", readOnly: true } },
      },
      { id: "ses_judge_child", parentID: "ses_judge" },
    ],
  });

  for (const sessionID of ["ses_judge", "ses_judge_child"]) {
    for (const action of ["edit", "shell", "subagent", "mcp_tool", "question"])
      expect(await decide(authorization, sessionID, action, "ask")).toEqual({
        effect: "deny",
        message:
          "This pstack judge is read-only: no writes, shell, subagents, or MCP tools.",
      });
    for (const action of [
      "read",
      "glob",
      "grep",
      "skill",
      "todowrite",
      "external_directory",
    ])
      expect(await decide(authorization, sessionID, action)).toEqual({
        effect: "allow",
        message: undefined,
      });
  }
});

await test("a configured deny is final and keeps its own message", async () => {
  const { authorization } = await setup({
    sessions: [
      {
        id: "ses_judge",
        metadata: { pstack: { parentID: "ses_owner", readOnly: true } },
      },
    ],
  });
  const event: PermissionEvaluation = {
    sessionID: "ses_judge",
    action: GRANT_ACTION,
    resources: ["*"],
    effect: "deny",
    message: "configured deny",
  };

  await authorization.evaluate(event);

  expect(event).toMatchObject({ effect: "deny", message: "configured deny" });
});

await test("a held remote worker may only read and report until its hold is released", async () => {
  const { authorization, store } = await setup({
    sessions: [
      {
        id: "ses_remote",
        metadata: {
          pstack: { parentID: "ses_owner", remote: true, held: true },
        },
      },
    ],
  });
  const held =
    "This remote pstack worker is held: zero writes until the operator releases it.";

  for (const action of ["edit", "shell", "pstack_spawn", GRANT_ACTION])
    expect(await decide(authorization, "ses_remote", action)).toEqual({
      effect: "deny",
      message: held,
    });
  for (const action of ["read", "glob", "grep", "skill", "todowrite"])
    expect((await decide(authorization, "ses_remote", action)).effect).toBe(
      "allow",
    );
  expect((await decide(authorization, "ses_remote", "pstack_run")).effect).toBe(
    "allow",
  );

  await store.putWorkerHold("ses_remote", false);
  expect((await decide(authorization, "ses_remote", "edit")).effect).toBe(
    "allow",
  );
  await store.putWorkerHold("ses_remote", true);
  expect((await decide(authorization, "ses_remote", "edit")).effect).toBe(
    "deny",
  );
});

await test("a release asks the operator for the owner and is refused for workers", async () => {
  const { authorization } = await setup();

  expect(
    (await decide(authorization, "ses_owner", RELEASE_ACTION, "allow")).effect,
  ).toBe("ask");
  expect(
    await decide(authorization, "ses_worker", RELEASE_ACTION, "allow"),
  ).toEqual({
    effect: "deny",
    message:
      "A pstack worker cannot ask the operator for a grant or a release. Hold, and report the gate to your parent.",
  });
});

await test("a session is a worker through its marker, its record or a parent inside a run, never as the run's owner", async () => {
  const { authorization, store, run } = await setup({
    sessions: [
      {
        id: "ses_marked",
        metadata: { pstack: { parentID: "ses_elsewhere" } },
      },
      { id: "ses_orphan_child", parentID: "ses_unknown_parent" },
      { id: "ses_in_run_child", parentID: "ses_owner" },
    ],
  });
  await store.putMode("ses_in_run_child", { mode: null, runID: run.id });
  await store.putMode("ses_orphan_child", { mode: null });

  expect(await authorization.isWorker("ses_owner")).toBe(false);
  expect(await authorization.isWorker("ses_plain")).toBe(false);
  expect(await authorization.isWorker("ses_worker")).toBe(true);
  expect(await authorization.isWorker("ses_marked")).toBe(true);
  expect(await authorization.isWorker("ses_in_run_child")).toBe(true);
  expect(await authorization.isWorker("ses_orphan_child")).toBe(false);
  expect(await authorization.isWorker("ses_missing")).toBe(false);
});

await test("forgetting a session makes the next decision look its run up again, and forgetting nothing clears them all", async () => {
  const { authorization, store, run } = await setup();
  const held = await store.createRun("ses_other_owner");
  await store.updateRun(held.id, (current) => ({
    ...current,
    status: "held",
  }));
  const moveWorkerToHeldRun = async () => {
    const worker = await store.getWorker(run.id, "ses_worker");
    if (!worker) throw new Error("The worker record is missing.");
    await store.putWorker({ ...worker, runID: held.id });
  };

  expect((await decide(authorization, "ses_worker", "edit")).effect).toBe(
    "allow",
  );
  await moveWorkerToHeldRun();
  expect((await decide(authorization, "ses_worker", "edit")).effect).toBe(
    "allow",
  );
  authorization.forget("ses_plain");
  expect((await decide(authorization, "ses_worker", "edit")).effect).toBe(
    "allow",
  );
  authorization.forget("ses_worker");
  expect((await decide(authorization, "ses_worker", "edit")).effect).toBe(
    "deny",
  );

  const again = await setup();
  expect((await decide(again.authorization, "ses_worker", "edit")).effect).toBe(
    "allow",
  );
  await again.store.updateRun(again.run.id, (current) => ({
    ...current,
    status: "held",
  }));
  again.authorization.forget();
  expect((await decide(again.authorization, "ses_worker", "edit")).effect).toBe(
    "deny",
  );
});

await test("held remote workers cannot use unchecked write tools but may still use the shell and read tools", async () => {
  const { authorization } = await setup({
    sessions: [
      {
        id: "ses_remote",
        metadata: {
          pstack: { parentID: "ses_owner", remote: true, held: true },
        },
      },
    ],
  });

  await expect(
    authorization.checkTool("ses_remote", "automation_create", {}),
  ).rejects.toThrow(
    "This remote pstack worker is held: zero writes until the operator releases it.",
  );
  await expect(
    authorization.checkTool("ses_remote", "shell", {}),
  ).resolves.toBeUndefined();
  await expect(
    authorization.checkTool("ses_remote", "opencode_session_read", {}),
  ).resolves.toBeUndefined();
  await expect(
    authorization.checkTool("ses_remote", "read", {}),
  ).resolves.toBeUndefined();
});

await test("a worker of a stopped run cannot use unchecked write tools, with the run's own message", async () => {
  const { authorization, run } = await setup({ status: "stopped" });

  await expect(
    authorization.checkTool("ses_worker", "browser", {}),
  ).rejects.toThrow(
    `pstack run ${run.id} is stopped: zero writes until the operator releases it. Report where you stand and keep your brief.`,
  );
  await expect(
    authorization.checkTool("ses_owner", "browser", {}),
  ).resolves.toBeUndefined();
  await expect(
    authorization.checkTool("ses_worker", "shell", {}),
  ).resolves.toBeUndefined();
});
