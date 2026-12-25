"use client"

import { Check, CloudOff, RotateCw } from "lucide-react"
import { Spinner } from "@/components/ui/spinner"
import type { OutboxState } from "@/lib/exam/answer-outbox"
import { useUiI18n } from "@/lib/i18n/ui"

/** Where the student's answers are right now. Always in the same place, never over the timer. */
export function SaveStatus({
  state,
  hasAnswers,
  onRetry,
}: {
  state: OutboxState
  hasAnswers: boolean
  onRetry: () => void
}) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const isCalm = state === "saved" || state === "saving"

  return (
    <div
      data-no-translate
      role="status"
      // Every answer passes through «saving» and «saved»: only trouble is worth interrupting for.
      aria-live={isCalm ? "off" : "polite"}
      className={`flex min-h-5 items-center gap-1.5 text-xs leading-tight ${isCalm ? "text-muted-foreground" : "font-medium text-warning"}`}
    >
      {state === "saved" && (
        <>
          <Check aria-hidden className="size-3.5 shrink-0 text-success" />
          {hasAnswers ? t("Сохранено", "Сақталды") : t("Ответы сохраняются сами", "Жауаптар өздігінен сақталады")}
        </>
      )}
      {state === "saving" && (
        <>
          <Spinner aria-hidden className="size-3.5 shrink-0" />
          {t("Сохраняем…", "Сақталуда…")}
        </>
      )}
      {state === "offline" && (
        <>
          <CloudOff aria-hidden className="size-3.5 shrink-0" />
          {t("Нет сети — ответ сохранится, когда связь вернётся", "Желі жоқ — байланыс қалпына келгенде жауап сақталады")}
        </>
      )}
      {state === "retrying" && (
        <>
          <RotateCw aria-hidden className="size-3.5 shrink-0" />
          {t("Ответ ещё не сохранён — пробуем снова", "Жауап әлі сақталған жоқ — қайта көріп жатырмыз")}
        </>
      )}
      {state === "stalled" && (
        <>
          <CloudOff aria-hidden className="size-3.5 shrink-0" />
          {t("Ответ не сохранён.", "Жауап сақталмады.")}
          <button type="button" onClick={onRetry} className="underline underline-offset-2">
            {t("Повторить", "Қайталау")}
          </button>
        </>
      )}
    </div>
  )
}
