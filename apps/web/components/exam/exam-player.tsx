"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calculator as CalculatorIcon,
  CheckCircle2,
  Hourglass,
  ListChecks,
  MessageSquareWarning,
  MoreHorizontal,
  Pause,
  Play,
} from "lucide-react"
import { AnswerOptions } from "@/components/exam/answer-options"
import { Calculator } from "@/components/exam/calculator"
import { ExamOverlay } from "@/components/exam/exam-overlay"
import { QuestionAppealDialog } from "@/components/exam/question-appeal-dialog"
import { QuestionGrid } from "@/components/exam/question-grid"
import { ImageZoomDialog, QuestionMedia, type ZoomedImage } from "@/components/exam/question-media"
import { QuestionSource } from "@/components/exam/question-source"
import { RichText, getDetachedImageUrls } from "@/components/exam/rich-text"
import { SaveStatus } from "@/components/exam/save-status"
import { ExamTimer, formatHMS } from "@/components/exam/timer"
import { Logo } from "@/components/landing/logo"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { localize } from "@/lib/api/i18n"
import type { FlatSessionQuestion } from "@/lib/api/test-session"
import type { QuestionAppeal } from "@/lib/api/types"
import { examKeyAction, isAnswered, loadExamView, saveExamView, startIndex, toggleOption } from "@/lib/exam/player"
import type { ExamFailure, ExamSession, useExamSession } from "@/lib/exam/use-exam-session"
import { useFinishOnTimeout } from "@/lib/exam/use-finish-on-timeout"
import { useLeaveGuard } from "@/lib/exam/use-leave-guard"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

const EXIT_HREF = "/dashboard"
const OPEN_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"]'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))

const withAppeal = (session: ExamSession, saved: QuestionAppeal): ExamSession => ({
  ...session,
  appeals: [saved, ...(session.appeals ?? []).filter((item) => item.questionId !== saved.questionId)],
})

