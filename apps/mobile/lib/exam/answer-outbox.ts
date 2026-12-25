/**
 * The mobile twin of apps/web/lib/exam/answer-outbox.ts: same rules, but the device storage is
 * asynchronous and belongs to one process. A change of the sending rules belongs in both files.
 */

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
  /** False until answers left on the device by an earlier launch are part of `pending`. */
  isRestored: boolean
}

export interface OutboxHandlers {
  /** Runs before the answer leaves `pending`, so the server copy can take over without a gap. */
  onConfirmed?: (questionId: string, selectedIds: readonly string[], receipt: AnswerReceipt) => void
  onRejected?: (questionId: string) => void
}

export interface AnswerReceipt {
  serverTimeRemaining?: number | null
  answeredAt?: string | null
}

export interface OutboxStorage {
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<void>
  removeItem: (key: string) => Promise<void>
}

interface OutboxOptions {
  key: string
  storage: OutboxStorage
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

interface StoredAnswer {
  ids: readonly string[]
  /** Device time of the choice. */
  at: number
  /** `answeredAt` of the server's answer that this choice replaces. */
  replaces: string | null
}

const isStoredAnswer = (value: unknown): value is StoredAnswer => {
  const answer = value as Partial<StoredAnswer> | null
  return (
    typeof answer?.at === "number" && Array.isArray(answer.ids) && answer.ids.every((id) => typeof id === "string")
  )
}

function parseStored(raw: string | null): Record<string, StoredAnswer> {
  if (!raw) return {}
  const value: unknown = JSON.parse(raw)
  if (!value || typeof value !== "object") return {}
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, StoredAnswer] => isStoredAnswer(entry[1])),
  )
}

/**
 * Answers on their way to the server. Each one is written to the device the moment it is given and
 * leaves only when the server confirmed or definitively refused it. Sends run one at a time: parallel
 * writes to one session conflict in the database, and order decides which choice is the last.
 */
export class AnswerOutbox {
  handlers: OutboxHandlers = {}
  readonly restored: Promise<void>

  private readonly options: OutboxOptions
  private readonly listeners = new Set<() => void>()
  private snapshot: OutboxSnapshot = { pending: {}, rejected: [], state: "saved", isRestored: false }
  /** What is known about each pending choice besides the choice itself. */
  private origins: Record<string, Omit<StoredAnswer, "ids">> = {}
  private failures = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<void> | null = null
  /** Tail of the queue of device writes. Nothing is written before the stored answers are read. */
  private writes: Promise<void>

  constructor(options: OutboxOptions) {
    this.options = options
    this.restored = this.restore()
    this.writes = this.restored
  }

  getSnapshot = (): OutboxSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** `replaces` — `answeredAt` of the server's answer on screen when the student made this choice. */
  set(questionId: string, selectedIds: readonly string[], replaces: string | null = null) {
    const { pending, rejected, state } = this.snapshot
    this.origins[questionId] = { at: Date.now(), replaces }
    this.publish({
      pending: { ...pending, [questionId]: selectedIds },
      rejected: rejected.filter((id) => id !== questionId),
      state: state === "saved" ? "saving" : state,
    })
    this.store()
    this.schedule(ANSWER_DEBOUNCE_MS)
  }

  /**
   * Forgets unsent answers the student has since replaced on another device. A later server time alone
   * proves nothing — the clock of the phone may be slow — so the server's answer must also have changed.
   */
  dropOutdated(serverAnsweredAt: Readonly<Record<string, string | null | undefined>>) {
    const current = Object.entries(this.snapshot.pending).filter(([questionId]) => {
      const answeredAt = serverAnsweredAt[questionId]
      const origin = this.origins[questionId]
      return !answeredAt || !origin || answeredAt === origin.replaces || Date.parse(answeredAt) <= origin.at
    })
    if (current.length === Object.keys(this.snapshot.pending).length) return
    this.publish({ pending: Object.fromEntries(current) })
    this.store()
  }

