import assert from "node:assert/strict"
import { test } from "node:test"
import { attemptCounts } from "./attempts.ts"

const limit = (remaining, extra = {}) => ({ used: 0, limit: remaining, remaining, isUnlimited: false, ...extra })
const unlimited = { used: 0, limit: null, remaining: null, isUnlimited: true }
const free = (remainingToday) => ({ dailyLimit: 1, usedToday: 1 - remainingToday, remainingToday, nextResetAt: "2026-12-28T00:00:00Z" })

test("a new free student can start the free attempt right now", () => {
  assert.deepEqual(attemptCounts({ total: limit(0), daily: limit(1), free: free(1) }), { left: 1, now: 1 })
})

test("after the free attempt nothing is left until the reset", () => {
  assert.deepEqual(attemptCounts({ total: limit(0), daily: limit(0), free: free(0) }), { left: 0, now: 0 })
})

test("a paid package is capped by its daily limit", () => {
  assert.deepEqual(attemptCounts({ total: limit(5), daily: limit(2), free: null }), { left: 5, now: 2 })
  assert.deepEqual(attemptCounts({ total: limit(5), daily: unlimited, free: free(1) }), { left: 5, now: 5 })
})

test("when today's paid attempts are used up, the free one still counts", () => {
  assert.deepEqual(attemptCounts({ total: limit(5), daily: limit(0), free: free(1) }), { left: 5, now: 1 })
})

test("an unlimited plan, and one with only a daily cap", () => {
  assert.deepEqual(attemptCounts({ total: unlimited, daily: unlimited, free: free(1) }), { left: "unlimited", now: "unlimited" })
  assert.deepEqual(attemptCounts({ total: unlimited, daily: limit(3), free: null }), { left: "unlimited", now: 3 })
})

test("unknown numbers stay unknown", () => {
  assert.deepEqual(attemptCounts(undefined), { left: null, now: null })
  assert.deepEqual(attemptCounts({ total: limit(null), daily: unlimited, free: null }), { left: null, now: null })
})
