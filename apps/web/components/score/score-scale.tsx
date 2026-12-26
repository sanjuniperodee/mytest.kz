"use client"

import { ENT_TOTAL_MAX } from "@bilimland/shared"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

/** Минимум, с которым принимают документы в вуз. */
const ADMISSION_THRESHOLD = 50

const percent = (points: number) => (Math.min(ENT_TOTAL_MAX, Math.max(0, points)) / ENT_TOTAL_MAX) * 100

/**
 * «Шкала 140» — главный образ продукта: где ты сейчас, порог и цель на одной линии.
 * `surface="inverse"` — для тёмных панелей `bg-foreground`.
 */
export function ScoreScale({
  score,
  estimated = false,
  goal,
  goalLabel,
  surface = "page",
  className,
  lang,
}: {
  score: number | null
  /** Балл — оценка по экспрессу. */
  estimated?: boolean
  goal?: number | null
  goalLabel?: string
  surface?: "page" | "inverse"
  className?: string
  /** Для страниц со своим переключателем языка; без него — язык интерфейса. */
  lang?: "ru" | "kk"
}) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => ((lang ?? locale) === "kk" ? kk : ru)
  const inverse = surface === "inverse"
  const muted = inverse ? "text-background/70" : "text-muted-foreground"
  const gap = score != null && goal != null && goal > score ? goal - score : null
  const goalName = goalLabel ?? t("цель", "мақсат")

  const summary = [
    score == null
      ? t("Балла пока нет", "Әзірге балл жоқ")
      : t(`${estimated ? "Примерно " : ""}${score} из 140`, `140-тан ${estimated ? "шамамен " : ""}${score}`),
    t(`порог ${ADMISSION_THRESHOLD}`, `шекті балл ${ADMISSION_THRESHOLD}`),
    ...(goal != null ? [`${goalName} ${goal}`] : []),
  ].join(", ")

  return (
    <div role="img" aria-label={summary} data-no-translate className={cn("w-full select-none", className)}>
      <div className="relative h-6 text-xs font-medium">
        {goal != null && (
          <span
            className={cn("absolute bottom-1 whitespace-nowrap", inverse ? "text-accent-inverse" : "text-accent-strong")}
            style={goal > 70 ? { right: `${100 - percent(goal)}%` } : { left: `${percent(goal)}%` }}
          >
            {goalName} <span className="tabular-nums">{goal}</span>
          </span>
        )}
      </div>
      <div className={cn("relative h-3 rounded-full", inverse ? "bg-background/15" : "bg-secondary")}>
        {gap != null && (
          <div
            className={cn("absolute inset-y-0 bg-accent/30")}
            style={{ left: `${percent(score!)}%`, width: `${percent(gap)}%` }}
          />
        )}
        {score != null && (
          <div
            className={cn("bar-w absolute inset-y-0 left-0 rounded-full", inverse ? "bg-background" : "bg-foreground")}
            style={{ width: `${percent(score)}%` }}
          />
        )}
        <Mark at={ADMISSION_THRESHOLD} className={inverse ? "bg-background/60" : "bg-muted-foreground"} />
        {goal != null && <Mark at={goal} className="bg-accent" />}
      </div>
      <div className={cn("relative mt-1.5 h-4 text-xs tabular-nums", muted)}>
        <span className="absolute left-0">0</span>
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${percent(ADMISSION_THRESHOLD)}%` }}>
          {t("порог", "шек")} {ADMISSION_THRESHOLD}
        </span>
        <span className="absolute right-0">{ENT_TOTAL_MAX}</span>
      </div>
    </div>
  )
}

function Mark({ at, className }: { at: number; className: string }) {
  return <span className={cn("absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full", className)} style={{ left: `${percent(at)}%` }} />
}
