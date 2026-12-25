/** Question id → option ids the student chose. */
export type Answers = Readonly<Record<string, readonly string[]>>

export type SendErrorKind =
  /** No answer from the server at all. */
  | "offline"
  /** 5xx: the server or the proxy is having a bad moment. */
  | "server"
  /** 4xx that can pass by itself (expired sign-in, write conflict, rate limit). */
  | "transient"
  /** 4xx that will never change: the session is over, the answer is invalid. */
  | "rejected"

export type OutboxState = "saved" | "saving" | "offline" | "retrying" | "stalled"

export interface OutboxSnapshot {
  pending: Answers
  /** Questions whose last answer the server refused, until they are answered again. */
  rejected: readonly string[]
  state: OutboxState
}

export interface OutboxHandlers {
  /** Runs before the answer leaves `pending`, so the server copy can take over without a gap. */
  onConfirmed?: (questionId: string, selectedIds: readonly string[], serverTimeRemaining: number | null) => void
  onRejected?: (questionId: string) => void
}

export interface AnswerReceipt {
  serverTimeRemaining?: number | null
}

interface OutboxOptions {
  key: string
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null
  send: (questionId: string, selectedIds: readonly string[]) => Promise<AnswerReceipt | void>
}

export const ANSWER_DEBOUNCE_MS = 600
export const MAX_TRANSIENT_ATTEMPTS = 6
const MAX_RETRY_DELAY_MS = 30_000
const TRANSIENT_STATUSES = new Set([401, 403, 408, 409, 425, 429])

export function classifySendError(error: unknown): SendErrorKind {
  const status = (error as { status?: unknown } | null)?.status
  if (typeof status !== "number") return "offline"
  if (status >= 500) return "server"
  return TRANSIENT_STATUSES.has(status) ? "transient" : "rejected"
}

/** 1 s, 2 s, 4 s … 30 s. `attempt` counts failures so far, from 1. */
export function retryDelayMs(attempt: number): number {
  return Math.min(MAX_RETRY_DELAY_MS, 1000 * 2 ** (attempt - 1))
}

/** What the student sees: the server's answers with the ones not sent yet on top. */
export function mergeAnswers(server: Answers, pending: Answers): Answers {
  return { ...server, ...pending }
}

/** `at` — device time of the choice, to tell it from a newer one made on another device. */
interface StoredAnswer {
  ids: readonly string[]
  at: number
}

const isStoredAnswer = (value: unknown): value is StoredAnswer => {
  const answer = value as Partial<StoredAnswer> | null
  return (
    typeof answer?.at === "number" && Array.isArray(answer.ids) && answer.ids.every((id) => typeof id === "string")
  )
}

function parseAnswers(raw: string | null): Record<string, StoredAnswer> {
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== "object") return {}
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, StoredAnswer] => isStoredAnswer(entry[1])),
    )
  } catch {
    return {}
  }
}

const sameChoice = (a: readonly string[] | undefined, b: readonly string[]) =>
  a !== undefined && a.length === b.length && a.every((id, i) => id === b[i])

/**
 * Answers on their way to the server. Each one is written to the device the moment it is given and
 * leaves only when the server confirmed or definitively refused it. Sends run one at a time: parallel
 * writes to one session conflict in the database, and order decides which choice is the last.
 */
export class AnswerOutbox {
  handlers: OutboxHandlers = {}

  readonly #options: OutboxOptions
  readonly #listeners = new Set<() => void>()
  #snapshot: OutboxSnapshot
  #failures = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | null = null

