"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import useSWR, { mutate } from "swr"
import { ChevronDown, Play } from "lucide-react"
import { ENT_CONFIG, type EntScope } from "@bilimland/shared"
import { AttemptAccessNote } from "@/components/billing/attempt-access-note"
import { AttemptLimitDialog, parseAttemptDenial, type AttemptDenial } from "@/components/billing/attempt-limit-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { recordFunnelEvent } from "@/lib/api/analytics"
import { useAuth } from "@/lib/api/auth-context"
import { ApiError, api } from "@/lib/api/client"
import { localize } from "@/lib/api/i18n"
import { STUDY_OVERVIEW_KEY, saveStudyProfile, useStudyOverview } from "@/lib/api/study"
import type { ExamType, PaginatedResponse, Subject, TestSession, TestTemplate } from "@/lib/api/types"
import {
  buildEntProfilePairOptions,
  getSelectedEntProfilePairKey,
  isEntProfileSubjectAvailable,
} from "@/lib/ent-profile-pairs"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

type Language = "ru" | "kk"

const SCOPES: readonly EntScope[] = ["express", "full", "mandatory", "profile", "creative"]
const needsPair = (scope: EntScope) => scope === "express" || scope === "full" || scope === "profile"

/** Вопросов и минут в каждом режиме. Время неполных режимов — доля полного ЕНТ, как считает API. */
function scopeSize(scope: EntScope) {
  const profile = 2 * ENT_CONFIG.profileQuestionsPerSubject
  const mandatory = ENT_CONFIG.totalQuestions - profile
  const share = (questions: number) => Math.round(ENT_CONFIG.durationMins * (questions / ENT_CONFIG.totalQuestions))
  switch (scope) {
    case "express":
      return { questions: ENT_CONFIG.express.totalQuestions, minutes: ENT_CONFIG.express.durationMins }
    case "creative":
      return { questions: ENT_CONFIG.creativeTotalQuestions, minutes: ENT_CONFIG.creativeDurationMins }
    case "mandatory":
      return { questions: mandatory, minutes: share(mandatory) }
    case "profile":
      return { questions: profile, minutes: share(profile) }
    case "full":
      return { questions: ENT_CONFIG.totalQuestions, minutes: ENT_CONFIG.durationMins }
  }
}

/**
 * Старт ЕНТ в одно решение: «какая у тебя пара». Язык и режим уже выбраны за ученика
 * (новичку — экспресс), пара запоминается и в следующий раз подставляется сама.
 */
