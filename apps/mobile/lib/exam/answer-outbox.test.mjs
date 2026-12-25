import assert from "node:assert/strict"
import { beforeEach, afterEach, mock, test } from "node:test"
import {
  AnswerOutbox,
  ANSWER_DEBOUNCE_MS,
  MAX_TRANSIENT_ATTEMPTS,
  classifySendError,
  mergeAnswers,
  retryDelayMs,
} from "./answer-outbox.ts"

const KEY = "outbox:s1"

function memoryStorage() {
  const map = new Map()
  return {
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => void map.set(key, value),
    removeItem: async (key) => void map.delete(key),
    /** Question id → stored choice, without what is kept next to it. */
    stored: () =>
      Object.fromEntries(Object.entries(JSON.parse(map.get(KEY) ?? "{}")).map(([id, answer]) => [id, answer.ids])),
  }
}

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status })
const networkError = () => new TypeError("Network request failed")

/** A server that can be told to fail and that records what it accepted. */
function fakeServer() {
  const server = {
    answers: {},
    calls: [],
    active: 0,
    maxActive: 0,
    fail: null,
    async send(questionId, selectedIds) {
      server.calls.push([questionId, selectedIds])
      server.active += 1
      server.maxActive = Math.max(server.maxActive, server.active)
      await Promise.resolve()
      server.active -= 1
      const error = server.fail?.(questionId, selectedIds)
      if (error) throw error
      server.answers[questionId] = selectedIds
    },
  }
  return server
}

const settle = async () => {
  for (let i = 0; i < 100; i += 1) await Promise.resolve()
}
const advance = async (ms) => {
  mock.timers.tick(ms)
  await settle()
}

let storage
let server
const createOutbox = () => new AnswerOutbox({ key: KEY, storage, send: server.send })

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] })
  storage = memoryStorage()
  server = fakeServer()
})
afterEach(() => mock.timers.reset())

test("unsent local answers win over the server, everything else comes from the server", () => {
  assert.deepEqual(mergeAnswers({ q1: ["a"], q2: ["b"] }, { q2: ["c"], q3: ["d"] }), {
    q1: ["a"],
    q2: ["c"],
    q3: ["d"],
  })
})

test("an unsent cleared answer wins too", () => {
  assert.deepEqual(mergeAnswers({ q1: ["a"] }, { q1: [] }), { q1: [] })
})

test("an answer is on the device before the debounce ends, and leaves it only once the server has it", async () => {
  const outbox = createOutbox()
  outbox.set("q1", ["a"])
  await settle()
  assert.deepEqual(storage.stored(), { q1: ["a"] })
  assert.equal(outbox.getSnapshot().state, "saving")
  assert.equal(server.calls.length, 0)

  await advance(ANSWER_DEBOUNCE_MS)
  assert.deepEqual(server.answers, { q1: ["a"] })
  assert.deepEqual(storage.stored(), {})
  assert.equal(outbox.getSnapshot().state, "saved")
})

test("quick changes of one answer are sent once, with the last choice", async () => {
  const outbox = createOutbox()
  outbox.set("q1", ["a"])
  await advance(ANSWER_DEBOUNCE_MS - 1)
  outbox.set("q1", ["b"])
  await advance(ANSWER_DEBOUNCE_MS)
  assert.deepEqual(server.calls, [["q1", ["b"]]])
})

test("an answer given offline is kept, reported and resent by itself", async () => {
  const outbox = createOutbox()
  server.fail = networkError
  outbox.set("q1", ["a"])
  await advance(ANSWER_DEBOUNCE_MS)
  assert.equal(outbox.getSnapshot().state, "offline")
  assert.deepEqual(outbox.getSnapshot().pending, { q1: ["a"] })

  server.fail = null
  await advance(retryDelayMs(1))
  assert.deepEqual(server.answers, { q1: ["a"] })
  assert.equal(outbox.getSnapshot().state, "saved")
})

test("an answer left in the debounce window survives the app being killed", async () => {
  createOutbox().set("q1", ["a"])
  await settle()
  const reopened = createOutbox()
  assert.equal(reopened.getSnapshot().isRestored, false)
  await reopened.restored
  assert.equal(reopened.getSnapshot().isRestored, true)
  assert.deepEqual(reopened.getSnapshot().pending, { q1: ["a"] })
  assert.equal(await reopened.flush(), true)
  assert.deepEqual(server.answers, { q1: ["a"] })
})

