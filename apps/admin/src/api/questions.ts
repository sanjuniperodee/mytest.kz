import { api } from './client';

export type AnswerOption = { id: string; content: unknown; isCorrect: boolean; sortOrder: number };

export interface Question {
  id: string;
  examTypeId: string;
  subjectId: string;
  topicId: string;
  difficulty: number;
  /** ЕНТ: явный вес; null — по правилу секции шаблона */
  scoreWeight?: number | null;
  type: string;
  content: unknown;
  explanation: unknown;
  imageUrls?: unknown;
  metadata?: Record<string, unknown> | null;
  isActive: boolean;
  answerOptions: AnswerOption[];
  subject?: { id: string; name: unknown; slug: string };
  examType?: { id: string; name: unknown; slug: string };
  topic?: { id: string; name: unknown };
}

export type SuspicionReason = 'below_guess' | 'wrong_option_preferred' | 'appeals' | 'ai_unhelpful';

export type SuspiciousQuestion = {
  id: string;
  type: string;
  content: unknown;
  metadata: Record<string, unknown> | null;
  subject: { id: string; name: unknown; slug: string };
  topic: { id: string; name: unknown };
  answered: number;
  correct: number;
  accuracy: number | null;
  guessChance: number;
  appeals: number;
  aiUnhelpful: number;
  reasons: SuspicionReason[];
  options: Array<AnswerOption & { count: number; share: number }>;
};

export type SuspiciousQuestions = {
  items: SuspiciousQuestion[];
  total: number;
  page: number;
  limit: number;
  minAnswers: number;
};

export type RescoreResult = {
  dryRun: boolean;
  checked: number;
  updated: number;
  skipped: number;
  practiceAnswers: number;
};

export type QuestionHistoryEntry = {
  id: string;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string | null };
};

export type CatalogTopic = { id: string; name: unknown };
export type CatalogSubject = { id: string; name: unknown; topics: CatalogTopic[] };
export type CatalogExam = { id: string; slug: string; name: unknown; subjects: CatalogSubject[] };

export async function fetchQuestion(id: string): Promise<Question> {
  const { data } = await api.get<{ items: Question[] }>('/admin/questions', { params: { id, limit: 1 } });
  if (!data.items[0]) throw new Error('Question not found');
  return data.items[0];
}

export const fetchExamCatalog = async () =>
  (await api.get<CatalogExam[]>('/admin/exams/catalog')).data;

export const setQuestionActive = (id: string, isActive: boolean) =>
  api.patch(`/admin/questions/${id}`, { isActive });

export const rescoreQuestion = async (id: string, dryRun: boolean) =>
  (await api.post<RescoreResult>(`/admin/questions/${id}/rescore`, undefined, { params: { dryRun } })).data;

/** Всё, что меняется после правки вопроса. */
export const QUESTION_QUERY_KEYS = [
  ['admin-questions'],
  ['admin-questions-count'],
  ['admin-question-one'],
  ['admin-question-history'],
  ['admin-suspicious-questions'],
];
