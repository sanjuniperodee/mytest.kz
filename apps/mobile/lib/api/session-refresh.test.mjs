import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { createSessionRefresher } from "./session-refresh.ts"

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status })
const networkError = () => new TypeError("Network request failed")
const fresh = { accessToken: "access-2", refreshToken: "refresh-2" }

let stored
let calls
let reply
let refresh

beforeEach(() => {
  stored = { accessToken: "access-1", refreshToken: "refresh-1" }
  calls = []
  reply = async () => fresh
  refresh = createSessionRefresher({
    getRefreshToken: () => stored?.refreshToken ?? null,
    saveTokens: async (tokens) => void (stored = tokens),
    clearTokens: async () => void (stored = null),
    exchange: (token) => {
      calls.push(token)
      return reply()
    },
  })
})

test("new tokens replace the old ones", async () => {
  assert.deepEqual(await refresh(), { status: "refreshed" })
  assert.deepEqual(stored, fresh)
  assert.deepEqual(calls, ["refresh-1"])
})

for (const status of [401, 403]) {
  test(`${status} from refresh ends the session`, async () => {
    reply = async () => {
      throw httpError(status)
    }
    assert.deepEqual(await refresh(), { status: "expired" })
    assert.equal(stored, null)
  })
}

test("without a refresh token there is nothing to keep", async () => {
  stored = null
  assert.deepEqual(await refresh(), { status: "expired" })
  assert.deepEqual(calls, [])
})

for (const [name, error] of [
  ["a network error", networkError()],
  ["500", httpError(500)],
  ["502 from the proxy", httpError(502)],
  ["429", httpError(429)],
]) {
  test(`${name} keeps the student signed in and reports the cause`, async () => {
    const before = stored
    reply = async () => {
      throw error
    }
    assert.deepEqual(await refresh(), { status: "unavailable", error })
    assert.equal(stored, before)
  })
}

test("a page of a captive portal instead of tokens keeps the session", async () => {
  const before = stored
  for (const body of ["<html>Wi-Fi</html>", null, {}, { accessToken: "only-one" }]) {
    reply = async () => body
    assert.equal((await refresh()).status, "unavailable")
    assert.equal(stored, before)
  }
})

test("after a failure the next refresh works", async () => {
  reply = async () => {
    throw networkError()
  }
  await refresh()
  reply = async () => fresh
  assert.deepEqual(await refresh(), { status: "refreshed" })
})

test("parallel requests share one refresh: the server revokes a refresh token used twice", async () => {
  const results = await Promise.all([refresh(), refresh(), refresh()])
  assert.equal(calls.length, 1)
  assert.deepEqual(new Set(results.map((result) => result.status)), new Set(["refreshed"]))
})

test("signing out while a refresh is on its way is not undone by its answer", async () => {
  reply = async () => {
    stored = null
    return fresh
  }
  assert.deepEqual(await refresh(), { status: "expired" })
  assert.equal(stored, null)
})

test("a late refusal of the old token does not touch a new sign-in", async () => {
  const other = { accessToken: "other", refreshToken: "other-refresh" }
  reply = async () => {
    stored = other
    throw httpError(401)
  }
  assert.deepEqual(await refresh(), { status: "refreshed" })
  assert.equal(stored, other)
})
