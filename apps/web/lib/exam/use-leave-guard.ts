"use client"

import { useEffect, useRef } from "react"

const GUARD_KEY = "examGuard"

/**
 * Turns the browser's Back into a question. A second history entry with the same address takes the
 * press: the page stays, the entry is put back and `onLeaveAttempt` decides what to do.
 * Next.js copies its own router state into the entry, so for the router nothing changes.
 */
export function useLeaveGuard(active: boolean, onLeaveAttempt: () => void) {
  const attempt = useRef(onLeaveAttempt)
  useEffect(() => {
    attempt.current = onLeaveAttempt
  }, [onLeaveAttempt])

  useEffect(() => {
    if (!active) return
    const page = window.location.pathname
    const isGuard = () => (window.history.state as Record<string, unknown> | null)?.[GUARD_KEY] === page
    const arm = () => {
      if (!isGuard()) window.history.pushState({ [GUARD_KEY]: page }, "")
    }
    const onPopState = () => {
      if (window.location.pathname !== page || isGuard()) return
      arm()
      attempt.current()
    }
    arm()
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [active])
}
