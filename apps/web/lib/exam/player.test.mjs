import assert from "node:assert/strict"
import { test } from "node:test"
import { canContinue, examKeyAction, parseExamView, startIndex, toggleOption } from "./player.ts"

const key = (key, code = "", extra = {}) => ({ key, code, ctrlKey: false, metaKey: false, altKey: false, ...extra })

test("a single choice replaces the previous one", () => {
  assert.deepEqual(toggleOption(["a"], "b", { multiSelect: false, maxSelections: null }), {
    selectedIds: ["b"],
    limitReached: false,
  })
})

test("several answers toggle, and the maximum is reported instead of ignored", () => {
  const rules = { multiSelect: true, maxSelections: 2 }
  assert.deepEqual(toggleOption(["a"], "b", rules), { selectedIds: ["a", "b"], limitReached: false })
  assert.deepEqual(toggleOption(["a", "b"], "a", rules), { selectedIds: ["b"], limitReached: false })
  assert.deepEqual(toggleOption(["a", "b"], "c", rules), { selectedIds: ["a", "b"], limitReached: true })
})

test("the exam reopens on the last viewed question", () => {
  assert.equal(startIndex(["q1", "q2", "q3"], { q1: ["a"] }, "q3"), 2)
})

test("without a remembered question it opens on the first unanswered one", () => {
  assert.equal(startIndex(["q1", "q2", "q3"], { q1: ["a"], q2: [] }, null), 1)
  assert.equal(startIndex(["q1", "q2"], { q1: ["a"] }, "gone"), 1)
  assert.equal(startIndex(["q1", "q2"], { q1: ["a"], q2: ["b"] }, null), 0)
})

test("letters and digits pick an option on any keyboard layout", () => {
  assert.deepEqual(examKeyAction(key("b", "KeyB"), 4), { type: "pick", index: 1 })
  assert.deepEqual(examKeyAction(key("и", "KeyB"), 4), { type: "pick", index: 1 })
  assert.deepEqual(examKeyAction(key("3", "Digit3"), 4), { type: "pick", index: 2 })
  assert.deepEqual(examKeyAction(key("3", "Numpad3"), 4), { type: "pick", index: 2 })
  assert.equal(examKeyAction(key("e", "KeyE"), 4), null)
  assert.equal(examKeyAction(key("9", "Digit9"), 8), null)
})

test("arrows move between questions; browser shortcuts are left alone", () => {
  assert.deepEqual(examKeyAction(key("ArrowLeft"), 4), { type: "move", step: -1 })
  assert.deepEqual(examKeyAction(key("ArrowRight"), 4), { type: "move", step: 1 })
  assert.equal(examKeyAction(key("c", "KeyC", { ctrlKey: true }), 4), null)
  assert.equal(examKeyAction(key("c", "KeyC", { metaKey: true }), 4), null)
  assert.equal(examKeyAction(key("ArrowLeft", "", { altKey: true }), 4), null)
})

test("a damaged saved view is ignored", () => {
  const empty = { lastQuestionId: null, bookmarks: [] }
  assert.deepEqual(parseExamView(null), empty)
  assert.deepEqual(parseExamView("{oops"), empty)
  assert.deepEqual(parseExamView('{"lastQuestionId":5,"bookmarks":["q1",2]}'), { lastQuestionId: null, bookmarks: ["q1"] })
})

test("an unfinished test can be continued only while its time has not run out", () => {
  const startedAt = "2026-12-26T10:00:00.000Z"
  const at = (time) => Date.parse(`2026-12-26T${time}:00.000Z`)
  const session = (metadata) => ({ status: "in_progress", startedAt, metadata })

  assert.equal(canContinue(session({ entSessionDurationMins: 60 }), at("10:59")), true)
  assert.equal(canContinue(session({ entSessionDurationMins: 60 }), at("11:01")), false)
  assert.equal(canContinue(session({ entSessionDurationMins: 60, pausedMs: 10 * 60_000 }), at("11:05")), true)
  assert.equal(canContinue(session({ entSessionDurationMins: 60, pausedAt: "2026-12-26T10:30:00.000Z" }), at("23:00")), true)
  assert.equal(canContinue(session(null), at("23:00")), true)
  assert.equal(canContinue({ ...session(null), status: "completed" }, at("10:01")), false)
})
