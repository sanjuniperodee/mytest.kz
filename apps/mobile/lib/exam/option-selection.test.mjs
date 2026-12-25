import assert from "node:assert/strict"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import { optionListAttributes, optionRowAttributes, selectionScript } from "./option-selection.ts"

function page(ids) {
  const rows = ids.map((id) => {
    const attributes = { "data-opt-id": id }
    const classes = new Set()
    return {
      attributes,
      classes,
      getAttribute: (name) => attributes[name] ?? null,
      setAttribute: (name, value) => void (attributes[name] = value),
      classList: { toggle: (name, on) => void (on ? classes.add(name) : classes.delete(name)) },
    }
  })
  const document = { querySelectorAll: () => rows }
  return {
    apply: (selected) => runInNewContext(selectionScript(selected), { document }),
    state: () => rows.map((row) => [row.classes.has("exam-opt-on"), row.attributes["aria-checked"]]),
  }
}

test("a screen reader hears the same choice the eye sees", () => {
  const { apply, state } = page(["a", "b", "c"])
  apply(["b"])
  assert.deepEqual(state(), [[false, "false"], [true, "true"], [false, "false"]])
  apply(["a", "c"])
  assert.deepEqual(state(), [[true, "true"], [false, "false"], [true, "true"]])
  apply([])
  assert.deepEqual(state(), [[false, "false"], [false, "false"], [false, "false"]])
})

test("ids are data, not code or object members", () => {
  const { apply, state } = page(['"];alert(1);//', "constructor"])
  apply(['"];alert(1);//'])
  assert.deepEqual(state(), [[true, "true"], [false, "false"]])
})

test("one answer reads as radio buttons, several answers as checkboxes", () => {
  assert.match(optionListAttributes(false, "Варианты"), /role="radiogroup" aria-label="Варианты"/)
  assert.match(optionRowAttributes(false), /role="radio" aria-checked="false"/)
  assert.match(optionListAttributes(true, "Варианты"), /role="group"/)
  assert.match(optionRowAttributes(true), /role="checkbox" aria-checked="false"/)
})
