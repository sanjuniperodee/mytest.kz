import { useEffect, useState } from "react"
import { AppState, StyleSheet, Text, View } from "react-native"
import { MaterialCommunityIcons } from "@expo/vector-icons"
import { useTr } from "@/lib/i18n/use-tr"
import { accentPalette } from "@/lib/theme/accents"
import { useAppTheme } from "@/lib/theme/provider"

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

const secondsUntil = (deadlineMs: number) => Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))

/** Ticks by itself, so the question with its WebViews is not rendered again every second. */
export function ExamTimer({
  deadlineMs,
  pausedSeconds,
  onTimeUp,
}: {
  /** Wall-clock end of the exam; null when the exam has no time limit. */
  deadlineMs: number | null
  /** Seconds to show while the clock is stopped; null while it runs. */
  pausedSeconds: number | null
  /** Must be stable: a new function restarts the countdown. */
  onTimeUp: () => void
}) {
  const { colors, resolved } = useAppTheme()
  const tr = useTr()
  const [secondsLeft, setSecondsLeft] = useState(() => (deadlineMs == null ? null : secondsUntil(deadlineMs)))
  const isPaused = pausedSeconds != null

  useEffect(() => {
    if (isPaused || deadlineMs == null) return
    let isOver = false
    const tick = () => {
      const left = secondsUntil(deadlineMs)
      setSecondsLeft(left)
      if (left > 0 || isOver) return
      isOver = true
      onTimeUp()
    }
    tick()
    const id = setInterval(tick, 250)
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") tick()
    })
    return () => {
      clearInterval(id)
      subscription.remove()
    }
  }, [deadlineMs, isPaused, onTimeUp])

  const shown = pausedSeconds ?? secondsLeft
  if (shown == null || (deadlineMs == null && !isPaused)) return null

  const palette = accentPalette(resolved)
  const tint = isPaused || shown > 300 ? null : shown > 60 ? palette.amber : palette.rose
  const fg = tint?.fg ?? colors.foreground

  return (
    <View
      accessible
      accessibilityRole="timer"
      accessibilityLabel={`${tr("Осталось времени", "Қалған уақыт")}: ${formatHMS(shown)}`}
      style={[styles.box, { backgroundColor: tint?.bg ?? colors.secondary, borderColor: tint?.fg ?? colors.border }]}
    >
      <MaterialCommunityIcons name="clock-outline" size={14} color={fg} />
      <Text style={[styles.text, { color: fg }]}>{formatHMS(shown)}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  text: {
    fontVariant: ["tabular-nums"],
    fontWeight: "600",
    fontSize: 14,
  },
})
