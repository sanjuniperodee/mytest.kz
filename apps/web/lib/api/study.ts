"use client"

import useSWR from "swr"
import type {
  DailyPracticeAnswerResult,
  DailyPracticeItem,
  DailyPracticeSet,
  StudyOverview,
  StudyProfile,
} from "@bilimland/shared"
import { api } from "./client"
import type { Locale } from "./i18n"
import type { TestAnswer } from "./types"

export type PracticeSet = DailyPracticeSet<TestAnswer["question"]>
export type PracticeItem = DailyPracticeItem<TestAnswer["question"]>
export type { DailyPracticeAnswerResult, StudyOverview, StudyProfile }

export const STUDY_OVERVIEW_KEY = "/study/overview"

export const useStudyOverview = () => useSWR<StudyOverview>(STUDY_OVERVIEW_KEY)

/** Сегодняшняя подборка; `next` — следующая после законченной (подписка). */
export const openDailyPractice = (language: Locale, next = false) =>
  api<PracticeSet>("/study/daily", {
    method: "POST",
    body: { language: language === "kk" ? "kk" : "ru", next },
  })

/** Повтор безопасен: первый принятый ответ окончательный, сервер вернёт его же. */
export const answerDailyPractice = (sessionId: string, questionId: string, selectedIds: string[]) =>
  api<DailyPracticeAnswerResult>(`/study/daily/${sessionId}/answer`, {
    method: "POST",
    body: { questionId, selectedIds },
  })

export const saveStudyProfile = (profile: Partial<StudyProfile>) =>
  api<StudyProfile>("/study/profile", { method: "PATCH", body: profile })
