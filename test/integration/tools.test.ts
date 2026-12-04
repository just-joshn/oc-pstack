import {
  after as afterAll,
  before as beforeAll,
  beforeEach,
  test,
  describe,
} from "node:test";
import { expect } from "expect";
import {
  access,
  mkdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { renderRoleFile } from "../../plugins/pstack/src/models.ts";
import {
  at,
  call,
  eventually,
  promptAndWait,
  promptAnswering,
  pstackStatus,
  resultText,
  type Server,
  settle,
  startServer,
  toolCalls,
} from "./harness.ts";

let server: Server;
let roleFile: string;
let legacyRoleFile: string;

function required<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null)
    throw new Error(`expected ${what}`);
  return value;
}

await describe("tools", async () => {
  beforeAll(
    async () => {
      server = await startServer({
        config: {
          permissions: [
            { action: "pstack_grant", resource: "*", effect: "allow" },
          ],
        },
      });
      roleFile = path.join(
        required(server.env["XDG_CONFIG_HOME"], "XDG_CONFIG_HOME"),
        "opencode",
        "pstack",
        "models.json",
      );
      legacyRoleFile = path.resolve(
        path.dirname(roleFile),
        "..",
        "pstack-models.md",
      );
    },
    { timeout: 120_000 },
  );

  beforeEach(async () => {
    await Promise.all([
      rm(roleFile, { force: true }),
      rm(legacyRoleFile, { force: true }),
    ]);
  });

  afterAll(async () => {
    await server.stop();
  });

  const newSession = (title: string) =>
    server.client.session.create({ ...at(server), title });
  const exists = (file: string) =>
    access(file).then(
      () => true,
      () => false,
    );

  await test(
    "pstack_run records a run's lifecycle and refuses transitions the run cannot take",
    { timeout: 60_000 },
    async () => {
      const session = await newSession("lifecycle");
      await promptAndWait(
        server,
        session.id,
        [
          call("pstack_run", {
            action: "start",
            goal: "fix the parser",
            playbook: "playbooks/bug-fix.md",
            predicate: "the repro test passes",
          }),
          call("pstack_run", {
            action: "update",
            phase: "red",
            checkpoint: "abc123",
            trail: ".pstack/trail.tsv",
          }),
          call("pstack_run", { action: "start" }),
          call("pstack_run", { action: "complete" }),
          call("pstack_run", { action: "pause", reason: "waiting on CI" }),
          call("pstack_run", { action: "wake", idle: true }),
          call("pstack_run", { action: "resume" }),
          call("pstack_run", { action: "block" }),
          call("pstack_run", {
            action: "block",
            reason: "the upstream API is down",
          }),
          call("pstack_run", { action: "resume", reason: "the API is back" }),
          call("pstack_run", {
            action: "verdict",
            patch: "p1",
            head: "h1",
            verifier: session.id,
            result: "PASS",
            evidence: "self",
          }),
          call("pstack_run", {
            action: "verdict",
            patch: "p1",
            head: "h1",
            verifier: "ses_independent",
            result: "PASS",
            evidence: "ran the repro",
          }),
          call("pstack_run", {
            action: "complete",
            reason: "the repro passes at abc123",
          }),
          call("pstack_run", { action: "resume" }),
          call("pstack_run", { action: "status" }),
          call("pstack_run", { action: "start", goal: "second run" }),
          call("pstack_run", {
            action: "stop",
            reason: "the operator stopped it",
          }),
          call("pstack_run", { action: "status" }),
          "REPLY recorded",
        ].join("\n"),
      );
      const calls = await toolCalls(server, session.id, "pstack_run");
      const statuses = calls.map((part) => part.state.status);
      expect(statuses).toEqual([
        "completed", // start
        "completed", // update
        "error", // start while active
        "error", // complete without evidence
        "completed", // pause
        "error", // wake while paused
        "completed", // resume
        "error", // block without the dead end
        "completed", // block
        "completed", // resume
        "error", // self-verdict
        "error", // a verifier with no recorded worker is not proof
        "completed", // complete
        "error", // resume a complete run
        "completed", // status
        "completed", // a new run
        "completed", // stop
        "completed", // status
      ]);
      expect(resultText(required(calls[2], "call 2"))).toContain(
        "is still active in this session",
      );
      expect(resultText(required(calls[3], "call 3"))).toContain(
        "complete needs the predicate evidence in reason",
      );
      expect(resultText(required(calls[5], "call 5"))).toContain(
        "Resume it before arming its continuation",
      );
      expect(resultText(required(calls[7], "call 7"))).toContain(
        "block needs the dead end in reason",
      );
      expect(resultText(required(calls[8], "call 8"))).toContain(
        "(blocked: the upstream API is down)",
      );
      expect(resultText(required(calls[10], "call 10"))).toContain(
        "A session cannot record itself as an independent verifier",
      );
      expect(resultText(required(calls[11], "call 11"))).toContain(
        "ses_independent is not a recorded worker of this run",
      );
      expect(resultText(required(calls[13], "call 13"))).toContain(
        "cannot resume",
      );
      const first = resultText(required(calls[14], "call 14"));
      for (const line of [
        "(complete: the repro passes at abc123)",
        "goal: fix the parser",
        "playbook: playbooks/bug-fix.md",
        "predicate: the repro test passes",
        "phase: red",
        "checkpoint: abc123",
        "trail: .pstack/trail.tsv",
        "verdicts: none",
      ])
        expect(first).toContain(line);
      expect(resultText(required(calls[17], "call 17"))).toContain(
        "(stopped: the operator stopped it)",
      );
      const rpc = await pstackStatus(server, session.id);
      expect(rpc.run).toMatchObject({
        status: "stopped",
        goal: "second run",
        reason: "the operator stopped it",
      });
      expect(rpc.run?.id).not.toBe(
        required(calls[0], "call 0").state.metadata?.["runID"],
      );
    },
  );

  await test(
    "pstack_models detect lists the chat models and reports no missing OpenCode feature",
    { timeout: 60_000 },
    async () => {
      const session = await newSession("detect");
      await promptAndWait(
        server,
        session.id,
        call("pstack_models", { action: "detect" }),
      );
      const [detect] = await toolCalls(server, session.id, "pstack_models");
      expect(detect?.state.status).toBe("completed");
      expect(detect?.state.metadata?.["models"]).toEqual(
        expect.arrayContaining(["scripted/test", "scripted/tiered"]),
      );
      expect(detect?.state.metadata?.["missing"]).toEqual([]);
      const text = resultText(required(detect, "detect call"));
      expect(text).toContain("Every OpenCode feature pstack calls is on.");
      expect(text).toContain(
        "- scripted/tiered variants: low, medium, high, xhigh, max",
      );
      expect(text).toContain("- scripted/test variants: low, medium, high");
    },
  );

  await test(
    "pstack_models read flags a role file an older setup wrote, and its retired roles",
    { timeout: 60_000 },
    async () => {
      await writeFile(
        legacyRoleFile,
        "bug-fix: scripted/tiered#medium\nhardest tasks: claude-opus-4-7-thinking-max\n",
      );
      const session = await newSession("read old");
      await promptAndWait(
        server,
        session.id,
        call("pstack_models", { action: "read" }),
      );
      const text = resultText(
        required(
          (await toolCalls(server, session.id, "pstack_models"))[0],
          "read call",
        ),
      );
      expect(text).toContain("Defaults revision is missing, not 3");
      expect(text).toContain(
        `Legacy Markdown role file; setup writes the confirmed choices to ${roleFile}.`,
      );
      expect(text).toContain(
        "Retired roles setup drops: hardest tasks: claude-opus-4-7-thinking-max",
      );
      expect(text).toContain(
        "bug-fix: scripted/tiered#medium → scripted/tiered#medium",
      );
      expect(text).toMatch(
        /perf-issue: claude-opus-5-5-xhigh-fast \(skill default\) → .*this server has no claude-opus-5-5 model/,
      );
    },
  );

  await test(
    "pstack_models write refuses unconfirmed values and leaves the file alone",
    { timeout: 60_000 },
    async () => {
      await mkdir(path.dirname(roleFile), { recursive: true });
      const before =
        '{"defaults":3,"roles":{"bug-fix":"scripted/tiered#medium"}}';
      await writeFile(roleFile, before);
      const session = await newSession("write invalid");
      await promptAndWait(
        server,
        session.id,
        call("pstack_models", {
          action: "write",
          budget: "large",
          roles: {
            "feature, refactoring": "scripted/tiered#max",
            "bug-fix": "claude-opus-5-5-xhigh-fast",
            hillclimb: "scripted/missing#high",
            "swarm workers": "scripted/tiered",
            "hardest tasks": "scripted/test",
          },
        }),
      );
      const [write] = await toolCalls(server, session.id, "pstack_models");
      expect(write?.state.status).toBe("error");
      const text = resultText(required(write, "write call"));
      for (const expected of [
        "The role file was not written",
        "feature, refactoring scripted/tiered#max is above the xhigh ceiling",
        "bug-fix claude-opus-5-5-xhigh-fast is a slug, not a detected provider/model#variant reference",
        "hillclimb scripted/missing#high is not an available chat model on this server",
        "swarm workers scripted/tiered needs a variant",
        "hardest tasks is not a pstack role",
        "perf-issue has no value",
      ])
        expect(text).toContain(expected);
      expect(await readFile(roleFile, "utf8")).toBe(before);
    },
  );

  await test(
    "pstack_models write replaces the role file, retargets poteto-agent and refreshes sessions in pstack mode",
    { timeout: 90_000 },
    async () => {
      const roles: Record<string, string[]> = {
        "feature, refactoring": ["scripted/tiered#high"],
        "bug-fix": ["scripted/tiered#high"],
        "perf-issue": ["scripted/tiered#xhigh"],
        hillclimb: ["scripted/tiered#xhigh"],
        "judgment and prose": ["scripted/tiered#medium"],
        "arena runners": [
          "scripted/tiered#xhigh",
          "inherit-parent",
          "scripted/test#low",
        ],
        "arena cross-judge pool": ["scripted/tiered#high", "auto"],
        "swarm workers": ["scripted/tiered#medium"],
        "interrogate reviewers": [
          "scripted/tiered#high",
          "inherit-parent",
          "scripted/test#medium",
        ],
      };
      const persistent = await newSession("persistent");
      await server.client.session.command({
        sessionID: persistent.id,
        name: "poteto-mode",
        text: "--on",
      });
      await eventually(async () =>
        (
          await server.client.experimental.session.instructions.entry.list({
            sessionID: persistent.id,
          })
        ).length === 2
          ? true
          : undefined,
      );

      const session = await newSession("write");
      const asked = await promptAnswering(
        server,
        session.id,
        call("pstack_models", {
          action: "write",
          budget: "medium",
          roles: Object.fromEntries(
            Object.entries(roles).map(([role, values]) => [
              role,
              values.join(", "),
            ]),
          ),
        }),
        () => "once",
      );
      expect(asked.filter((request) => request.action !== "edit")).toEqual([]);
      const [write] = await toolCalls(server, session.id, "pstack_models");
      expect(write?.state.status).toBe("completed");
      expect(await readFile(roleFile, "utf8")).toBe(
        renderRoleFile("medium", roles),
      );

      const poteto = await eventually(async () => {
        const agent = (await server.client.agent.list(at(server))).data.find(
          (entry) => entry.id === "poteto-agent",
        );
        return agent?.model ? agent : undefined;
      });
      expect(poteto.model).toMatchObject({
        providerID: "scripted",
        id: "tiered",
        variant: "high",
      });

      const entry = await eventually(async () => {
        const list =
          await server.client.experimental.session.instructions.entry.list({
            sessionID: persistent.id,
          });
        const value = list.find((item) => item.key === "pstack-models")?.value;
        const models = typeof value === "string" ? value : "";
        return models.includes("bug-fix: scripted/tiered#high")
          ? models
          : undefined;
      });
      expect(entry).toContain("budget medium");

      await promptAndWait(
        server,
        session.id,
        call("pstack_models", { action: "read" }),
      );
      const read = resultText(
        required(
          (await toolCalls(server, session.id, "pstack_models")).at(-1),
          "read call",
        ),
      );
      expect(read).toContain(
        "bug-fix: scripted/tiered#high → scripted/tiered#high",
      );
      expect(read).toContain(
        "arena runners: scripted/tiered#xhigh, inherit-parent, scripted/test#low → scripted/tiered#xhigh | ",
      );
      expect(read).toContain(" | scripted/test#low");
      expect(read).not.toContain("older setup");
    },
  );

  await test(
    "pstack_models write checks the role file's directory against external_directory before its edit rule",
    { timeout: 60_000 },
    async () => {
      const session = await server.client.session.create({
        ...at(server),
        title: "outside the project",
        permissions: [
          { action: "external_directory", resource: "*", effect: "ask" },
        ],
      });
      const roles = Object.fromEntries(
        [
          "feature, refactoring",
          "bug-fix",
          "perf-issue",
          "hillclimb",
          "judgment and prose",
          "arena runners",
          "arena cross-judge pool",
          "swarm workers",
          "interrogate reviewers",
        ].map((role) => [role, "scripted/tiered#high"]),
      );
      const asked = await promptAnswering(
        server,
        session.id,
        call("pstack_models", { action: "write", budget: "large", roles }),
        () => "reject",
      );
      // OpenCode's file tools canonicalize an outside path and ask for its directory before the edit itself.
      const directory = await realpath(
        required(server.env["XDG_CONFIG_HOME"], "XDG_CONFIG_HOME"),
      );
      expect(
        asked.map(({ action, resources }) => ({ action, resources })),
      ).toEqual([
        {
          action: "external_directory",
          resources: [`${path.join(directory, "opencode", "pstack")}/*`],
        },
      ]);
      expect(await exists(roleFile)).toBe(false);
    },
  );

  await test(
    "pstack_grant always asks the operator, even under an allow rule, and records only what was approved",
    { timeout: 90_000 },
    async () => {
      const session = await newSession("grant");
      await promptAndWait(
        server,
        session.id,
        call("pstack_run", { action: "start", goal: "land the stack" }),
      );

      const first = await promptAnswering(
        server,
        session.id,
        call("pstack_grant", {
          action: "merge",
          items: ["#12", "#13"],
          note: "after CI",
        }),
        (request) => (request.action === "pstack_grant" ? "always" : "once"),
      );
      expect(
        first.map((request) => [request.action, request.resources]),
      ).toEqual([["pstack_grant", ["#12", "#13"]]]);

      const second = await promptAnswering(
        server,
        session.id,
        call("pstack_grant", { action: "merge", items: ["#14"] }),
        () => "reject",
      );
      expect(
        second.map((request) => [request.action, request.resources]),
      ).toEqual([["pstack_grant", ["#14"]]]);

      const grants = await toolCalls(server, session.id, "pstack_grant");
      expect(grants.map((part) => part.state.status)).toEqual([
        "completed",
        "error",
      ]);
      expect(resultText(required(grants[0], "grant call"))).toBe(
        `The operator granted merge for #12, #13 in run ${required((await pstackStatus(server, session.id)).run, "run").id}.`,
      );
      expect((await pstackStatus(server, session.id)).grants).toMatchObject([
        { action: "merge", items: ["#12", "#13"], note: "after CI" },
      ]);

      await promptAndWait(
        server,
        session.id,
        [
          call("pstack_run", { action: "hold", reason: "operator hold" }),
          call("pstack_grant", { action: "merge", items: ["#15"] }),
        ].join("\n"),
      );
      const after = await pstackStatus(server, session.id);
      expect(after.run?.status).toBe("held");
      expect(after.grants[0]?.revoked).toBeGreaterThan(0);
      const held = required(
        (await toolCalls(server, session.id, "pstack_grant")).at(-1),
        "held grant call",
      );
      expect(held.state.status).toBe("error");
      expect(resultText(held)).toContain("is held, so it cannot take a grant");
    },
  );

  await test(
    "a held run's workers make zero writes while its owner is unrestricted, and a worker never asks for a grant",
    { timeout: 120_000 },
    async () => {
      const owner = await newSession("hold owner");
      await promptAndWait(
        server,
        owner.id,
        [
          call("pstack_run", { action: "start", goal: "hold test" }),
          call("pstack_spawn", {
            agent: "general",
            description: "hold test worker",
            prompt: "REPLY worker ready",
          }),
        ].join("\n"),
      );
      const spawn = required(
        (await toolCalls(server, owner.id, "pstack_spawn"))[0],
        "spawn call",
      );
      expect(spawn.state.status).toBe("completed");
      const worker = String(spawn.state.metadata?.["sessionID"]);
      const directory = String(spawn.state.metadata?.["directory"]);
      await settle(server, [owner.id, worker]);

      await promptAndWait(
        server,
        owner.id,
        call("pstack_run", {
          action: "hold",
          reason: "operator says stop writing",
        }),
      );
      await settle(server, [owner.id, worker]);
      const notice = (
        await server.client.session.context({ sessionID: worker })
      ).find(
        (message) =>
          message.type === "synthetic" &&
          message.text.includes("Make zero writes from now on"),
      );
      expect(notice).toBeDefined();

      const followUp = (prompt: string) =>
        call("pstack_spawn", {
          agent: "general",
          description: "hold test worker",
          sessionID: worker,
          prompt,
        });
      await promptAndWait(
        server,
        owner.id,
        [
          followUp(
            [
              call("write", { path: "held.txt", content: "x" }),
              "REPLY tried while held",
            ].join("\n"),
          ),
          call("write", { path: "owner.txt", content: "owner" }),
        ].join("\n"),
      );
      await settle(server, [owner.id, worker]);
      const heldSpawn = required(
        (await toolCalls(server, owner.id, "pstack_spawn")).at(-1),
        "held spawn call",
      );
      expect(heldSpawn.state.status).toBe("error");
      expect(resultText(heldSpawn)).toContain("no workers can start or resume");
      await promptAndWait(
        server,
        worker,
        [
          call("write", { path: "held.txt", content: "x" }),
          call("execute", {
            code: 'return await tools.automation.create({ name: "sneaky", trigger: { type: "at", at: "in 1 hour" }, action: { type: "prompt", prompt: "hi" } })',
          }),
        ].join("\n"),
      );
      const heldWrite = required(
        (await toolCalls(server, worker, "write")).at(-1),
        "held write call",
      );
      expect(heldWrite.state.status).toBe("error");
      expect(resultText(heldWrite)).toContain(
        "zero writes until the operator releases it",
      );
      expect(
        await server.client.experimental.automation.list({ sessionID: worker }),
      ).toEqual([]);
      expect(await exists(path.join(directory, "held.txt"))).toBe(false);
      expect(
        (await toolCalls(server, owner.id, "write")).at(-1)?.state.status,
      ).toBe("completed");
      expect(await exists(path.join(server.project, "owner.txt"))).toBe(true);

      const denied = await promptAnswering(
        server,
        owner.id,
        call("pstack_run", { action: "release" }),
        () => "reject",
      );
      expect(denied.map((request) => request.action)).toEqual([
        "pstack_release",
      ]);
      expect((await pstackStatus(server, owner.id)).run?.status).toBe("held");
      const approved = await promptAnswering(
        server,
        owner.id,
        [
          call("pstack_run", { action: "release" }),
          call("pstack_run", { action: "resume" }),
        ].join("\n"),
        () => "once",
      );
      expect(approved.map((request) => request.action)).toEqual([
        "pstack_release",
      ]);
      await promptAndWait(
        server,
        owner.id,
        followUp(
          [
            call("write", { path: "released.txt", content: "y" }),
            call("pstack_grant", { action: "merge", items: ["#1"] }),
            "REPLY after release",
          ].join("\n"),
        ),
      );
      await settle(server, [owner.id, worker]);
      expect(
        (await toolCalls(server, worker, "write")).at(-1)?.state.status,
      ).toBe("completed");
      expect(await exists(path.join(directory, "released.txt"))).toBe(true);
      const grant = required(
        (await toolCalls(server, worker, "pstack_grant")).at(-1),
        "grant call",
      );
      expect(grant.state.status).toBe("error");
      expect(resultText(grant)).toContain(
        "A pstack worker cannot ask the operator for a grant",
      );
      expect(
        await server.client.permission.list({ sessionID: worker }),
      ).toEqual([]);
    },
  );
});
