import { readFile } from "node:fs/promises";

const timestamp = /^\d{1,20}\.\d{6}$/;
const token = /\[benny:(bug|performance|other)\]/g;
const marker =
  /^\[benny:(bug|performance|other)\](?: tracker=(https?:\/\/\S+))?$/;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function checkVerdict(
  thread: unknown,
  channel: string,
  root: string,
  author: string,
) {
  if (
    !channel ||
    !author ||
    !timestamp.test(root) ||
    !record(thread) ||
    thread["channel"] !== channel ||
    !Array.isArray(thread["messages"])
  )
    return { status: "invalid" };
  const messages: unknown[] = thread["messages"];
  if (!messages.every(record)) return { status: "invalid" };
  const [parent, duplicate] = messages.filter(
    (message) => message["ts"] === root,
  );
  if (
    !parent ||
    duplicate ||
    parent["deleted"] === true ||
    parent["subtype"] === "message_deleted" ||
    (Boolean(parent["thread_ts"]) && parent["thread_ts"] !== root)
  )
    return { status: "invalid" };

  const verdicts = [];
  for (const message of messages) {
    if (message["channel"] !== undefined && message["channel"] !== channel)
      return { status: "invalid" };
    if (
      message["ts"] === root ||
      message["deleted"] === true ||
      message["subtype"] === "message_deleted"
    )
      continue;
    const identified =
      message["user"] === undefined
        ? typeof message["bot_id"] === "string" ||
          typeof message["subtype"] === "string"
        : typeof message["user"] === "string";
    if (
      typeof message["ts"] !== "string" ||
      !timestamp.test(message["ts"]) ||
      message["thread_ts"] !== root ||
      !identified
    )
      return { status: "invalid" };
    const text = message["text"];
    if (message["user"] !== author || typeof text !== "string") continue;
    const tokens = text.match(token);
    if (!tokens) continue;
    const match = marker.exec(text.trimEnd().split(/\r?\n/).at(-1) ?? "");
    const status = match?.[1];
    const tracker = match?.[2];
    if (
      tokens.length !== 1 ||
      status === undefined ||
      (status === "other" && tracker !== undefined)
    )
      return { status: "invalid" };
    verdicts.push({ status, ...(tracker === undefined ? {} : { tracker }) });
  }
  if (verdicts.length > 1) return { status: "conflict" };
  return verdicts[0] ?? { status: "absent" };
}

const present = (value: string | undefined): value is string =>
  value !== undefined && value !== "";

if (import.meta.main) {
  const [file, channel, root, author] = process.argv.slice(2);
  if (
    !present(file) ||
    !present(channel) ||
    !present(root) ||
    !present(author) ||
    process.argv.length !== 6
  ) {
    console.error(
      "Usage: bun check-verdict.ts <slack-thread.json> <channel-id> <root-ts> <triage-user-id>",
    );
    process.exit(2);
  }
  let thread: unknown;
  try {
    thread = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    console.error(
      `Failed to read ${file} as JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  const result = checkVerdict(thread, channel, root, author);
  console.log(JSON.stringify(result));
  if (result.status === "invalid" || result.status === "conflict")
    process.exitCode = 1;
}
