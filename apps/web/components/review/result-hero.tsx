"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import useSWR from "swr"
import { ArrowRight } from "lucide-react"
import { ENT_TOTAL_MAX } from "@bilimland/shared"
import { ScoreScale } from "@/components/score/score-scale"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { AdmissionGoalResponse } from "@/lib/api/types"
import { useUiI18n } from "@/lib/i18n/ui"

export interface ResultSubject {
  id: string
  title: string
  points: number
  maxPoints: number
}

/**
 * Первый экран результата: балл на шкале 140, где он потерян и одно следующее действие.
 * Предметы идут от самых дорогих потерь к меньшим.
 */
export function ResultHero({
  score,
  maxScore,
  estimated,
  correct,
  total,
  subjects,
  action,
  secondary,
  footer,
}: {
  score: number
  maxScore: number
  estimated: boolean
  correct: number
  total: number
  subjects: ResultSubject[]
  action: { href: string; label: string; note?: string }
  secondary?: ReactNode
  footer?: ReactNode
}) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  // Шкала — только для балла ЕНТ: у тренировок и других экзаменов свой максимум.
  const isEntScore = maxScore === ENT_TOTAL_MAX
  const { data } = useSWR<AdmissionGoalResponse>(isEntScore ? "/admission/goal" : null)
  const goal = data?.goal ?? null
  const required = goal?.requiredScore ?? null
  const missing = required != null ? required - score : null
  const byLoss = [...subjects].sort((a, b) => b.maxPoints - b.points - (a.maxPoints - a.points))

  return (
    <Card className="gap-0 overflow-hidden py-0" data-testid="review-summary" data-no-translate>
      <CardContent className="grid gap-8 p-5 sm:p-8 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <div data-testid={estimated ? "express-estimate" : undefined}>
            <p className="text-sm font-medium text-muted-foreground">
              {estimated ? t("Примерный балл ЕНТ", "Болжамды ҰБТ балы") : t("Твой результат", "Сенің нәтижең")}
            </p>
            <h1 className="mt-1 text-6xl leading-none font-semibold tracking-tight tabular-nums sm:text-7xl">
              {estimated && "≈ "}
              {score}
              <span className="text-2xl font-normal text-muted-foreground">
                {" "}
                {t(`из ${maxScore}`, `/ ${maxScore}`)}
              </span>
            </h1>
            <p className="mt-3 text-sm text-muted-foreground">
              {t(`Верно ${correct} из ${total}`, `${total} сұрақтан ${correct} дұрыс`)}
              {estimated &&
                t(". Экспресс короче экзамена, точный балл покажет полный тест.", ". Экспресс емтиханнан қысқа, нақты балды толық тест көрсетеді.")}
            </p>
          </div>
          {isEntScore && (
            <ScoreScale
              score={score}
              estimated={estimated}
              goal={required}
              goalLabel={goal ? (goal.universityShortName ?? t("цель", "мақсат")) : undefined}
            />
          )}
          {isEntScore &&
            (goal && missing != null ? (
              <p className="text-base font-medium">
                {missing > 0
                  ? t(`До гранта в ${goal.universityShortName ?? "твой вуз"} не хватает ${missing}`, `Грантқа дейін ${missing} балл жетпейді`)
                  : t("Этого балла хватило бы на грант по твоей цели", "Бұл балл мақсатың бойынша грантқа жетер еді")}
              </p>
            ) : (
              <Link href="/dashboard/admission" className="text-sm font-medium underline underline-offset-4">
                {t("Выбрать вуз и увидеть, сколько не хватает до гранта", "ЖОО таңдап, грантқа қанша балл жетпейтінін көру")}
              </Link>
            ))}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          {byLoss.length > 0 && (
            <div>
              <h2 className="font-semibold">{t("Где остались баллы", "Балл қай жерде қалды")}</h2>
              <ul className="mt-3 flex flex-col gap-3">
                {byLoss.map((subject) => (
                  <li key={subject.id}>
                    <a href={`#review-section-${subject.id}`} className="group block">
                      <span className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate group-hover:underline">{subject.title}</span>
                        <span className="shrink-0 tabular-nums">
                          <span className="font-semibold">{subject.points}</span>
                          <span className="text-muted-foreground">/{subject.maxPoints}</span>
                        </span>
                      </span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-secondary">
                        <span
                          className="bar-w block h-full rounded-full bg-foreground"
                          style={{ width: `${subject.maxPoints ? (subject.points / subject.maxPoints) * 100 : 0}%` }}
                        />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-auto flex flex-col gap-2">
            <Button asChild size="lg" className="h-auto min-h-12 w-full py-3 whitespace-normal">
              <Link href={action.href}>
                {action.label}
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </Button>
            {action.note && <p className="text-sm text-muted-foreground">{action.note}</p>}
            {secondary}
          </div>
        </div>
      </CardContent>
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-8">{footer}</div>
      )}
    </Card>
  )
}
