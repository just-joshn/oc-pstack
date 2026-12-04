import { test } from "node:test";
import { expect } from "expect";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import path from "node:path";
import { json } from "node:stream/consumers";
import { probeText, warmLocation } from "../e2e/model.ts";
import { REPO_ROOT } from "../paths.ts";
import { startServer } from "./harness.ts";

await test(
  "the Opus Fast probe observes the request and the speed returned by the provider",
  { timeout: 60_000 },
  async () => {
    const ref = {
      providerID: "anthropic",
      id: "claude-opus-5-5-fast",
      variant: "xhigh",
    };
    const underlyingModel = "claude-opus-5-5";
    const provider = createServer((request, response) => {
      json(request)
        .then((body) => {
          if (
            typeof body !== "object" ||
            body === null ||
            !("messages" in body) ||
            !("speed" in body) ||
            body.speed !== "fast" ||
            !("output_config" in body) ||
            typeof body.output_config !== "object" ||
            body.output_config === null ||
            !("effort" in body.output_config) ||
            body.output_config.effort !== "xhigh"
          ) {
            response.writeHead(400).end("Unexpected probe");
            return;
          }
          const nonce = /ready-[a-f0-9]{8}/.exec(
            JSON.stringify(body.messages),
          )?.[0];
          if (nonce === undefined) {
            response.writeHead(400).end("Unexpected probe");
            return;
          }
          // A 200 response can still be standard speed. Preserve that evidence independently of the request.
          const usage = {
            input_tokens: 5,
            output_tokens: 8,
            speed: "standard",
          };
          const frames = [
            {
              type: "message_start",
              message: {
                type: "message",
                id: "msg_test",
                role: "assistant",
                model: underlyingModel,
                content: [],
                usage,
              },
            },
            {
              type: "content_block_start",
              index: 0,
              content_block: { type: "text", text: "" },
            },
            {
              type: "content_block_delta",
              index: 0,
              delta: { type: "text_delta", text: nonce },
            },
            { type: "content_block_stop", index: 0 },
            {
              type: "message_delta",
              delta: { stop_reason: "end_turn", stop_sequence: null },
              usage,
            },
            { type: "message_stop" },
          ];
          response.writeHead(200, { "content-type": "text/event-stream" });
          response.end(
            frames
              .map(
                (frame) =>
                  `event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`,
              )
              .join(""),
          );
        })
        .catch(() => {
          response.writeHead(400).end("Invalid probe body");
        });
    });
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    try {
      const address = provider.address();
      if (address === null || typeof address === "string")
        throw new Error("Probe provider did not bind a TCP port");
      const server = await startServer({
        model: `${ref.providerID}/${ref.id}`,
        plugin: path.join(REPO_ROOT, "test/e2e/provider-probe"),
        env: (root) => ({
          OC_PSTACK_E2E_PROVIDER_WIRE: path.join(root, "provider-wire.jsonl"),
        }),
        config: {
          providers: {
            anthropic: {
              package: "@opencode/ai/providers/anthropic",
              settings: {
                baseURL: `http://127.0.0.1:${String(address.port)}/v1`,
                apiKey: "fixture",
              },
              models: {
                [ref.id]: {
                  modelID: underlyingModel,
                  name: "Opus Fast fixture",
                  body: { speed: "fast" },
                  variants: [
                    { id: ref.variant, settings: { effort: ref.variant } },
                  ],
                },
              },
            },
          },
        },
      });
      try {
        await warmLocation(server);
        expect((await probeText(server, ref)).tokens.output).toBe(8);
        const log = await readFile(
          path.join(server.root, "provider-wire.jsonl"),
          "utf8",
        );
        expect(
          log
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line) as unknown),
        ).toEqual([
          {
            kind: "request",
            ref: "anthropic/claude-opus-5-5-fast#xhigh",
            model: underlyingModel,
            effort: "xhigh",
            speed: "fast",
          },
          {
            kind: "response",
            ref: "anthropic/claude-opus-5-5-fast#xhigh",
            status: 200,
            speeds: ["standard"],
          },
        ]);
      } finally {
        await server.stop();
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        provider.close((error) => {
          if (error === undefined) resolve();
          else reject(error);
        });
        provider.closeAllConnections();
      });
    }
  },
);
