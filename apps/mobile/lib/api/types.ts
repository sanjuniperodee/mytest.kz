// API types. These mirror the current Nest backend contract (see apps/web/lib/api/types.ts).

import type { LocalizedText } from "./i18n"
export type AccessReasonCode =
  | "DAILY_LIMIT_REACHED"
  | "TOTAL_LIMIT_EXHAUSTED"
  | "NO_ENTITLEMENT"
  | null

export interface AccessLimit {
  used: number
  limit: number | null
  remaining: number | null
  isUnlimited: boolean
}

export interface AccessByExamItem {
  examTypeId: string
  examSlug: string
  hasAccess: boolean
  reasonCode: AccessReasonCode
  nextAllowedAt: string | null
  hasPaidTier: boolean
  total: AccessLimit
  daily: AccessLimit & { nextResetAt: string | null }
  /** Free attempts of the current period (a day or a week), or null when there is no free tier. */
  free?: FreeAttempts | null
}

/** `today` in the names is historical: the period comes from the monetization settings. */
export interface FreeAttempts {
  dailyLimit: number
  usedToday: number
  remainingToday: number
  nextResetAt: string
}

export interface TrialStatusItem {
  limit: number
  used: number
  remaining: number
  exhausted: boolean
  freeLimit?: number
  freeUsed?: number
  freeRemaining?: number
  paidTrialLimit?: number
  paidTrialUsed?: number
  paidTrialRemaining?: number
  totalLimit?: number
  totalUsed?: number
  totalRemaining?: number
}

export interface TrialStatus {
  ent: TrialStatusItem
}

export interface CurrentTariff {
  code: string
  name: LocalizedText
  description?: LocalizedText | null
  tier: "free" | "trial" | "paid" | "admin" | string
  sourceType?: string | null
  subscriptionId?: string | null
  entitlementId?: string | null
  planTemplateId?: string | null
  startsAt?: string | null
  expiresAt?: string | null
  isActive?: boolean
  isPaid?: boolean
  examSlug?: string | null
  totalAttemptsLimit?: number | null
  dailyAttemptsLimit?: number | null
  usedAttemptsTotal?: number | null
  remainingAttempts?: number | null
}

export interface User {
  id: string
  telegramId?: number | null
  telegramUsername?: string | null
  username?: string | null
  email?: string | null
  phone?: string | null
  firstName?: string | null
  lastName?: string | null
  fullName?: LocalizedText
  avatarUrl?: string | null
  preferredLanguage?: "ru" | "kk" | "en" | string | null
  timezone?: string | null
  isChannelMember?: boolean
  isAdmin?: boolean | null
  hasActiveSubscription?: boolean
  currentTariff?: CurrentTariff | null
  accessByExam?: AccessByExamItem[]
  trialStatus?: TrialStatus
  createdAt?: string | null
  [key: string]: unknown
}

export interface AuthResponse {
  accessToken: string
  refreshToken: string
  user: User
}

export interface ExamType {
  id: string
  slug: string
  /** Legacy/generated clients may still pass `code`; canonical backend field is `slug`. */
  code?: string
  name: LocalizedText
  description?: LocalizedText | null
  isActive?: boolean
  createdAt?: string
  iconUrl?: string | null
}

export interface Subject {
  id: string
  examTypeId: string
  slug: string
  code?: string
  name: LocalizedText
  isMandatory: boolean
  sortOrder?: number
  isProfile?: boolean
}

export interface TestTemplateSection {
  id: string
  templateId?: string
  subjectId: string
  questionCount: number
  selectionMode?: string
  sortOrder?: number
  profileHeavyFrom?: number | null
  subject?: Subject
}

export interface TestTemplate {
  id: string
  examTypeId: string
  name: LocalizedText
  durationMins: number
  isActive?: boolean
  sections?: TestTemplateSection[]
  /** UI-only/legacy optional fields. */
  description?: LocalizedText
  totalQuestions?: number
  isPremium?: boolean
}

export interface AnswerOption {
  id: string
  content: LocalizedText
  sortOrder?: number
  isCorrect?: boolean
  /** Legacy UI optional fields. */
  text?: LocalizedText
  imageUrl?: string | null
}

/** Material whose licence requires a credit under the question (OpenStax textbooks, CC BY 4.0). */
export type QuestionSource = "openstax"

export interface Question {
  id: string
  difficulty?: number
  type?: string
  content: unknown
  source?: QuestionSource | null
  /** Session payloads never carry the explanation text (paid: `/review/:questionId/explanation`). */
  hasExplanation?: boolean
  explanationImageUrls?: unknown
  imageUrls?: unknown
  answerOptions: AnswerOption[]
  subjectId?: string
  subject?: { id: string; name: LocalizedText; slug: string }
  /** Legacy UI optional fields. */
  text?: LocalizedText
  imageUrl?: string | null
  subjectName?: LocalizedText
  options?: AnswerOption[]
  selectedIds?: string[]
  multiSelect?: boolean
}

