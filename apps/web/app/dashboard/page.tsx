"use client"

import Link from "next/link"
import useSWR from "swr"
import { AdSlot } from "@/components/ads/ad-slot"
import { formatResetMoment } from "@/components/billing/free-reset"
import { AdmissionGoalCard } from "@/components/dashboard/admission-goal-card"
import { SessionStatusBadge } from "@/components/dashboard/data-display"
import { TodayCard, type HomeAction } from "@/components/home/today-card"
import { RemindersOptIn } from "@/components/notifications/reminders-opt-in"
import { SendToParentCard } from "@/components/parent-report/send-to-parent"
import { QuestionOfDayCard } from "@/components/social/question-of-day"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/api/auth-context"
import { localize } from "@/lib/api/i18n"
import type { MistakesSummary, SessionListItem } from "@/lib/api/types"
import { getFormatLocale } from "@/lib/i18n/locale"
import { useUiI18n } from "@/lib/i18n/ui"

type SessionsResponse = { items?: SessionListItem[] } | SessionListItem[]
const sessionsList = (data?: SessionsResponse) => Array.isArray(data) ? data : data?.items ?? []

export default function DashboardHomePage() {
  const { user } = useAuth()
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const summary = useSWR<MistakesSummary>("/tests/mistakes/summary")
  const recent = useSWR<SessionsResponse>("/tests/sessions?page=1&limit=4")
  // An unfinished attempt may be older than the four recent sessions.
  const active = useSWR<SessionsResponse>("/tests/sessions?page=1&limit=1&status=in_progress")
  const name = user?.firstName || user?.telegramUsername || user?.username
  const sessions = sessionsList(recent.data)
  const inProgress = sessionsList(active.data)[0]
  const access = user?.accessByExam?.find((item) => item.examSlug === "ent")
  const nextFreeAt = access?.nextAllowedAt ? formatResetMoment(access.nextAllowedAt, locale) : null
  const impact = summary.data?.scoreImpact
  const hasFinished = sessions.some((session) => session.status === "completed" || session.status === "timed_out")

  const urgent: HomeAction | null = inProgress
    ? {
        kind: "continue",
        title: t("Закончи начатый тест", "Бастаған тестті аяқта"),
        text: t("Ответы сохранены, можно продолжить с того же места.", "Жауаптар сақталған, сол жерден жалғастыра аласың."),
        label: t("Продолжить", "Жалғастыру"),
        href: `/exam/${inProgress.id}`,
      }
    : null
  const test: HomeAction =
    access?.reasonCode === "DAILY_LIMIT_REACHED"
      ? {
          kind: "daily-limit",
          title: t("Следующий пробный ЕНТ", "Келесі сынақ ҰБТ"),
          text: nextFreeAt
            ? t(`Бесплатный откроется ${nextFreeAt}. С подпиской — сразу.`, `Тегін сынақ ашылады: ${nextFreeAt}. Жазылыммен — бірден.`)
            : t("Бесплатный откроется позже. С подпиской — сразу.", "Тегін сынақ кейінірек ашылады. Жазылыммен — бірден."),
          label: t("Сдать без ожидания", "Күтпей тапсыру"),
          href: "/dashboard/billing?reason=daily_limit",
        }
      : {
          kind: "start",
          title: t("Пробный ЕНТ", "Сынақ ҰБТ"),
          text: hasFinished
            ? t("Проверь, насколько вырос балл.", "Балың қаншаға өскенін тексер.")
            : t("32 вопроса по всем предметам — и увидишь свой балл из 140.", "Барлық пәннен 32 сұрақ — 140-тан балыңды көресің."),
          label: t("Начать тест", "Тестті бастау"),
          href: "/dashboard/start",
        }

  return (
    <div className="flex min-w-0 flex-col gap-6" data-no-translate>
      <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">
        {t("Привет", "Сәлем")}
        {name ? `, ${name}` : ""}!
      </h1>

      {active.isLoading ? <Skeleton className="h-80 w-full rounded-xl" aria-busy="true" /> : <TodayCard urgent={urgent} test={test} />}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-labelledby="home-recent" className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <h2 id="home-recent" className="text-lg font-semibold tracking-tight">
              {t("Последние тесты", "Соңғы тесттер")}
            </h2>
            <Link href="/dashboard/history" className="inline-flex min-h-9 items-center text-sm font-medium underline-offset-4 hover:underline">
              {t("Все", "Барлығы")}
            </Link>
          </div>
          {recent.isLoading ? (
            <Skeleton className="mt-3 h-32 w-full" />
          ) : recent.error && !recent.data ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <p>{t("Не удалось загрузить тесты.", "Тесттерді жүктеу мүмкін болмады.")}</p>
              <Button variant="outline" size="sm" onClick={() => void recent.mutate()}>
                {t("Повторить", "Қайталау")}
              </Button>
            </div>
          ) : sessions.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {t("Здесь появятся твои результаты и разборы.", "Мұнда нәтижелерің мен талдаулар пайда болады.")}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {sessions.map((session) => (
                <RecentSession key={session.id} session={session} t={t} />
              ))}
            </ul>
          )}
        </section>
        <AdmissionGoalCard
          currentScore={impact?.available ? impact.lastScore : null}
          potentialScore={impact?.available ? impact.potentialScore : null}
          maxScore={impact?.available ? impact.maxScore : undefined}
        />
      </div>

      <QuestionOfDayCard />
      {hasFinished && <SendToParentCard />}
      <RemindersOptIn />
      <AdSlot placement="dashboard" />
    </div>
  )
}

function RecentSession({ session, t }: { session: SessionListItem; t: (ru: string, kk: string) => string }) {
  const { locale } = useUiI18n()
  const finished = session.status === "completed" || session.status === "timed_out"
  const href =
    session.status === "in_progress" ? `/exam/${session.id}` : finished ? `/exam/${session.id}/review` : "/dashboard/history"
  const score = !finished
    ? null
    : session.rawScore != null && session.maxScore != null
      ? `${session.rawScore}/${session.maxScore}`
      : session.score != null
        ? `${Math.round(session.score)}%`
        : null
  return (
    <li>
      <Link href={href} className="flex min-h-14 items-center justify-between gap-3 py-3 text-sm hover:underline">
        <span className="min-w-0">
          <span className="font-medium">{localize(session.examType?.name, locale) || t("Пробный тест", "Сынақ тесті")}</span>
          <span className="ml-2 text-muted-foreground">
            {session.startedAt &&
              new Date(session.startedAt).toLocaleDateString(getFormatLocale(), { day: "numeric", month: "short" })}
          </span>
        </span>
        {score ? <span className="shrink-0 font-semibold tabular-nums">{score}</span> : <SessionStatusBadge status={session.status} />}
      </Link>
    </li>
  )
}
