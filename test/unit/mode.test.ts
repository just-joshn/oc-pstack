import { test } from "node:test";
import { expect } from "expect";
import { Message } from "@opencode/ai";
import type {
  SessionContext,
  SessionPrompt,
} from "@opencode/plugin/promise/session";
import {
  MODE_SKILL,
  ModeController,
  parseModeArgs,
} from "../../plugins/pstack/src/mode.ts";
import { RunStore } from "../../plugins/pstack/src/run-state.ts";
import { MemoryStorage } from "./fakes.ts";

test("a task, --on with an optional task, --off with an optional message, or nothing", () => {
  expect(parseModeArgs("fix the flaky test")).toEqual({
    kind: "task",
    rest: "fix the flaky test",
  });
  expect(parseModeArgs("  --on  ")).toEqual({ kind: "on", rest: "" });
  expect(parseModeArgs("--on refactor the parser\nthen ship")).toEqual({
    kind: "on",
    rest: "refactor the parser\nthen ship",
  });
  expect(parseModeArgs("--off")).toEqual({ kind: "off", rest: "" });
  expect(parseModeArgs("--off thanks, back to normal")).toEqual({
    kind: "off",
    rest: "thanks, back to normal",
  });
  expect(parseModeArgs("   ")).toEqual({ kind: "empty", rest: "" });
});

test("a flag inside a task is part of the task", () => {
  expect(parseModeArgs("--online docs are stale")).toEqual({
    kind: "task",
    rest: "--online docs are stale",
  });
  expect(parseModeArgs("explain --on and --off")).toEqual({
    kind: "task",
    rest: "explain --on and --off",
  });
});

/** A prompt in a persistent-mode session, whose skill check ends the way OpenCode 2.4.3 reports `outcome`. */
async function persistentPrompt(outcome: {
  readonly listed?: boolean;
  readonly list?: unknown;
  readonly assert?: unknown;
}) {
  const storage = new MemoryStorage();
  const store = new RunStore(storage);
  await store.putMode("ses_owner", { mode: "persistent" });
  const ctx = {
    storage,
    session: {
      get: async () => ({
        id: "ses_owner",
        location: { directory: "/workspace" },
      }),
    },
    skill: {
      list: async () => {
        if (outcome.list) throw outcome.list;
        return { data: outcome.listed === false ? [] : [{ id: MODE_SKILL }] };
      },
    },
    permission: {
      assert: async () => {
        if (outcome.assert) throw outcome.assert;
      },
    },
  };
  const mode = new ModeController(ctx as never, {
    store,
    modelsText: async () => "",
    onRunClosed: async () => {},
  });
  const event = {
    sessionID: "ses_owner",
    prompt: { text: "next task" },
  } as unknown as SessionPrompt;
  return mode.preparePrompt(event).then(() => event.prompt.skills ?? []);
}

// The plugin host reports a deny and a rejection with feedback as a Tool.Error, and a plain rejection as itself.
const toolError = (tag: string) =>
  Object.assign(new Error("Permission denied: skill"), {
    _tag: "Tool.Error",
    error: { _tag: tag },
  });

test("persistent mode attaches poteto-mode to each prompt the session's skill permission allows", async () => {
  expect(await persistentPrompt({})).toEqual([{ id: MODE_SKILL }]);
});

test("a denied, rejected or unavailable poteto-mode leaves the prompt admitted without it", async () => {
  for (const outcome of [
    { assert: toolError("Permission.BlockedError") },
    { assert: toolError("Permission.CorrectedError") },
    {
      assert: Object.assign(new Error("The user rejected this request."), {
        _tag: "Permission.DeclinedError",
      }),
    },
    { listed: false },
  ])
    expect(await persistentPrompt(outcome)).toEqual([]);
});

test("a one-shot run whose task is still queued adds no pointer to the work before it", async () => {
  const storage = new MemoryStorage();
  const store = new RunStore(storage);
  const run = await store.createRun("ses_owner");
  // `/poteto-mode <task>` sent with queue delivery: OpenCode delivers the task once the current work finishes.
  await store.putMode("ses_owner", {
    mode: "one-shot",
    runID: run.id,
    queued: true,
  });
  const mode = new ModeController({ storage } as never, {
    store,
    modelsText: async () => "",
    onRunClosed: async () => {},
  });
  const turn = (...messages: unknown[]) =>
    ({
      sessionID: "ses_owner",
      messages,
      tools: {},
    }) as unknown as SessionContext;
  const pointer = `Poteto mode run ${run.id} is still in progress`;

  const before = turn(Message.user("the earlier task"));
  await mode.contextHook(before);
  expect(JSON.stringify(before.messages)).not.toContain(pointer);

  const task = {
    ...Message.user("the queued task"),
    metadata: { pstack: { runID: run.id, mode: "one-shot" } },
  };
  const delivered = turn(Message.user("the earlier task"), task);
  await mode.contextHook(delivered);
  expect(delivered.messages).toHaveLength(2);
  expect((await store.getMode("ses_owner"))?.queued).toBeUndefined();

  // Compaction later drops the task's message, and the pointer keeps the run's instructions in force.
  const compacted = turn(
    Message.user("<conversation-checkpoint>summary</conversation-checkpoint>"),
    Message.user("next"),
  );
  await mode.contextHook(compacted);
  expect(JSON.stringify(compacted.messages)).toContain(pointer);
});

test("any other failure of the skill check blocks admission instead of silently dropping the mode", async () => {
  const outage = new Error("The skill registry is unavailable.");
  await expect(persistentPrompt({ list: outage })).rejects.toBe(outage);
});
