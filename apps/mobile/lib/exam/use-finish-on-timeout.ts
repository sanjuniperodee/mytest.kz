import { useCallback, useEffect, useRef, useState } from "react"
import { AppState } from "react-native"
import { retryDelayMs } from "./answer-outbox"
import type { ExamActionResult } from "./use-exam-session"

/** Once the time is up, keeps handing the test in — ever more rarely — until the server takes it. */
export function useFinishOnTimeout(
  finish: () => Promise<ExamActionResult>,
  /** False — the server says there is time left, or the test is paused on another device. */
  confirmTimeUp: () => Promise<boolean>,
) {
  const [isTimeUp, setIsTimeUp] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const attemptNow = useRef<() => void>(() => undefined)

  useEffect(() => {
    if (!isTimeUp) return
    let isStopped = false
    let isBusy = false
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const attempt = async () => {
      if (isStopped || isBusy) return
      clearTimeout(timer)
      isBusy = true
      const result = await finish()
      isBusy = false
      if (isStopped || result.ok) return
      failures += 1
      setHasFailed(true)
      timer = setTimeout(() => void attempt(), retryDelayMs(failures))
    }
    const retry = () => void attempt()

    attemptNow.current = retry
    retry()
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") retry()
    })
    return () => {
      isStopped = true
      clearTimeout(timer)
      subscription.remove()
    }
  }, [isTimeUp, finish])

  return {
    isTimeUp,
    hasFailed,
    onTimeUp: useCallback(() => {
      void confirmTimeUp().then((isOver) => isOver && setIsTimeUp(true))
    }, [confirmTimeUp]),
    retryNow: useCallback(() => attemptNow.current(), []),
  }
}
