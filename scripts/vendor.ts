#!/usr/bin/env bun
/**
 * Vendors the pinned upstream pstack and Cursor Team Kit files into this package.
 *
 *   bun scripts/vendor.ts --fetch            clone the pinned commit, then refresh upstream/snapshot from it
 *   bun scripts/vendor.ts --from <checkout>  refresh upstream/snapshot from a checkout of the pinned commit
 *   bun scripts/vendor.ts                    rebuild the shipped tree from the snapshot and the substitution manifest
 *
 * upstream/snapshot holds the exact upstream bytes. The ordered exact-match substitutions in
 * upstream/substitutions.yaml are followed by port-owned corrections. Any Cursor runtime token left in a shipped
 * file must be covered by an explicit allow entry, so no difference from upstream is silent.
 */
import { createHash } from "node:crypto"
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

export const ROOT = path.resolve(import.meta.dir, "..")
const REVISIONS = path.join(ROOT, "upstream", "revisions.json")
const SUBSTITUTIONS = path.join(ROOT, "upstream", "substitutions.yaml")
const SNAPSHOT = path.join(ROOT, "upstream", "snapshot")

export type FileMode = "100644" | "100755"

export interface LayoutRule {
  readonly source: string
  readonly destination?: string
  readonly exclude?: string
}

export interface FileEntry {
  source: string
  blob: string
  mode: FileMode
  size: number
  disposition?: "verbatim" | "adapted" | "excluded"
  destination?: string
  rules?: string[]
  reason?: string
}

export interface Revisions {
  schema: 1
  upstream: {
    repository: string
    commit: string
    components: Record<string, { path: string; version: string; license: string; copyright: string }>
    [key: string]: unknown
  }
  [key: string]: unknown
  layout: LayoutRule[]
  files: FileEntry[]
}

type Text = string | readonly string[]

export interface Rule {
  readonly id: string
  readonly file: string
  readonly find: Text
  readonly replace: Text
  readonly count: number
  readonly spec: string
  readonly why: string
}

/**
 * Accepts tracked tokens that stay in a shipped file on purpose. `match` pins exact occurrences; `everything` covers a
 * whole file whose subject is Cursor itself, such as the upstream Claude Code adapter or a copyright line.
 */
export type Allow =
  | { readonly file: string; readonly match: Text; readonly count: number; readonly why: string }
  | { readonly file: string; readonly everything: true; readonly why: string }

export interface Token {
  readonly label: string
  readonly pattern: string
  readonly flags?: string
  /** Limits the token to files with these extensions, such as prose-only patterns that would match code identifiers. */
  readonly extensions?: readonly string[]
}

export interface Substitutions {
  schema: 1
  tokens: Token[]
  rules: Rule[]
  allow: Allow[]
}

const SHIPPING = "pstack/skills/poteto-mode/playbooks/shipping.md"
const SHIPPING_GRANTS = [
  {
    id: "port.shipping.grant-reroot",
    file: SHIPPING,
    count: 1,
    spec: "Shipping, step 2",
    why: "Re-rooting mutates a shared branch even when no PR in the current stack can merge.",
    find: "move it onto trunk and get a fresh verdict first.",
    replace:
      "confirm the operator's scope with `pstack_grant` for the retarget and force-push before moving it onto trunk, then get a fresh verdict first.",
  },
  {
    id: "port.shipping.grant-landing",
    file: SHIPPING,
    count: 1,
    spec: "Shipping, step 4",
    why: "A passing verdict does not authorize mutations.",
    find: "**Land bottom-up, one PR at a time.** Always merge",
    replace:
      "**Land bottom-up, one PR at a time.** Before any merge, retarget, or force-push, confirm the operator's scope with `pstack_grant`, naming the PRs it covers, including the retarget and force-push of each next PR. Always merge",
  },
] satisfies readonly Rule[]

export interface Output {
  readonly bytes: Uint8Array
  readonly mode: FileMode
}

export interface BuildResult {
  readonly outputs: Map<string, Output>
  readonly files: FileEntry[]
  readonly problems: string[]
}

const BINARY_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".ico"])
const decoder = new TextDecoder("utf-8", { fatal: true })
const encoder = new TextEncoder()

export const blobSha = (bytes: Uint8Array) =>
  createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex")

export const joinText = (value: Text) => (typeof value === "string" ? value : value.join("\n"))

export function occurrences(haystack: string, needle: string) {
  if (needle.length === 0) throw new Error("Cannot count an empty string")
  let count = 0
  let at = haystack.indexOf(needle)
  while (at !== -1) {
    count++
    at = haystack.indexOf(needle, at + needle.length)
  }
  return count
}

