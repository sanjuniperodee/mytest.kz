import "server-only"

import type { LiveQuestionData } from "@/components/landing/live-question"
import { getPracticeSubject, practiceHtml } from "./practice-tests"

const SUBJECTS = [
  { slug: "matematika", name: "Математика" },
  { slug: "biologiya", name: "Биология" },
  { slug: "fizika", name: "Физика" },
]

/** Короткие задания, которые помещаются на первый экран телефона вместе с ответами. */
const MAX_STEM = 120
const MAX_OPTION = 60

/** По одному заданию на предмет из открытого банка. Всегда одни и те же, пока банк не пересобран. */
export function landingQuestions(): LiveQuestionData[] {
  return SUBJECTS.flatMap(({ slug, name }) => {
    const question = getPracticeSubject(slug)
      ?.topics.flatMap((topic) => topic.questions)
      .find(
        (item) =>
          !item.passage &&
          item.stem.length <= MAX_STEM &&
          item.explanation.length > 0 &&
          item.options.every((option) => option.length <= MAX_OPTION),
      )
    if (!question) return []
    return [
      {
        subject: name,
        stemHtml: practiceHtml(question.stem),
        optionsHtml: question.options.map(practiceHtml),
        correct: question.correct,
        explanationHtml: practiceHtml(question.explanation),
        source: question.source ?? null,
      },
    ]
  })
}
