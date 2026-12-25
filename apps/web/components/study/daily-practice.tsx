"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import useSWR, { useSWRConfig } from "swr"
import { ArrowRight, CalendarClock, Check, Flame, RotateCcw, X } from "lucide-react"
import { AnswerOptions } from "@/components/exam/answer-options"
import { ImageZoomDialog, QuestionMedia, type ZoomedImage } from "@/components/exam/question-media"
import { QuestionSource } from "@/components/exam/question-source"
import { RichText, getEmbeddedImageUrls } from "@/components/exam/rich-text"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { recordFunnelEvent } from "@/lib/api/analytics"
import { ApiError } from "@/lib/api/client"
import { localize, type Locale, type LocalizedText } from "@/lib/api/i18n"
import {
  STUDY_OVERVIEW_KEY,
  answerDailyPractice,
  openDailyPractice,
  useStudyOverview,
  type DailyPracticeAnswerResult,
  type PracticeItem,
  type PracticeSet,
} from "@/lib/api/study"
import { flattenSessionQuestions, type FlatSessionQuestion } from "@/lib/api/test-session"
import type { TestSession } from "@/lib/api/types"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

type Translate = (ru: string, kk: string) => string

/** Вопрос подборки в том же виде, что и в экзамене: одни и те же компоненты показывают оба. */
function toFlatQuestion(item: PracticeItem, locale: Locale): FlatSessionQuestion {
  const session = {
    answers: [
      { id: item.question.id, questionId: item.question.id, selectedIds: [], isCorrect: null, question: item.question },
    ],
  } as unknown as TestSession
  return flattenSessionQuestions(session, locale)[0]
}