export function EntStart({ exam }: { exam: ExamType }) {
  const router = useRouter()
  const { user, refresh } = useAuth()
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)

  const subjects = useSWR<Subject[]>(`/exams/types/${exam.id}/subjects`)
  const templates = useSWR<TestTemplate[]>(`/exams/types/${exam.id}/templates`)
  const finishedKey = (status: "completed" | "timed_out") =>
    `/tests/sessions?page=1&limit=1&examTypeId=${exam.id}&status=${status}`
  const completed = useSWR<PaginatedResponse<TestSession>>(finishedKey("completed"))
  const timedOut = useSWR<PaginatedResponse<TestSession>>(finishedKey("timed_out"))
  const overview = useStudyOverview()

  const [chosenLanguage, setChosenLanguage] = useState<Language | null>(null)
  const [chosenScope, setChosenScope] = useState<EntScope | null>(null)
  const [chosenPair, setChosenPair] = useState<string | null>(null)
  const [isStarting, setIsStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [denial, setDenial] = useState<AttemptDenial | null>(null)

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("scope")
    const scope = SCOPES.find((item) => item === requested)
    if (scope) setChosenScope(scope)
  }, [])

  const language: Language = chosenLanguage ?? (locale === "kk" ? "kk" : "ru")
  const hasFinished = (completed.data?.total ?? 0) > 0 || (timedOut.data?.total ?? 0) > 0
  const historyKnown = [completed, timedOut].every((request) => request.data || request.error)
  const scope: EntScope | null = chosenScope ?? (historyKnown ? (hasFinished ? "full" : "express") : null)

  const profileSubjects = useMemo(() => (subjects.data ?? []).filter((subject) => !subject.isMandatory), [subjects.data])
  const pairs = useMemo(() => buildEntProfilePairOptions(profileSubjects, language), [profileSubjects, language])
  const savedPair = getSelectedEntProfilePairKey(overview.data?.profile.profileSubjectIds ?? [], profileSubjects, language)
  const pair = pairs.find((option) => option.key === (chosenPair ?? savedPair)) ?? null
  const closedSubjects = profileSubjects.filter((subject) => !isEntProfileSubjectAvailable(subject, language))

  const template = [...(templates.data ?? [])].sort((a, b) => b.durationMins - a.durationMins)[0]
  const access = user?.accessByExam?.find((item) => item.examTypeId === exam.id)
  const loadError = subjects.error ?? templates.error
  const isLoading = !loadError && (!subjects.data || !templates.data || !scope || (!overview.data && !overview.error))
  const needsChoice = scope !== null && needsPair(scope) && !pair

  const start = async () => {
    if (!template || !scope || needsChoice) return
    setIsStarting(true)
    setError(null)
    const profileSubjectIds = needsPair(scope) && pair ? pair.subjects.map((subject) => subject.id) : undefined
    try {
      const session = await api<TestSession>("/tests/start", {
        method: "POST",
        body: { templateId: template.id, language, profileSubjectIds, entScope: scope },
      })
      if (profileSubjectIds && pair?.key !== savedPair) {
        // Пара сохранится и из самого теста; здесь — чтобы подставить её сразу.
        void saveStudyProfile({ profileSubjectIds }).then(
          () => mutate(STUDY_OVERVIEW_KEY),
          () => undefined,
        )
      }
      router.push(`/exam/${session.id}`)
    } catch (err) {
      const denied = parseAttemptDenial(err)
      if (denied) {
        setDenial({ ...denied, nextAllowedAt: denied.nextAllowedAt ?? access?.nextAllowedAt ?? null })
        void refresh({ silent: true })
      } else {
        setError(
          err instanceof ApiError && err.status < 500
            ? err.message
            : t("Не удалось собрать тест. Проверь интернет и попробуй ещё раз.", "Тестті құрастыру мүмкін болмады. Интернетті тексеріп, қайта көр."),
        )
      }
      setIsStarting(false)
    }
  }

  const scopeText: Record<EntScope, { title: string; note: string }> = {
    express: {
      title: t("Экспресс", "Экспресс"),
      note: t("Все 5 предметов коротко, примерный балл из 140", "Барлық 5 пән қысқаша, 140-тан болжамды балл"),
    },
    full: {
      title: t("Полный ЕНТ", "Толық ҰБТ"),
      note: t("Как на экзамене, точный балл", "Емтихандағыдай, нақты балл"),
    },
    mandatory: {
      title: t("Только обязательные", "Тек міндетті пәндер"),
      note: t("История, грамотность чтения и математическая", "Тарих, оқу және математикалық сауаттылық"),
    },
    profile: {
      title: t("Только профильные", "Тек бейіндік пәндер"),
      note: t("Два предмета твоей пары", "Таңдаған жұбыңның екі пәні"),
    },
    creative: {
      title: t("Для творческих специальностей", "Шығармашылық мамандықтарға"),
      note: t("Чтение и история; творческие экзамены — в вузе", "Оқу сауаттылығы мен тарих; шығармашылық емтихан ЖОО-да"),
    },
  }
  const sizeText = (value: EntScope) => {
    const { questions, minutes } = scopeSize(value)
    const duration =
      minutes % 60 === 0 && minutes >= 60
        ? t(`${minutes / 60} ч`, `${minutes / 60} сағ`)
        : t(`${minutes} мин`, `${minutes} мин`)
    return t(`${questions} вопросов, ${duration}`, `${questions} сұрақ, ${duration}`)
  }

  if (loadError) {
    return (
      <Card data-no-translate className="py-0">
        <CardContent className="flex flex-col items-start gap-4 p-6">
          <p className="font-semibold">{t("Не удалось загрузить предметы", "Пәндерді жүктеу мүмкін болмады")}</p>
          <Button onClick={() => void Promise.allSettled([subjects.mutate(), templates.mutate()])}>
            {t("Повторить", "Қайталау")}
          </Button>
        </CardContent>
      </Card>
    )
  }
  if (isLoading || !scope) {
    return (
      <div aria-busy="true" className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    )
  }

  return (
    <div data-no-translate className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {hasFinished ? t("Пробный ЕНТ", "Сынақ ҰБТ") : t("Узнай свой балл ЕНТ", "ҰБТ балыңды біл")}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {scopeText[scope].title}: {sizeText(scope)}. {scopeText[scope].note}.
        </p>
      </header>

      {needsPair(scope) && (
        <section aria-labelledby="ent-pair">
          <h2 id="ent-pair" className="mb-3 font-semibold">
            {t("Твои профильные предметы", "Бейіндік пәндерің")}
          </h2>
          <RadioGroup
            value={pair?.key ?? ""}
            onValueChange={setChosenPair}
            aria-labelledby="ent-pair"
            className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2"
          >
            {pairs.map((option) => (
              <Label
                key={option.key}
                className={cn(
                  "flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2 text-sm leading-snug font-medium",
                  pair?.key === option.key ? "border-foreground ring-1 ring-foreground" : "border-border hover:border-foreground/40",
                )}
              >
                <RadioGroupItem value={option.key} />
                <span>{option.subjects.map((subject) => localize(subject.name, locale)).join(" + ")}</span>
              </Label>
            ))}
          </RadioGroup>
          {closedSubjects.length > 0 && (
            <MissingPair subjects={closedSubjects.map((subject) => localize(subject.name, locale))} t={t} onMandatory={() => setChosenScope("mandatory")} />
          )}
        </section>
      )}

      <div className="flex flex-col gap-3">
        <Button size="lg" className="h-13 w-full text-base" onClick={() => void start()} disabled={isStarting || needsChoice || !template}>
          {isStarting ? <Spinner className="size-5" /> : <Play aria-hidden className="size-5" />}
          {needsChoice
            ? t("Выбери пару, чтобы начать", "Бастау үшін жұпты таңда")
            : scope === "express"
              ? t("Начать экспресс-ЕНТ", "Экспресс-ҰБТ бастау")
              : t("Начать тест", "Тестті бастау")}
        </Button>
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        {!template && <p className="text-sm text-destructive">{t("Пробный ЕНТ пока недоступен", "Сынақ ҰБТ әзірге қолжетімсіз")}</p>}
        {scope === "express" && !hasFinished ? (
          <p className="text-sm text-muted-foreground">
            {t("Бесплатно. Полный пробный ЕНТ после экспресса останется за тобой.", "Тегін. Экспресстен кейін толық сынақ ҰБТ өзіңде қалады.")}
          </p>
        ) : (
          <AttemptAccessNote access={access} />
        )}
      </div>

      <details className="group rounded-xl border border-border bg-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          {t("Другой формат или язык", "Басқа формат немесе тіл")}
          <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-5 border-t border-border p-4">
          <fieldset>
            <legend className="mb-2 text-sm text-muted-foreground">{t("Язык заданий", "Тапсырма тілі")}</legend>
            <RadioGroup value={language} onValueChange={(value) => setChosenLanguage(value === "kk" ? "kk" : "ru")} className="flex gap-5">
              <Label className="flex min-h-9 cursor-pointer items-center gap-2">
                <RadioGroupItem value="ru" /> Русский
              </Label>
              <Label className="flex min-h-9 cursor-pointer items-center gap-2">
                <RadioGroupItem value="kk" /> Қазақша
              </Label>
            </RadioGroup>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm text-muted-foreground">{t("Формат", "Формат")}</legend>
            <RadioGroup value={scope} onValueChange={(value) => setChosenScope(value as EntScope)} className="gap-0 divide-y divide-border">
              {SCOPES.map((value) => (
                <Label key={value} className="flex cursor-pointer items-start gap-3 py-3 font-normal">
                  <RadioGroupItem value={value} className="mt-0.5" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">
                      {scopeText[value].title}
                      <span className="font-normal text-muted-foreground"> · {sizeText(value)}</span>
                    </span>
                    <span className="text-sm leading-snug text-muted-foreground">{scopeText[value].note}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
        </div>
      </details>

      <AttemptLimitDialog
        denial={denial}
        examTypeId={exam.id}
        onOpenChange={(open) => !open && setDenial(null)}
        onRetry={() => {
          setDenial(null)
          void start()
        }}
      />
    </div>
  )
}

/** Честный ответ тем, чьей пары ещё нет: что доступно сейчас и голос за нужный предмет. */
function MissingPair({
  subjects,
  t,
  onMandatory,
}: {
  subjects: string[]
  t: (ru: string, kk: string) => string
  onMandatory: () => void
}) {
  const [voted, setVoted] = useState<string | null>(null)
  return (
    <details className="mt-3 text-sm">
      <summary className="inline-flex min-h-9 cursor-pointer items-center font-medium underline underline-offset-4">
        {t("Моей пары нет", "Менің жұбым жоқ")}
      </summary>
      <div className="mt-2 flex flex-col gap-3 rounded-lg bg-secondary/60 p-4">
        <p>
          {t(
            "По этим предметам вопросов пока мало для честного теста. Отметь свой — начнём с самых нужных.",
            "Бұл пәндер бойынша толық тестке сұрақ әзірге аз. Өз пәніңді белгіле — ең қажеттісінен бастаймыз.",
          )}
        </p>
        {voted ? (
          <p role="status" className="font-medium text-success">
            {t(`Отметили: ${voted}. Спасибо!`, `Белгіледік: ${voted}. Рақмет!`)}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {subjects.map((name) => (
              <Button
                key={name}
                size="sm"
                variant="outline"
                onClick={() => {
                  setVoted(name)
                  void recordFunnelEvent("subject_requested", { subject: name })
                }}
              >
                {name}
              </Button>
            ))}
          </div>
        )}
        <Button variant="link" className="h-auto justify-start p-0" onClick={onMandatory}>
          {t("Сдать обязательные предметы сейчас", "Міндетті пәндерді қазір тапсыру")}
        </Button>
      </div>
    </details>
  )
}
