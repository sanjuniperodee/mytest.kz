"use client"

import { useEffect, useState } from "react"
import { Clock } from "lucide-react"
import { cn } from "@/lib/utils"

export function formatHMS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
  }
  return `${m}:${String(sec).padStart(2, "0")}`
}

export function ExamTimer({
  timerEndMs,
  onZero,
  className,
  label,
  paused = false,
  pausedSeconds = null,
}: {
  timerEndMs: number | null
  /** Must be stable: a new function restarts the countdown. */
  onZero?: () => void
  className?: string
  /** What the number means, for screen readers. */
  label?: string
  /** When true the countdown is frozen — no ticking, no auto-finish. */
  paused?: boolean
  /** Seconds to display while frozen. */
  pausedSeconds?: number | null
}) {
  const [remaining, setRemaining] = useState<number | null>(null)

  useEffect(() => {
    if (paused) return // frozen: keep last value, no interval, no onZero
    if (timerEndMs == null) {
      setRemaining(null)
      return
    }

    let isOver = false
    const tick = () => {
      const next = Math.max(0, Math.ceil((timerEndMs - Date.now()) / 1000))
      setRemaining(next)
      if (next === 0 && !isOver) {
        isOver = true
        onZero?.()
      }
    }
    tick()
    const id = setInterval(tick, 250)

    const onVis = () => {
      if (document.visibilityState === "visible") tick()
    }
    document.addEventListener("visibilitychange", onVis)
    window.addEventListener("pageshow", tick)

    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", onVis)
      window.removeEventListener("pageshow", tick)
    }
  }, [timerEndMs, onZero, paused])

  const displaySecs = paused
    ? pausedSeconds ?? remaining
    : remaining
  if (displaySecs == null) return null
  const secs = Number(displaySecs)
  if (!Number.isFinite(secs)) return null
  const isCritical = !paused && secs <= 60
  const isWarning = !paused && secs <= 300 && !isCritical
  return (
    <div
      data-no-translate
      role="timer"
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold tabular-nums transition-colors",
        paused
          ? "border-border bg-secondary text-muted-foreground"
          : isCritical
            ? "border-destructive/40 bg-destructive/10 text-destructive"
            : isWarning
              ? "border-warning/40 bg-warning/10 text-warning"
              : "border-border bg-secondary text-foreground",
        className,
      )}
    >
      <Clock aria-hidden className={cn("size-3.5", paused && "opacity-60", isCritical && "animate-pulse")} />
      <span>{formatHMS(secs)}</span>
    </div>
  )
}