  constructor(options: OutboxOptions) {
    this.#options = options
    const pending = Object.fromEntries(Object.entries(this.#readStored()).map(([id, answer]) => [id, answer.ids]))
    this.#snapshot = { pending, rejected: [], state: Object.keys(pending).length > 0 ? "saving" : "saved" }
  }

  getSnapshot = (): OutboxSnapshot => this.#snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }

  set(questionId: string, selectedIds: readonly string[]) {
    const { pending, rejected, state } = this.#snapshot
    this.#updateStored((stored) => {
      stored[questionId] = { ids: selectedIds, at: Date.now() }
    })
    this.#publish({
      pending: { ...pending, [questionId]: selectedIds },
      rejected: rejected.filter((id) => id !== questionId),
      state: state === "saved" ? "saving" : state,
    })
    this.#schedule(ANSWER_DEBOUNCE_MS)
  }

  /** Forgets unsent answers the student has since replaced on another device. */
  dropOlderThan(serverAnsweredAt: Readonly<Record<string, string | null | undefined>>) {
    const stored = this.#readStored()
    const outdated = Object.keys(this.#snapshot.pending).filter((questionId) => {
      const savedAt = serverAnsweredAt[questionId]
      const local = stored[questionId]
      return Boolean(savedAt && local && Date.parse(savedAt) > local.at)
    })
    if (outdated.length === 0) return
    for (const questionId of outdated) this.#forget(questionId)
    this.#publish({
      pending: Object.fromEntries(
        Object.entries(this.#snapshot.pending).filter(([questionId]) => !outdated.includes(questionId)),
      ),
    })
  }

  /** Sends everything now. Resolves to true when nothing is left unsent. */
  async flush(): Promise<boolean> {
    await this.#run()
    return Object.keys(this.#snapshot.pending).length === 0
  }

  clear() {
    clearTimeout(this.#timer)
    this.#failures = 0
    for (const questionId of Object.keys(this.#snapshot.pending)) this.#forget(questionId)
    this.#publish({ pending: {}, rejected: [], state: "saved" })
  }

  #run(): Promise<void> {
    clearTimeout(this.#timer)
    this.#running ??= this.#drain().finally(() => {
      this.#running = null
    })
    return this.#running
  }

  async #drain() {
    for (;;) {
      const next = Object.entries(this.#snapshot.pending)[0]
      if (!next) {
        this.#publish({ state: "saved" })
        return
      }
      const [questionId, selectedIds] = next
      let receipt: AnswerReceipt | void
      try {
        receipt = await this.#options.send(questionId, selectedIds)
      } catch (error) {
        const kind = classifySendError(error)
        if (kind !== "rejected") {
          this.#postpone(questionId, kind)
          return
        }
        if (this.#settle(questionId, selectedIds)) {
          this.#publish({ rejected: [...this.#snapshot.rejected, questionId] })
          this.handlers.onRejected?.(questionId)
        }
        continue
      }
      this.#failures = 0
      this.handlers.onConfirmed?.(questionId, selectedIds, receipt?.serverTimeRemaining ?? null)
      this.#settle(questionId, selectedIds)
    }
  }

  /** Drops a delivered answer unless the student has changed it since it was sent. */
  #settle(questionId: string, selectedIds: readonly string[]): boolean {
    const { [questionId]: current, ...rest } = this.#snapshot.pending
    if (current !== selectedIds) return false
    this.#forget(questionId, selectedIds)
    this.#publish({ pending: rest })
    return true
  }

  /** The failed answer goes to the back of the queue, so it cannot hold up the others. */
  #postpone(questionId: string, kind: Exclude<SendErrorKind, "rejected">) {
    const { [questionId]: failed, ...rest } = this.#snapshot.pending
    const pending = failed ? { ...rest, [questionId]: failed } : rest
    if (Object.keys(pending).length === 0) return
    this.#failures += 1
    if (kind === "transient" && this.#failures >= MAX_TRANSIENT_ATTEMPTS) {
      this.#publish({ pending, state: "stalled" })
      return
    }
    this.#publish({ pending, state: kind === "offline" ? "offline" : "retrying" })
    this.#schedule(retryDelayMs(this.#failures))
  }

  #schedule(delayMs: number) {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.#run(), delayMs)
  }

  #publish(change: Partial<OutboxSnapshot>) {
    this.#snapshot = { ...this.#snapshot, ...change }
    for (const listener of this.#listeners) listener()
  }

  #forget(questionId: string, delivered?: readonly string[]) {
    this.#updateStored((stored) => {
      if (!delivered || sameChoice(stored[questionId]?.ids, delivered)) delete stored[questionId]
    })
  }

  #readStored(): Record<string, StoredAnswer> {
    try {
      return parseAnswers(this.#options.storage?.getItem(this.#options.key) ?? null)
    } catch {
      return {}
    }
  }

  /** Re-reads before writing: another tab may hold answers of the same session. */
  #updateStored(change: (stored: Record<string, StoredAnswer>) => void) {
    const { storage, key } = this.#options
    const stored = this.#readStored()
    change(stored)
    try {
      if (Object.keys(stored).length > 0) storage?.setItem(key, JSON.stringify(stored))
      else storage?.removeItem(key)
    } catch {
      // Storage is full or blocked (private mode): answers still go out from memory.
    }
  }
}
