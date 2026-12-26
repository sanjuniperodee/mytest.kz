import assert from "node:assert/strict"
import { test } from "node:test"
import { QuestionClock } from "./question-clock.ts"

test("adds up every visit to a question, including the current one", () => {
  const clock = new QuestionClock()
  clock.show("q1", 0)
  clock.show("q2", 10_000)
  clock.show("q1", 15_000)
  assert.equal(clock.seconds("q1", 20_000), 15)
  assert.equal(clock.seconds("q2", 20_000), 5)
  assert.equal(clock.seconds("never", 20_000), 0)
})

test("does not count a pause or a hidden tab", () => {
  const clock = new QuestionClock()
  clock.show("q1", 0)
  clock.show(null, 4_000)
  clock.show("q1", 600_000)
  assert.equal(clock.seconds("q1", 601_000), 5)
})

test("showing the same question again does not restart it", () => {
  const clock = new QuestionClock()
  clock.show("q1", 0)
  clock.show("q1", 9_000)
  assert.equal(clock.seconds("q1", 10_000), 10)
})

test("continues from the time saved on the server, once", () => {
  const clock = new QuestionClock()
  clock.seed({ q1: 30 })
  clock.show("q1", 0)
  clock.show(null, 10_000)
  clock.seed({ q1: 35 })
  assert.equal(clock.seconds("q1", 10_000), 40)
})
