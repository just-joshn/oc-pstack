/**
 * A stand-in for a Slack MCP server, for Benny end-to-end runs: a local stdio server (legacy MCP handshake) whose
 * workspace lives in one JSON file the test seeds and reads back.
 *
 *   SLACK_STATE   {"channels": {"<id>": {"messages": [{"ts", "user", "text", "thread_ts"?}]}}, "reactions": [], "posts": [],
 *                  "files"?: {"<id>": "<text>"}, "edits"?: []}
 *
 * Tools: read_thread, post_message, edit_message, add_reaction, get_permalink and download_file, which OpenCode exposes
 * as slack_<tool> when the server is named slack. Every post is appended to the channel and to `posts`, so a later run
 * sees earlier replies.
 */
import { readFileSync, writeFileSync } from "node:fs";

const stateFile = process.env["SLACK_STATE"] ?? "";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface Message {
  readonly ts: string;
  readonly user: string;
  text: string;
  readonly thread_ts?: string;
}
interface State {
  channels: Record<string, { messages: Message[] }>;
  reactions: { channel: string; ts: string; name: string; at: number }[];
  posts: {
    channel: string;
    thread_ts: string | null;
    text: string;
    at: number;
  }[];
  files?: Record<string, string>;
  edits?: { channel: string; ts: string; text: string; at: number }[];
}

const isMessage = (value: unknown): value is Message =>
  isRecord(value) &&
  typeof value["ts"] === "string" &&
  typeof value["user"] === "string" &&
  typeof value["text"] === "string" &&
  (value["thread_ts"] === undefined || typeof value["thread_ts"] === "string");
const isChannel = (value: unknown): value is { messages: Message[] } =>
  isRecord(value) &&
  Array.isArray(value["messages"]) &&
  value["messages"].every(isMessage);
const isReaction = (value: unknown): value is State["reactions"][number] =>
  isRecord(value) &&
  typeof value["channel"] === "string" &&
  typeof value["ts"] === "string" &&
  typeof value["name"] === "string" &&
  typeof value["at"] === "number";
const isPost = (value: unknown): value is State["posts"][number] =>
  isRecord(value) &&
  typeof value["channel"] === "string" &&
  (value["thread_ts"] === null || typeof value["thread_ts"] === "string") &&
  typeof value["text"] === "string" &&
  typeof value["at"] === "number";
const isEdit = (value: unknown): value is NonNullable<State["edits"]>[number] =>
  isRecord(value) &&
  typeof value["channel"] === "string" &&
  typeof value["ts"] === "string" &&
  typeof value["text"] === "string" &&
  typeof value["at"] === "number";
const isState = (value: unknown): value is State =>
  isRecord(value) &&
  isRecord(value["channels"]) &&
  Object.values(value["channels"]).every(isChannel) &&
  Array.isArray(value["reactions"]) &&
  value["reactions"].every(isReaction) &&
  Array.isArray(value["posts"]) &&
  value["posts"].every(isPost) &&
  (value["files"] === undefined ||
    (isRecord(value["files"]) &&
      Object.values(value["files"]).every(
        (content) => typeof content === "string",
      ))) &&
  (value["edits"] === undefined ||
    (Array.isArray(value["edits"]) && value["edits"].every(isEdit)));
const load = (): State => {
  const value: unknown = JSON.parse(readFileSync(stateFile, "utf8"));
  if (!isState(value))
    throw new Error("The Slack state file is not a workspace.");
  return value;
};
const save = (state: State) => {
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
};
const BOT = process.env["SLACK_BOT_USER"] ?? "U0BENNY";

const TOOLS = [
  {
    name: "read_thread",
    description:
      "Read a Slack message and every reply in its thread, oldest first.",
    inputSchema: {
      type: "object",
      properties: { channel: { type: "string" }, ts: { type: "string" } },
      required: ["channel", "ts"],
    },
  },
  {
    name: "post_message",
    description:
      "Post a message. Pass thread_ts to reply in a thread; without it the message is a new root message in the channel.",
    inputSchema: {
      type: "object",
      properties: {
        channel: { type: "string" },
        text: { type: "string" },
        thread_ts: { type: "string" },
      },
      required: ["channel", "text"],
    },
  },
  {
    name: "edit_message",
    description: "Replace the text of a message the bot posted earlier.",
    inputSchema: {
      type: "object",
      properties: {
        channel: { type: "string" },
        ts: { type: "string" },
        text: { type: "string" },
      },
      required: ["channel", "ts", "text"],
    },
  },
  {
    name: "download_file",
    description:
      "Download a file attached to a message, by its file ID. Returns the file's text.",
    inputSchema: {
      type: "object",
      properties: { file_id: { type: "string" } },
      required: ["file_id"],
    },
  },
  {
    name: "add_reaction",
    description: "Add an emoji reaction to a message.",
    inputSchema: {
      type: "object",
      properties: {
        channel: { type: "string" },
        ts: { type: "string" },
        name: { type: "string" },
      },
      required: ["channel", "ts", "name"],
    },
  },
  {
    name: "get_permalink",
    description: "The permalink of a message.",
    inputSchema: {
      type: "object",
      properties: { channel: { type: "string" }, ts: { type: "string" } },
      required: ["channel", "ts"],
    },
  },
];