  /** Sends everything now. Resolves to true when nothing is left unsent. */
  async flush(): Promise<boolean> {
    await this.restored
    await this.run()
    await this.writes
    return Object.keys(this.snapshot.pending).length === 0
  }

  async clear(): Promise<void> {
    await this.restored
    clearTimeout(this.timer)
    this.failures = 0
    this.publish({ pending: {}, rejected: [], state: "saved" })
    this.store()
    await this.writes
  }

  private async restore() {
    let stored: Record<string, StoredAnswer> = {}
    try {
      stored = parseStored(await this.options.storage.getItem(this.options.key))
    } catch {
      // Unreadable storage: the exam goes on with the server's answers.
    }
    this.origins = { ...stored, ...this.origins }
    const pending = {
      ...Object.fromEntries(Object.entries(stored).map(([questionId, answer]) => [questionId, answer.ids])),
      ...this.snapshot.pending,
    }
    const hasPending = Object.keys(pending).length > 0
    this.publish({ pending, isRestored: true, state: hasPending ? "saving" : "saved" })
  }

  private run(): Promise<void> {
    clearTimeout(this.timer)
    this.running ??= this.drain().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async drain() {
    for (;;) {
      const next = Object.entries(this.snapshot.pending)[0]
      if (!next) {
        this.publish({ state: "saved" })
        return
      }
      const [questionId, selectedIds] = next
      let receipt: AnswerReceipt
      try {
        receipt = (await this.options.send(questionId, selectedIds)) ?? {}
      } catch (error) {
        const kind = classifySendError(error)
        if (kind !== "rejected") {
          this.postpone(questionId, kind)
          return
        }
        if (this.settle(questionId, selectedIds)) {
          this.publish({ rejected: [...this.snapshot.rejected, questionId] })
          this.handlers.onRejected?.(questionId)
        }
        continue
      }
      this.failures = 0
      this.handlers.onConfirmed?.(questionId, selectedIds, receipt)
      if (!this.settle(questionId, selectedIds) && receipt.answeredAt) {
        // Changed again meanwhile: the newer choice replaces the answer the server has just taken.
        this.origins[questionId] = { ...this.origins[questionId], replaces: receipt.answeredAt }
        this.store()
      }
    }
  }

  /** Drops a delivered answer unless the student has changed it since it was sent. */
  private settle(questionId: string, selectedIds: readonly string[]): boolean {
    const { [questionId]: current, ...rest } = this.snapshot.pending
    if (current !== selectedIds) return false
    this.publish({ pending: rest })
    this.store()
    return true
  }

  /** The failed answer goes to the back of the queue, so it cannot hold up the others. */
  private postpone(questionId: string, kind: Exclude<SendErrorKind, "rejected">) {
    const { [questionId]: failed, ...rest } = this.snapshot.pending
    const pending = failed ? { ...rest, [questionId]: failed } : rest
    if (Object.keys(pending).length === 0) return
    this.failures += 1
    if (kind === "transient" && this.failures >= MAX_TRANSIENT_ATTEMPTS) {
      this.publish({ pending, state: "stalled" })
      return
    }
    this.publish({ pending, state: kind === "offline" ? "offline" : "retrying" })
    this.schedule(retryDelayMs(this.failures))
  }

  private schedule(delayMs: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), delayMs)
  }

  private publish(change: Partial<OutboxSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change }
    for (const listener of this.listeners) listener()
  }

  /** Writes are queued, and each one stores what is pending when its turn comes. */
  private store() {
    const { storage, key } = this.options
    this.writes = this.writes.then(async () => {
      const stored = Object.entries(this.snapshot.pending).map(([id, ids]) => [id, { ...this.origins[id], ids }])
      try {
        if (stored.length > 0) await storage.setItem(key, JSON.stringify(Object.fromEntries(stored)))
        else await storage.removeItem(key)
      } catch {
        // The device is out of space: answers still go out from memory.
      }
    })
  }
}