/** The running exam. Rendered only for a loaded session that is still in progress. */
export function ExamPlayer({
  session,
  questions,
  exam,
}: {
  session: ExamSession
  questions: FlatSessionQuestion[]
  exam: ReturnType<typeof useExamSession>
}) {
  const router = useRouter()
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const { answers, saveState, unsentCount, rejected, selectAnswer, pause, resume, finish } = exam

  const [savedView] = useState(() => loadExamView(session.id))
  const [bookmarks, setBookmarks] = useState(savedView.bookmarks)
  const [activeIdx, setActiveIdx] = useState(() =>
    startIndex(
      questions.map((question) => question.id),
      answers,
      savedView.lastQuestionId,
    ),
  )
  const [limitHitOn, setLimitHitOn] = useState<string | null>(null)
  const [openDialog, setOpenDialog] = useState<"grid" | "finish" | "leave" | "appeal" | "calculator" | null>(null)
  const [zoomed, setZoomed] = useState<ZoomedImage | null>(null)
  const [busy, setBusy] = useState<"pause" | "resume" | "finish" | null>(null)
  const [failure, setFailure] = useState<ExamFailure | null>(null)
  const timeout = useFinishOnTimeout(finish, exam.confirmTimeUp)

  const total = questions.length
  const current = questions[Math.min(activeIdx, total - 1)]
  const isPaused = Boolean(session.isPaused)
  const isBlocked = isPaused || timeout.isTimeUp
  const answeredCount = questions.filter((question) => isAnswered(answers, question.id)).length
  const bookmarkedCount = questions.filter((question) => bookmarks.includes(question.id)).length
  const isBookmarked = bookmarks.includes(current.id)
  const rejectedIdx = questions.findIndex((question) => rejected.includes(question.id))

  useEffect(() => {
    saveExamView(session.id, { lastQuestionId: current.id, bookmarks })
  }, [session.id, current.id, bookmarks])

  const shownQuestion = useRef(current.id)
  useEffect(() => {
    if (shownQuestion.current === current.id) return
    shownQuestion.current = current.id
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [current.id])

  const { watchQuestion } = exam
  useEffect(() => {
    const watch = () => watchQuestion(isBlocked || document.hidden ? null : current.id)
    watch()
    document.addEventListener("visibilitychange", watch)
    return () => {
      document.removeEventListener("visibilitychange", watch)
      watchQuestion(null)
    }
  }, [watchQuestion, isBlocked, current.id])

  const goTo = (index: number) => setActiveIdx(Math.min(total - 1, Math.max(0, index)))
  const showDialog = (dialog: typeof openDialog) => {
    setFailure(null)
    setOpenDialog(dialog)
  }

  const choose = (optionId: string) => {
    const { selectedIds, limitReached } = toggleOption(answers[current.id] ?? [], optionId, current)
    setLimitHitOn(limitReached ? current.id : null)
    if (!limitReached) selectAnswer(current.id, selectedIds)
  }

  const toggleBookmark = () =>
    setBookmarks((ids) => (ids.includes(current.id) ? ids.filter((id) => id !== current.id) : [...ids, current.id]))

  const run = async (kind: "pause" | "resume" | "finish", action: () => ReturnType<typeof pause>) => {
    setBusy(kind)
    setFailure(null)
    const result = await action()
    setBusy(null)
    if (!result.ok) setFailure(result.reason)
    return result
  }

  const leave = () => router.replace(EXIT_HREF)
  const pauseAndLeave = async () => {
    const result = await run("pause", pause)
    // When the time ran out meanwhile, the page itself moves on to the result.
    if (result.ok && result.status === "in_progress") leave()
  }
  const askToLeave = () => (isBlocked ? leave() : showDialog("leave"))
  useLeaveGuard(true, askToLeave)

  useEffect(() => {
    if (isBlocked) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTyping(event.target) || document.querySelector(OPEN_LAYER)) return
      const action = examKeyAction(event, current.answerOptions.length)
      if (!action) return
      event.preventDefault()
      if (action.type === "move") goTo(activeIdx + action.step)
      else if (!event.repeat) choose(current.answerOptions[action.index].id)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  const patchSession = exam.patch
  const onAppealSaved = useCallback(
    (saved: QuestionAppeal) => patchSession((latest) => withAppeal(latest, saved)),
    [patchSession],
  )

  const detachedImageUrls = useMemo(
    () =>
      getDetachedImageUrls(current.imageUrls, [
        current.display.passage ?? "",
        current.display.topicLine ?? "",
        current.display.stem,
        ...current.answerOptions.map((option) => localize(option.content ?? option.text, locale)),
      ]).filter((url) => !current.explanationImageUrls.includes(url)),
    [current, locale],
  )
  const imageAction = {
    label: t("Увеличить изображение", "Суретті үлкейту"),
    onOpen: (src: string, alt: string) => setZoomed({ src, alt }),
  }

  const failureText =
    failure === "offline"
      ? t("Нет сети. Проверь интернет и попробуй ещё раз.", "Желі жоқ. Интернетті тексеріп, қайта көр.")
      : failure === "unsent"
        ? t(
            `Ещё не сохранено ответов: ${unsentCount}. Они остаются на этом устройстве — попробуй ещё раз.`,
            `Әлі сақталмаған жауаптар: ${unsentCount}. Олар осы құрылғыда тұр — қайта көр.`,
          )
        : failure
          ? t("Сервер не ответил. Попробуй ещё раз.", "Сервер жауап бермеді. Қайта көр.")
          : null
  const failureNote = failureText && (
    <p role="alert" className="text-sm font-medium text-destructive">
      {failureText}
    </p>
  )

  const gridButton = (
    <Button
      variant="outline"
      onClick={() => showDialog("grid")}
      aria-label={t(
        `Все вопросы, отвечено ${answeredCount} из ${total}`,
        `Барлық сұрақтар, жауап берілгені: ${answeredCount} / ${total}`,
      )}
      className="lg:hidden"
    >
      <ListChecks aria-hidden className="size-4" />
      <span className="tabular-nums">
        {answeredCount}/{total}
      </span>
    </Button>
  )

  return (
    <div data-no-translate className="flex min-h-svh flex-col">
      <div inert={isBlocked} className="flex flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-background">
          <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-2 px-4">
            <button
              type="button"
              onClick={askToLeave}
              aria-label={t("Выйти из теста", "Тесттен шығу")}
              className="flex min-w-0 items-center gap-2 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Logo />
              <span className="hidden truncate text-sm font-semibold sm:inline">
                {localize(session.examType?.name, locale) || t("Пробный тест", "Сынақ тесті")}
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <ExamTimer
                timerEndMs={exam.deadlineMs}
                onZero={timeout.onTimeUp}
                label={t("Осталось времени", "Қалған уақыт")}
                paused={isPaused}
                pausedSeconds={session.timeRemaining}
              />
              <Button
                size="icon"
                variant="outline"
                onClick={() => void run("pause", pause)}
                disabled={busy !== null}
                aria-label={t("Поставить на паузу", "Паузаға қою")}
                title={t("Поставить на паузу", "Паузаға қою")}
              >
                {busy === "pause" ? <Spinner className="size-4" /> : <Pause className="size-4" />}
              </Button>
              <Button
                size="icon"
                variant="outline"
                onClick={() => showDialog("calculator")}
                aria-label={t("Калькулятор", "Калькулятор")}
                title={t("Калькулятор", "Калькулятор")}
                className="hidden sm:inline-flex"
              >
                <CalculatorIcon className="size-4" />
              </Button>
              <Button variant="outline" onClick={() => showDialog("appeal")} className="hidden sm:inline-flex">
                <MessageSquareWarning aria-hidden className="size-4" />
                {t("Ошибка в вопросе", "Сұрақта қате бар")}
              </Button>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="outline" aria-label={t("Ещё", "Тағы")} className="sm:hidden">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent data-no-translate align="end">
                  <DropdownMenuItem className="py-2.5" onSelect={() => showDialog("calculator")}>
                    <CalculatorIcon />
                    {t("Калькулятор", "Калькулятор")}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="py-2.5" onSelect={() => showDialog("appeal")}>
                    <MessageSquareWarning />
                    {t("Ошибка в вопросе", "Сұрақта қате бар")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button onClick={() => showDialog("finish")}>{t("Завершить", "Аяқтау")}</Button>
            </div>
          </div>
          <div className="mx-auto flex w-full max-w-7xl flex-col items-end gap-1 px-4 pb-2">
            <SaveStatus state={saveState} hasAnswers={answeredCount > 0} onRetry={exam.retrySaving} />
            {openDialog === null && !isBlocked && failureNote}
          </div>
          <div className="h-0.5 w-full bg-border">
            <div
              className="bar-w h-full bg-foreground"
              style={{ width: `${Math.round((answeredCount / total) * 100)}%` }}
            />
          </div>
        </header>

        <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 pt-6 lg:py-8">
          <main className="flex min-w-0 flex-1 flex-col">
            {rejectedIdx >= 0 && (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
              >
                {t(
                  `Ответ на вопрос ${rejectedIdx + 1} не принят. Выбери вариант ещё раз.`,
                  `${rejectedIdx + 1}-сұрақтың жауабы қабылданбады. Нұсқаны қайта таңда.`,
                )}
                {rejectedIdx !== activeIdx && (
                  <Button size="sm" variant="outline" onClick={() => goTo(rejectedIdx)}>
                    {t("К вопросу", "Сұраққа өту")}
                  </Button>
                )}
              </div>
            )}
            {current.sectionTitle && (
              <p className="mb-1 text-sm font-medium text-muted-foreground">{current.sectionTitle}</p>
            )}
            <div className="mb-4 flex items-center justify-between gap-3">
              <h1 aria-live="polite" className="text-xl font-semibold tracking-tight tabular-nums">
                {t(`Вопрос ${activeIdx + 1}`, `${activeIdx + 1}-сұрақ`)}
                <span className="font-normal text-muted-foreground"> / {total}</span>
              </h1>
              <Button
                variant="ghost"
                onClick={toggleBookmark}
                aria-pressed={isBookmarked}
                className={cn("-mr-2", isBookmarked && "bg-warning/10")}
              >
                <Bookmark aria-hidden className={cn("size-4", isBookmarked && "fill-current text-warning")} />
                {t("Вернуться позже", "Кейін оралу")}
              </Button>
            </div>

            <div className="pb-4">
              <Card key={current.id} className="py-0 animate-[fade_180ms_ease-out_backwards]">
                <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
                  {current.display.passage && (
                    <RichText
                      as="div"
                      value={current.display.passage}
                      locale={locale}
                      imageUrls={current.imageUrls}
                      imageAction={imageAction}
                      className="rounded-md border border-border bg-secondary/40 p-4 text-sm leading-relaxed"
                    />
                  )}
                  {current.display.stem && (
                    <RichText
                      as="div"
                      value={current.display.stem}
                      locale={locale}
                      imageUrls={current.imageUrls}
                      imageAction={imageAction}
                      className="text-sm leading-relaxed sm:text-base"
                    />
                  )}
                  {detachedImageUrls.map((url) => (
                    <QuestionMedia key={url} src={url} alt={localize(current.subjectName, locale)} />
                  ))}
                  <AnswerOptions
                    question={current}
                    selectedIds={answers[current.id] ?? []}
                    limitReached={limitHitOn === current.id}
                    onSelect={choose}
                    onZoom={setZoomed}
                  />
                </CardContent>
              </Card>
              <QuestionSource source={current.source} locale={locale} className="mt-2 text-xs text-muted-foreground" />
            </div>

            <nav
              aria-label={t("Переход между вопросами", "Сұрақтар арасында өту")}
              className="sticky bottom-0 z-20 -mx-4 mt-auto flex items-center justify-between gap-2 border-t border-border bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:mx-0 lg:mt-0 lg:border-0 lg:p-0"
            >
              <Button variant="outline" onClick={() => goTo(activeIdx - 1)} disabled={activeIdx === 0}>
                <ArrowLeft aria-hidden className="size-4" />
                {t("Назад", "Артқа")}
              </Button>
              {gridButton}
              {activeIdx < total - 1 ? (
                <Button onClick={() => goTo(activeIdx + 1)}>
                  {t("Далее", "Келесі")}
                  <ArrowRight aria-hidden className="size-4" />
                </Button>
              ) : (
                <Button onClick={() => showDialog("finish")}>{t("Завершить", "Аяқтау")}</Button>
              )}
            </nav>
          </main>

          <aside className="hidden w-72 shrink-0 lg:block">
            <div className="sticky top-28 max-h-[calc(100svh-8rem)] overflow-y-auto rounded-lg border border-border bg-card p-4">
              <p className="mb-4 text-sm text-muted-foreground">
                {t("Отвечено", "Жауап берілді")}{" "}
                <span className="font-semibold text-foreground tabular-nums">
                  {answeredCount}/{total}
                </span>
              </p>
              <QuestionGrid
                questions={questions}
                answers={answers}
                bookmarks={bookmarks}
                activeIdx={activeIdx}
                onSelect={goTo}
              />
            </div>
          </aside>
        </div>
      </div>

      <Dialog open={openDialog === "grid"} onOpenChange={(open) => showDialog(open ? "grid" : null)}>
        <DialogContent data-no-translate className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Все вопросы", "Барлық сұрақтар")}</DialogTitle>
            <DialogDescription className="tabular-nums">
              {t(`Отвечено ${answeredCount} из ${total}`, `Жауап берілді: ${answeredCount} / ${total}`)}
            </DialogDescription>
          </DialogHeader>
          <QuestionGrid
            questions={questions}
            answers={answers}
            bookmarks={bookmarks}
            activeIdx={activeIdx}
            onSelect={(index) => {
              goTo(index)
              showDialog(null)
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog
        open={openDialog === "finish" && !isBlocked}
        onOpenChange={(open) => busy === null && showDialog(open ? "finish" : null)}
      >
        <DialogContent data-no-translate>
          <DialogHeader>
            <DialogTitle>{t("Завершить тест?", "Тестті аяқтайсың ба?")}</DialogTitle>
            <DialogDescription>
              {t(
                `Отвечено ${answeredCount} из ${total}. После завершения изменить ответы нельзя.`,
                `Жауап берілді: ${answeredCount} / ${total}. Аяқтағаннан кейін жауаптарды өзгерту мүмкін емес.`,
              )}
            </DialogDescription>
          </DialogHeader>
          {(answeredCount < total || bookmarkedCount > 0) && (
            <ul className="flex flex-col gap-1 text-sm">
              {answeredCount < total && (
                <li>
                  {t("Без ответа:", "Жауапсыз:")}{" "}
                  <span className="font-semibold tabular-nums">{total - answeredCount}</span>
                </li>
              )}
              {bookmarkedCount > 0 && (
                <li>
                  {t("Отмечено «вернуться позже»:", "«Кейін оралу» белгісі бар:")}{" "}
                  <span className="font-semibold tabular-nums">{bookmarkedCount}</span>
                </li>
              )}
            </ul>
          )}
          {failureNote}
          <DialogFooter>
            {failure === "unsent" && (
              <Button
                variant="ghost"
                onClick={() => void run("finish", () => finish({ skipUnsent: true }))}
                disabled={busy !== null}
              >
                {t("Завершить без них", "Оларсыз аяқтау")}
              </Button>
            )}
            <Button variant="outline" onClick={() => showDialog(null)} disabled={busy !== null}>
              {t("Продолжить тест", "Тестті жалғастыру")}
            </Button>
            <Button onClick={() => void run("finish", finish)} disabled={busy !== null}>
              {busy === "finish" ? <Spinner className="size-4" /> : <CheckCircle2 aria-hidden className="size-4" />}
              {failure ? t("Повторить", "Қайталау") : t("Завершить", "Аяқтау")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={openDialog === "leave" && !isBlocked}
        onOpenChange={(open) => busy === null && showDialog(open ? "leave" : null)}
      >
        <DialogContent data-no-translate>
          <DialogHeader>
            <DialogTitle>{t("Выйти из теста?", "Тесттен шығасың ба?")}</DialogTitle>
            <DialogDescription>
              {t(
                "На паузе время стоит, ответы сохраняются. Вернёшься к тому же вопросу.",
                "Паузада уақыт тоқтайды, жауаптар сақталады. Дәл осы сұраққа ораласың.",
              )}
            </DialogDescription>
          </DialogHeader>
          {failureNote}
          {failure && (
            <p className="text-sm text-muted-foreground">
              {t(
                "Если выйти без паузы, время продолжит идти.",
                "Паузасыз шықсаң, уақыт жүре береді.",
              )}
            </p>
          )}
          <DialogFooter>
            {failure && (
              <Button variant="ghost" onClick={leave} disabled={busy !== null}>
                {t("Выйти без паузы", "Паузасыз шығу")}
              </Button>
            )}
            <Button variant="outline" onClick={() => void pauseAndLeave()} disabled={busy !== null}>
              {busy === "pause" ? <Spinner className="size-4" /> : <Pause aria-hidden className="size-4" />}
              {t("Поставить на паузу и выйти", "Паузаға қойып, шығу")}
            </Button>
            <Button onClick={() => showDialog(null)} disabled={busy !== null}>
              {t("Продолжить тест", "Тестті жалғастыру")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <QuestionAppealDialog
        open={openDialog === "appeal" && !isBlocked}
        onOpenChange={(open) => showDialog(open ? "appeal" : null)}
        sessionId={session.id}
        questionId={current.id}
        appeal={session.appeals?.find((item) => item.questionId === current.id) ?? null}
        onSaved={onAppealSaved}
      />
      <Calculator open={openDialog === "calculator" && !isBlocked} onClose={() => showDialog(null)} />
      <ImageZoomDialog image={isBlocked ? null : zoomed} onClose={() => setZoomed(null)} />

      {timeout.isTimeUp ? (
        <ExamOverlay
          icon={Hourglass}
          title={t("Время вышло", "Уақыт аяқталды")}
          text={
            timeout.hasFailed
              ? t(
                  "Пока не удаётся связаться с сервером. Пробуем снова сами — результат откроется, как только получится.",
                  "Әзірге серверге қосылу мүмкін болмай тұр. Өзіміз қайта көріп жатырмыз — нәтиже байланыс орнаған бойда ашылады.",
                )
              : t("Завершаем тест и считаем результат…", "Тестті аяқтап, нәтижені есептеп жатырмыз…")
          }
        >
          <Spinner className="size-5" />
          {timeout.hasFailed && (
            <Button variant="outline" className="w-full" onClick={timeout.retryNow}>
              {t("Повторить сейчас", "Қазір қайталау")}
            </Button>
          )}
        </ExamOverlay>
      ) : (
        isPaused && (
          <ExamOverlay
            icon={Pause}
            title={t("Тест на паузе", "Тест паузада")}
            text={t(
              "Время остановлено, вопросы скрыты. Продолжай, когда захочешь: отсчёт пойдёт с того же места.",
              "Уақыт тоқтатылды, сұрақтар жасырылды. Қалаған кезде жалғастыр: уақыт дәл сол жерден жүреді.",
            )}
          >
            {session.timeRemaining != null && (
              <p className="rounded-md border border-border bg-secondary px-4 py-2 text-lg font-semibold tabular-nums">
                {formatHMS(session.timeRemaining)}
              </p>
            )}
            {failureNote}
            <div className="flex w-full flex-col gap-2">
              <Button className="w-full" onClick={() => void run("resume", resume)} disabled={busy !== null}>
                {busy === "resume" ? <Spinner className="size-4" /> : <Play aria-hidden className="size-4" />}
                {t("Продолжить тест", "Тестті жалғастыру")}
              </Button>
              <Button variant="ghost" className="w-full" onClick={leave} disabled={busy !== null}>
                {t("Выйти", "Шығу")}
              </Button>
            </div>
          </ExamOverlay>
        )
      )}
    </div>
  )
}
