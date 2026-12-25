"use client"

import { use, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { AlertTriangle, ExternalLink } from "lucide-react"
import { toast } from "sonner"
import { ExamPlayer } from "@/components/exam/exam-player"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useAuth } from "@/lib/api/auth-context"
import { ApiError } from "@/lib/api/client"
import { flattenSessionQuestions } from "@/lib/api/test-session"
import { useExamSession } from "@/lib/exam/use-exam-session"
import { useUiI18n } from "@/lib/i18n/ui"

const TELEGRAM_CHANNEL_URL =
  process.env.NEXT_PUBLIC_TELEGRAM_CHANNEL_URL ?? "https://t.me/bilimilimland"

function isChannelSubscriptionError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 403) return false
  if (err.code === "TELEGRAM_CHANNEL_REQUIRED") return true
  const m = (err.message || "").toLowerCase()
  return m.includes("channel subscription") || m.includes("telegram channel membership")
}

export default function ExamSessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params)
  return <ExamSessionScreen key={sessionId} sessionId={sessionId} />
}

function ExamSessionScreen({ sessionId }: { sessionId: string }) {
  const router = useRouter()
  const { locale } = useUiI18n()
  const exam = useExamSession(sessionId)
  const { session, loadError, reload, discardLocal } = exam
  const questions = useMemo(() => (session ? flattenSessionQuestions(session, locale) : []), [session, locale])
  const isOver = session !== undefined && session.status !== "in_progress"

  useEffect(() => {
    if (!isOver) return
    const lost = discardLocal()
    if (lost > 0) {
      toast.message(
        locale === "kk"
          ? `Тест аяқталып қойған. Серверге жетпеген жауаптар нәтижеге кірмеді: ${lost}`
          : `Тест уже завершён. Ответы, которые не успели дойти до сервера, не вошли в результат: ${lost}`,
      )
    }
    router.replace(`/exam/${sessionId}/review`)
  }, [isOver, discardLocal, locale, router, sessionId])

  if (session && !isOver && questions.length > 0) {
    return <ExamPlayer session={session} questions={questions} exam={exam} />
  }
  if (loadError || (session && !isOver)) {
    return <SessionLoadError error={loadError} onRetry={reload} />
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <Skeleton className="h-12 w-1/2" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  )
}

function SessionLoadError({ error, onRetry }: { error: unknown; onRetry: () => Promise<unknown> }) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const { refresh } = useAuth()
  const [isChecking, setIsChecking] = useState(false)
  const needsChannel = isChannelSubscriptionError(error)
  const isMissing = error instanceof ApiError && error.status === 404

  const recheckChannel = async () => {
    setIsChecking(true)
    try {
      await refresh()
      await onRetry()
    } finally {
      setIsChecking(false)
    }
  }

  return (
    <div data-no-translate className="mx-auto max-w-md p-6 text-center">
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-balance">
          <AlertTriangle aria-hidden className="size-8 text-destructive" />
          {needsChannel ? (
            <>
              <p className="font-semibold">{t("Нужна подписка на канал", "Telegram арнасына жазылу қажет")}</p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t(
                  "Подпишись на канал школы в Telegram и нажми «Проверить подписку». Нужен тот же аккаунт Telegram, через который ты входишь на сайт.",
                  "Мектептің Telegram-арнасына жазылып, «Жазылымды тексеру» батырмасын бас. Telegram аккаунты сайтқа кірген аккаунтпен бірдей болуы керек.",
                )}
              </p>
              <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
                <Button variant="outline" className="w-full sm:flex-1" asChild>
                  <a href={TELEGRAM_CHANNEL_URL} target="_blank" rel="noreferrer noopener">
                    <ExternalLink className="size-4 shrink-0" />
                    {t("Открыть канал", "Арнаны ашу")}
                  </a>
                </Button>
                <Button className="w-full sm:flex-1" disabled={isChecking} onClick={() => void recheckChannel()}>
                  {isChecking ? <Spinner className="size-4" /> : t("Проверить подписку", "Жазылымды тексеру")}
                </Button>
              </div>
            </>
          ) : isMissing ? (
            <p className="font-semibold">{t("Такого теста нет", "Мұндай тест жоқ")}</p>
          ) : (
            <>
              <p className="font-semibold">{t("Не удалось загрузить тест", "Тестті жүктеу мүмкін болмады")}</p>
              <p className="text-sm text-muted-foreground">
                {t(
                  "Уже данные ответы сохранены. Проверь интернет и попробуй ещё раз.",
                  "Берген жауаптарың сақталған. Интернетті тексеріп, қайта көр.",
                )}
              </p>
              <Button onClick={() => void onRetry()}>{t("Повторить", "Қайталау")}</Button>
            </>
          )}
          <Button asChild variant="ghost">
            <Link href="/dashboard/exams">{t("К каталогу", "Каталогқа")}</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
