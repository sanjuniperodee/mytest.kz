import type { Prisma } from '@prisma/client';
import { canonical } from './answer-options';

export const QUESTION_AUDIT_TARGET = 'question';

export type QuestionAuditAction =
  | 'question.created'
  | 'question.updated'
  | 'question.archived'
  | 'question.restored'
  | 'question.rescored';

interface AuditedQuestion {
  topicId: string;
  subjectId: string;
  examTypeId: string;
  difficulty: number;
  type: string;
  scoreWeight: number | null;
  content: unknown;
  explanation: unknown;
  imageUrls: unknown;
  metadata: unknown;
  isActive: boolean;
  answerOptions: Array<{ id: string; content: unknown; isCorrect: boolean; sortOrder: number }>;
}

/** Поля вопроса, правки которых видны в истории. */
export function questionSnapshot(question: AuditedQuestion) {
  return {
    topicId: question.topicId,
    subjectId: question.subjectId,
    examTypeId: question.examTypeId,
    difficulty: question.difficulty,
    type: question.type,
    scoreWeight: question.scoreWeight,
    content: question.content,
    explanation: question.explanation,
    imageUrls: question.imageUrls,
    metadata: question.metadata,
    isActive: question.isActive,
    answerOptions: [...question.answerOptions]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(({ id, content, isCorrect, sortOrder }) => ({ id, content, isCorrect, sortOrder })),
  };
}

export type QuestionSnapshot = ReturnType<typeof questionSnapshot>;

export interface QuestionChange {
  action: QuestionAuditAction;
  before: Prisma.InputJsonObject;
  after: Prisma.InputJsonObject;
}

/** Только изменённые поля; null — правка ничего не изменила. */
export function questionChange(before: QuestionSnapshot, after: QuestionSnapshot): QuestionChange | null {
  const fields = (Object.keys(after) as Array<keyof QuestionSnapshot>).filter(
    (field) => canonical(before[field]) !== canonical(after[field]),
  );
  if (fields.length === 0) return null;
  const pick = (snapshot: QuestionSnapshot) =>
    Object.fromEntries(fields.map((field) => [field, snapshot[field]])) as Prisma.InputJsonObject;
  const onlyStatus = fields.length === 1 && fields[0] === 'isActive';
  return {
    action: !onlyStatus
      ? 'question.updated'
      : after.isActive
        ? 'question.restored'
        : 'question.archived',
    before: pick(before),
    after: pick(after),
  };
}
