import assert from "node:assert/strict"
import { test } from "node:test"

process.env.TZ = "Asia/Almaty"
const { attemptsLeft, formatNextFree, freeAttemptText, freePeriodLabel } = await import("./free-attempts.ts")

// Saturday, 26 December 2026, 15:00 in Almaty.
const NOW = Date.parse("2026-12-26T15:00:00+05:00")
const MONDAY = "2026-12-27T19:00:00.000Z" // 28 December, 00:00 in Almaty
const free = (remainingToday, nextResetAt = MONDAY) => ({
  dailyLimit: 1,
  usedToday: 1 - remainingToday,
  remainingToday,
  nextResetAt,
})
const access = (over = {}) => ({
  total: { used: 0, limit: 0, remaining: 0, isUnlimited: false },
  daily: { used: 0, limit: null, remaining: null, isUnlimited: true, nextResetAt: null },
  free: free(1),
  ...over,
})

test("the next free attempt is named by its day, never by «today»", () => {
  assert.equal(formatNextFree(MONDAY, "ru", NOW), "в понедельник, 28 декабря")
  assert.equal(formatNextFree(MONDAY, "kk", NOW), "дүйсенбіде, 28 желтоқсан")
  assert.equal(formatNextFree("2026-12-28T19:00:00.000Z", "ru", NOW), "во вторник, 29 декабря")
})

test("tomorrow and today are called so, with the time when it is not midnight", () => {
  assert.equal(formatNextFree("2026-12-26T19:00:00.000Z", "ru", NOW), "завтра")
  assert.equal(formatNextFree("2026-12-26T19:00:00.000Z", "kk", NOW), "ертең")
  assert.equal(formatNextFree("2026-12-26T21:30:00.000Z", "ru", NOW), "завтра в 02:30")
  assert.equal(formatNextFree("2026-12-26T13:30:00.000Z", "ru", NOW), "сегодня в 18:30")
  assert.equal(formatNextFree("2026-12-26T13:30:00.000Z", "kk", NOW), "бүгін, сағат 18:30")
  assert.equal(formatNextFree("2026-12-27T20:15:00.000Z", "ru", NOW), "в понедельник, 28 декабря, в 01:15")
})

test("an unknown or past moment is not invented", () => {
  assert.equal(formatNextFree(null, "ru", NOW), null)
  assert.equal(formatNextFree("soon", "ru", NOW), null)
  assert.equal(formatNextFree("2026-12-20T19:00:00.000Z", "ru", NOW), null)
})

test("a used free attempt tells when the next one comes", () => {
  assert.equal(
    freeAttemptText(free(0), 7, "ru", NOW),
    "Бесплатный ЕНТ на этой неделе уже использован. Следующий — в понедельник, 28 декабря.",
  )
  assert.equal(
    freeAttemptText(free(0, "2026-12-26T19:00:00.000Z"), 1, "ru", NOW),
    "Бесплатный ЕНТ на сегодня уже использован. Следующий — завтра.",
  )
  assert.equal(freeAttemptText(free(0, "bad"), 7, "ru", NOW), "Бесплатный ЕНТ на этой неделе уже использован.")
})

test("without the settings the text does not claim a period", () => {
  assert.equal(
    freeAttemptText(free(0), null, "ru", NOW),
    "Бесплатный ЕНТ уже использован. Следующий — в понедельник, 28 декабря.",
  )
  assert.doesNotMatch(freeAttemptText(free(1), null, "ru", NOW), /сегодня|недел/i)
})

test("an available free attempt", () => {
  assert.equal(freeAttemptText(free(1), 7, "ru", NOW), "Бесплатно на этой неделе: 1 из 1.")
  assert.equal(freeAttemptText(free(1), 7, "kk", NOW), "Осы аптада тегін: 1 / 1.")
})

test("labels follow the period", () => {
  assert.equal(freePeriodLabel(7, "ru"), "Бесплатно на этой неделе")
  assert.equal(freePeriodLabel(1, "ru"), "Бесплатно сегодня")
  assert.equal(freePeriodLabel(null, "ru"), "Бесплатных попыток")
})

test("a free student has the free attempt, not «0 left»", () => {
  assert.deepEqual(attemptsLeft(access()), { kind: "free", free: free(1) })
  assert.deepEqual(attemptsLeft(access({ free: free(0) })), { kind: "free", free: free(0) })
})

test("paid attempts are spent first, so they are what is left", () => {
  assert.deepEqual(attemptsLeft(access({ total: { used: 2, limit: 10, remaining: 8, isUnlimited: false } })), {
    kind: "paid",
    remaining: 8,
  })
  assert.deepEqual(attemptsLeft(access({ total: { used: 0, limit: null, remaining: null, isUnlimited: true } })), {
    kind: "unlimited",
  })
})

test("a daily limit of a paid plan counts too", () => {
  const daily = (remaining) => ({ used: 2 - remaining, limit: 2, remaining, isUnlimited: false, nextResetAt: null })
  const total = { used: 2, limit: 10, remaining: 8, isUnlimited: false }
  const unlimited = { used: 0, limit: null, remaining: null, isUnlimited: true }
  assert.deepEqual(attemptsLeft(access({ total, daily: daily(1) })), { kind: "paid", remaining: 1 })
  assert.deepEqual(attemptsLeft(access({ total: unlimited, daily: daily(0) })), { kind: "paid", remaining: 0 })
})

test("no free tier and nothing paid", () => {
  assert.deepEqual(attemptsLeft(access({ free: null })), { kind: "none" })
  assert.equal(attemptsLeft(undefined), null)
})