export interface TestAnswer {
  id: string
  questionId: string
  selectedIds: string[]
  isCorrect: boolean | null
  earnedPoints?: number
  maxPoints?: number
  errorCount?: number
  reviewStatus?: "correct" | "partial" | "incorrect" | "unanswered"
  answeredAt?: string | null
  question: Question
}

export interface SessionMetadataSection {
  subjectId: string
  subjectName: LocalizedText
  subjectSlug: string
  isMandatory?: boolean
  questionCount: number
  sortOrder: number
  profileHeavyFrom?: number | null
}

export interface SessionMetadata {
  kind?: "remediation"
  entScope?: "mandatory" | "profile" | "full" | "creative" | "express"
  remediationDurationMins?: number
  remediationScope?: { subjectId?: string | null; topicId?: string | null; themeId?: string | null; unclassifiedOnly?: boolean }
  entSessionDurationMins?: number
  sections?: SessionMetadataSection[]
  profileSubjectIds?: string[]
  questionOrder?: string[]
  /** ISO timestamp of the current (open) pause, absent while running. */
  pausedAt?: string | null
  /** Accumulated paused milliseconds across prior pause/resume cycles. */
  pausedMs?: number
}

export interface SessionSectionScore {
  subjectId: string
  subjectName: LocalizedText
  subjectSlug: string
  correctCount: number
  totalCount: number
  score: number
  rawPoints?: number
  maxPoints?: number
}

export type QuestionAppealReason =
  | "incorrect_answer"
  | "ambiguous_wording"
  | "outdated_content"
  | "broken_media"
  | "other"

export type QuestionAppealStatus =
  | "pending"
  | "under_review"
  | "resolved"
  | "rejected"

export interface QuestionAppeal {
  id: string
  userId?: string
  sessionId: string
  questionId: string
  examTypeId?: string
  subjectId?: string
  reason: QuestionAppealReason
  message: string
  status: QuestionAppealStatus
  adminNote?: string | null
  reviewedAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface TestSession {
  id: string
  examTypeId: string
  templateId?: string | null
  status: "in_progress" | "completed" | "timed_out" | "abandoned"
  language?: "ru" | "kk" | string
  startedAt?: string
  finishedAt?: string | null
  durationSecs?: number | null
  timeRemaining?: number | null
  totalQuestions?: number
  correctCount?: number | null
  score?: number | null
  rawScore?: number | null
  maxScore?: number | null
  metadata?: SessionMetadata | null
  /** True while the session is paused (timer frozen). Set by the API. */
  isPaused?: boolean
  answers?: TestAnswer[]
  examType?: ExamType
  sectionScores?: SessionSectionScore[]
  sectionsScores?: SessionSectionScore[]
  appeals?: QuestionAppeal[]
}

export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  limit: number
}

export type SessionListItem = TestSession

/** ENT score out of 140 estimated from the short express test. */
export interface EntScoreEstimate {
  score: number
  max: number
}

export type ReviewResponse = TestSession & { entEstimate?: EntScoreEstimate | null }

export interface BillingPlan {
  id: string
  code?: string
  name: LocalizedText
  description?: LocalizedText
  priceKzt?: number | null
  originalPriceKzt?: number | null
  priceCents?: number | null
  price?: number | null
  currency?: string
  durationDays?: number
  isPremium?: boolean
  features?: LocalizedText[]
  oldPrice?: number | null
  highlight?: string | null
  badge?: string | null
}

export interface CheckoutResponse {
  orderId: string
  checkoutUrl?: string
  paymentUrl?: string
}

export interface UserExamStats {
  examTypeId: string
  examSlug: string
  examType: ExamType
  testsCount: number
  totalSessionsCount?: number
  completedCount?: number
  timedOutCount?: number
  averageScore: number | null
  bestScore: number | null
  bestRawScore?: number | null
  bestMaxScore?: number | null
  worstScore?: number | null
  averageCorrectPercent?: number | null
  averageDurationSecs?: number | null
  lastFinishedAt?: string | null
  firstFinishedAt?: string | null
  inProgressCount?: number
  recentScores?: number[]
}

export interface UserStats {
  totalTests: number
  completedTests: number
  inProgressSessionsCount?: number
  averageScore: number
  byExamType?: UserExamStats[]
  /** Legacy optional fields kept for tolerant UI rendering. */
  bestScore?: number
  weeklyStreak?: number
}

