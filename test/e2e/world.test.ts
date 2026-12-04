import {
  after as afterAll,
  before as beforeAll,
  describe,
  test,
} from "node:test";
import { expect } from "expect";
import { at, run } from "../integration/harness.ts";
import {
  disposeInstalledPackage,
  E2E_REPO,
  startWorld,
  type World,
} from "./world.ts";

const enabled = process.env["OC_PSTACK_E2E_OPENAI"] === "1" && E2E_REPO !== "";
let world: World;

async function shell(command: string) {
  const session = await world.client.session.create({
    ...at(world),
    title: `shell: ${command.slice(0, 30)}`,
  });
  await world.client.session
    .shell({ sessionID: session.id, command })
    .catch(() => undefined);
  await world.client.experimental.session
    .wait({ sessionID: session.id })
    .catch(() => undefined);
  const messages = await world.client.session.context({
    sessionID: session.id,
  });
  const shellMessage = messages
    .toReversed()
    .find((message) => message.type === "shell");
  return shellMessage === undefined
    ? JSON.stringify(messages.at(-1) ?? {})
    : JSON.stringify(shellMessage);
}

await describe("the end-to-end world", { skip: !enabled }, async () => {
  beforeAll(
    async () => {
      world = await startWorld();
    },
    { timeout: 600_000 },
  );

  afterAll(async () => {
    await world.stop();
    await disposeInstalledPackage();
  });

  await test("the project is a clone of the disposable repository, made through the scoped credential helper", async () => {
    expect(
      await run(
        "git",
        ["remote", "get-url", "origin"],
        world.project,
        world.env,
      ),
    ).toBe(`https://github.com/${E2E_REPO}.git`);
    expect(
      await run("git", ["log", "--oneline", "-1"], world.project, world.env),
    ).not.toBe("");
  });

  await test(
    "gh reaches the disposable repository and nothing else",
    { timeout: 120_000 },
    async () => {
      expect(
        await shell("gh repo view --json nameWithOwner --jq .nameWithOwner"),
      ).toContain(E2E_REPO);
      const token = await shell("gh auth token");
      expect(token).not.toMatch(/gh[opsu]_[A-Za-z0-9]{20,}/);
      const other = await shell("gh pr list --repo cli/cli --limit 1");
      expect(other).toContain("refused");
      const graphql = await shell(
        `gh api graphql -f query='mutation { __typename }'`,
      );
      expect(graphql).toContain("refused");
    },
  );

  await test(
    "opencode api in the model's shell reaches this world's own server",
    { timeout: 120_000 },
    async () => {
      const output = await shell(
        `opencode api session.list --param directory=${world.project}`,
      );
      expect(output).toContain("shell: opencode api");
    },
  );

  await test(
    "the model answers on the operator's OpenAI access",
    { timeout: 180_000 },
    async () => {
      const session = await world.client.session.create({
        ...at(world),
        title: "hello",
      });
      await world.client.session.prompt({
        sessionID: session.id,
        text: "Reply with exactly: ready",
      });
      await world.client.experimental.session.wait({ sessionID: session.id });
      const reply = JSON.stringify(
        (await world.client.session.context({ sessionID: session.id })).filter(
          (message) => message.type === "assistant",
        ),
      );
      expect(reply.toLowerCase()).toContain("ready");
    },
  );
});
