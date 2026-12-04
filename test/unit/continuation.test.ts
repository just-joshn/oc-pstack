import { test } from "node:test";
import { expect } from "expect";
import { Message } from "@opencode/ai";
import type {
  SessionContext,
  SessionPrompt,
} from "@opencode/plugin/promise/session";
import type { ToolContext } from "@opencode/plugin/promise/tool";
import { Effect } from "effect";
import {
  Continuation,
  continuationText,
} from "../../plugins/pstack/src/continuation.ts";
import { RunStore } from "../../plugins/pstack/src/run-state.ts";
import { type FakeMessage, fakeCtx, MemoryStorage } from "./fakes.ts";

async function setup(
  options: {
    readonly armed?: boolean;
    readonly messages?: FakeMessage[];
    readonly goal?: string;
  } = {},
) {
  const storage = new MemoryStorage();
  const store = new RunStore(storage);
  const created = await store.createRun("ses_owner", {
    goal: "ship it",
    predicate: "CI is green",
    phase: "verify",
  });
  await store.putMode("ses_owner", { mode: "one-shot", runID: created.id });
  const run = (await store.updateRun(created.id, (current) => ({
    ...current,
    wake: { ...current.wake, idle: options.armed ?? true },
  })))!;
  const fake = fakeCtx({
    storage,
    sessions: [{ id: "ses_owner" }],
    messages: { ses_owner: options.messages ?? [] },
    ...(options.goal ? { goals: { ses_owner: { status: options.goal } } } : {}),
    automations: [
      {
        id: "aut_a",
        sessionID: "ses_owner",
        trigger: { type: "every" },
        action: { type: "prompt", to: { session: "ses_owner" } },
      },
    ],
  });
  return {
    ...fake,
    store,
    run,
    continuation: new Continuation(fake.ctx, store),
  };
}

const toolRound: FakeMessage = {
  type: "assistant",
  content: [{ type: "tool" }],
};
const textRound: FakeMessage = {
  type: "assistant",
  content: [{ type: "text" }],
};

test("an armed run gets one continuation per state transition", async () => {
  const { continuation, synthetic, store, run, messages } = await setup();
  await Promise.all([
    continuation.idle("ses_owner", []),
    continuation.idle("ses_owner", []),
  ]);
  expect(synthetic).toHaveLength(1);
  expect(synthetic[0]!.text).toBe(
    continuationText({ ...run, wake: { ...run.wake, round: 1 } }),
  );
  expect(synthetic[0]!.metadata).toMatchObject({
    source: "pstack",
    runID: run.id,
    round: 1,
  });

  messages["ses_owner"]!.push(textRound);
  await continuation.idle("ses_owner", []);
  expect(synthetic).toHaveLength(1);
  expect((await store.getRun(run.id))?.wake.quiet).toContain(
    "made no tool call",
  );

  messages["ses_owner"]!.push(toolRound);
  await continuation.idle("ses_owner", []);
  expect(synthetic).toHaveLength(2);
  expect((await store.getRun(run.id))?.wake.round).toBe(2);
});

test("a quiet run continues after new user input or a worker report, even when the reply is text only", async () => {
  const { continuation, synthetic, store, run, messages } = await setup();
  await continuation.idle("ses_owner", []);
  messages["ses_owner"]!.push(textRound);
  await continuation.idle("ses_owner", []);
  expect((await store.getRun(run.id))?.wake.quiet).toContain(
    "made no tool call",
  );

  messages["ses_owner"]!.push({ type: "user", text: "keep going" }, textRound);
  await continuation.idle("ses_owner", []);
  expect(synthetic).toHaveLength(2);

  messages["ses_owner"]!.push(textRound);
  await continuation.idle("ses_owner", []);
  expect(synthetic).toHaveLength(2);
  messages["ses_owner"]!.push(
    {
      type: "synthetic",
      text: "<pstack-worker-result>",
      metadata: { source: "pstack", runID: run.id, workerID: "w" },
    },
    textRound,
  );
  await continuation.idle("ses_owner", []);
  expect(synthetic).toHaveLength(3);
  expect((await store.getRun(run.id))?.wake.round).toBe(3);
});

