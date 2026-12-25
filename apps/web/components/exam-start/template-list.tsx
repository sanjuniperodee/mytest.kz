"use client"

import Link from "next/link"
import { useState } from "react"
import { useRouter } from "next/navigation"
import useSWR from "swr"
import { ArrowLeft, Play } from "lucide-react"
import { AttemptLimitDialog, parseAttemptDenial, type AttemptDenial } from "@/components/billing/attempt-limit-dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useAuth } from "@/lib/api/auth-context"
import { ApiError, api } from "@/lib/api/client"
import { localize } from "@/lib/api/i18n"
import type { ExamType, TestSession, TestTemplate } from "@/lib/api/types"
import { useUiI18n } from "@/lib/i18n/ui"

/** Экзамены кроме ЕНТ (НИШ, КТЛ, ФизМат, NUET): язык и готовые варианты одним списком. */
export function TemplateList({ exam }: { exam: ExamType }) {
  const router = useRouter()
  const { user, refresh } = useAuth()
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const { data: templates, error, mutate } = useSWR<TestTemplate[]>(`/exams/types/${exam.id}/templates`)
  const [language, setLanguage] = useState<"ru" | "kk">(locale === "kk" ? "kk" : "ru")
  const [starting, setStarting] = useState<TestTemplate | null>(null)
  const [denial, setDenial] = useState<{ reason: AttemptDenial; template: TestTemplate } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const access = user?.accessByExam?.find((item) => item.examTypeId === exam.id)
  const description = localize(exam.description, locale)

  const start = async (template: TestTemplate) => {
    setStarting(template)
    setFailure(null)
    try {
      const session = await api<TestSession>("/tests/start", {
        method: "POST",
        body: { templateId: template.id, language },
      })
      router.push(`/exam/${session.id}`)
    } catch (err) {
      const denied = parseAttemptDenial(err)
      if (denied) {
        setDenial({
          reason: { ...denied, nextAllowedAt: denied.nextAllowedAt ?? access?.nextAllowedAt ?? null },
          template,
        })
        void refresh({ silent: true })
      } else {
        setFailure(
          err instanceof ApiError && err.status < 500
            ? err.message
            : t("Не удалось собрать тест. Проверь интернет и попробуй ещё раз.", "Тестті құрастыру мүмкін болмады. Интернетті тексеріп, қайта көр."),
        )
      }
      setStarting(null)
    }
  }

  return (
    <div data-no-translate className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <header>
        <Link href="/dashboard/exams" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />
          {t("Все экзамены", "Барлық емтихандар")}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{localize(exam.name, locale)}</h1>
        {description && <p className="mt-2 text-muted-foreground">{description}</p>}
      </header>

      <fieldset>
        <legend className="mb-2 font-semibold">{t("Язык заданий", "Тапсырма тілі")}</legend>
        <RadioGroup value={language} onValueChange={(value) => setLanguage(value === "kk" ? "kk" : "ru")} className="flex gap-5">
          <Label className="flex min-h-9 cursor-pointer items-center gap-2">
            <RadioGroupItem value="ru" /> Русский
          </Label>
          <Label className="flex min-h-9 cursor-pointer items-center gap-2">
            <RadioGroupItem value="kk" /> Қазақша
          </Label>
        </RadioGroup>
      </fieldset>

      {failure && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {failure}
        </p>
      )}

      {error && !templates ? (
        <div className="flex flex-col items-start gap-3">
          <p>{t("Не удалось загрузить тесты", "Тесттерді жүктеу мүмкін болмады")}</p>
          <Button onClick={() => void mutate()}>{t("Повторить", "Қайталау")}</Button>
        </div>
      ) : !templates ? (
        <Skeleton className="h-40 w-full rounded-xl" aria-busy="true" />
      ) : templates.length === 0 ? (
        <p className="text-muted-foreground">{t("Тестов по этому экзамену пока нет.", "Бұл емтихан бойынша тест әзірге жоқ.")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {templates.map((template) => {
            const questions =
              template.totalQuestions ?? template.sections?.reduce((sum, section) => sum + section.questionCount, 0) ?? 0
            return (
              <li key={template.id} className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
                <div className="min-w-0">
                  <p className="font-medium">{localize(template.name, locale)}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t(`${questions} вопросов, ${template.durationMins} мин`, `${questions} сұрақ, ${template.durationMins} мин`)}
                  </p>
                </div>
                <Button onClick={() => void start(template)} disabled={starting !== null}>
                  {starting?.id === template.id ? <Spinner className="size-4" /> : <Play aria-hidden className="size-4" />}
                  {t("Начать", "Бастау")}
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      <AttemptLimitDialog
        denial={denial?.reason ?? null}
        examTypeId={exam.id}
        onOpenChange={(open) => !open && setDenial(null)}
        onRetry={() => {
          const template = denial?.template
          setDenial(null)
          if (template) void start(template)
        }}
      />
    </div>
  )
}
