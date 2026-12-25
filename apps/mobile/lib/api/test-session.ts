import { localize, type Locale, type LocalizedText } from "./i18n"
import type {
  AnswerOption,
  QuestionSource,
  SessionMetadataSection,
  SessionSectionScore,
  TestAnswer,
  TestSession,
} from "./types"

export interface QuestionDisplayParts {
  passage: string | null
  topicLine: string | null
  stem: string
}

export interface FlatSessionQuestion {
  id: string
  answerId: string
  content: unknown
  subjectName: LocalizedText
  subjectSlug?: string
  imageUrls: string[]
  answerOptions: AnswerOption[]
  selectedIds: string[]
  isCorrect: boolean | null
  earnedPoints: number
  maxPoints: number
  errorCount: number | null
  reviewStatus: "correct" | "partial" | "incorrect" | "unanswered"
  hasExplanation: boolean
  /** Entries of `imageUrls` embedded in the (paid) explanation — not shown as attached images. */
  explanationImageUrls: string[]
  /** CC BY source to credit under the question, or null. */
  source: QuestionSource | null
  multiSelect: boolean
  maxSelections: number | null
  sectionId: string
  sectionTitle: string
  sectionIndex: number
  display: QuestionDisplayParts
}

export interface ReviewSectionModel {
  id: string
  title: string
  subjectName: LocalizedText
  subjectSlug?: string
  correctCount: number
  totalCount: number
  score?: number
  rawPoints?: number
  maxPoints?: number
  questions: FlatSessionQuestion[]
}

type ContentSlot = {
  text?: string
  topicLine?: string
  passage?: string
}

const FALLBACK_LOCALES: Locale[] = ["ru", "kk", "en"]

function localeOrder(locale: Locale): Locale[] {
  return [locale, ...FALLBACK_LOCALES.filter((item) => item !== locale)]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function pickSlot(value: unknown, locale: Locale): ContentSlot | null {
  if (typeof value === "string") return { text: value }
  const root = asRecord(value)
  if (!root) return null
  const raw = root[locale]
  if (typeof raw === "string") return { text: raw }
  const slot = asRecord(raw)
  if (slot) {
    return {
      text: typeof slot.text === "string" ? slot.text : "",
      topicLine: typeof slot.topicLine === "string" ? slot.topicLine : "",
      passage: typeof slot.passage === "string" ? slot.passage : "",
    }
  }
  return null
}

export function getQuestionDisplayParts(
  content: unknown,
  locale: Locale,
): QuestionDisplayParts {
  for (const loc of localeOrder(locale)) {
    const slot = pickSlot(content, loc)
    if (!slot) continue
    const passage = (slot.passage || "").trim()
    const topicLine = (slot.topicLine || "").trim()
    const stem = (slot.text || "").trim()
    if (passage || topicLine || stem) {
      return {
        passage: passage || null,
        topicLine: topicLine || null,
        stem,
      }
    }
  }

  const root = asRecord(content)
  if (root) {
    const passage = typeof root.passage === "string" ? root.passage.trim() : ""
    const topicLine = typeof root.topicLine === "string" ? root.topicLine.trim() : ""
    const stem = typeof root.text === "string" ? root.text.trim() : ""
    if (passage || topicLine || stem) {
      return {
        passage: passage || null,
        topicLine: topicLine || null,
        stem,
      }
    }
  }

  return {
    passage: null,
    topicLine: null,
    stem: localize(content as LocalizedText, locale),
  }
}

function imageUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "")
}

function orderedAnswers(session: TestSession): TestAnswer[] {
  const answers = [...(session.answers || [])]
  const order = session.metadata?.questionOrder
  if (!order?.length) return answers
  const rank = new Map(order.map((id, idx) => [id, idx]))
  return answers.sort((a, b) => {
    const ai = rank.get(a.questionId) ?? Number.MAX_SAFE_INTEGER
    const bi = rank.get(b.questionId) ?? Number.MAX_SAFE_INTEGER
    if (ai !== bi) return ai - bi
    return a.id.localeCompare(b.id)
  })
}

function sortedMetadataSections(session: TestSession): SessionMetadataSection[] {
  return [...(session.metadata?.sections || [])].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  )
}

function sectionForIndex(
  sections: SessionMetadataSection[],
  index: number,
): { section: SessionMetadataSection | null; sectionIndex: number } {
  let start = 0
  for (let i = 0; i < sections.length; i += 1) {
    const count = Math.max(0, sections[i]?.questionCount ?? 0)
    if (index >= start && index < start + count) {
      return { section: sections[i] ?? null, sectionIndex: i }
    }
    start += count
  }
  return { section: null, sectionIndex: sections.length }
}

function isMultiSelect(type: string | undefined, answerOptions: AnswerOption[]) {
  if (type && !["single_choice", "single", "radio"].includes(type)) return true
  const correctCount = answerOptions.filter((option) => option.isCorrect).length
  return correctCount > 1
}

