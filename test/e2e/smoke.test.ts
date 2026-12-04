import {
  after as afterAll,
  before as beforeAll,
  describe,
  test,
} from "node:test";
import { expect } from "expect";
import {
  at,
  type Server,
  startServer,
  toolCalls,
} from "../integration/harness.ts";
import { admitPlaybookModel, E2E_MODEL } from "./model.ts";

const enabled = process.env["OC_PSTACK_E2E_OPENAI"] === "1";
let server: Server;

await describe("real model smoke", { skip: !enabled }, async () => {
  beforeAll(
    async () => {
      server = await startServer({
        model: E2E_MODEL,
        projectFiles: {
          "src/calc.mjs": "export function add(a, b) {\n  return a + b\n}\n",
          "package.json": '{ "name": "calc", "type": "module" }\n',
        },
      });
      await admitPlaybookModel(server);
    },
    { timeout: 180_000 },
  );

  afterAll(async () => {
    await server.stop();
  });

  await test(
    "the model answers a plain prompt",
    { timeout: 180_000 },
    async () => {
      const session = await server.client.session.create({
        ...at(server),
        title: "smoke",
      });
      await server.client.session.prompt({
        sessionID: session.id,
        text: "Reply with exactly the word: ready",
      });
      await server.client.experimental.session.wait({ sessionID: session.id });
      const messages = await server.client.session.context({
        sessionID: session.id,
      });
      const reply = messages
        .filter((message) => message.type === "assistant")
        .map((message) => JSON.stringify(message.content))
        .join(" ");
      console.log("SMOKE REPLY", reply.slice(0, 300));
      expect(reply.toLowerCase()).toContain("ready");
    },
  );

  await test(
    "a read-only /poteto-mode task runs on the real model",
    { timeout: 600_000 },
    async () => {
      const session = await server.client.session.create({
        ...at(server),
        title: "poteto smoke",
      });
      await server.client.session.command({
        sessionID: session.id,
        name: "poteto-mode",
        text: "Use the read-only Investigation playbook. Use OpenCode's read tool to inspect src/calc.mjs, then explain how add() works. Do not change any file.",
      });
      await server.client.experimental.session.wait({ sessionID: session.id });
      const calls = await toolCalls(server, session.id);
      console.log(
        "TOOLS",
        JSON.stringify(
          calls.map((part) => [
            part.name,
            part.state.status,
            JSON.stringify(part.state.input).slice(0, 160),
          ]),
        ),
      );
      const messages = await server.client.session.context({
        sessionID: session.id,
      });
      const usage = messages.flatMap((message) =>
        message.type === "assistant" && "tokens" in message
          ? [message.tokens]
          : [],
      );
      console.log("USAGE", JSON.stringify(usage));
      const last = messages
        .filter((message) => message.type === "assistant")
        .at(-1);
      console.log(
        "FINAL",
        JSON.stringify(last && "content" in last ? last.content : "").slice(
          0,
          1500,
        ),
      );
      expect(
        calls.every(
          (part) =>
            part.state.status !== "error" || !part.name.startsWith("pstack_"),
        ),
      ).toBe(true);
      expect(
        calls.some(
          (part) =>
            part.name === "read" &&
            part.state.status === "completed" &&
            String(part.state.input?.["path"]).endsWith("src/calc.mjs"),
        ),
      ).toBe(true);
    },
  );
});
