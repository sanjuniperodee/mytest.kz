import type { TestSession } from "@/lib/api/types"
import type { Answers } from "./answer-outbox"

export interface SelectionRules {
  multiSelect: boolean
  maxSelections: number | null
}

export function toggleOption(
  current: readonly string[],
  optionId: string,
  { multiSelect, maxSelections }: SelectionRules,
): { selectedIds: readonly string[]; limitReached: boolean } {
  if (!multiSelect) return { selectedIds: [optionId], limitReached: false }
  if (current.includes(optionId)) {
    return { selectedIds: current.filter((id) => id !== optionId), limitReached: false }
  }
  if (maxSelections && current.length >= maxSelections) {
    return { selectedIds: current, limitReached: true }
  }
  return { selectedIds: [...current, optionId], limitReached: false }
}

export const isAnswered = (answers: Answers, questionId: string) => (answers[questionId]?.length ?? 0) > 0

/** Last viewed question, else the first unanswered one, else the first. */
export function startIndex(questionIds: readonly string[], answers: Answers, lastQuestionId: string | null): number {
  const remembered = lastQuestionId ? questionIds.indexOf(lastQuestionId) : -1
  if (remembered >= 0) return remembered
  return Math.max(0, questionIds.findIndex((id) => !isAnswered(answers, id)))
}

/**
 * A session stays `in_progress` in lists until someone opens it, even when its time is long over.
 * A length the metadata does not know counts as «still running»: the exam page asks the server anyway.
 */
export function canContinue(
  { status, startedAt, metadata }: Pick<TestSession, "status" | "startedAt" | "metadata">,
  nowMs: number,
): boolean {
  if (status !== "in_progress") return false
  const minutes = metadata?.entSessionDurationMins
  if (metadata?.pausedAt || !minutes || !startedAt) return true
  return nowMs - Date.parse(startedAt) - (metadata.pausedMs ?? 0) < minutes * 60_000
}

export type ExamKeyAction = { type: "pick"; index: number } | { type: "move"; step: 1 | -1 }

/** A–H by physical key, so they also work on a Russian or Kazakh layout; 1–8; left and right arrows. */
export function examKeyAction(
  event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey">,
  optionCount: number,
): ExamKeyAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  if (event.key === "ArrowLeft") return { type: "move", step: -1 }
  if (event.key === "ArrowRight") return { type: "move", step: 1 }
  const letter = /^Key([A-H])$/.exec(event.code)
  const index = letter
    ? letter[1].charCodeAt(0) - 65
    : /^[1-8]$/.test(event.key)
      ? Number(event.key) - 1
      : -1
  return index >= 0 && index < optionCount ? { type: "pick", index } : null
}

/** What this device remembers about the way a student goes through one session. */
export interface ExamView {
  lastQuestionId: string | null
  bookmarks: readonly string[]
}

export function parseExamView(raw: string | null): ExamView {
  const empty: ExamView = { lastQuestionId: null, bookmarks: [] }
  if (!raw) return empty
  try {
    const value = JSON.parse(raw) as { lastQuestionId?: unknown; bookmarks?: unknown } | null
    return {
      lastQuestionId: typeof value?.lastQuestionId === "string" ? value.lastQuestionId : null,
      bookmarks: Array.isArray(value?.bookmarks)
        ? value.bookmarks.filter((id): id is string => typeof id === "string")
        : [],
    }
  } catch {
    return empty
  }
}

const viewKey = (sessionId: string) => `mytest:exam-view:${sessionId}`

export function loadExamView(sessionId: string): ExamView {
  try {
    return parseExamView(window.localStorage.getItem(viewKey(sessionId)))
  } catch {
    return parseExamView(null)
  }
}

export function saveExamView(sessionId: string, view: ExamView | null) {
  try {
    if (view) window.localStorage.setItem(viewKey(sessionId), JSON.stringify(view))
    else window.localStorage.removeItem(viewKey(sessionId))
  } catch {
    // Storage is full or blocked: the exam works, only the position and bookmarks are not remembered.
  }
}
