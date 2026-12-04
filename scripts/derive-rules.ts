#!/usr/bin/env node
/**
 * Turns direct edits of vendored files into substitution rules.
 *
 *   node scripts/derive-rules.ts --id <prefix> --spec <design reference> --why <reason> <shipped path>...
 *
 * Each shipped path is compared with what `scripts/vendor.ts` currently builds for it. Pass every edited file in one
 * call: token allow entries for new text may only hold once all of their rules exist. Every changed hunk becomes one
 * exact-match rule (count 1), widened with context lines until it matches once, and is appended to
 * upstream/substitutions.yaml after the candidate build reproduces every edited file byte for byte.
 */
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import {
  build,
  loadRevisions,
  occurrences,
  ROOT,
  type Substitutions,
} from "./vendor.ts";

const SUBSTITUTIONS = path.join(ROOT, "upstream", "substitutions.yaml");

interface Hunk {
  readonly before: number;
  readonly beforeEnd: number;
  readonly after: number;
  readonly afterEnd: number;
}

export function hunks(a: readonly string[], b: readonly string[]): Hunk[] {
  const table = Array.from(
    { length: a.length + 1 },
    () => new Uint32Array(b.length + 1),
  );
  // Every row and cell exists; the fallback only satisfies indexed-access checking.
  const cell = (row: number, column: number): number =>
    table[row]?.[column] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    const row = table[i];
    if (row === undefined) continue;
    for (let j = b.length - 1; j >= 0; j--)
      row[j] =
        a[i] === b[j]
          ? cell(i + 1, j + 1) + 1
          : Math.max(cell(i + 1, j), cell(i, j + 1));
  }
  const result: Hunk[] = [];
  let i = 0;
  let j = 0;
  let open: { before: number; after: number } | undefined;
  const close = () => {
    if (open)
      result.push({
        before: open.before,
        beforeEnd: i,
        after: open.after,
        afterEnd: j,
      });
    open = undefined;
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      close();
      i++;
      j++;
    } else {
      open ??= { before: i, after: j };
      if (j < b.length && (i === a.length || cell(i, j + 1) >= cell(i + 1, j)))
        j++;
      else i++;
    }
  }
  close();
  return result;
}

/** A literal block that round-trips exactly: `|-` strips the final line break, `|+` keeps trailing ones. */
function blockScalar(key: string, text: string) {
  const keep = text.endsWith("\n");
  const lines = (keep ? text.slice(0, -1) : text).split("\n");
  const indent = /^\s/.test(lines.find((line) => line.length > 0) ?? "")
    ? "2"
    : "";
  return [
    `    ${key}: |${indent}${keep ? "+" : "-"}`,
    ...lines.map((line) => (line.length > 0 ? `      ${line}` : "")),
  ].join("\n");
}

const quote = (value: string) => JSON.stringify(value);

/**
 * `parse` returns `any`; the later code relies on the documented substitutions shape, so a malformed file is
 * reported here instead of failing somewhere less obvious.
 */
const isSubstitutions = (value: unknown): value is Substitutions =>
  typeof value === "object" &&
  value !== null &&
  "schema" in value &&
  value.schema === 1 &&
  "tokens" in value &&
  Array.isArray(value.tokens) &&
  "rules" in value &&
  Array.isArray(value.rules) &&
  "allow" in value &&
  Array.isArray(value.allow);

