/** Личный план и «тренировка дня»: контракт `/study/*`. */

export interface StudyProfile {
  /** Пара профильных предметов ЕНТ; пусто — ещё не выбрана. */
  profileSubjectIds: string[];
  /** Дата ЕНТ, `YYYY-MM-DD`; null — не указана. */
  examDate: string | null;
}

/** Почему вопрос попал в подборку: пора повторить ошибку / тема, где ученик ошибается / новое. */
export type DailyPracticeReason = 'review' | 'weak_topic' | 'new';

export interface DailyPracticeAnswerResult {
  questionId: string;
  selectedIds: string[];
  isCorrect: boolean;
  correctIds: string[];
  explanation: unknown;
  /** Полный список картинок: на него ссылаются `[[img:N]]` в объяснении. */
  explanationImageUrls: string[];
  /** Дата следующего повторения (`YYYY-MM-DD`); null — повторять не нужно. */
  nextReviewOn: string | null;
}

export interface DailyPracticeItem<Question = unknown> {
  question: Question;
  subjectName: unknown;
  topicName: unknown;
  reason: DailyPracticeReason;
  /** null — ещё не отвечен. */
  result: DailyPracticeAnswerResult | null;
}

export interface DailyPracticeSet<Question = unknown> {
  sessionId: string;
  day: string;
  language: string;
  items: DailyPracticeItem<Question>[];
  /** С подпиской после подборки можно взять ещё одну. */
  canContinue: boolean;
}

export interface StudyScore {
  value: number;
  max: number;
  /** Оценка по экспрессу, а не полный ЕНТ. */
  estimated: boolean;
  sessionId: string;
  takenAt: string;
}

export interface StudyOverview {
  day: string;
  profile: StudyProfile;
  /** Дней до ЕНТ; null — дата не указана или прошла. */
  daysLeft: number | null;
  streak: { current: number; doneToday: boolean };
  /** Последний полный ЕНТ, а пока его нет — оценка по последнему экспрессу. */
  score: StudyScore | null;
  daily: { questions: number; answered: number; correct: number; dueReviews: number };
}
