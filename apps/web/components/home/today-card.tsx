"use client"

import Link from "next/link"
import { useState } from "react"
import useSWR from "swr"
import { ArrowRight, CalendarDays, Flame } from "lucide-react"
import { ScoreScale } from "@/components/score/score-scale"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { ruPlural } from "@/components/admission/chance"
import { saveStudyProfile, useStudyOverview, type StudyOverview } from "@/lib/api/study"
import type { AdmissionGoalResponse } from "@/lib/api/types"
import { useUiI18n } from "@/lib/i18n/ui"

export interface HomeAction {
  /** Для аналитики и тестов. */
  kind: string
  title: string
  text: string
  label: string
  href: string
}

type Translate = (ru: string, kk: string) => string

/** Главная кабинета отвечает на три вопроса: где я, сколько осталось и что делать сегодня. */
export function TodayCard({ urgent, test }: { urgent: HomeAction | null; test: HomeAction }) {
  const { locale } = useUiI18n()
  const t: Translate = (ru, kk) => (locale === "kk" ? kk : ru)
  const { data: overview, error, mutate, isLoading } = useStudyOverview()
  const { data: goalData } = useSWR<AdmissionGoalResponse>("/admission/goal")
  const goal = goalData?.goal ?? null

  if (isLoading) return <Skeleton className="h-80 w-full rounded-xl" aria-busy="true" />

  const practice = overview ? practiceAction(overview, t) : null
  // Новичку без результата тренировать нечего: сначала тест.
  const main = urgent ?? (overview?.score && practice ? practice : test)
  const other = main === test ? practice : main === practice ? test : null

  return (
    <Card className="gap-0 overflow-hidden py-0" data-testid="dashboard-next-step" data-no-translate>
      <CardContent className="grid gap-8 p-5 sm:p-8 md:grid-cols-2">
        <section aria-label={t("Твой балл", "Сенің балың")} className="flex min-w-0 flex-col justify-between gap-5">
          <div>
            {overview?.score && (
              <p className="text-sm font-medium text-muted-foreground">
                {overview.score.estimated ? t("Стартовая точка", "Бастапқы нүкте") : t("Последний ЕНТ", "Соңғы ҰБТ")}
              </p>
            )}
            {overview?.score ? (
              <p className="mt-1 text-6xl leading-none font-semibold tracking-tight">
                {overview.score.estimated && "≈ "}
                {overview.score.value}
                <span className="text-2xl font-normal text-muted-foreground"> {t("из 140", "/ 140")}</span>
              </p>
            ) : (
              <p className="mt-1 text-2xl font-semibold tracking-tight">
                {error
                  ? t("Не удалось загрузить балл", "Балды жүктеу мүмкін болмады")
                  : t("Узнай свой балл за 50 минут", "Балыңды 50 минутта біл")}
              </p>
            )}
          </div>
          {error && !overview ? (
            <Button variant="outline" className="self-start" onClick={() => void mutate()}>
              {t("Повторить", "Қайталау")}
            </Button>
          ) : (
            <ScoreScale
              score={overview?.score?.value ?? null}
              estimated={overview?.score?.estimated}
              goal={goal?.requiredScore}
              goalLabel={goal?.universityShortName ?? undefined}
            />
          )}
          {overview && <ExamDate overview={overview} t={t} locale={locale} onSaved={() => void mutate()} />}
        </section>

        <section aria-label={t("Следующий шаг", "Келесі қадам")} className="flex min-w-0 flex-col gap-4 md:border-l md:border-border md:pl-8">
          {overview && overview.streak.current > 0 && (
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <Flame aria-hidden className="size-4 text-accent" />
              {t(
                `${overview.streak.current} ${ruPlural(overview.streak.current, "день", "дня", "дней")} подряд`,
                `Қатарынан ${overview.streak.current} күн`,
              )}
              {!overview.streak.doneToday && (
                <span className="font-normal text-muted-foreground">{t("— позанимайся сегодня, чтобы не прервать", "— үзіп алмау үшін бүгін жаттық")}</span>
              )}
            </p>
          )}
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-balance">{main.title}</h2>
            <p className="mt-2 text-muted-foreground">{main.text}</p>
          </div>
          <Button asChild size="lg" className="h-auto min-h-12 w-full py-3 whitespace-normal" data-action={main.kind}>
            <Link href={main.href}>
              {main.label}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </Button>
          {other && (
            <Link href={other.href} data-action={other.kind} className="flex min-h-11 items-center justify-between gap-3 border-t border-border pt-3 text-sm">
              <span>
                <span className="font-medium">{other.title}</span>
                <span className="block text-muted-foreground">{other.text}</span>
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0" />
            </Link>
          )}
        </section>
      </CardContent>
    </Card>
  )
}