export function place(source: string, layout: readonly LayoutRule[]) {
  for (const rule of layout) {
    const directory = rule.source.endsWith("/")
    if (directory ? !source.startsWith(rule.source) : source !== rule.source) continue
    if (rule.exclude !== undefined) return { excluded: rule.exclude } as const
    if (rule.destination === undefined)
      throw new Error(`Layout rule ${rule.source} has neither destination nor exclude`)
    return { destination: directory ? rule.destination + source.slice(rule.source.length) : rule.destination } as const
  }
  throw new Error(`No layout rule places ${source}`)
}

function decode(bytes: Uint8Array, source: string) {
  if (BINARY_EXTENSIONS.has(path.extname(source).toLowerCase())) return undefined
  if (bytes.subarray(0, 8000).includes(0)) return undefined
  try {
    return decoder.decode(bytes)
  } catch {
    return undefined
  }
}

function lineAndColumn(text: string, index: number) {
  const before = text.slice(0, index)
  const line = before.split("\n").length
  return `${line}:${index - before.lastIndexOf("\n")}`
}

/** Blanks an allowed span without changing offsets or line numbers, so later token reports stay accurate. */
function mask(text: string, match: string) {
  const blank = match.replace(/[^\n]/g, " ")
  return text.split(match).join(blank)
}

export function applyRules(source: string, text: string, rules: readonly Rule[], problems: string[]) {
  let current = text
  for (const rule of rules) {
    const find = joinText(rule.find)
    const replace = joinText(rule.replace)
    const found = occurrences(current, find)
    if (found !== rule.count) {
      problems.push(`${source}: rule ${rule.id} expected ${rule.count} match(es), found ${found}`)
      continue
    }
    current = current.split(find).join(replace)
  }
  return current
}

export function scan(destination: string, text: string, tokens: readonly Token[], allows: readonly Allow[]) {
  const problems: string[] = []
  const extension = path.extname(destination).toLowerCase()
  const compiled = tokens
    .filter((token) => token.extensions === undefined || token.extensions.includes(extension))
    .map((token) => ({ token, regex: new RegExp(token.pattern, `g${token.flags ?? ""}`) }))
  if (allows.some((allow) => "everything" in allow)) {
    if (allows.length > 1) problems.push(`${destination}: a file-wide allow entry must be the file's only allow entry`)
    if (!compiled.some(({ regex }) => new RegExp(regex.source, regex.flags).test(text)))
      problems.push(`${destination}: file-wide allow entry covers a file with no tracked token`)
    return problems
  }
  let masked = text
  for (const allow of allows) {
    if ("everything" in allow) continue
    const match = joinText(allow.match)
    const found = occurrences(masked, match)
    if (found !== allow.count)
      problems.push(`${destination}: allow entry ${JSON.stringify(match)} expected ${allow.count}, found ${found}`)
    if (!compiled.some(({ regex }) => new RegExp(regex.source, regex.flags).test(match)))
      problems.push(`${destination}: allow entry ${JSON.stringify(match)} contains no tracked token`)
    masked = mask(masked, match)
  }
  for (const { token, regex } of compiled) {
    for (const hit of masked.matchAll(regex)) {
      const position = lineAndColumn(text, hit.index)
      const line = text.split("\n")[Number(position.split(":")[0]) - 1] ?? ""
      problems.push(
        `${destination}:${position}: unreviewed ${token.label} ${JSON.stringify(hit[0])} in ${JSON.stringify(line.trim().slice(0, 160))}`,
      )
    }
  }
  return problems
}

export async function loadRevisions(): Promise<Revisions> {
  return JSON.parse(await readFile(REVISIONS, "utf8")) as Revisions
}

/** YAML block scalars keep Markdown backticks, quotes and tabs exact without escaping, so each rule reads as written. */
export async function loadSubstitutions(): Promise<Substitutions> {
  return Bun.YAML.parse(await readFile(SUBSTITUTIONS, "utf8")) as Substitutions
}