function parseSubstitutions(source: string): Substitutions {
  const value: unknown = parse(source);
  if (!isSubstitutions(value))
    throw new Error(
      "substitutions.yaml does not match the substitutions schema",
    );
  return value;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      id: { type: "string" },
      spec: { type: "string" },
      why: { type: "string" },
    },
  });
  if (
    typeof values.id !== "string" ||
    values.id === "" ||
    typeof values.spec !== "string" ||
    values.spec === "" ||
    typeof values.why !== "string" ||
    values.why === "" ||
    positionals.length === 0
  )
    throw new Error(
      "usage: --id <prefix> --spec <reference> --why <reason> <shipped path>...",
    );
  const revisions = await loadRevisions();
  const yaml = await readFile(SUBSTITUTIONS, "utf8");
  const substitutions = parseSubstitutions(yaml);
  const ids = new Set(substitutions.rules.map((rule) => rule.id));
  const result = await build(revisions, substitutions);
  const entries: string[] = [];
  const edited = new Map<string, string>();
  for (const shipped of positionals) {
    const destination = path.relative(ROOT, path.resolve(shipped));
    const file = result.files.find(
      (entry) => entry.destination === destination,
    );
    const output = result.outputs.get(destination);
    if (!file || !output)
      throw new Error(`${destination} is not a vendored file`);
    const built = new TextDecoder().decode(output.bytes);
    const target = await readFile(path.join(ROOT, destination), "utf8");
    edited.set(destination, target);
    if (built === target) continue;
    const name = destination
      .replace(/^plugins\/pstack\//, "")
      .replace(/(\/SKILL)?\.md$/, "")
      .replaceAll("/", ".");
    let serial = 0;
    const a = built.split("\n");
    const b = target.split("\n");
    // Widen each hunk until its text occurs once in the built file; a hunk that reaches its predecessor merges with it,
    // so the rules never overlap and apply in order.
    const ranges: Hunk[] = [];
    for (const hunk of hunks(a, b)) {
      let range = { ...hunk };
      for (;;) {
        const previous = ranges.at(-1);
        if (previous && range.before < previous.beforeEnd) {
          ranges.pop();
          range = {
            before: previous.before,
            beforeEnd: range.beforeEnd,
            after: previous.after,
            afterEnd: range.afterEnd,
          };
        }
        const find = a.slice(range.before, range.beforeEnd).join("\n");
        // The text this rule meets: every earlier range already replaced, the rest still as built.
        const last = ranges.at(-1);
        const meets = last
          ? [...b.slice(0, last.afterEnd), ...a.slice(last.beforeEnd)].join(
              "\n",
            )
          : built;
        // Both sides keep at least one whole line, so joining lines never leaves or drops a separator.
        const whole =
          range.beforeEnd > range.before && range.afterEnd > range.after;
        if (whole && find.length > 0 && occurrences(meets, find) === 1) break;
        if (range.before === 0 && range.beforeEnd === a.length)
          throw new Error(`${destination}: no unique context for a hunk`);
        if (range.before > 0)
          range = {
            ...range,
            before: range.before - 1,
            after: range.after - 1,
          };
        if (range.beforeEnd < a.length)
          range = {
            ...range,
            beforeEnd: range.beforeEnd + 1,
            afterEnd: range.afterEnd + 1,
          };
      }
      ranges.push(range);
    }
    let current = built;
    for (const range of ranges) {
      const find = a.slice(range.before, range.beforeEnd).join("\n");
      const replace = b.slice(range.after, range.afterEnd).join("\n");
      if (occurrences(current, find) !== 1)
        throw new Error(
          `${destination}: a rule's context is not unique in order`,
        );
      current = current.replace(find, () => replace);
      let id: string;
      do id = `${values.id}.${name}.${String(++serial)}`;
      while (ids.has(id));
      ids.add(id);
      entries.push(
        [
          `  - id: ${id}`,
          `    file: ${file.source}`,
          `    count: 1`,
          `    spec: ${quote(values.spec)}`,
          `    why: ${quote(values.why)}`,
          blockScalar("find", find),
          blockScalar("replace", replace),
        ].join("\n"),
      );
    }
    if (current !== target)
      throw new Error(
        `${destination}: derived rules do not reproduce the edit`,
      );
  }
  if (entries.length === 0) {
    console.log("no changes");
    return;
  }
  const marker = "\nallow:\n";
  const at = yaml.indexOf(marker);
  if (at === -1)
    throw new Error("substitutions.yaml has no top-level allow key");
  // No blank line may follow an entry: it would become part of a `|+` block above it.
  const candidate = `${yaml.slice(0, at).replace(/\n+$/, "")}\n${entries.join("\n")}${yaml.slice(at)}`;
  const rebuilt = await build(revisions, parseSubstitutions(candidate));
  const problems = [...rebuilt.problems];
  for (const [destination, text] of edited) {
    const bytes = rebuilt.outputs.get(destination)?.bytes;
    if (!bytes || new TextDecoder().decode(bytes) !== text)
      problems.push(`${destination}: rebuild differs from the edit`);
  }
  if (problems.length > 0)
    throw new Error(
      `Rules not appended; the rebuild has problems:\n${problems.join("\n")}`,
    );
  const temporary = `${SUBSTITUTIONS}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, candidate, { flag: "wx" });
    if ((await readFile(SUBSTITUTIONS, "utf8")) !== yaml)
      throw new Error(
        "Substitutions changed during derivation. Run the command again.",
      );
    await rename(temporary, SUBSTITUTIONS);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(
    `appended ${String(entries.length)} rule(s); rebuild reproduces ${String(edited.size)} file(s)`,
  );
}

if (import.meta.main) await main();
