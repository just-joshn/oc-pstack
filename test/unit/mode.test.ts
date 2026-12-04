import { test } from "node:test";
import { expect } from "expect";
import { Message } from "@opencode/ai";
import { Agent, Model, Session, SessionMessage, Skill } from "@opencode/schema";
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
import { fakeCtx, MemoryStorage } from "./fakes.ts";

const modeSkill = Skill.Info.make({
  id: MODE_SKILL,
  name: Skill.Name.make("poteto-mode"),
  path: Skill.Info.fields.path.make("/workspace/poteto-mode/SKILL.md"),
  content: "",
});

await test("a task, --on with an optional task, --off with an optional message, or nothing", () => {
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

await test("a flag inside a task is part of the task", () => {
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
  readonly list?: Error;
  readonly assert?: Error;
}) {
  const storage = new MemoryStorage();
  const store = new RunStore(storage);
  await store.putMode("ses_owner", { mode: "persistent" });
  const base = fakeCtx({
    storage,
    sessions: [{ id: "ses_owner", location: { directory: "/workspace" } }],
  });
  const ctx = Object.assign(base.ctx, {
    skill: {
      ...base.ctx.skill,
      list: async () => {
        if (outcome.list !== undefined) throw outcome.list;
        const session = await base.ctx.session.get({ sessionID: "ses_owner" });
        return {
          location: session.location,
          data: outcome.listed === false ? [] : [modeSkill],
        };
      },
    },
    permission: {
      ...base.ctx.permission,
      assert: () => {
        if (outcome.assert !== undefined) throw outcome.assert;
        return Promise.resolve();
      },
    },
  });
  const mode = new ModeController(ctx, {
    store,
    modelsText: () => Promise.resolve(""),
    onRunClosed: () => Promise.resolve(),
  });
  const event: SessionPrompt = {
    sessionID: Session.ID.make("ses_owner"),
    messageID: SessionMessage.ID.make("msg_1"),
    prompt: { text: "next task" },
    delivery: "steer",
  };
  return mode.preparePrompt(event).then(() => event.prompt.skills ?? []);
}

// The plugin host reports a deny and a rejection with feedback as a Tool.Error, and a plain rejection as itself.
const toolError = (tag: string) =>
  Object.assign(new Error("Permission denied: skill"), {
    _tag: "Tool.Error",
    error: { _tag: tag },
  });

await test("persistent mode attaches poteto-mode to each prompt the session's skill permission allows", async () => {
  expect(await persistentPrompt({})).toEqual([{ id: MODE_SKILL }]);
});

await test("a denied, rejected or unavailable poteto-mode leaves the prompt admitted without it", async () => {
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

await test("a one-shot run whose task is still queued adds no pointer to the work before it", async () => {
  const storage = new MemoryStorage();
  const store = new RunStore(storage);
  const run = await store.createRun("ses_owner");
  // `/poteto-mode <task>` sent with queue delivery: OpenCode delivers the task once the current work finishes.
  await store.putMode("ses_owner", {
    mode: "one-shot",
    runID: run.id,
    queued: true,
  });
  const mode = new ModeController(fakeCtx({ storage }).ctx, {
    store,
    modelsText: () => Promise.resolve(""),
    onRunClosed: () => Promise.resolve(),
  });
  const turn = (...messages: SessionContext["messages"]): SessionContext => ({
    sessionID: Session.ID.make("ses_owner"),
    model: Model.Ref.make({
      providerID: Model.Ref.fields.providerID.make("scripted"),
      id: Model.Ref.fields.id.make("tiered"),
    }),
    system: [],
    messages,
    options: {},
    agent: Agent.ID.make("general"),
    tools: {},
  });
  const pointer = `Poteto mode run ${run.id} is still in progress`;

  const before = turn(Message.user("the earlier task"));
  await mode.contextHook(before);
  expect(JSON.stringify(before.messages)).not.toContain(pointer);

  const task = Object.assign(Message.user("the queued task"), {
    metadata: { pstack: { runID: run.id, mode: "one-shot" } },
  });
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

await test("any other failure of the skill check blocks admission instead of silently dropping the mode", async () => {
  const outage = new Error("The skill registry is unavailable.");
  await expect(persistentPrompt({ list: outage })).rejects.toBe(outage);
});