test("nothing is admitted while the session's own work will wake it, or an unlinked worker will report", async () => {
  const own = await setup();
  await own.continuation.idle("ses_owner", [
    { kind: "shell", sessionID: "ses_owner" },
  ]);
  expect(own.synthetic).toHaveLength(0);
  // A grandchild's work wakes its own parent, not this session.
  await own.continuation.idle("ses_owner", [
    { kind: "subagent", sessionID: "ses_grandchild" },
  ]);
  expect(own.synthetic).toHaveLength(1);

  const unlinked = await setup();
  await unlinked.store.putWorker({
    id: "ses_remote",
    runID: unlinked.run.id,
    parentID: "ses_owner",
    agent: "general",
    description: "remote",
    placement: "host",
    linked: false,
    host: { name: "box", url: "https://box" },
    state: "running",
    created: 1,
    updated: 1,
  });
  await unlinked.continuation.idle("ses_owner", []);
  expect(unlinked.synthetic).toHaveLength(0);
});

test("an unarmed, closed or foreign run is never continued, and an active /goal takes precedence", async () => {
  const unarmed = await setup({ armed: false });
  await unarmed.continuation.idle("ses_owner", []);
  expect(unarmed.synthetic).toHaveLength(0);

  const paused = await setup();
  await paused.store.updateRun(paused.run.id, (current) => ({
    ...current,
    status: "paused",
  }));
  await paused.continuation.idle("ses_owner", []);
  expect(paused.synthetic).toHaveLength(0);

  const goal = await setup({ goal: "active" });
  await goal.continuation.idle("ses_owner", []);
  expect(goal.synthetic).toHaveLength(0);
  expect((await goal.store.getRun(goal.run.id))?.wake.quiet).toBe(
    "a native /goal is active in this session, so the pstack continuation stands down",
  );

  const pausedGoal = await setup({ goal: "paused" });
  await pausedGoal.continuation.idle("ses_owner", []);
  expect(pausedGoal.synthetic).toHaveLength(1);
});

test("closing a run deletes its recorded automations and disarms its idle wake", async () => {
  const { continuation, store, run, deleted, automations } = await setup();
  await continuation.record(run, "aut_a", "heartbeat");
  await expect(
    continuation.record(run, "aut_missing", "ghost"),
  ).rejects.toThrow("No automation aut_missing owned by this session");
  await continuation.disarm((await store.getRun(run.id))!, "run complete");
  expect(deleted).toEqual(["aut_a"]);
  expect(automations).toEqual([]);
  expect(await store.listAutomations(run.id)).toMatchObject([
    { id: "aut_a", state: "disarmed", reason: "run complete" },
  ]);
  expect((await store.getRun(run.id))?.wake.idle).toBe(false);
});

test(
  "a native wake already queued before a hold cannot cause a tool call",
  { timeout: 10_000 },
  async () => {
    const { continuation, store, run } = await setup();
    await continuation.record(run, "aut_a", "heartbeat");
    const native = (): SessionPrompt => ({
      sessionID: "ses_owner" as SessionPrompt["sessionID"],
      messageID: "msg_native" as SessionPrompt["messageID"],
      delivery: "steer",
      metadata: { automation: { id: "aut_a" } },
      prompt: { text: "Check CI." },
    });
    const admitted = native();
    await continuation.prepareWake(admitted);
    expect(admitted.delivery).toBe("queue");
    expect(admitted.prompt.text).toBe("Check CI.");
    const metadata = admitted.metadata;
    expect(metadata?.["pstack-wake"]).toMatchObject({
      runID: run.id,
      automationID: "aut_a",
    });
    const turn = () =>
      ({
        sessionID: "ses_owner",
        messages: [
          {
            ...Message.user("Work forward from this tick."),
            metadata,
          },
        ],
        tools: {
          shell: { description: "Run shell", input: { type: "object" } },
        },
      }) as unknown as SessionContext;
    const active = turn();
    await continuation.checkQueuedWake(active);
    expect(Object.keys(active.tools)).toEqual(["shell"]);

    await store.updateRun(run.id, (current) => ({
      ...current,
      status: "held",
    }));
    await expect(continuation.prepareWake(native())).rejects.toThrow(
      "no longer armed",
    );
    const held = turn();
    await continuation.checkQueuedWake(held);
    expect(Object.keys(held.tools)).toEqual([]);
    expect(JSON.stringify(held.messages)).toContain(
      "This queued pstack wake was cancelled",
    );
  },
);

