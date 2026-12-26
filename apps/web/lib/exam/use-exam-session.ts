"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import useSWR from "swr"
import { api } from "@/lib/api/client"
import { getAccessToken } from "@/lib/api/storage"
import type { TestSession } from "@/lib/api/types"
import {
  AnswerOutbox,
  classifySendError,
  mergeAnswers,
  type AnswerReceipt,
  type Answers,
  type SendErrorKind,
} from "./answer-outbox"
import { saveExamView } from "./player"
import { QuestionClock } from "./question-clock"

/** `timeRemaining` only means something together with the moment it was true. */
export type ExamSession = TestSession & { receivedAt: number }

export type ExamFailure = Exclude<SendErrorKind, "rejected"> | "unsent"
export type ExamActionResult = { ok: true; status: ExamSession["status"] } | { ok: false; reason: ExamFailure }

const SEND_TIMEOUT_MS = 15_000

const sessionPath = (sessionId: string) => `/tests/sessions/${sessionId}`

const fetchSession = async (path: string): Promise<ExamSession> => ({
  ...(await api<TestSession>(path)),
  receivedAt: Date.now(),
})

/** A hung connection must fail, otherwise one request would block every answer behind it. */
async function postAnswer(sessionId: string, questionId: string, selectedIds: readonly string[], timeSpentSecs: number) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS)
  try {
    return await api<AnswerReceipt>(`${sessionPath(sessionId)}/answer`, {
      method: "POST",
      body: { questionId, selectedIds, timeSpentSecs },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

/** Last chance while the page is closing: `keepalive` lets the request outlive the tab, unlike `api()`. */
function postPendingOnClose(sessionId: string, pending: Answers, clock: QuestionClock) {
  const token = getAccessToken("user")
  for (const [questionId, selectedIds] of Object.entries(pending)) {
    void fetch(`/api/v1${sessionPath(sessionId)}/answer`, {
      method: "POST",
      keepalive: true,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ questionId, selectedIds, timeSpentSecs: clock.seconds(questionId, Date.now()) }),
    }).catch(() => undefined) // Still in the outbox: it is sent again when the exam is reopened.
  }
}

/** One per session for the life of the tab: the outbox keeps sending after the student leaves the exam page. */
const channels = new Map<string, { outbox: AnswerOutbox; clock: QuestionClock }>()

function channelFor(sessionId: string) {
  let channel = channels.get(sessionId)
  if (!channel) {
    const clock = new QuestionClock()
    const outbox = new AnswerOutbox({
      key: `mytest:exam-outbox:${sessionId}`,
      storage: browserStorage(),
      send: (questionId, selectedIds) =>
        postAnswer(sessionId, questionId, selectedIds, clock.seconds(questionId, Date.now())),
    })
    channel = { outbox, clock }
    channels.set(sessionId, channel)
  }
  return channel
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

const withAnswer = (session: ExamSession, questionId: string, selectedIds: readonly string[]): ExamSession => ({
  ...session,
  answers: session.answers?.map((answer) =>
    answer.questionId === questionId ? { ...answer, selectedIds: [...selectedIds] } : answer,
  ),
})

const withClock = (session: ExamSession, timeRemaining: number | null | undefined): ExamSession =>
  timeRemaining == null ? session : { ...session, timeRemaining, receivedAt: Date.now() }

/**
 * The exam's connection to the server. Answers on screen are never copied into state: they are the
 * server's answers with the unsent ones on top, so neither a stale cache nor a lost request can hide one.
 */
export function useExamSession(sessionId: string) {
  const {
    data: session,
    error: loadError,
    isValidating,
    mutate,
  } = useSWR<ExamSession, unknown>(sessionPath(sessionId), fetchSession, { revalidateOnFocus: true })
  const [{ outbox, clock }] = useState(() => channelFor(sessionId))
  const { pending, rejected, state: saveState } = useSyncExternalStore(
    outbox.subscribe,
    outbox.getSnapshot,
    outbox.getSnapshot,
  )

  const patch = useCallback(
    (change: (current: ExamSession) => ExamSession) => {
      void mutate((current) => (current ? change(current) : current), { revalidate: false })
    },
    [mutate],
  )
  const reload = useCallback(() => mutate(), [mutate])

  const isLoaded = useRef(false)
  useEffect(() => {
    isLoaded.current = session !== undefined
  }, [session])

  useEffect(() => {
    outbox.handlers = {
      onConfirmed: (questionId, selectedIds, serverTimeRemaining) => {
        // Patching discards a load in progress, so without a loaded session ask for a fresh one instead.
        if (isLoaded.current) {
          patch((current) => withClock(withAnswer(current, questionId, selectedIds), serverTimeRemaining))
        } else {
          void reload()
        }
      },
      onRejected: () => void reload(),
    }
  }, [outbox, patch, reload])

  const inProgress = session?.status === "in_progress"
  const answeredAt = useRef<Record<string, string | null | undefined>>({})
  useEffect(() => {
    const saved = session?.answers ?? []
    answeredAt.current = Object.fromEntries(saved.map((answer) => [answer.questionId, answer.answeredAt]))
    clock.seed(Object.fromEntries(saved.map((answer) => [answer.questionId, answer.timeSpentSecs ?? 0])))
  }, [clock, session?.answers])

  // Resend whenever there is a reason to believe it will work now, and before the page can disappear.
  useEffect(() => {
    if (!inProgress) return
    const flush = () => void outbox.flush()
    const onPageHide = () => postPendingOnClose(sessionId, outbox.getSnapshot().pending, clock)
    outbox.dropOlderThan(answeredAt.current)
    flush()
    window.addEventListener("online", flush)
    window.addEventListener("focus", flush)
    document.addEventListener("visibilitychange", flush)
    window.addEventListener("pagehide", onPageHide)
    return () => {
      window.removeEventListener("online", flush)
      window.removeEventListener("focus", flush)
      document.removeEventListener("visibilitychange", flush)
      window.removeEventListener("pagehide", onPageHide)
      flush()
    }
  }, [clock, inProgress, outbox, sessionId])

  /** Forgets what the device kept for the session. Returns how many answers the server never took. */
  const discardLocal = useCallback(() => {
    const snapshot = outbox.getSnapshot()
    outbox.clear()
    saveExamView(sessionId, null)
    return Object.keys(snapshot.pending).length + snapshot.rejected.length
  }, [outbox, sessionId])

  /** A definitive refusal of pause, resume or finish means the session is already over on the server. */
  const act = useCallback(
    async (action: "pause" | "resume" | "finish"): Promise<ExamActionResult> => {
      try {
        const result = await api<TestSession>(`${sessionPath(sessionId)}/${action}`, { method: "POST" })
        patch((current) => ({
          ...withClock(current, result.timeRemaining),
          status: result.status,
          isPaused: result.isPaused ?? false,
        }))
        return { ok: true, status: result.status }
      } catch (error) {
        const kind = classifySendError(error)
        if (kind !== "rejected") return { ok: false, reason: kind }
        const fresh = await reload()
        if (!fresh || fresh.status === "in_progress") return { ok: false, reason: "server" }
        return { ok: true, status: fresh.status }
      }
    },
    [patch, reload, sessionId],
  )

  const pause = useCallback(() => act("pause"), [act])
  const resume = useCallback(() => act("resume"), [act])
  const finish = useCallback(
    async ({ skipUnsent = false } = {}): Promise<ExamActionResult> => {
      const delivered = await outbox.flush()
      if (!delivered && !skipUnsent) {
        return { ok: false, reason: outbox.getSnapshot().state === "offline" ? "offline" : "unsent" }
      }
      return act("finish")
    },
    [act, outbox],
  )

  /**
   * A tab that slept shows zero by its own old clock: the test may have been paused from another
   * device meanwhile. Without an answer from the server the local clock decides.
   */
  const confirmTimeUp = useCallback(async () => {
    // Not reload(): when the request fails SWR resolves with the cached session and its old time.
    const fresh = await fetchSession(sessionPath(sessionId)).catch(() => undefined)
    if (!fresh) return true
    void mutate(fresh, { revalidate: false })
    return fresh.status !== "in_progress" || (!fresh.isPaused && Number(fresh.timeRemaining ?? 0) <= 0)
  }, [mutate, sessionId])

  const selectAnswer = useCallback(
    (questionId: string, selectedIds: readonly string[]) => outbox.set(questionId, selectedIds),
    [outbox],
  )
  /** Counts time for the question on screen; `null` stops counting. */
  const watchQuestion = useCallback((questionId: string | null) => clock.show(questionId, Date.now()), [clock])
  const retrySaving = useCallback(() => void outbox.flush(), [outbox])

  const serverAnswers = useMemo<Answers>(
    () => Object.fromEntries((session?.answers ?? []).map((answer) => [answer.questionId, answer.selectedIds ?? []])),
    [session?.answers],
  )
  const answers = useMemo(() => mergeAnswers(serverAnswers, pending), [serverAnswers, pending])

  return {
    session,
    /** Only when there is nothing to show: a failed background refresh keeps the exam on screen. */
    loadError: session || isValidating ? undefined : loadError,
    reload,
    answers,
    saveState,
    unsentCount: Object.keys(pending).length,
    rejected,
    selectAnswer,
    watchQuestion,
    retrySaving,
    patch,
    pause,
    resume,
    finish,
    confirmTimeUp,
    discardLocal,
    /** Wall-clock end of the exam, so a sleeping tab or a cached session cannot stretch the time. */
    deadlineMs:
      session?.timeRemaining == null
        ? null
        : session.receivedAt + Math.max(0, Math.floor(Number(session.timeRemaining))) * 1000,
  }
}