function entProfileMaxSelections(
  session: TestSession,
  section: SessionMetadataSection | null,
  indexInSection: number,
): number | null {
  if (session.metadata?.entScope !== "full" && session.metadata?.entScope !== "profile") {
    return null
  }
  if (section?.isMandatory !== false) return null
  const from = section.profileHeavyFrom ?? 31
  const rel0 = indexInSection + 1 - from
  if (rel0 < 0 || rel0 >= 10) return null
  return 3
}

export function flattenSessionQuestions(
  session: TestSession,
  locale: Locale,
): FlatSessionQuestion[] {
  const sections = sortedMetadataSections(session)
  return orderedAnswers(session).map((answer, index) => {
    const { section, sectionIndex } = sectionForIndex(sections, index)
    const sectionStart = sections
      .slice(0, sectionIndex)
      .reduce((sum, item) => sum + Math.max(0, item.questionCount ?? 0), 0)
    const indexInSection = index - sectionStart
    const question = answer.question
    const subject = question.subject
    const subjectName = section?.subjectName ?? subject?.name ?? ""
    const sectionTitle =
      localize(section?.subjectName ?? subject?.name, locale) ||
      section?.subjectSlug ||
      subject?.slug ||
      ""
    const options = [...(question.answerOptions || [])].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    )

    const maxSelections = entProfileMaxSelections(session, section, indexInSection)
    const maxPoints = Math.max(0, answer.maxPoints ?? 1)
    const earnedPoints = Math.max(
      0,
      Math.min(maxPoints, answer.earnedPoints ?? (answer.isCorrect === true ? maxPoints : 0)),
    )
    const reviewStatus =
      answer.reviewStatus ??
      (answer.selectedIds?.length
        ? answer.isCorrect === true
          ? "correct"
          : "incorrect"
        : "unanswered")

    return {
      id: question.id,
      answerId: answer.id,
      content: question.content,
      subjectName,
      subjectSlug: section?.subjectSlug ?? subject?.slug,
      imageUrls: imageUrls(question.imageUrls),
      answerOptions: options,
      selectedIds: answer.selectedIds || [],
      isCorrect: answer.isCorrect,
      earnedPoints,
      maxPoints,
      errorCount: answer.errorCount ?? null,
      reviewStatus,
      hasExplanation: question.hasExplanation === true,
      explanationImageUrls: imageUrls(question.explanationImageUrls),
      source: question.source ?? null,
      multiSelect: (maxSelections ?? 0) > 1 || isMultiSelect(question.type, options),
      maxSelections,
      sectionId: section?.subjectId ?? subject?.id ?? `section-${sectionIndex}`,
      sectionTitle,
      sectionIndex,
      display: getQuestionDisplayParts(question.content, locale),
    }
  })
}

function scoreForSection(
  scores: SessionSectionScore[] | undefined,
  section: SessionMetadataSection | null,
) {
  if (!section) return undefined
  return scores?.find((score) => score.subjectId === section.subjectId)
}

export function buildReviewSections(
  session: TestSession,
  locale: Locale,
): ReviewSectionModel[] {
  const questions = flattenSessionQuestions(session, locale)
  const sections = sortedMetadataSections(session)
  const scores = session.sectionScores || session.sectionsScores || []

  if (sections.length === 0) {
    const rawPoints = questions.reduce((sum, question) => sum + question.earnedPoints, 0)
    const maxPoints = questions.reduce((sum, question) => sum + question.maxPoints, 0)
    return [
      {
        id: "all",
        title: locale === "kk" ? "Сұрақтар" : "Вопросы",
        subjectName: { ru: "Вопросы", kk: "Сұрақтар" },
        correctCount: questions.filter((q) => q.isCorrect === true).length,
        totalCount: questions.length,
        score: maxPoints > 0 ? Math.round((rawPoints / maxPoints) * 100 * 100) / 100 : undefined,
        rawPoints,
        maxPoints,
        questions,
      },
    ]
  }

  return sections.map((section, index) => {
    const sectionQuestions = questions.filter((q) => q.sectionIndex === index)
    const sectionScore = scoreForSection(scores, section)
    const correctCount =
      sectionScore?.correctCount ?? sectionQuestions.filter((q) => q.isCorrect === true).length
    const totalCount = sectionScore?.totalCount ?? sectionQuestions.length
    const rawPoints =
      sectionScore?.rawPoints ??
      sectionQuestions.reduce((sum, question) => sum + question.earnedPoints, 0)
    const maxPoints =
      sectionScore?.maxPoints ??
      sectionQuestions.reduce((sum, question) => sum + question.maxPoints, 0)
    const score =
      sectionScore?.score ??
      (maxPoints > 0
        ? Math.round((rawPoints / maxPoints) * 100 * 100) / 100
        : totalCount > 0
          ? Math.round((correctCount / totalCount) * 100 * 100) / 100
          : 0)
    const title =
      localize(section.subjectName, locale) || section.subjectSlug || (locale === "kk" ? `${index + 1}-бөлім` : `Раздел ${index + 1}`)

    return {
      id: section.subjectId || `section-${index}`,
      title,
      subjectName: section.subjectName,
      subjectSlug: section.subjectSlug,
      correctCount,
      totalCount,
      score,
      rawPoints,
      maxPoints,
      questions: sectionQuestions,
    }
  })
}
