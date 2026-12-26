// Run: cd apps/web && npm test
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { matchesRow, programPairKeys, subjectPairKey, subjectPairOptions } from "./subject-pairs.ts"

const { programs } = JSON.parse(readFileSync(new URL("./grant-cutoffs.data.json", import.meta.url), "utf8"))

test("order, case, spaces, ё and dash kind do not make a new pair", () => {
  const key = subjectPairKey("Биология - География")
  assert.equal(subjectPairKey("география  –  БИОЛОГИЯ "), key)
  assert.notEqual(subjectPairKey("Биология - Химия"), key)
})

test("a program with two spellings of one pair gives one option", () => {
  const program = { subjects: ["Химия - Физика", "Физика - Химия"], subjectsKk: ["Химия - Физика", "Физика - Химия"] }
  assert.equal(programPairKeys(program).length, 1)
  assert.equal(subjectPairOptions([program], "ru").length, 1)
})

test("the creative exam is named once", () => {
  const program = { subjects: ["Творческий экзамен - Творческий экзамен"], subjectsKk: [] }
  assert.equal(subjectPairOptions([program], "kk")[0].label, "Творческий экзамен")
})

test("text and pair combine", () => {
  const row = { text: "Информационные технологии B057", pairs: [subjectPairKey("Математика - Информатика")] }
  const pair = row.pairs[0]
  assert.ok(matchesRow(row, "", ""))
  assert.ok(matchesRow(row, " технологии  b057 ", pair))
  assert.ok(!matchesRow(row, "педагогика", pair))
  assert.ok(!matchesRow(row, "технологии", subjectPairKey("Биология - Химия")))
})

for (const lang of ["ru", "kk"]) {
  test(`real dataset, ${lang}: every program is reachable and options are unique`, () => {
    const options = subjectPairOptions(programs, lang)
    const keys = new Set(options.map((o) => o.key))
    assert.equal(keys.size, options.length)
    assert.equal(new Set(options.map((o) => o.label)).size, options.length)
    const unreachable = programs.filter((p) => p.subjects.length && !programPairKeys(p).some((key) => keys.has(key)))
    assert.deepEqual(unreachable.map((p) => p.code), [])
  })
}
