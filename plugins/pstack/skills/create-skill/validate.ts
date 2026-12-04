import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function* prose(markdown: string) {
  let fence: string | undefined;
  for (const line of markdown.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== undefined) {
      if (
        marker?.startsWith(fence.charAt(0)) === true &&
        marker.length >= fence.length &&
        line.trim() === marker
      )
        fence = undefined;
      continue;
    }
    if (marker !== undefined) {
      fence = marker;
      continue;
    }
    yield line;
  }
}

function localLinks(markdown: string) {
  const links = new Set<string>();
  for (const line of prose(markdown)) {
    const pattern =
      /(?:\]\(\s*|^\s{0,3}\[[^\]]+\]:\s*)(?:<([^>]+)>|([^\s)]+))/g;
    for (const match of line.matchAll(pattern)) {
      const href = match[1] ?? match[2];
      if (href !== undefined && !/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href))
        links.add(href);
    }
  }
  return links;
}

function supportingPaths(markdown: string) {
  const paths = new Set<string>();
  for (const line of prose(markdown))
    for (const match of line.matchAll(/`([^`\s]+)`/g)) {
      const candidate = match[1];
      if (candidate === undefined || /[<>*{}$]/.test(candidate)) continue;
      const supporting =
        /^(?:\.{1,2}\/|references\/|scripts\/|assets\/|templates\/|playbooks\/)/.test(
          candidate,
        );
      if (supporting && /\.[A-Za-z0-9]+$/.test(candidate)) paths.add(candidate);
    }
  return paths;
}

function namedSkills(markdown: string) {
  const ids = new Set<string>();
  for (const line of prose(markdown))
    for (const match of line.matchAll(
      /(\*\*|`)([a-z0-9]+(?:-[a-z0-9]+)*)\1 skill\b/g,
    ))
      if (match[2] !== undefined) ids.add(match[2]);
  return ids;
}

export async function validateSkill(
  file: string,
  extraRoots: readonly string[] = [],
): Promise<string[]> {
  const problems: string[] = [];
  const directory = path.dirname(path.resolve(file));
  const id = path.basename(directory);
  if (path.basename(file) !== "SKILL.md" || id.length > 64 || !ID.test(id))
    problems.push(
      "Expected <lowercase-kebab-case-id>/SKILL.md (ID length: 1–64).",
    );
  const text = await readFile(file, "utf8");
  const frontmatter = FRONTMATTER.exec(text);
  if (!frontmatter) return [...problems, "Add a YAML frontmatter block."];
  let fields: unknown;
  try {
    fields = parse(frontmatter[1] ?? "");
  } catch {
    return [...problems, "Frontmatter is not valid YAML."];
  }
  if (!isObject(fields))
    return [...problems, "Frontmatter must be a YAML mapping."];
  for (const field of ["name", "description"]) {
    const value = fields[field];
    if (typeof value !== "string" || value.trim() === "")
      problems.push(`Frontmatter needs a nonempty ${field}.`);
  }
  if (fields["metadata"] !== undefined && !isObject(fields["metadata"]))
    problems.push("metadata must be a mapping.");
  const autoinvoke = isObject(fields["metadata"])
    ? fields["metadata"]["opencode/autoinvoke"]
    : undefined;
  if (autoinvoke !== undefined && typeof autoinvoke !== "boolean")
    problems.push("opencode/autoinvoke must be true or false.");
  if (
    fields["disable-model-invocation"] !== undefined &&
    typeof fields["disable-model-invocation"] !== "boolean"
  )
    problems.push("disable-model-invocation must be true or false.");
  const body = text.slice(frontmatter[0].length);
  if (body.trim() === "")
    problems.push("Add skill instructions below the frontmatter.");
  for (const href of localLinks(body)) {
    let target: string;
    try {
      target = decodeURIComponent(href.split(/[?#]/, 1)[0] ?? "");
    } catch {
      problems.push(`Invalid link: ${href}`);
      continue;
    }
    if (path.isAbsolute(target)) problems.push(`Use a relative link: ${href}`);
    else if (
      !(await stat(path.resolve(directory, target)).catch(() => undefined))
    )
      problems.push(`Link target does not exist: ${href}`);
  }
  for (const supporting of supportingPaths(body))
    if (
      !(await stat(path.resolve(directory, supporting)).catch(() => undefined))
    )
      problems.push(`Supporting path does not exist: ${supporting}`);
  const roots = [
    ...new Set([
      path.dirname(directory),
      path.resolve(import.meta.dirname, ".."),
      ...extraRoots.map((root) => path.resolve(root)),
    ]),
  ];
  for (const skill of namedSkills(body)) {
    if (skill === id) continue;
    const found = await Promise.all(
      roots.map((root) =>
        stat(path.join(root, skill, "SKILL.md")).then(
          () => true,
          () => false,
        ),
      ),
    );
    if (!found.includes(true))
      problems.push(`Named skill is not registered beside this one: ${skill}`);
  }
  return problems;
}

if (import.meta.main) {
  const [file, ...roots] = process.argv.slice(2);
  if (file === undefined || file === "") {
    console.error(
      "Usage: bun validate.ts <path to SKILL.md> [extra skill root directory]...",
    );
    process.exit(2);
  }
  const problems = await validateSkill(file, roots).catch((error: unknown) => [
    error instanceof Error ? error.message : String(error),
  ]);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`Validated ${file}`);
}