export async function build(revisions: Revisions, substitutions: Substitutions): Promise<BuildResult> {
  const problems: string[] = []
  const outputs = new Map<string, Output>()
  const sources = new Set(revisions.files.map((file) => file.source))
  const ids = new Set<string>()
  for (const rule of substitutions.rules) {
    if (ids.has(rule.id)) problems.push(`duplicate rule id ${rule.id}`)
    ids.add(rule.id)
    if (!sources.has(rule.file)) problems.push(`rule ${rule.id} targets unknown upstream file ${rule.file}`)
    if (!Number.isInteger(rule.count) || rule.count < 1) problems.push(`rule ${rule.id} needs a positive count`)
    if (joinText(rule.find) === joinText(rule.replace)) problems.push(`rule ${rule.id} does not change anything`)
  }
  for (const allow of substitutions.allow)
    if (!sources.has(allow.file)) problems.push(`allow entry targets unknown upstream file ${allow.file}`)

  const files: FileEntry[] = []
  for (const entry of revisions.files) {
    const placed = place(entry.source, revisions.layout)
    const rules = substitutions.rules.filter((rule) => rule.file === entry.source)
    const allows = substitutions.allow.filter((allow) => allow.file === entry.source)
    const bytes = new Uint8Array(await readFile(path.join(SNAPSHOT, entry.source)))
    if (blobSha(bytes) !== entry.blob)
      problems.push(`${entry.source}: snapshot bytes do not match pinned blob ${entry.blob}`)
    const base = { source: entry.source, blob: entry.blob, mode: entry.mode, size: entry.size }
    if ("excluded" in placed) {
      if (rules.length > 0 || allows.length > 0) problems.push(`${entry.source}: excluded file has substitutions`)
      files.push({ ...base, disposition: "excluded", reason: placed.excluded })
      continue
    }
    const destination = placed.destination
    if (outputs.has(destination)) problems.push(`${destination}: two upstream files land on the same path`)
    const text = decode(bytes, entry.source)
    if (text === undefined) {
      if (rules.length > 0 || allows.length > 0) problems.push(`${entry.source}: binary file has substitutions`)
      outputs.set(destination, { bytes, mode: entry.mode })
      files.push({ ...base, disposition: "verbatim", destination })
      continue
    }
    const vendored = applyRules(entry.source, text, rules, problems)
    const adapted = entry.source === SHIPPING ? applyRules(entry.source, vendored, SHIPPING_GRANTS, problems) : vendored
    problems.push(...scan(destination, adapted, substitutions.tokens, allows))
    outputs.set(destination, { bytes: rules.length > 0 ? encoder.encode(adapted) : bytes, mode: entry.mode })
    files.push(
      rules.length > 0
        ? { ...base, disposition: "adapted", destination, rules: rules.map((rule) => rule.id) }
        : { ...base, disposition: "verbatim", destination },
    )
  }
  return { outputs, files, problems }
}

async function run(command: string[], cwd = ROOT) {
  const child = Bun.spawn(command, { cwd, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0) throw new Error(`${command.join(" ")} failed (${code}): ${stderr.trim()}`)
  return stdout
}

async function snapshotFrom(checkout: string, revisions: Revisions) {
  const head = (await run(["git", "-C", checkout, "rev-parse", "HEAD"])).trim()
  if (head !== revisions.upstream.commit)
    throw new Error(`Checkout is at ${head}, not the pinned ${revisions.upstream.commit}`)
  const components = Object.values(revisions.upstream.components).map((component) => component.path)
  const listing = await run(["git", "-C", checkout, "ls-tree", "-r", "-z", "--full-tree", head, "--", ...components])
  const entries = listing
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [meta, file] = line.split("\t") as [string, string]
      const [mode, type, blob] = meta.split(" ") as [string, string, string]
      return { mode, type, blob, file }
    })
  await rm(SNAPSHOT, { recursive: true, force: true })
  const files: FileEntry[] = []
  for (const entry of entries) {
    if (entry.type !== "blob" || (entry.mode !== "100644" && entry.mode !== "100755"))
      throw new Error(`Unsupported upstream entry ${entry.mode} ${entry.type} ${entry.file}`)
    const bytes = new Uint8Array(await readFile(path.join(checkout, entry.file)))
    if (blobSha(bytes) !== entry.blob) throw new Error(`${entry.file} does not match upstream blob ${entry.blob}`)
    const target = path.join(SNAPSHOT, entry.file)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, bytes)
    await chmod(target, entry.mode === "100755" ? 0o755 : 0o644)
    files.push({ source: entry.file, blob: entry.blob, mode: entry.mode, size: bytes.byteLength })
  }
  revisions.files = files.toSorted((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0))
  return files.length
}

async function fetchPinned(revisions: Revisions) {
  const directory = await mkdtemp(path.join(tmpdir(), "oc-pstack-upstream-"))
  try {
    await run([
      "git",
      "clone",
      "--quiet",
      "--filter=blob:none",
      "--no-checkout",
      revisions.upstream.repository,
      directory,
    ])
    const components = Object.values(revisions.upstream.components).map((component) => component.path)
    await run(["git", "-C", directory, "sparse-checkout", "set", ...components])
    await run(["git", "-C", directory, "checkout", "--quiet", revisions.upstream.commit])
    return await snapshotFrom(directory, revisions)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const lstatIfExists = (file: string) =>
  lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error
  })