function practiceAction({ daily }: StudyOverview, t: Translate): HomeAction | null {
  if (daily.questions === 0) return null
  const left = daily.questions - daily.answered
  if (left <= 0) {
    return {
      kind: "practice-done",
      title: t("Тренировка на сегодня сделана", "Бүгінгі жаттығу орындалды"),
      text: t(`Верно ${daily.correct} из ${daily.questions}. Завтра — новая.`, `${daily.questions} ішінен ${daily.correct} дұрыс. Ертең — жаңасы.`),
      label: t("Посмотреть разбор", "Талдауды көру"),
      href: "/dashboard/practice",
    }
  }
  const questions = t(`${left} ${ruPlural(left, "вопрос", "вопроса", "вопросов")}`, `${left} сұрақ`)
  return {
    kind: "practice",
    title: daily.answered > 0 ? t("Закончи тренировку дня", "Күн жаттығуын аяқта") : t("Тренировка дня", "Күн жаттығуы"),
    text:
      daily.dueReviews > 0
        ? t(`${questions}: твои прошлые ошибки и слабые темы, с разбором сразу.`, `${questions}: бұрынғы қателерің мен әлсіз тақырыптарың, талдауы бірден.`)
        : t(`${questions} по твоим предметам, с разбором сразу.`, `Пәндерің бойынша ${questions}, талдауы бірден.`),
    label: t("Тренироваться", "Жаттығу"),
    href: "/dashboard/practice",
  }
}

function ExamDate({
  overview,
  t,
  locale,
  onSaved,
}: {
  overview: StudyOverview
  t: Translate
  locale: string
  onSaved: () => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [date, setDate] = useState(overview.profile.examDate ?? "")
  const [isSaving, setIsSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const weeks = overview.daysLeft != null ? Math.floor(overview.daysLeft / 7) : null

  const save = async () => {
    setIsSaving(true)
    setFailed(false)
    try {
      await saveStudyProfile({ examDate: date || null })
      onSaved()
      setIsEditing(false)
    } catch {
      setFailed(true)
    } finally {
      setIsSaving(false)
    }
  }

  if (!isEditing) {
    return (
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        className="flex min-h-9 items-center gap-2 self-start text-left text-sm font-medium underline-offset-4 hover:underline"
      >
        <CalendarDays aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        {overview.daysLeft != null && overview.profile.examDate
          ? weeks != null && weeks >= 3
            ? t(`До ЕНТ ${weeks} ${ruPlural(weeks, "неделя", "недели", "недель")}`, `ҰБТ-ға ${weeks} апта қалды`)
            : t(
                `До ЕНТ ${overview.daysLeft} ${ruPlural(overview.daysLeft, "день", "дня", "дней")}`,
                `ҰБТ-ға ${overview.daysLeft} күн қалды`,
              )
          : t("Указать дату ЕНТ", "ҰБТ күнін көрсету")}
        {overview.daysLeft != null && overview.profile.examDate && (
          <span className="font-normal text-muted-foreground">
            {new Date(`${overview.profile.examDate}T00:00:00`).toLocaleDateString(locale === "kk" ? "kk-KZ" : "ru-RU", {
              day: "numeric",
              month: "long",
            })}
          </span>
        )}
      </button>
    )
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        {t("Когда сдаёшь ЕНТ? Можно примерно", "ҰБТ-ны қашан тапсырасың? Шамамен болады")}
        <Input type="date" min={overview.day} value={date} onChange={(event) => setDate(event.target.value)} className="w-44" />
      </label>
      <Button type="submit" disabled={isSaving}>
        {t("Сохранить", "Сақтау")}
      </Button>
      {failed && (
        <p role="alert" className="w-full text-sm text-destructive">
          {t("Не сохранилось. Попробуй ещё раз.", "Сақталмады. Қайта көр.")}
        </p>
      )}
    </form>
  )
}
