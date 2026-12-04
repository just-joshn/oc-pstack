import { spawn } from "node:child_process";

export function capture(
  [file, ...args]: readonly [string, ...string[]],
  {
    timeout,
    ...options
  }: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {},
) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(file, args, {
        ...options,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const timer =
        timeout === undefined
          ? undefined
          : setTimeout(() => {
              child.kill();
            }, timeout).unref();
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        stderr += chunk;
      });
      child.once("error", reject);
      child.once("close", (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
    },
  );
}