async function writeTree(result: BuildResult, previous: readonly FileEntry[]) {
  const owned = new Map(previous.flatMap((entry) => (entry.destination ? [[entry.destination, entry] as const] : [])))
  const gitRoot = await run(["git", "rev-parse", "--show-toplevel"]).catch(() => "")
  const root = await realpath(ROOT)
  const changed = new Set<string>()
  const cleanTracked = new Set<string>()
  if (gitRoot.trim() === root) {
    const [tracked, status] = await Promise.all([
      run(["git", "ls-files", "-z"]),
      run(["git", "status", "--porcelain=v1", "--no-renames", "-z", "--untracked-files=all"]),
    ])
    for (const entry of status.split("\0")) if (entry) changed.add(entry.slice(3))
    for (const file of tracked.split("\0")) if (file && !changed.has(file)) cleanTracked.add(file)
  }
  const conflicts: string[] = []
  const writes = new Map<string, Output>()
  const removals: string[] = []
  const checkedParents = new Map<string, boolean>()
  const safeParent = async (directory: string): Promise<boolean> => {
    if (directory === root) return true
    const known = checkedParents.get(directory)
    if (known !== undefined) return known
    const info = await lstatIfExists(directory)
    const safe = (!info || info.isDirectory()) && (await safeParent(path.dirname(directory)))
    checkedParents.set(directory, safe)
    return safe
  }
  for (const destination of new Set([...result.outputs.keys(), ...owned.keys()])) {
    const target = path.resolve(root, destination)
    if (!target.startsWith(`${root}${path.sep}`) || !(await safeParent(path.dirname(target)))) {
      conflicts.push(destination)
      continue
    }
    const output = result.outputs.get(destination)
    const prior = owned.get(destination)
    const info = await lstatIfExists(target)
    if (info && !info.isFile()) {
      conflicts.push(destination)
      continue
    }
    const bytes = info ? await readFile(target) : undefined
    const mode = info && info.mode & 0o100 ? "100755" : "100644"
    if (output && bytes?.equals(output.bytes) && mode === output.mode) continue
    if (!output && !info) continue
    const matchesVerbatim =
      !gitRoot && prior?.disposition === "verbatim" && bytes && blobSha(bytes) === prior.blob && mode === prior.mode
    if (changed.has(destination) || (info && (!prior || (!cleanTracked.has(destination) && !matchesVerbatim)))) {
      conflicts.push(destination)
      continue
    }
    if (output) writes.set(destination, output)
    else removals.push(destination)
  }
  if (conflicts.length) throw new Error(`Vendoring would overwrite or remove local files:\n${conflicts.join("\n")}`)
  for (const [destination, output] of writes) {
    const target = path.join(ROOT, destination)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, output.bytes)
    await chmod(target, output.mode === "100755" ? 0o755 : 0o644)
  }
  for (const file of removals) await rm(path.join(ROOT, file))
  return removals.length
}

async function main(argv: string[]) {
  const revisions = await loadRevisions()
  const previous = revisions.files
  const from = argv.indexOf("--from")
  if (argv.includes("--fetch") || from !== -1) {
    const count =
      from !== -1 ? await snapshotFrom(path.resolve(argv[from + 1] ?? "."), revisions) : await fetchPinned(revisions)
    console.log(`snapshot: ${count} upstream files at ${revisions.upstream.commit}`)
  }
  const substitutions = await loadSubstitutions()
  const result = await build(revisions, substitutions)
  revisions.files = result.files
  if (result.problems.length > 0) {
    for (const problem of result.problems) console.error(problem)
    console.error(`${result.problems.length} problem(s)`)
    process.exit(1)
  }
  const counts = { verbatim: 0, adapted: 0, excluded: 0 }
  for (const file of result.files) counts[file.disposition!]++
  const removed = await writeTree(result, previous)
  await writeFile(REVISIONS, `${JSON.stringify(revisions, null, 2)}\n`)
  console.log(`wrote ${result.outputs.size} files (${removed} stale removed)`)
  console.log(
    `built: ${counts.verbatim} verbatim, ${counts.adapted} adapted, ${counts.excluded} excluded, ${substitutions.rules.length} substitutions`,
  )
}

if (import.meta.main) await main(process.argv.slice(2))
