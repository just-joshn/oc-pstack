/** `/poteto-mode` arguments (spec section 5). */
import { expect, test } from "bun:test"
import { parseModeArgs } from "../../src/mode"

test("a task, --on with an optional task, --off with an optional message, or nothing", () => {
  expect(parseModeArgs("fix the flaky test")).toEqual({ kind: "task", rest: "fix the flaky test" })
  expect(parseModeArgs("  --on  ")).toEqual({ kind: "on", rest: "" })
  expect(parseModeArgs("--on refactor the parser\nthen ship")).toEqual({ kind: "on", rest: "refactor the parser\nthen ship" })
  expect(parseModeArgs("--off")).toEqual({ kind: "off", rest: "" })
  expect(parseModeArgs("--off thanks, back to normal")).toEqual({ kind: "off", rest: "thanks, back to normal" })
  expect(parseModeArgs("   ")).toEqual({ kind: "empty", rest: "" })
})

test("a flag inside a task is part of the task", () => {
  expect(parseModeArgs("--online docs are stale")).toEqual({ kind: "task", rest: "--online docs are stale" })
  expect(parseModeArgs("explain --on and --off")).toEqual({ kind: "task", rest: "explain --on and --off" })
})
