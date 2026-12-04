/**
 * A local OpenAI-compatible chat endpoint that answers from a script instead of a model, so integration tests drive
 * real OpenCode sessions, tool calls, permissions and subagents without any model call.
 *
 * The default script reads the current turn: the user messages after the last assistant reply that made no tool call.
 *
 *   CALL <tool> <json>   one line per tool call, made in order, one per model step
 *   REPLY <text>         the final text once every CALL has been made (default: "Scripted reply.")
 *   SCRIPTED-ERROR       answer with HTTP 400, which OpenCode does not retry, so the round fails
 *
 * A request without tools, such as a title request, gets plain text. A test can replace the script per request.
 */
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

export interface ChatMessage {
  readonly role: string;
  readonly content?: unknown;
  readonly tool_calls?: readonly {
    readonly id: string;
    readonly function: { readonly name: string; readonly arguments: string };
  }[];
  readonly tool_call_id?: string;
}

export interface ChatRequest {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly tools?: readonly { readonly function: { readonly name: string } }[];
  readonly stream?: boolean;
}

export type Reply =
  | { readonly text: string }
  | { readonly call: { readonly name: string; readonly input: unknown } }
  | {
      readonly status: number;
      readonly message: string;
      readonly code?: string;
    };

export interface ScriptedModel {
  readonly baseURL: string;
  readonly requests: ChatRequest[];
  script: ((request: ChatRequest) => Reply | undefined) | undefined;
  readonly close: () => Promise<void>;
}

export const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .map((part: unknown) =>
            typeof part === "object" &&
            part !== null &&
            (part as { type?: unknown }).type === "text"
              ? String((part as { text?: unknown }).text ?? "")
              : "",
          )
          .join("\n")
      : "";

export function currentTurn(messages: readonly ChatMessage[]) {
  let start = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!;
    if (
      message.role === "assistant" &&
      (message.tool_calls?.length ?? 0) === 0
    ) {
      start = index + 1;
      break;
    }
  }
  const turn = messages.slice(start);
  return {
    text: turn
      .filter((message) => message.role === "user")
      .map((message) => textOf(message.content))
      .join("\n"),
    calls: turn
      .filter((message) => message.role === "assistant")
      .reduce((count, message) => count + (message.tool_calls?.length ?? 0), 0),
    results: turn
      .filter((message) => message.role === "tool")
      .map((message) => textOf(message.content)),
  };
}

function summaryTemplate(request: ChatRequest) {
  for (const message of request.messages.toReversed()) {
    const match = /<template>\n([\s\S]*?)\n<\/template>/.exec(
      textOf(message.content),
    );
    if (match) return match[1]!;
  }
  return undefined;
}

export function defaultReply(request: ChatRequest): Reply {
  if (!request.tools || request.tools.length === 0)
    return { text: "Scripted reply." };
  const turn = currentTurn(request.messages);
  // Compaction asks for its template's sections; answer with each placeholder filled in as "(none)".
  if (/structured summary|summary template/.test(turn.text)) {
    const template = summaryTemplate(request);
    if (template) return { text: template.replace(/\[[^\]\n]*\]/g, "(none)") };
  }
  const directives = turn.text.split("\n").flatMap((line) => {
    const match = /^CALL (\S+) (.*)$/.exec(line.trim());
    return match
      ? [{ name: match[1]!, input: JSON.parse(match[2]!) as unknown }]
      : [];
  });
  const next = directives[turn.calls];
  if (next) return { call: next };
  if (turn.text.includes("SCRIPTED-ERROR"))
    return { status: 400, message: "scripted failure" };
  const reply = /^REPLY (.*)$/m.exec(turn.text);
  return { text: reply ? reply[1]! : "Scripted reply." };
}

async function body(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export async function startScriptedModel(): Promise<ScriptedModel> {
  const requests: ChatRequest[] = [];
  let counter = 0;
  const model: ScriptedModel = {
    baseURL: "",
    requests,
    script: undefined,
    close: async () => {},
  };

  const respond = (
    response: ServerResponse,
    chat: ChatRequest,
    reply: Reply,
  ) => {
    if ("status" in reply) {
      response.writeHead(reply.status, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          error: {
            message: reply.message,
            type: "invalid_request_error",
            code: reply.code,
          },
        }),
      );
      return;
    }
    const id = `chatcmpl-${++counter}`;
    const created = Math.floor(Date.now() / 1000);
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    const call =
      "call" in reply
        ? {
            id: `call_${counter}`,
            type: "function",
            function: {
              name: reply.call.name,
              arguments: JSON.stringify(reply.call.input),
            },
          }
        : undefined;
    const finish = call ? "tool_calls" : "stop";
    if (!chat.stream) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          id,
          object: "chat.completion",
          created,
          model: chat.model,
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: call ? null : (reply as { text: string }).text,
                ...(call ? { tool_calls: [call] } : {}),
              },
              finish_reason: finish,
            },
          ],
          usage,
        }),
      );
      return;
    }
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    const chunk = (choices: unknown[], extra: Record<string, unknown> = {}) =>
      response.write(
        `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model: chat.model, choices, ...extra })}\n\n`,
      );
    chunk([
      {
        index: 0,
        delta: call
          ? { role: "assistant", tool_calls: [{ index: 0, ...call }] }
          : { role: "assistant", content: (reply as { text: string }).text },
        finish_reason: null,
      },
    ]);
    chunk([{ index: 0, delta: {}, finish_reason: finish }]);
    chunk([], { usage });
    response.end("data: [DONE]\n\n");
  };

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "GET" && url.pathname.endsWith("/models")) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            object: "list",
            data: [{ id: "test", object: "model" }],
          }),
        );
        return;
      }
      if (
        request.method !== "POST" ||
        !url.pathname.endsWith("/chat/completions")
      ) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end("{}");
        return;
      }
      const chat = JSON.parse(await body(request)) as ChatRequest;
      requests.push(chat);
      respond(response, chat, model.script?.(chat) ?? defaultReply(chat));
    })().catch((error: unknown) => {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          error: {
            message: error instanceof Error ? error.message : String(error),
          },
        }),
      );
    });
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
  return Object.assign(model, {
    baseURL: `http://127.0.0.1:${port}/v1`,
    close: () =>
      new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      ),
  });
}

export function scriptedProvider(baseURL: string) {
  const capabilities = { tools: true, input: ["text"], output: ["text"] };
  const limit = { context: 200_000, output: 8_192 };
  return {
    scripted: {
      name: "Scripted",
      package: "@opencode/ai/providers/openai-compatible",
      settings: { baseURL, apiKey: "test" },
      models: {
        test: { name: "Scripted test", capabilities, limit },
        tiered: {
          name: "Scripted tiered",
          capabilities,
          limit,
          variants: ["low", "medium", "high", "xhigh", "max"].map((id) => ({
            id,
          })),
        },
      },
    },
  };
}
