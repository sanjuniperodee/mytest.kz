"use client"

import { useEffect, useRef, useState } from "react"
import useSWR from "swr"
import { X } from "lucide-react"
import { api } from "@/lib/api/client"
import { useUiI18n } from "@/lib/i18n/ui"
import { Button } from "@/components/ui/button"

type Feedback = { submittedAt: string | null; skippedAt: string | null } | null

const RATINGS = [1, 2, 3, 4, 5]
const INTENTS = [
  ["yes", "Да", "Иә"],
  ["maybe", "Пока не знаю", "Әлі білмеймін"],
  ["no", "Нет", "Жоқ"],
  ["already_paid", "Уже есть подписка", "Жазылым бар"],
]
const BLOCKERS = [
  ["none", "Ничего", "Ештеңе"],
  ["price", "Цена", "Бағасы"],
  ["value", "Не вижу пользы платного доступа", "Ақылы нұсқаның пайдасы түсініксіз"],
  ["payment", "Не получается оплатить", "Төлем жасай алмаймын"],
  ["trust", "Сомневаюсь в качестве", "Сапасына сенімді емеспін"],
  ["later", "Сейчас не нужно / нет времени", "Қазір қажет емес / уақыт жоқ"],
  ["other", "Другое", "Басқа"],
]

/** A quiet card after the answers. It never opens by itself and never covers the result. */
export function TestFeedback({ sessionId }: { sessionId: string }) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const endpoint = `/tests/sessions/${sessionId}/feedback`
  const { data, error, isLoading, mutate } = useSWR<Feedback>(endpoint, { revalidateOnFocus: false })
  const [rating, setRating] = useState(0)
  const [intent, setIntent] = useState("")
  const [blocker, setBlocker] = useState("")
  const [comment, setComment] = useState("")
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState("")
  const cardRef = useRef<HTMLElement>(null)
  const asking = !isLoading && !error && !data?.submittedAt && !data?.skippedAt

  // "Shown" means the student has actually scrolled to the card.
  useEffect(() => {
    const card = cardRef.current
    if (!asking || !card) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        void api(`${endpoint}/shown`, { method: "POST" }).catch(() => {})
      },
      { threshold: 0.5 },
    )
    observer.observe(card)
    return () => observer.disconnect()
  }, [asking, endpoint])

  async function skip() {
    setBusy(true)
    setFailure("")
    try {
      await api(`${endpoint}/skip`, { method: "POST" })
      await mutate()
    } catch {
      setFailure(t("Не удалось скрыть. Попробуй ещё раз.", "Жасыру мүмкін болмады. Қайта көріңіз."))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setFailure("")
    try {
      const result = await api<Feedback>(endpoint, {
        method: "PUT",
        body: { rating, intent, blocker, comment: comment.trim(), locale },
      })
      await mutate(result, { revalidate: false })
    } catch {
      setFailure(t("Не удалось отправить. Попробуй ещё раз — текст сохранён.", "Жіберілмеді. Қайта көріңіз — мәтін сақталды."))
    } finally {
      setBusy(false)
    }
  }

  if (data?.submittedAt) {
    return (
      <p role="status" className="text-sm text-muted-foreground" data-no-translate>
        {t("Спасибо за отзыв! Он поможет улучшить пробный.", "Пікіріңізге рақмет! Ол сынақты жақсартуға көмектеседі.")}
      </p>
    )
  }
  if (!asking) return null

  const selectClass = "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm"
  const options = (items: string[][]) => (
    <>
      <option value="">{t("Выбери ответ", "Жауапты таңдаңыз")}</option>
      {items.map(([value, ru, kk]) => (
        <option key={value} value={value}>
          {t(ru, kk)}
        </option>
      ))}
    </>
  )

  return (
    <section ref={cardRef} aria-labelledby="test-feedback-title" className="rounded-xl border border-border bg-card p-4 sm:p-5" data-no-translate>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="test-feedback-title" className="text-sm font-semibold">
            {t("Насколько полезен был пробный?", "Сынақ қаншалықты пайдалы болды?")}
          </h2>
          <Button type="button" variant="ghost" size="icon-sm" disabled={busy} onClick={() => void skip()} aria-label={t("Скрыть опрос", "Сауалнаманы жасыру")}>
            <X className="size-4" />
          </Button>
        </div>
        <div className="max-w-md">
          <div className="flex gap-2" role="group" aria-labelledby="test-feedback-title">
            {RATINGS.map((value) => (
              <Button
                key={value}
                type="button"
                variant={rating === value ? "default" : "outline"}
                className="min-h-11 flex-1"
                aria-pressed={rating === value}
                disabled={busy}
                onClick={() => setRating(value)}
              >
                {value}
              </Button>
            ))}
          </div>
          <p className="mt-1 flex justify-between text-xs text-muted-foreground">
            <span>{t("Совсем не полезен", "Пайдасы болмады")}</span>
            <span>{t("Очень полезен", "Өте пайдалы")}</span>
          </p>
        </div>

        {rating > 0 && (
          <>
            {/* The API requires both answers, so they stay until the DTO makes them optional. */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span>{t("Что мешает продолжить?", "Жалғастыруға не кедергі?")}</span>
                <select required disabled={busy} value={blocker} onChange={(event) => setBlocker(event.target.value)} className={selectClass}>
                  {options(BLOCKERS)}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>{t("Думаешь взять подписку?", "Жазылым алуды ойлайсыз ба?")}</span>
                <select required disabled={busy} value={intent} onChange={(event) => setIntent(event.target.value)} className={selectClass}>
                  {options(INTENTS)}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-sm">
              <span>{t("Что улучшить? Необязательно", "Нені жақсарту керек? Міндетті емес")}</span>
              <textarea
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                maxLength={1000}
                disabled={busy}
                rows={2}
                className="w-full rounded-lg border border-border bg-background p-3"
                placeholder={t("Без телефона и других личных данных", "Телефон мен басқа жеке деректерсіз")}
              />
            </label>
            <Button type="submit" disabled={busy}>
              {busy ? t("Отправляем…", "Жіберілуде…") : t("Отправить отзыв", "Пікір жіберу")}
            </Button>
          </>
        )}
        {failure && (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        )}
      </form>
    </section>
  )
}