test("flush sends a debounced answer at once and tells whether everything arrived", async () => {
  const outbox = createOutbox()
  outbox.set("q1", ["a"])
  assert.equal(await outbox.flush(), true)
  assert.deepEqual(server.answers, { q1: ["a"] })

  server.fail = networkError
  outbox.set("q2", ["b"])
  assert.equal(await outbox.flush(), false)
  assert.deepEqual(storage.stored(), { q2: ["b"] })
})

test("answers go one at a time: parallel writes of one session conflict in the database", async () => {
  const outbox = createOutbox()
  for (const id of ["q1", "q2", "q3"]) outbox.set(id, ["a"])
  await Promise.all([outbox.flush(), outbox.flush()])
  assert.equal(server.maxActive, 1)
  assert.equal(server.calls.length, 3)
})

test("a choice changed while the old one is on its way is sent as well", async () => {
  const outbox = createOutbox()
  outbox.set("q1", ["a"])
  const flushed = outbox.flush()
  outbox.set("q1", ["b"])
  assert.equal(await flushed, true)
  assert.deepEqual(server.answers, { q1: ["b"] })
  assert.deepEqual(storage.stored(), {})
})

test("an answer the server refuses is dropped, reported and never repeated", async () => {
  const outbox = createOutbox()
  server.fail = (id) => (id === "q1" ? httpError(400) : null)
  outbox.set("q1", ["a"])
  outbox.set("q2", ["b"])
  assert.equal(await outbox.flush(), true)
  assert.deepEqual(outbox.getSnapshot().rejected, ["q1"])
  assert.deepEqual(storage.stored(), {})
  assert.deepEqual(server.answers, { q2: ["b"] })

  await advance(10 * 60_000)
  assert.equal(server.calls.filter(([id]) => id === "q1").length, 1)

  server.fail = null
  outbox.set("q1", ["c"])
  assert.deepEqual(outbox.getSnapshot().rejected, [])
})

test("a temporary 4xx is not retried forever, and the answer stays until the next occasion", async () => {
  const outbox = createOutbox()
  server.fail = () => httpError(401)
  outbox.set("q1", ["a"])
  for (let i = 0; i < 50; i += 1) await advance(60_000)
  assert.equal(server.calls.length, MAX_TRANSIENT_ATTEMPTS)
  assert.equal(outbox.getSnapshot().state, "stalled")
  assert.deepEqual(storage.stored(), { q1: ["a"] })

  server.fail = null
  assert.equal(await outbox.flush(), true)
  assert.equal(outbox.getSnapshot().state, "saved")
})

test("server failures are retried without a limit but ever more rarely", async () => {
  const outbox = createOutbox()
  server.fail = () => httpError(502)
  outbox.set("q1", ["a"])
  for (let i = 0; i < 30; i += 1) await advance(30_000)
  assert.ok(server.calls.length > MAX_TRANSIENT_ATTEMPTS)
  assert.equal(outbox.getSnapshot().state, "retrying")
  assert.ok(retryDelayMs(2) > retryDelayMs(1))
  assert.equal(retryDelayMs(50), 30_000)
})

test("one answer the server chokes on does not hold up the others", async () => {
  const outbox = createOutbox()
  server.fail = (id) => (id === "q1" ? httpError(500) : null)
  for (const id of ["q1", "q2", "q3"]) outbox.set(id, ["a"])
  await outbox.flush()
  await advance(retryDelayMs(1))
  assert.deepEqual(Object.keys(server.answers), ["q2", "q3"])
  assert.deepEqual(outbox.getSnapshot().pending, { q1: ["a"] })
})

test("the server copy is updated before the answer stops being pending", async () => {
  const outbox = createOutbox()
  const seen = []
  outbox.handlers = {
    onConfirmed: (questionId, selectedIds) =>
      seen.push([questionId, selectedIds, { ...outbox.getSnapshot().pending }]),
  }
  outbox.set("q1", ["a"])
  await outbox.flush()
  assert.deepEqual(seen, [["q1", ["a"], { q1: ["a"] }]])
})