test("a native timer deleted outside pstack does not block a replacement", async () => {
  const { continuation, ctx, store, run, automations } = await setup();
  await continuation.record(run, "aut_a", "old timer");
  await ctx.experimental.automation.delete({ automationID: "aut_a" });
  const context = {
    signal: new AbortController().signal,
    tool: {
      call: () => {
        automations.push({
          id: "aut_replacement",
          sessionID: "ses_owner",
          trigger: { type: "every" },
          action: { type: "prompt", to: { session: "ses_owner" } },
        });
        return Effect.succeed({ output: { id: "aut_replacement" } });
      },
    },
  } as unknown as ToolContext;
  await continuation.schedule(
    run,
    {
      action: "schedule",
      trigger: { type: "every", every: "1 hour" },
      purpose: "new",
    },
    context,
  );
  expect(await store.listAutomations(run.id)).toMatchObject([
    { id: "aut_a", state: "disarmed" },
    { id: "aut_replacement", state: "armed" },
  ]);
  await ctx.experimental.automation.delete({ automationID: "aut_replacement" });
  automations.push({
    id: "aut_native",
    sessionID: "ses_owner",
    trigger: { type: "every" },
    action: { type: "prompt", to: { session: "ses_owner" } },
  });
  await continuation.record(run, "aut_native", "recorded replacement");
  expect(await store.listAutomations(run.id)).toMatchObject([
    { id: "aut_a", state: "disarmed" },
    { id: "aut_native", state: "armed" },
    { id: "aut_replacement", state: "disarmed" },
  ]);
});

test("a wake that cannot be recorded is deleted, and a failed delete is reported with the original error", async () => {
  const { continuation, ctx, run, automations } = await setup();
  const context = {
    signal: new AbortController().signal,
    tool: {
      call: () => {
        automations.push({
          id: "aut_stray",
          sessionID: "ses_owner",
          trigger: { type: "every" },
          action: { type: "prompt", to: { session: "ses_elsewhere" } },
        });
        return Effect.succeed({ output: { id: "aut_stray" } });
      },
    },
  } as unknown as ToolContext;
  const input = {
    action: "schedule",
    trigger: { type: "every", every: "1 hour" },
    purpose: "stray",
  } as const;
  const deleteAutomation = ctx.experimental.automation.delete;
  ctx.experimental.automation.delete = async () => {
    throw new Error("backend unavailable");
  };
  const failure = await continuation.schedule(run, input, context).then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(AggregateError);
  expect((failure as Error).message).toContain("original owner session");
  expect((failure as Error).message).toContain(
    "aut_stray could not be deleted either (backend unavailable)",
  );

  ctx.experimental.automation.delete = deleteAutomation;
  await expect(continuation.schedule(run, input, context)).rejects.toThrow(
    "A pstack wake must be a prompt to the original owner session.",
  );
});

test("deletion stops the run and its workers even when deleting a wake fails", async () => {
  const { continuation, ctx, store, run } = await setup();
  await continuation.record(run, "aut_a", "heartbeat");
  const deleteAutomation = ctx.experimental.automation.delete;
  ctx.experimental.automation.delete = async () => {
    throw new Error("backend unavailable");
  };
  const stopped: string[] = [];
  const cleanup = new Continuation(ctx, store, async (record) => {
    expect((await store.getRun(record.id))?.status).toBe("stopped");
    stopped.push(record.id);
  });
  await expect(cleanup.sessionDeleted(run.sessionID)).rejects.toThrow(
    "Cleanup failed",
  );
  expect(stopped).toEqual([run.id]);
  expect(await store.getRun(run.id)).toMatchObject({
    status: "stopped",
    stopCleanupPending: true,
  });
  expect(await store.listAutomations(run.id)).toMatchObject([
    { id: "aut_a", state: "disarmed", deletePending: true },
  ]);
  expect(await store.getMode(run.sessionID)).toBeUndefined();
  ctx.experimental.automation.delete = deleteAutomation;
  await cleanup.reconcile();
  expect((await store.getRun(run.id))?.stopCleanupPending).toBeUndefined();
  expect(await store.listAutomations(run.id)).toMatchObject([
    { id: "aut_a", state: "disarmed" },
  ]);
  expect(
    (await store.listAutomations(run.id))[0]?.deletePending,
  ).toBeUndefined();
});

