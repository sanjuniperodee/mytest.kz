"use client"

import { Bookmark, Check } from "lucide-react"
import type { FlatSessionQuestion } from "@/lib/api/test-session"
import type { Answers } from "@/lib/exam/answer-outbox"
import { isAnswered } from "@/lib/exam/player"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

interface QuestionGridProps {
  questions: FlatSessionQuestion[]
  answers: Answers
  bookmarks: readonly string[]
  activeIdx: number
  onSelect: (index: number) => void
}

export function QuestionGrid({ questions, answers, bookmarks, activeIdx, onSelect }: QuestionGridProps) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)

  const groups: { title: string; items: { index: number; question: FlatSessionQuestion }[] }[] = []
  questions.forEach((question, index) => {
    const last = groups.at(-1)
    if (last?.title === question.sectionTitle) last.items.push({ index, question })
    else groups.push({ title: question.sectionTitle, items: [{ index, question }] })
  })

  const cellLabel = (index: number, answered: boolean, bookmarked: boolean) =>
    [
      t(`Вопрос ${index + 1}`, `${index + 1}-сұрақ`),
      answered ? t("есть ответ", "жауап берілді") : t("без ответа", "жауап жоқ"),
      ...(bookmarked ? [t("вернуться позже", "кейін оралу")] : []),
    ].join(", ")

  return (
    <div data-no-translate className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.items[0].index}>
          {group.title && <p className="mb-2 text-xs font-medium text-muted-foreground">{group.title}</p>}
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
            {group.items.map(({ index, question }) => {
              const answered = isAnswered(answers, question.id)
              const bookmarked = bookmarks.includes(question.id)
              const isActive = index === activeIdx
              return (
                <button
                  key={question.id}
                  type="button"
                  onClick={() => onSelect(index)}
                  aria-label={cellLabel(index, answered, bookmarked)}
                  aria-current={isActive ? "true" : undefined}
                  className={cn(
                    "press relative flex h-10 w-full items-center justify-center rounded-md border text-xs font-semibold tabular-nums outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    isActive
                      ? "border-foreground bg-foreground text-background"
                      : answered
                        ? "border-border bg-secondary text-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/40",
                  )}
                >
                  {index + 1}
                  {answered && <Check aria-hidden strokeWidth={3} className="absolute right-0.5 bottom-0.5 size-2.5" />}
                  {bookmarked && (
                    <Bookmark
                      aria-hidden
                      className={cn("absolute top-0 right-0.5 size-3 fill-current", !isActive && "text-warning")}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1">
          <Check aria-hidden strokeWidth={3} className="size-3" />
          {t("есть ответ", "жауап берілді")}
        </li>
        <li className="flex items-center gap-1">
          <Bookmark aria-hidden className="size-3 fill-current text-warning" />
          {t("вернуться позже", "кейін оралу")}
        </li>
      </ul>
    </div>
  )
}
