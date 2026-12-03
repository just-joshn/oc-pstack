import js from "@eslint/js"
import globals from "globals"
import tseslint from "typescript-eslint"
import { defineConfig, globalIgnores } from "eslint/config"
import eslintConfigPrettier from "eslint-config-prettier/flat"

export default defineConfig([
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
