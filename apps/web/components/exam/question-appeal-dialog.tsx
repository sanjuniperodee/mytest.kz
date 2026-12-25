"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api/client"
import type { QuestionAppeal, QuestionAppealReason, QuestionAppealStatus } from "@/lib/api/types"
import { useUiI18n } from "@/lib/i18n/ui"

type Copy = { ru: string; kk: string }

const MIN_MESSAGE_LENGTH = 12

const REASONS: Array<{ value: QuestionAppealReason; label: Copy; hint: Copy }> = [
  {
    value: "incorrect_answer",
    label: { ru: "Неверный ответ", kk: "Қате жауап" },
    hint: {
      ru: "Ключ ответа не совпадает с условием или отмечен неправильно.",
      kk: "Жауап кілті шартқа сәйкес келмейді немесе қате белгіленген.",
    },
  },
  {
    value: "ambiguous_wording",
    label: { ru: "Неясная формулировка", kk: "Түсініксіз тұжырым" },
    hint: {
      ru: "Условие или варианты читаются двусмысленно.",
      kk: "Шарт немесе нұсқалар екіұшты оқылады.",
    },
  },
  {
    value: "outdated_content",
    label: { ru: "Устаревшие данные", kk: "Ескірген деректер" },
    hint: {
      ru: "В вопросе устаревший факт, цифра или формулировка.",
      kk: "Сұрақта ескірген факт, сан немесе тұжырым бар.",
    },
  },
  {
    value: "broken_media",
    label: { ru: "Проблема с картинкой", kk: "Сурет мәселесі" },
    hint: {
      ru: "Картинка, схема или часть вопроса показана неправильно.",
      kk: "Сурет, схема немесе сұрақтың бір бөлігі дұрыс көрсетілмеген.",
    },
  },
  {
    value: "other",
    label: { ru: "Другое", kk: "Басқа" },
    hint: { ru: "Любая другая проблема — опиши её своими словами.", kk: "Кез келген басқа мәселе — өз сөзіңмен сипатта." },
  },
]

const STATUS: Record<QuestionAppealStatus, { label: Copy; className: string }> = {
  pending: { label: { ru: "Отправлена", kk: "Жіберілді" }, className: "bg-info/10 text-info" },
  under_review: { label: { ru: "На проверке", kk: "Тексеруде" }, className: "bg-warning/10 text-warning" },
  resolved: { label: { ru: "Решена", kk: "Шешілді" }, className: "bg-success/10 text-success" },
  rejected: { label: { ru: "Отклонена", kk: "Қабылданбады" }, className: "bg-destructive/10 text-destructive" },
}

export function QuestionAppealDialog({
  open,
  onOpenChange,
  sessionId,
  questionId,
  appeal,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: string
  questionId: string
  appeal: QuestionAppeal | null
  onSaved: (appeal: QuestionAppeal) => void
}) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const pick = (copy: Copy) => t(copy.ru, copy.kk)

  const [reason, setReason] = useState<QuestionAppealReason>("incorrect_answer")
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const editable = !appeal || appeal.status === "pending"
  const reasonId = `exam-appeal-reason-${questionId}`
  const messageId = `exam-appeal-message-${questionId}`

  useEffect(() => {
    if (!open) return
    setReason(appeal?.reason ?? "incorrect_answer")
    setMessage(appeal?.message ?? "")
  }, [appeal, open])

  const submit = async () => {
    const trimmed = message.trim()
    if (trimmed.length < MIN_MESSAGE_LENGTH) {
      toast.error(t("Опиши проблему чуть подробнее", "Мәселені сәл толығырақ сипатта"))
      return
    }
    setSubmitting(true)
    try {
      onSaved(
        await api<QuestionAppeal>(`/tests/sessions/${sessionId}/questions/${questionId}/appeal`, {
          method: "POST",
          body: { reason, message: trimmed },
        }),
      )
      toast.success(
        appeal
          ? t("Апелляция обновлена", "Апелляция жаңартылды")
          : t("Апелляция отправлена", "Апелляция жіберілді"),
      )
      onOpenChange(false)
    } catch (error) {
      toast.error(
        (error instanceof ApiError && error.message) ||
          t("Не удалось отправить апелляцию", "Апелляцияны жіберу мүмкін болмады"),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-no-translate className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Ошибка в вопросе", "Сұрақтағы қате")}</DialogTitle>
          <DialogDescription>
            {t(
              "Мы сохраним вопрос и твой ответ такими, какие они сейчас. После отправки продолжай тест.",
              "Сұрақ пен жауабыңды дәл қазіргі күйінде сақтаймыз. Жібергеннен кейін тестті жалғастыра бер.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {appeal && (
            <div className="rounded-md border border-border bg-secondary/40 p-3 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t("Апелляция:", "Апелляция:")}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[appeal.status].className}`}>
                  {pick(STATUS[appeal.status].label)}
                </span>
              </p>
              {appeal.reviewedAt && (
                <p className="mt-2 text-muted-foreground">
                  {t("Обновлено:", "Жаңартылды:")}{" "}
                  {new Date(appeal.reviewedAt).toLocaleString(locale === "kk" ? "kk-KZ" : "ru-RU")}
                </p>
              )}
              {appeal.adminNote && <p className="mt-2 whitespace-pre-wrap">{appeal.adminNote}</p>}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium" htmlFor={reasonId}>
              {t("Причина", "Себебі")}
            </label>
            <select
              id={reasonId}
              value={reason}
              onChange={(event) => setReason(event.target.value as QuestionAppealReason)}
              disabled={!editable || submitting}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              {REASONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {pick(item.label)}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              {REASONS.filter((item) => item.value === reason).map((item) => pick(item.hint))}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium" htmlFor={messageId}>
              {t("Комментарий", "Пікір")}
            </label>
            <Textarea
              id={messageId}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              disabled={!editable || submitting}
              rows={5}
              placeholder={t(
                "Что неверно, чего не хватает или что показано криво?",
                "Не дұрыс емес, не жетіспейді немесе не қисық көрсетілген?",
              )}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            {t("Закрыть", "Жабу")}
          </Button>
          {editable && (
            <Button onClick={() => void submit()} disabled={submitting}>
              {submitting && <Spinner className="size-4" />}
              {appeal ? t("Сохранить", "Сақтау") : t("Отправить", "Жіберу")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
