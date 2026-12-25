"use client"

import { use } from "react"
import useSWR from "swr"
import { EntStart } from "@/components/exam-start/ent-start"
import { TemplateList } from "@/components/exam-start/template-list"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import type { ExamType } from "@/lib/api/types"
import { useUiI18n } from "@/lib/i18n/ui"

export default function ExamTypePage({ params }: { params: Promise<{ examTypeId: string }> }) {
  const { examTypeId } = use(params)
  const { locale } = useUiI18n()
  const { data: types, error, mutate } = useSWR<ExamType[]>("/exams/types")
  const exam = types?.find((item) => item.id === examTypeId)

  if (exam) return exam.slug === "ent" ? <EntStart exam={exam} /> : <TemplateList exam={exam} />
  if (!types && !error) return <Skeleton className="h-72 w-full rounded-xl" aria-busy="true" />
  return (
    <div data-no-translate className="flex flex-col items-start gap-4">
      <p className="font-semibold">
        {locale === "kk" ? "Емтиханды ашу мүмкін болмады" : "Не удалось открыть экзамен"}
      </p>
      <Button onClick={() => void mutate()}>{locale === "kk" ? "Қайталау" : "Повторить"}</Button>
    </div>
  )
}
