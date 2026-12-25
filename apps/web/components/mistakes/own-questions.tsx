"use client"

import Link from "next/link"
import useSWR from "swr"
import { ArrowRight } from "lucide-react"
import { RichText } from "@/components/exam/rich-text"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { localize, type LocalizedText } from "@/lib/api/i18n"
import { getQuestionDisplayParts } from "@/lib/api/test-session"
import { useUiI18n } from "@/lib/i18n/ui"

interface OwnMistake {
  questionId: string
  sessionId: string
  content: unknown
  topicName: LocalizedText
}

/** Сами вопросы с ошибками — бесплатно: каждый открывает свой разбор с верным ответом. */
export function OwnQuestions({ subjectId }: { subjectId: string }) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const { data, error, mutate } = useSWR<{ items: OwnMistake[] }>(`/tests/mistakes/subjects/${subjectId}/questions`)

  return (
    <section data-no-translate aria-labelledby="own-questions">
      <h2 id="own-questions" className="text-lg font-semibold tracking-tight">
        {t("Вопросы, где ты ошибся", "Қателескен сұрақтарың")}
      </h2>
      {error && !data ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>{t("Не удалось загрузить вопросы.", "Сұрақтарды жүктеу мүмкін болмады.")}</p>
          <Button variant="outline" size="sm" onClick={() => void mutate()}>
            {t("Повторить", "Қайталау")}
          </Button>
        </div>
      ) : !data ? (
        <Skeleton className="mt-3 h-40 w-full" aria-busy="true" />
      ) : data.items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{t("Открытых ошибок нет.", "Ашық қате жоқ.")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border border-y border-border">
          {data.items.map((item) => (
            <li key={item.questionId}>
              <Link
                href={`/exam/${item.sessionId}/review#q-${item.questionId}`}
                className="group flex items-center justify-between gap-4 py-4"
              >
                <span className="min-w-0">
                  <RichText
                    value={getQuestionDisplayParts(item.content, locale).stem}
                    locale={locale}
                    className="line-clamp-2 text-sm leading-relaxed group-hover:underline"
                  />
                  <span className="mt-1 block text-sm text-muted-foreground">{localize(item.topicName, locale)}</span>
                </span>
                <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