test(
  "a continuation round that has started keeps its steps and tools after its run closes or its wake turns off",
  { timeout: 10_000 },
  async () => {
    // OpenCode runs the context hook again for each tool-driven step of the same round.
    const steps = [
      Message.assistant([
        {
          type: "tool-call",
          id: "call_1",
          name: "pstack_run",
          input: { action: "complete" },
        },
      ]),
      Message.tool({
        id: "call_1",
        name: "pstack_run",
        result: { type: "text", value: "Recorded." },
      }),
    ];
    const round = (wake: Record<string, unknown>) =>
      ({
        sessionID: "ses_owner",
        messages: [
          { ...Message.user("Work forward from this tick."), metadata: wake },
          ...steps,
        ],
        tools: {
          shell: { description: "Run shell", input: { type: "object" } },
        },
      }) as unknown as SessionContext;

    const timer = await setup();
    await timer.continuation.record(timer.run, "aut_a", "heartbeat");
    const ticked = round({
      "pstack-wake": { runID: timer.run.id, automationID: "aut_a" },
    });
    const completed = await timer.store.updateRun(timer.run.id, (current) => ({
      ...current,
      status: "complete",
    }));
    await timer.continuation.disarm(completed!, "run complete");
    const before = JSON.stringify(ticked.messages);
    await timer.continuation.checkQueuedWake(ticked);
    expect(JSON.stringify(ticked.messages)).toBe(before);
    expect(Object.keys(ticked.tools)).toEqual(["shell"]);

    const idle = await setup();
    const continued = round({ source: "pstack", runID: idle.run.id, round: 1 });
    await idle.store.updateRun(idle.run.id, (current) => ({
      ...current,
      wake: { ...current.wake, idle: false },
    }));
    await idle.continuation.checkQueuedWake(continued);
    expect(continued.messages).toHaveLength(3);
    expect(Object.keys(continued.tools)).toEqual(["shell"]);
  },
);

test("the continuation names the run, its goal, predicate and phase, and pstack's own stop rules", () => {
  const text = continuationText({
    id: "run_x",
    sessionID: "ses_owner",
    status: "active",
    goal: "ship it",
    predicate: "CI is green",
    phase: "verify",
    playbook: "playbooks/shipping.md",
    wake: { idle: true, round: 3 },
    boot: "b",
    revision: "r",
    created: 1,
    updated: 1,
  });
  expect(text.split("\n")[0]).toBe(
    '<pstack-continuation run="run_x" round="3">',
  );
  for (const line of [
    "Goal: ship it",
    "Playbook: playbooks/shipping.md",
    "Done predicate: CI is green",
    "Phase: verify",
  ])
    expect(text).toContain(line);
  expect(text).toContain(
    "A plateau is not a stop: pivot past it, and never relax the predicate.",
  );
  expect(text).toContain(
    "Re-read the playbook and verify its gates before acting.",
  );
  expect(text.endsWith("</pstack-continuation>")).toBe(true);
});