export interface MistakesSummary {
  openTotal: number
  openByExam: {
    examTypeId: string
    examSlug: string
    examName: LocalizedText | null
    count: number
  }[]
  openBySubject: {
    examTypeId: string
    examSlug: string
    examName: LocalizedText | null
    subjectId: string
    subjectSlug: string
    subjectName: LocalizedText | null
    count: number
  }[]
  recentRecoveries: {
    questionId: string
    examTypeId: string
    examSlug: string
    examName: LocalizedText
    subjectSlug: string
    subjectName: LocalizedText
    sessionId: string
    recoveredAt: string
  }[]
  scoreImpact: EntScoreImpact
}

export interface MistakesSubjectDetail {
  examTypeId: string
  examSlug: string
  examName: LocalizedText
  subjectId: string
  subjectSlug: string
  subjectName: LocalizedText
  isMandatory: boolean
  openTotal: number
  activeOpenTotal: number
  topicCount: number
  topics: {
    topicId: string
    topicName: LocalizedText
    sortOrder: number
    openCount: number
    activeOpenCount: number
    lastWrongAt: string | null
  }[]
}

// ─── AI study themes (curriculum-based, independent of DB topics) ───────────────

export interface StudyMapTheme {
  themeId: string
  key: string
  name: LocalizedText
  openCount: number
  activeOpenCount: number
}

export interface StudyMap {
  examTypeId: string
  examName: LocalizedText
  subjectId: string
  subjectName: LocalizedText
  themes: StudyMapTheme[]
  reviewThemes: Pick<StudyMapTheme, "themeId" | "key" | "name">[]
  /** Open mistakes not (yet) assigned to a theme. */
  otherOpenCount: number
  otherActiveOpenCount: number
  openTotal: number
  activeOpenTotal: number
  classifiedCount: number
  unclassifiedCount: number
  /** True while AI is still classifying the rest of the mistakes (re-fetch later). */
  pending: boolean
  generationAvailable: boolean
}

export interface MistakesThemeDetail {
  themeId: string
  themeName: LocalizedText
  examTypeId: string
  examName: LocalizedText
  subjectId: string
  subjectName: LocalizedText
  openCount: number
  activeOpenCount: number
  resolvedCount: number
  generationAvailable: boolean
  lesson: AiTopicLesson | null
}

export type EntScoreImpact =
  | { available: false }
  | {
      available: true
      lastScore: number
      maxScore: number
      lastTakenAt: string | null
      openCount: number
      recoverable: number
      potentialScore: number
      resolvedCount: number
      baselineTier: string
      potentialTier: string
    }

// ─── AI mistakes coach (DeepSeek) ────────────────────────────────────────────

export type AiSeverity = "high" | "medium" | "low"

export interface AiWeakZone {
  subjectId: string | null
  subjectName: string
  topicId: string | null
  topicName: string
  title: string
  severity: AiSeverity
  pointsAtStake: number
  rootCause: string
  recommendations: string[]
  examples: {
    questionId: string
    topicId: string | null
    topic: string
    passage: string
    question: string
    imageUrls: string[]
  }[]
}

export interface AiStudyPlanStep {
  order: number
  focus: string
  why: string
  days: number
}

export interface AiWeakZoneAnalysis {
  generatedAt: string
  model: string
  cached: boolean
  /** Open-mistake set changed since this analysis was generated → offer a refresh. */
  stale: boolean
  /** How many example mistakes from this analysis are now resolved. */
  resolvedCount: number
  totalOpen: number
  overview: string
  weakZones: AiWeakZone[]
  studyPlan: AiStudyPlanStep[]
  motivation: string
}

export interface AiStoredAnalysisResponse {
  enabled: boolean
  analysis: AiWeakZoneAnalysis | null
}

export interface AiMistakeExplanation {
  questionId: string
  diagnosis: string
  correctApproach: string
  keyConcept: string
  tip: string
}

export interface AiTopicLesson {
  lessonId?: string
  lessonKind?: "topic" | "theme"
  generatedAt: string
  model: string
  cached: boolean
  lessonVersion: string
  examTypeId: string
  subjectId: string
  topicId: string
  subjectName: string
  topicName: string
  title: string
  studentGoal: string
  whyItMatters: string
  pages?: {
    slug: string
    title: string
    goal: string
    content: string
    examples: {
      title: string
      question: string
      steps: string[]
      answer: string
      trap: string
    }[]
    practice: {
      prompt: string
      options: string[]
      answer: string
      explanation: string
    }[]
    checklist: string[]
  }[]
  sections: { title: string; content: string }[]
  formulas: { latex: string; note: string }[]
  visualizations: {
    type: "line" | "bar" | "table"
    title: string
    xLabel: string
    yLabel: string
    data: { label: string; value: number; secondValue: number | null }[]
  }[]
  workedExamples: {
    title: string
    question: string
    steps: string[]
    answer: string
    trap: string
  }[]
  practice: {
    prompt: string
    options: string[]
    answer: string
    explanation: string
  }[]
  commonTraps: string[]
  checklist: string[]
  miniTest: {
    prompt: string
    options: string[]
    answer: string
    explanation: string
  }[]
}