function call(name: string, input: Record<string, string>) {
  const state = load();
  const channelID = input["channel"] ?? "";
  const ts = input["ts"] ?? "";
  const channel = state.channels[channelID];
  switch (name) {
    case "read_thread": {
      if (!channel) throw new Error(`channel_not_found: ${channelID}`);
      const root = channel.messages.find((message) => message.ts === ts);
      if (!root) throw new Error(`message_not_found: ${ts}`);
      const thread = root.thread_ts ?? root.ts;
      return {
        channel: channelID,
        messages: channel.messages.filter(
          (message) => message.ts === thread || message.thread_ts === thread,
        ),
      };
    }
    case "post_message": {
      if (!channel) throw new Error(`channel_not_found: ${channelID}`);
      const posted = `${String(Math.floor(Date.now() / 1000))}.${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
      const text = input["text"] ?? "";
      const threadTs = input["thread_ts"];
      channel.messages.push({
        ts: posted,
        user: BOT,
        text,
        ...(threadTs !== undefined && threadTs !== ""
          ? { thread_ts: threadTs }
          : {}),
      });
      state.posts.push({
        channel: channelID,
        thread_ts: input["thread_ts"] ?? null,
        text,
        at: Date.now(),
      });
      save(state);
      return { ok: true, ts: posted };
    }
    case "edit_message": {
      const message = channel?.messages.find(
        (entry) => entry.ts === ts && entry.user === BOT,
      );
      if (!message) throw new Error(`cant_update_message: ${ts}`);
      message.text = input["text"] ?? "";
      state.edits ??= [];
      state.edits.push({
        channel: channelID,
        ts,
        text: message.text,
        at: Date.now(),
      });
      save(state);
      return { ok: true, ts };
    }
    case "download_file": {
      const file = state.files?.[input["file_id"] ?? ""];
      if (file === undefined)
        throw new Error(`file_not_found: ${String(input["file_id"])}`);
      return { file_id: input["file_id"], text: file };
    }
    case "add_reaction":
      state.reactions.push({
        channel: channelID,
        ts,
        name: input["name"] ?? "",
        at: Date.now(),
      });
      save(state);
      return { ok: true };
    case "get_permalink":
      return {
        permalink: `https://example.slack.com/archives/${channelID}/p${ts.replace(".", "")}`,
      };
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

function send(message: Record<string, unknown>) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

function handle(message: {
  id?: string | number;
  method?: string;
  params?: Record<string, unknown>;
}) {
  if (message.id === undefined || message.method === undefined) return;
  const id = message.id;
  switch (message.method) {
    case "initialize": {
      const protocolVersion = message.params?.["protocolVersion"];
      send({
        id,
        result: {
          protocolVersion:
            typeof protocolVersion === "string"
              ? protocolVersion
              : "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "slack", version: "1.0.0" },
        },
      });
      return;
    }
    case "ping": {
      send({ id, result: {} });
      return;
    }
    case "tools/list": {
      send({ id, result: { tools: TOOLS } });
      return;
    }
    case "tools/call": {
      const name = message.params?.["name"];
      const rawArguments = message.params?.["arguments"];
      const input: Record<string, string> = {};
      if (isRecord(rawArguments))
        for (const [key, value] of Object.entries(rawArguments))
          if (typeof value === "string") input[key] = value;
      try {
        send({
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  call(typeof name === "string" ? name : "", input),
                ),
              },
            ],
          },
        });
        return;
      } catch (error) {
        send({
          id,
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: error instanceof Error ? error.message : String(error),
              },
            ],
          },
        });
        return;
      }
    }
    default: {
      send({
        id,
        error: { code: -32601, message: `Method not found: ${message.method}` },
      });
      return;
    }
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;
  let newline = buffer.indexOf("\n");
  while (newline !== -1) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line) {
      const value: unknown = JSON.parse(line);
      if (!isRecord(value))
        throw new Error(`The request is not a JSON-RPC message: ${line}`);
      const id = value["id"];
      const method = value["method"];
      const params = value["params"];
      handle({
        ...(typeof id === "string" || typeof id === "number" ? { id } : {}),
        ...(typeof method === "string" ? { method } : {}),
        ...(isRecord(params) ? { params } : {}),
      });
    }
    newline = buffer.indexOf("\n");
  }
});
process.stdin.on("end", () => process.exit(0));
