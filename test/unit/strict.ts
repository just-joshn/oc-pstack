export function must<T>(value: T | null | undefined, label = "value"): T {
  if (value === undefined || value === null)
    throw new Error(`expected ${label} to be present`);
  return value;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function text(value: unknown): string {
  if (typeof value !== "string")
    throw new Error(`expected a string, got ${typeof value}`);
  return value;
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error("expected an object");
  return value;
}

/**
 * Wraps a synchronous fake so a caller sees a promise, as it does from OpenCode: a return value resolves it and a
 * throw rejects it.
 */
export function io<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => Promise<Awaited<R>> {
  return (...args) =>
    new Promise<Awaited<R>>((resolve) => {
      resolve(Promise.resolve(fn(...args)));
    });
}

function hasKeys<T extends object>(
  value: object,
  keys: readonly (keyof T)[],
): value is T {
  return keys.every((key) => key in value);
}

/** Presents a partial fake as the type its consumer expects, after checking that it provides the named members. */
export function stub<T extends object>(
  value: object,
  keys: readonly (keyof T)[],
): T {
  if (!hasKeys<T>(value, keys))
    throw new Error(`fake is missing one of ${keys.map(String).join(", ")}`);
  return value;
}

export interface Result {
  content: string;
  metadata: Record<string, unknown>;
}

/** Reads the `{ content, metadata }` a spawn returns. */
export async function toResult(promise: Promise<unknown>): Promise<Result> {
  const value = asRecord(await promise);
  const content = value["content"];
  return {
    content: typeof content === "string" ? content : "",
    metadata: asRecord(value["metadata"]),
  };
}

export const errorMessage = (promise: Promise<unknown>) =>
  promise.then(
    () => "",
    (error: unknown) =>
      error instanceof Error ? error.message : String(error),
  );

export function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("expected a list");
  return value.map(asRecord);
}

/** Waits until `ready` holds, checking every 10 ms, and fails after `timeout` ms. */
export async function until(
  ready: () => boolean | Promise<boolean>,
  timeout = 10_000,
) {
  const deadline = Date.now() + timeout;
  while (!(await ready())) {
    if (Date.now() > deadline)
      throw new Error(`condition not met within ${String(timeout)} ms`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