test("only an admitted timer tick blocks overlap, until that tick's execution settles", async () => {
  const { continuation, run } = await setup();
  await continuation.record(run, "aut_a", "heartbeat");
  const wake = (id: string): SessionPrompt => ({
    sessionID: "ses_owner" as SessionPrompt["sessionID"],
    messageID: id as SessionPrompt["messageID"],
    delivery: "steer",
    metadata: { automation: { id: "aut_a" } },
    prompt: { text: `pstack wake ${run.id}\nCheck status.` },
  });
  await continuation.prepareWake(wake("msg_rejected_later"));
  const admitted = wake("msg_admitted");
  await expect(continuation.prepareWake(admitted)).resolves.toBeUndefined();
  continuation.wakeEnqueued(
    admitted.sessionID,
    admitted.messageID,
    admitted.metadata,
  );
  continuation.sessionSettled(admitted.sessionID);
  await expect(continuation.prepareWake(wake("msg_duplicate"))).rejects.toThrow(
    "already active",
  );
  continuation.wakeDelivered(admitted.sessionID, admitted.messageID);
  await expect(continuation.prepareWake(wake("msg_duplicate"))).rejects.toThrow(
    "already active",
  );
  continuation.sessionSettled(admitted.sessionID);
  const next = wake("msg_next");
  await expect(continuation.prepareWake(next)).resolves.toBeUndefined();
  continuation.wakeEnqueued(next.sessionID, next.messageID, next.metadata);
  continuation.wakeCancelled(next.sessionID, next.messageID);
  await expect(
    continuation.prepareWake(wake("msg_after_cancel")),
  ).resolves.toBeUndefined();
});

test("a racing duplicate that reached the native inbox cannot act after the original tick settles", async () => {
  const { continuation, run } = await setup();
  await continuation.record(run, "aut_a", "heartbeat");
  const tick = (id: string): SessionPrompt => ({
    sessionID: "ses_owner" as SessionPrompt["sessionID"],
    messageID: id as SessionPrompt["messageID"],
    delivery: "queue",
    metadata: { automation: { id: "aut_a" } },
    prompt: { text: "Check CI." },
  });
  const first = tick("msg_first");
  const overlap = tick("msg_overlap");
  await Promise.all([
    continuation.prepareWake(first),
    continuation.prepareWake(overlap),
  ]);
  continuation.wakeEnqueued(first.sessionID, first.messageID, first.metadata);
  continuation.wakeEnqueued(
    overlap.sessionID,
    overlap.messageID,
    overlap.metadata,
  );
  continuation.wakeDelivered(first.sessionID, first.messageID);
  continuation.sessionSettled(first.sessionID);
  const turn = {
    sessionID: overlap.sessionID,
    messages: [{ ...Message.user("Check CI."), metadata: overlap.metadata }],
    tools: { shell: { description: "Run shell", input: { type: "object" } } },
  } as unknown as SessionContext;
  await continuation.checkQueuedWake(turn);
  expect(turn.tools).toEqual({});
  expect(JSON.stringify(turn.messages)).not.toContain("Check CI.");
});

test("a cancelled wake does not disable an operator request in the same model turn", async () => {
  const { continuation, store, run } = await setup();
  await continuation.record(run, "aut_a", "heartbeat");
  await store.updateRun(run.id, (current) => ({ ...current, status: "held" }));
  const turn = {
    sessionID: "ses_owner",
    messages: [
      {
        ...Message.user("Queued timer tick"),
        metadata: { "pstack-wake": { runID: run.id, automationID: "aut_a" } },
      },
      Message.user("Run the check requested by the operator."),
    ],
    tools: { shell: { description: "Run shell", input: { type: "object" } } },
  } as unknown as SessionContext;
  await continuation.checkQueuedWake(turn);
  expect(Object.keys(turn.tools)).toEqual(["shell"]);
  expect(turn.messages).toEqual([
    Message.user("Run the check requested by the operator."),
  ]);
});

test("reconcile leaves active runs intact on transient session lookup errors and goalActive propagates unexpected RPC errors", async () => {
  const { ctx, continuation, store, run } = await setup({ armed: true });
  ctx.session.get = async () => {
    throw new Error("temporary storage outage");
  };
  await continuation.reconcile();
  expect((await store.getRun(run.id))?.status).toBe("active");

  Object.assign(ctx, {
    rpc: () => ({
      get: async () => {
        throw { type: "rpc.unavailable", message: "RPC is unavailable" };
      },
    }),
  });
  await continuation.idle("ses_owner", []);
  expect((await store.getRun(run.id))?.wake.round).toBe(1);

  const rpcFailure = new Error("unexpected RPC transport failure");
  Object.assign(ctx, {
    rpc: () => ({
      get: async () => {
        throw rpcFailure;
      },
    }),
  });
  await expect(continuation.idle("ses_owner", [])).rejects.toBe(rpcFailure);
});