export function DailyPractice() {
  const { locale } = useUiI18n()
  const t: Translate = (ru, kk) => (locale === "kk" ? kk : ru)
  const { mutate: mutateCache } = useSWRConfig()
  const language = locale === "kk" ? "kk" : "ru"
  const set = useSWR(["daily-practice", language], () => openDailyPractice(language), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  })
  const [index, setIndex] = useState<number | null>(null)
  const [isOpeningNext, setIsOpeningNext] = useState(false)
  const [nextError, setNextError] = useState<string | null>(null)
  const top = useRef<HTMLDivElement>(null)

  const items = set.data?.items ?? []
  const firstOpen = items.findIndex((item) => !item.result)
  const current = index ?? (firstOpen === -1 ? items.length : firstOpen)

  const sessionId = set.data?.sessionId
  const isFresh = items.length > 0 && items.every((item) => !item.result)
  useEffect(() => {
    if (sessionId && isFresh) void recordFunnelEvent("daily_practice_started")
    // Одно событие на подборку: isFresh меняется после первого ответа и не должен его повторить.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  if (set.error && !set.data) {
    const code = set.error instanceof ApiError ? set.error.code : undefined
    const isEmpty = code === "NO_QUESTIONS" || code === "DAILY_PRACTICE_OFF"
    return (
      <Card data-no-translate className="py-0">
        <CardContent className="flex flex-col items-start gap-4 p-6">
          <h1 className="text-xl font-semibold tracking-tight">
            {isEmpty
              ? t("Сегодня новых вопросов нет", "Бүгін жаңа сұрақ жоқ")
              : t("Не удалось открыть тренировку", "Жаттығуды ашу мүмкін болмады")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isEmpty
              ? t("Сдай пробный ЕНТ — по его ошибкам соберём следующую тренировку.", "Сынақ ҰБТ тапсыр — келесі жаттығуды соның қателерінен құрастырамыз.")
              : t("Проверь интернет и попробуй ещё раз. Ответы, которые ты уже дал, сохранены.", "Интернетті тексеріп, қайта көр. Берген жауаптарың сақталған.")}
          </p>
          {isEmpty ? (
            <Button asChild>
              <Link href="/dashboard/start">{t("К пробному ЕНТ", "Сынақ ҰБТ-ға өту")}</Link>
            </Button>
          ) : (
            <Button onClick={() => void set.mutate()} disabled={set.isValidating}>
              {t("Повторить", "Қайталау")}
            </Button>
          )}
        </CardContent>
      </Card>
    )
  }

  if (!set.data) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    )
  }

  const practice = set.data
  const answeredCount = items.filter((item) => item.result).length

  const saveResult = (questionId: string, result: DailyPracticeAnswerResult) => {
    // Остаёмся на вопросе: иначе «первый без ответа» сразу увёл бы с разбора на следующий.
    setIndex(current)
    const next: PracticeSet = {
      ...practice,
      items: practice.items.map((item) => (item.question.id === questionId ? { ...item, result } : item)),
    }
    void set.mutate(next, { revalidate: false })
    void mutateCache(STUDY_OVERVIEW_KEY)
    void mutateCache("/tests/mistakes/summary")
    if (next.items.every((item) => item.result)) {
      void recordFunnelEvent("daily_practice_finished", {
        correct: next.items.filter((item) => item.result?.isCorrect).length,
        total: next.items.length,
      })
    }
  }

  const goTo = (position: number) => {
    setIndex(position)
    top.current?.scrollIntoView({ block: "start" })
  }

  const openNext = async () => {
    setIsOpeningNext(true)
    setNextError(null)
    try {
      await set.mutate(await openDailyPractice(language, true), { revalidate: false })
      setIndex(null)
    } catch {
      setNextError(t("Не удалось собрать следующую тренировку. Попробуй ещё раз.", "Келесі жаттығуды құрастыру мүмкін болмады. Қайта көр."))
    } finally {
      setIsOpeningNext(false)
    }
  }

  return (
    <div ref={top} data-no-translate className="mx-auto flex w-full max-w-2xl scroll-mt-20 flex-col gap-4">
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{t("Тренировка дня", "Күн жаттығуы")}</h1>
        <span className="text-sm text-muted-foreground tabular-nums">
          {Math.min(answeredCount, items.length)} / {items.length}
        </span>
      </header>
      <ol className="flex gap-1.5" aria-label={t("Ход тренировки", "Жаттығу барысы")}>
        {items.map((item, position) => (
          <li
            key={item.question.id}
            aria-label={`${position + 1}: ${
              item.result
                ? item.result.isCorrect
                  ? t("верно", "дұрыс")
                  : t("ошибка", "қате")
                : t("без ответа", "жауапсыз")
            }`}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              item.result ? (item.result.isCorrect ? "bg-success" : "bg-destructive") : "bg-border",
              position === current && !item.result && "bg-foreground",
            )}
          />
        ))}
      </ol>
      {current < items.length ? (
        <PracticeQuestion
          key={items[current].question.id}
          sessionId={practice.sessionId}
          item={items[current]}
          isLast={current === items.length - 1}
          t={t}
          locale={locale}
          onAnswered={(result) => saveResult(items[current].question.id, result)}
          onNext={() => goTo(current + 1)}
        />
      ) : (
        <PracticeResult
          practice={practice}
          t={t}
          isOpeningNext={isOpeningNext}
          nextError={nextError}
          onNext={() => void openNext()}
        />
      )}
    </div>
  )
}