export interface LeaderboardEntry {
  rank?: number | null
  position?: number | null
  userId?: string | null
  user?: {
    id?: string
    fullName?: LocalizedText
    firstName?: LocalizedText
    lastName?: LocalizedText
    name?: LocalizedText
    displayName?: LocalizedText
    username?: string | null
    phone?: string | null
    avatarUrl?: string | null
  } | null
  fullName?: LocalizedText
  firstName?: LocalizedText
  lastName?: LocalizedText
  name?: LocalizedText
  displayName?: LocalizedText
  displayNameText?: string
  username?: string | null
  telegramUsername?: string | null
  phone?: string | null
  avatarUrl?: string | null
  bestScore?: number | null
  score?: number | null
  rawScore?: number | null
  maxScore?: number | null
  bestRawScore?: number | null
  bestMaxScore?: number | null
  totalScore?: number | null
  total?: number | null
  points?: number | null
  value?: number | null
  durationSecs?: number | null
  finishedAt?: string | null
  sessionId?: string | null
  profileSubjects?: string[]
  totalTests?: number | null
  testsCount?: number | null
  attempts?: number | null
  attemptsCount?: number | null
  [key: string]: unknown
}

export type AdmissionChanceLevel = "HIGH" | "MEDIUM" | "LOW" | "NONE"

export interface AdmissionCycle {
  id: string
  slug: string
  sortOrder: number
  /** Year of the ЕНТ / grant competition (e.g. 2026). */
  admissionYear?: number | null
}

export interface University {
  code: number
  name: string
  shortName: string | null
}

export interface AdmissionProgram {
  id: string
  code: string
  profileVariant?: number
  name: string
  profileSubjects?: string
  profileShortLabel?: string | null
}

export interface CompareResult {
  total: number
  passesEntThresholds: boolean
  cutoff: number | null
  hasCutoff: boolean
  gapToCutoff: number | null
}

export interface ChanceProgram {
  cycleSlug: string
  programId: string
  programCode: string
  programName: string
  profileSubjects: string
  profileVariant?: number
  displayedQuotaType: "GRANT" | "RURAL"
  displayedMinScore: number | null
  universityCount: number
  totalGrantCount?: number | null
  passingUniversityCount?: number
  maxDisplayedMinScore?: number | null
  chance?: AdmissionChanceLevel
  profileSubjectsLabel?: string
  passesEntThresholds?: boolean
  isPass: boolean
  total: number
  gapToCutoff: number | null
}

export interface ChanceUniversity {
  cycleSlug: string
  universityCode: number
  universityName: string
  universityShortName: string | null
  programId: string
  programCode: string
  programName: string
  profileSubjects: string
  profileVariant?: number
  displayedQuotaType: "GRANT" | "RURAL"
  displayedMinScore: number | null
  grantCount?: number | null
  avgScore?: number | null
  maxScore?: number | null
  chance?: AdmissionChanceLevel
  previousMinScore?: number | null
  previousAdmissionYear?: number | null
  cutoffSource?: "GRANT" | "RURAL" | "GRANT_FALLBACK"
  passesEntThresholds?: boolean
  isPass: boolean
  total: number
  gapToCutoff: number | null
}

// ─── Admission goal (target university/specialty for the dashboard) ─────────────

export interface AdmissionCutoffRow {
  cycleSlug: string
  universityCode: number
  universityName: string
  universityShortName: string | null
  programId: string
  programCode: string
  programName: string
  profileVariant: number
  profileSubjects: string
  profileSubjectsLabel?: string
  quotaType: "GRANT" | "RURAL"
  minScore: number | null
  grantCount?: number | null
}

export interface AdmissionGoal {
  cycleSlug: string
  quotaType: "GRANT" | "RURAL"
  universityCode: number
  universityName: string
  universityShortName: string | null
  programId: string
  programCode: string
  programName: string
  profileSubjects: string | null
  profileSubjectsLabel?: string | null
  /** Required cutoff score (null if not published). */
  requiredScore: number | null
  requiredScoreQuotaType?: "GRANT" | "RURAL" | null
  grantCount?: number | null
  avgScore?: number | null
  admissionYear?: number | null
  history?: AdmissionHistoryPoint[]
  maxScore: number
}

export interface AdmissionHistoryPoint {
  cycleSlug: string
  admissionYear: number | null
  displayedQuotaType: "GRANT" | "RURAL"
  minScore: number
  maxScore: number | null
  avgScore: number | null
  grantCount: number | null
}

export interface AdmissionGoalResponse {
  goal: AdmissionGoal | null
}