test("an answer given before the device storage is read does not lose the stored ones", async () => {
  const earlier = createOutbox()
  earlier.set("q1", ["old"])
  earlier.set("q2", ["b"])
  await settle()
  const outbox = createOutbox()
  outbox.set("q1", ["new"])
  await outbox.restored
  await settle()
  assert.deepEqual(outbox.getSnapshot().pending, { q1: ["new"], q2: ["b"] })
  assert.deepEqual(storage.stored(), { q1: ["new"], q2: ["b"] })
  assert.equal(await outbox.flush(), true)
  assert.deepEqual(server.answers, { q1: ["new"], q2: ["b"] })
})

test("slow device writes keep their order: the last choice is what stays", async () => {
  const written = []
  let finishFirst
  const slow = {
    getItem: async () => null,
    removeItem: async () => undefined,
    setItem: async (_key, value) => {
      if (written.length === 0) await new Promise((resolve) => (finishFirst = resolve))
      written.push(JSON.parse(value))
    },
  }
  const outbox = new AnswerOutbox({ key: KEY, storage: slow, send: server.send })
  outbox.set("q1", ["a"])
  await settle()
  outbox.set("q1", ["b"])
  await settle()
  finishFirst()
  await settle()
  assert.deepEqual(written.at(-1).q1.ids, ["b"])
})

test("clear forgets everything and stops retrying", async () => {
  const outbox = createOutbox()
  server.fail = networkError
  outbox.set("q1", ["a"])
  await outbox.flush()
  await outbox.clear()
  const calls = server.calls.length
  await advance(10 * 60_000)
  assert.equal(server.calls.length, calls)
  assert.deepEqual(storage.stored(), {})
  assert.equal(outbox.getSnapshot().state, "saved")
})

test("a broken or full storage does not stop answers from being sent", async () => {
  const blocked = async () => {
    throw new Error("disk is full")
  }
  const outbox = new AnswerOutbox({
    key: KEY,
    storage: { getItem: async () => "{not json", setItem: blocked, removeItem: blocked },
    send: server.send,
  })
  outbox.set("q1", ["a"])
  assert.equal(await outbox.flush(), true)
  assert.deepEqual(server.answers, { q1: ["a"] })
})

test("errors are sorted by what to do next", () => {
  assert.equal(classifySendError(networkError()), "offline")
  assert.equal(classifySendError(httpError(503)), "server")
  for (const status of [401, 403, 408, 409, 425, 429]) {
    assert.equal(classifySendError(httpError(status)), "transient")
  }
  for (const status of [400, 404, 422]) assert.equal(classifySendError(httpError(status)), "rejected")
})

const minutesFromNow = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString()

test("an unsent answer gives way to a newer one from another device, also after a restart", async () => {
  createOutbox().set("q1", ["old"], null)
  await settle()
  const reopened = createOutbox()
  await reopened.restored
  reopened.dropOutdated({ q1: minutesFromNow(1) })
  assert.deepEqual(reopened.getSnapshot().pending, {})
  assert.equal(await reopened.flush(), true)
  assert.deepEqual(server.calls, [])
  assert.deepEqual(storage.stored(), {})
})

test("an unsent answer stays when the server has nothing newer", async () => {
  const outbox = createOutbox()
  outbox.set("first", ["a"], null)
  outbox.set("older-on-server", ["b"], null)
  outbox.dropOutdated({ first: null, "older-on-server": minutesFromNow(-1) })
  assert.deepEqual(outbox.getSnapshot().pending, { first: ["a"], "older-on-server": ["b"] })
})

test("a phone with a slow clock does not lose a change of its own earlier answer", async () => {
  const outbox = createOutbox()
  const ownAnswer = minutesFromNow(5) // server time, ahead of this device
  outbox.set("q1", ["changed"], ownAnswer)
  outbox.dropOutdated({ q1: ownAnswer })
  assert.deepEqual(outbox.getSnapshot().pending, { q1: ["changed"] })
})

test("a choice changed while the previous one was on its way is not taken for an outdated one", async () => {
  const answeredAt = minutesFromNow(5)
  const outbox = new AnswerOutbox({
    key: KEY,
    storage,
    send: async (questionId, selectedIds) => {
      if (selectedIds[0] === "b") throw networkError()
      outbox.set(questionId, ["b"], null)
      return { answeredAt }
    },
  })
  outbox.set("q1", ["a"], null)
  assert.equal(await outbox.flush(), false)
  outbox.dropOutdated({ q1: answeredAt })
  assert.deepEqual(outbox.getSnapshot().pending, { q1: ["b"] })
})
