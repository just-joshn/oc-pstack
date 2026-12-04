import path from "node:path";

const root = path.dirname(import.meta.dirname);
export const REPO_ROOT =
  path.basename(root) === ".test-dist" ? path.dirname(root) : root;
export const PACKAGE_ROOT = path.join(REPO_ROOT, "plugins", "pstack");