function PracticeQuestion({
  sessionId,
  item,
  isLast,
  t,
  locale,
  onAnswered,
  onNext,
}: {
  sessionId: string
  item: PracticeItem
  isLast: boolean
  t: Translate
  locale: Locale
  onAnswered: (result: DailyPracticeAnswerResult) => void
  onNext: () => void
}) {
  const [selected, setSelected] = useState<string[]>([])
  const [isChecking, setIsChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState<ZoomedImage | null>(null)
  const question = toFlatQuestion(item, locale)
  const { passage, stem } = question.display
  const embedded = new Set(
    [passage, stem, ...question.answerOptions.map((option) => option.content)].flatMap((value) =>
      getEmbeddedImageUrls(value, locale, question.imageUrls),
    ),
  )
  const imageAction = {
    label: t("Увеличить изображение", "Суретті үлкейту"),
    onOpen: (src: string, alt: string) => setZoomed({ src, alt }),
  }

  const check = async () => {
    setIsChecking(true)
    setError(null)
    try {
      onAnswered(await answerDailyPractice(sessionId, question.id, selected))
    } catch {
      setError(t("Ответ не отправился. Проверь интернет и нажми ещё раз — выбор сохранён.", "Жауап жіберілмеді. Интернетті тексеріп, қайта бас — таңдауың сақталды."))
    } finally {
      setIsChecking(false)
    }
  }

  const reason = {
    review: t("Повторяем ошибку", "Қатені қайталаймыз"),
    weak_topic: t("Слабая тема", "Әлсіз тақырып"),
    new: t("Новый вопрос", "Жаңа сұрақ"),
  }[item.reason]

  return (
    <>
      <Card className="py-0">
        <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{localize(item.subjectName as LocalizedText, locale)}</span>
            {" · "}
            {reason}
          </p>
          {passage && (
            <RichText
              as="div"
              value={passage}
              locale={locale}
              imageUrls={question.imageUrls}
              imageAction={imageAction}
              className="max-h-80 overflow-y-auto rounded-md border border-border bg-secondary/40 p-4 text-sm leading-relaxed"
            />
          )}
          {stem && (
            <RichText
              as="div"
              value={stem}
              locale={locale}
              imageUrls={question.imageUrls}
              imageAction={imageAction}
              className="text-base leading-relaxed"
            />
          )}
          {question.imageUrls
            .filter((url) => !embedded.has(url) && !question.explanationImageUrls.includes(url))
            .map((url) => (
              <QuestionMedia key={url} src={url} alt={localize(item.subjectName as LocalizedText, locale)} />
            ))}
          {item.result ? (
            <AnsweredOptions question={question} result={item.result} locale={locale} t={t} />
          ) : (
            <AnswerOptions
              question={question}
              selectedIds={selected}
              limitReached={false}
              onSelect={(id) =>
                setSelected((ids) =>
                  !question.multiSelect ? [id] : ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id],
                )
              }
              onZoom={setZoomed}
            />
          )}
          {item.result && <Explanation result={item.result} locale={locale} t={t} />}
        </CardContent>
      </Card>
      <QuestionSource source={question.source} locale={locale} className="text-xs text-muted-foreground" />
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 lg:static">
        {item.result ? (
          <Button size="lg" className="w-full" onClick={onNext}>
            {isLast ? t("Посмотреть итог", "Қорытындыны көру") : t("Дальше", "Әрі қарай")}
            <ArrowRight aria-hidden className="size-4" />
          </Button>
        ) : (
          <Button size="lg" className="w-full" onClick={() => void check()} disabled={selected.length === 0 || isChecking}>
            {isChecking && <Spinner className="size-4" />}
            {t("Проверить", "Тексеру")}
          </Button>
        )}
      </div>
      <ImageZoomDialog image={zoomed} onClose={() => setZoomed(null)} />
    </>
  )
}

