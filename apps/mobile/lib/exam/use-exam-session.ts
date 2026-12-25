import AsyncStorage from "@react-native-async-storage/async-storage"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { AppState } from "react-native"
import useSWR from "swr"
import { api } from "@/lib/api/client"
import type { TestSession } from "@/lib/api/types"
import {
  AnswerOutbox,
  classifySendError,
  mergeAnswers,
  type AnswerReceipt,
  type Answers,
  type SendErrorKind,
} from "./answer-outbox"

/** `timeRemaining` only means something together with the moment it was true. */
export type ExamSession = TestSession & { receivedAt: number }

export type ExamFailure = Exclude<SendErrorKind, "rejected"> | "unsent"
export type ExamActionResult = { ok: true; status: ExamSession["status"] } | { ok: false; reason: ExamFailure }

/** A hung connection must fail, otherwise one request would block every answer behind it. */
const REQUEST_TIMEOUT_MS = 15_000

const sessionPath = (sessionId: string) => `/tests/sessions/${sessionId}`

const fetchSession = async (path: string): Promise<ExamSession> => ({
  ...(await api<TestSession>(path, { timeoutMs: REQUEST_TIMEOUT_MS })),
  receivedAt: Date.now(),
})

/** One outbox per session while the app runs: it keeps sending after the student leaves the exam screen. */
const outboxes = new Map<string, AnswerOutbox>()

function outboxFor(sessionId: string): AnswerOutbox {
  let outbox = outboxes.get(sessionId)
  if (!outbox) {
    outbox = new AnswerOutbox({
      key: `@exam:outbox:${sessionId}`,
      storage: AsyncStorage,
      send: (questionId, selectedIds) =>
        api<AnswerReceipt>(`${sessionPath(sessionId)}/answer`, {
          method: "POST",
          body: { questionId, selectedIds },
          timeoutMs: REQUEST_TIMEOUT_MS,
        }),
    })
    outboxes.set(sessionId, outbox)
  }
  return outbox
}

const withAnswer = (
  session: ExamSession,
  questionId: string,
  selectedIds: readonly string[],
  answeredAt: string | null | undefined,
): ExamSession => ({
  ...session,
  answers: session.answers?.map((answer) =>
    answer.questionId === questionId
      ? { ...answer, selectedIds: [...selectedIds], answeredAt: answeredAt ?? answer.answeredAt }
      : answer,
  ),
})

const answerTimes = (session: ExamSession | undefined): Record<string, string | null | undefined> =>
  Object.fromEntries((session?.answers ?? []).map((answer) => [answer.questionId, answer.answeredAt]))

const withClock = (session: ExamSession, timeRemaining: number | null | undefined): ExamSession =>
  timeRemaining == null ? session : { ...session, timeRemaining, receivedAt: Date.now() }

/**
 * The exam's connection to the server. Answers on screen are never copied into state: they are the
 * server's answers with the unsent ones on top, so neither a stale cache nor a lost request can hide one.
 */
export function useExamSession(sessionId: string) {
  const { data: session, error: loadError, isValidating, mutate } = useSWR<ExamSession, unknown>(
    sessionPath(sessionId),
    fetchSession,
  )
  const [outbox] = useState(() => outboxFor(sessionId))
  const { pending, rejected, state: saveState, isRestored } = useSyncExternalStore(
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
  /** Null when the server did not answer: `mutate` then resolves to the cached session, as if all was well. */
  const loadFresh = useCallback(async (): Promise<ExamSession | null> => {
    const startedAt = Date.now()
    const latest = await reload()
    return latest && latest.receivedAt >= startedAt ? latest : null
  }, [reload])

  const latestSession = useRef(session)
  useEffect(() => {
    latestSession.current = session
  }, [session])

  useEffect(() => {
    outbox.handlers = {
      onConfirmed: (questionId, selectedIds, { serverTimeRemaining, answeredAt }) => {
        // Patching discards a load in progress, so without a loaded session ask for a fresh one instead.
        if (latestSession.current) {
          patch((current) => withClock(withAnswer(current, questionId, selectedIds, answeredAt), serverTimeRemaining))
        } else {
          void reload()
        }
      },
      onRejected: () => void reload(),
    }
  }, [outbox, patch, reload])

  const inProgress = isRestored && session?.status === "in_progress"

  /** The test may have gone on elsewhere meanwhile: what is left here must not overwrite newer answers. */
  const catchUp = useCallback(async () => {
    const fresh = await loadFresh()
    if (fresh) outbox.dropOutdated(answerTimes(fresh))
    await outbox.flush()
  }, [loadFresh, outbox])

  // Send whatever is left when the exam opens, before the app is put away and as soon as it is back.
  useEffect(() => {
    if (!inProgress) return
    if (Object.keys(outbox.getSnapshot().pending).length > 0) void catchUp()
    const subscription = AppState.addEventListener("change", (state) => {
      void (state === "active" ? catchUp() : outbox.flush())
    })
    return () => {
      subscription.remove()
      void outbox.flush()
    }
  }, [catchUp, inProgress, outbox])

  /** Forgets what the device kept for the session. Resolves to the number of answers the server never took. */
  const discardLocal = useCallback(async () => {
    await outbox.restored
    const snapshot = outbox.getSnapshot()
    await outbox.clear()
    return Object.keys(snapshot.pending).length + snapshot.rejected.length
  }, [outbox])

  /** A definitive refusal of pause, resume or finish means the session is already over on the server. */
  const act = useCallback(
    async (action: "pause" | "resume" | "finish"): Promise<ExamActionResult> => {
      try {
        const result = await api<TestSession>(`${sessionPath(sessionId)}/${action}`, {
          method: "POST",
          timeoutMs: REQUEST_TIMEOUT_MS,
        })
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
   * A phone that slept shows zero by its own old clock, but the test may have been paused on another
   * device. Without an answer from the server the local clock decides.
   */
  const confirmTimeUp = useCallback(async () => {
    const fresh = await loadFresh()
    return !fresh || (!fresh.isPaused && Number(fresh.timeRemaining ?? 0) <= 0)
  }, [loadFresh])

  const selectAnswer = useCallback(
    (questionId: string, selectedIds: readonly string[]) =>
      outbox.set(questionId, selectedIds, answerTimes(latestSession.current)[questionId] ?? null),
    [outbox],
  )
  const retrySaving = useCallback(() => void outbox.flush(), [outbox])

  const serverAnswers = useMemo<Answers>(
    () => Object.fromEntries((session?.answers ?? []).map((answer) => [answer.questionId, answer.selectedIds ?? []])),
    [session?.answers],
  )
  const answers = useMemo(() => mergeAnswers(serverAnswers, pending), [serverAnswers, pending])

  return {
    /** Held back for the moment it takes to read answers an earlier launch left on the device. */
    session: isRestored ? session : undefined,
    /** Only when there is nothing to show: a failed background refresh keeps the exam on screen. */
    loadError: session || isValidating ? undefined : loadError,
    reload,
    answers,
    saveState,
    unsentCount: Object.keys(pending).length,
    rejected,
    selectAnswer,
    retrySaving,
    patch,
    pause,
    resume,
    finish,
    confirmTimeUp,
    discardLocal,
    /** Wall-clock end of the exam, so a sleeping app or a cached session cannot stretch the time. */
    deadlineMs:
      session?.timeRemaining == null
        ? null
        : session.receivedAt + Math.max(0, Math.floor(Number(session.timeRemaining))) * 1000,
  }
}
