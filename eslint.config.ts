import js from "@eslint/js"
import globals from "globals"
import tseslint from "typescript-eslint"
import { defineConfig, globalIgnores } from "eslint/config"
import eslintConfigPrettier from "eslint-config-prettier/flat"

export default defineConfig([
  // Vendored upstream files keep their pinned bytes (scripts/vendor.ts); port-owned files inside them are linted.
  globalIgnores([
    "**/.tmp/",
    "upstream/snapshot/",
    "plugins/pstack/skills/*",
    "!plugins/pstack/skills/create-skill/",
    "plugins/pstack/automations/benny/*",
    "!plugins/pstack/automations/benny/check-verdict.ts",
  ]),
  {
    files: ["**/*.{js,mjs,cjs,ts,mts,cts}"],
    plugins: { js },
    extends: ["js/recommended"],
    languageOptions: { globals: globals.node },
  },
  tseslint.configs.recommended,
  eslintConfigPrettier,
])
