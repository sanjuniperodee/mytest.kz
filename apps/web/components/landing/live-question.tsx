"use client"

import "katex/dist/katex.min.css"
import { useState } from "react"
import { ArrowRight, Check, X } from "lucide-react"
import { QuestionSource } from "@/components/exam/question-source"
import { recordPublicFunnelEvent } from "@/lib/api/analytics"
import { loginHref, START_ENT_PATH } from "@/lib/api/login-return"
import { cn } from "@/lib/utils"
import { ConversionLink } from "./conversion-link"

export interface LiveQuestionData {
  subject: string
  stemHtml: string
  optionsHtml: string[]
  correct: number
  explanationHtml: string
  source: "openstax" | null
}

/** Первая польза до регистрации: три настоящих задания с разбором прямо на первом экране. */
export function LiveQuestion({ questions }: { questions: LiveQuestionData[] }) {
  const [index, setIndex] = useState(0)
  const [choices, setChoices] = useState<number[]>([])
  const question = questions[index]
  const choice = choices[index]
  const isAnswered = choice !== undefined
  const correctCount = choices.filter((value, i) => value === questions[i].correct).length

  const answer = (option: number) => {
    if (isAnswered) return
    if (choices.length === 0) void recordPublicFunnelEvent("diagnostic_started", { placement: "landing_live_question" })
    setChoices([...choices, option])
  }

  const finish = () => {
    void recordPublicFunnelEvent("diagnostic_completed", { placement: "landing_live_question", currentScore: correctCount })
    setIndex(questions.length)
  }

  if (!question) {
    return (
      <div className="flex min-h-96 flex-col justify-center gap-5 rounded-2xl bg-foreground p-6 text-background sm:p-8">
        <p className="text-5xl font-semibold tracking-tight">
          {correctCount} из {questions.length}
        </p>
        <p className="text-lg leading-snug">
          Это разминка. Экспресс-ЕНТ из 32 заданий по твоим предметам покажет балл из 140 и темы, где он теряется.
        </p>
        <ConversionLink
          href={loginHref(START_ENT_PATH, "live-question")}
          placement="live_question"
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-background px-6 font-semibold text-foreground hover:opacity-90"
        >
          Узнать свой балл
          <ArrowRight aria-hidden className="size-4" />
        </ConversionLink>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <p className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
        <span>{question.subject}</span>
        <span>
          Задание {index + 1} из {questions.length}
        </span>
      </p>
      <div
        className="rich-text mt-3 text-lg leading-snug font-medium"
        data-no-translate
        dangerouslySetInnerHTML={{ __html: question.stemHtml }}
      />
      <ul className="mt-4 flex flex-col gap-2">
        {question.optionsHtml.map((html, option) => {
          const isRight = isAnswered && option === question.correct
          const isWrong = isAnswered && option === choice && option !== question.correct
          return (
            <li key={option}>
              <button
                type="button"
                onClick={() => answer(option)}
                aria-disabled={isAnswered}
                className={cn(
                  "flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-left",
                  isRight
                    ? "border-success/50 bg-success/10"
                    : isWrong
                      ? "border-destructive/50 bg-destructive/10"
                      : "border-border",
                  !isAnswered && "hover:border-foreground/50",
                )}
              >
                <span className="rich-text" data-no-translate dangerouslySetInnerHTML={{ __html: html }} />
                {isRight && <Check className="size-5 shrink-0 text-success" aria-label="Верный ответ" />}
                {isWrong && <X className="size-5 shrink-0 text-destructive" aria-label="Неверно" />}
              </button>
            </li>
          )
        })}
      </ul>
      <div role="status">
        {isAnswered && (
          <div className="mt-4 flex flex-col gap-4">
            <div
              className="rich-text text-sm leading-relaxed"
              data-no-translate
              dangerouslySetInnerHTML={{ __html: question.explanationHtml }}
            />
            <button
              type="button"
              onClick={() => (index + 1 < questions.length ? setIndex(index + 1) : finish())}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-foreground px-6 font-semibold text-background hover:opacity-90"
            >
              {index + 1 < questions.length ? "Следующее задание" : "Посмотреть итог"}
              <ArrowRight aria-hidden className="size-4" />
            </button>
          </div>
        )}
      </div>
      <QuestionSource source={question.source} locale="ru" className="mt-3 text-xs text-muted-foreground" />
    </div>
  )
}