function AnsweredOptions({
  question,
  result,
  locale,
  t,
}: {
  question: FlatSessionQuestion
  result: DailyPracticeAnswerResult
  locale: Locale
  t: Translate
}) {
  return (
    <ul className="flex flex-col gap-2">
      {question.answerOptions.map((option) => {
        const isCorrect = result.correctIds.includes(option.id)
        const isChosen = result.selectedIds.includes(option.id)
        return (
          <li
            key={option.id}
            className={cn(
              "flex items-start gap-3 rounded-md border px-4 py-3",
              isCorrect
                ? "border-success/50 bg-success/10"
                : isChosen
                  ? "border-destructive/50 bg-destructive/10"
                  : "border-border text-muted-foreground",
            )}
          >
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center">
              {isCorrect ? (
                <Check aria-hidden className="size-5 text-success" />
              ) : isChosen ? (
                <X aria-hidden className="size-5 text-destructive" />
              ) : null}
            </span>
            <span className="min-w-0 flex-1">
              <RichText
                value={option.content ?? option.text}
                locale={locale}
                imageUrls={question.imageUrls}
                className="text-sm leading-relaxed"
              />
              {(isCorrect || isChosen) && (
                <span className={cn("mt-1 block text-xs font-medium", isCorrect ? "text-success" : "text-destructive")}>
                  {isCorrect
                    ? isChosen
                      ? t("Твой ответ — верно", "Сенің жауабың — дұрыс")
                      : t("Верный ответ", "Дұрыс жауап")
                    : t("Твой ответ", "Сенің жауабың")}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Explanation({ result, locale, t }: { result: DailyPracticeAnswerResult; locale: Locale; t: Translate }) {
  const text = localize(result.explanation as LocalizedText, locale)
  return (
    <div role="status" className="flex flex-col gap-3 border-t border-border pt-5">
      <p className={cn("text-lg font-semibold", result.isCorrect ? "text-success" : "text-destructive")}>
        {result.isCorrect ? t("Верно", "Дұрыс") : t("Пока нет", "Әзірге қате")}
      </p>
      {text ? (
        <RichText
          as="div"
          value={result.explanation}
          locale={locale}
          imageUrls={result.explanationImageUrls}
          className="text-sm leading-relaxed"
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("Разбора к этому вопросу ещё нет — верный ответ отмечен выше.", "Бұл сұрақтың талдауы әлі жоқ — дұрыс жауап жоғарыда белгіленген.")}
        </p>
      )}
      {result.nextReviewOn && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarClock aria-hidden className="size-4 shrink-0" />
          {t("Повторим", "Қайталаймыз:")} {formatDay(result.nextReviewOn, locale)}
        </p>
      )}
    </div>
  )
}

function formatDay(day: string, locale: Locale) {
  return new Date(`${day}T00:00:00`).toLocaleDateString(locale === "kk" ? "kk-KZ" : "ru-RU", {
    day: "numeric",
    month: "long",
  })
}

function PracticeResult({
  practice,
  t,
  isOpeningNext,
  nextError,
  onNext,
}: {
  practice: PracticeSet
  t: Translate
  isOpeningNext: boolean
  nextError: string | null
  onNext: () => void
}) {
  const { data: overview } = useStudyOverview()
  const correct = practice.items.filter((item) => item.result?.isCorrect).length
  const total = practice.items.length
  const mistakes = total - correct
  const streak = overview?.streak.current ?? 0
  return (
    <Card className="py-0">
      <CardContent className="flex flex-col gap-5 p-6">
        <div>
          <p className="text-5xl font-semibold tracking-tight tabular-nums">
            {correct}
            <span className="text-2xl text-muted-foreground"> / {total}</span>
          </p>
          <p className="mt-2 text-base">
            {mistakes === 0
              ? t("Всё верно. Завтра будут новые вопросы.", "Бәрі дұрыс. Ертең жаңа сұрақтар болады.")
              : t(
                  "Ошибки вернутся в тренировку завтра, потом через 3 и 7 дней — так они запоминаются.",
                  "Қателер жаттығуға ертең, содан кейін 3 және 7 күннен соң қайта келеді — осылай есте қалады.",
                )}
          </p>
        </div>
        {streak > 0 && (
          <p className="flex items-center gap-2 text-sm font-medium">
            <Flame aria-hidden className="size-5 text-accent" />
            {t(`Дней подряд: ${streak}`, `Қатарынан күн: ${streak}`)}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          {practice.canContinue && (
            <Button size="lg" onClick={onNext} disabled={isOpeningNext}>
              {isOpeningNext ? <Spinner className="size-4" /> : <RotateCcw aria-hidden className="size-4" />}
              {t("Ещё подборка", "Тағы бір жинақ")}
            </Button>
          )}
          <Button asChild size="lg" variant={practice.canContinue ? "outline" : "default"}>
            <Link href="/dashboard">{t("На главную", "Басты бетке")}</Link>
          </Button>
          {!practice.canContinue && (
            <Button asChild size="lg" variant="outline">
              <Link
                href="/dashboard/billing?reason=daily_practice"
                onClick={() => void recordFunnelEvent("premium_gate", { feature: "daily_practice" })}
              >
                {t("Больше вопросов в день", "Күніне көбірек сұрақ")}
              </Link>
            </Button>
          )}
        </div>
        {nextError && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {nextError}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
