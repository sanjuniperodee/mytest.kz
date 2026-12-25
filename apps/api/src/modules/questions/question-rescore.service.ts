import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PRACTICE_SESSION_STATUS } from '../tests/session-status';
import { TestScorerService } from '../tests/test-scorer.service';
import { QUESTION_AUDIT_TARGET } from './domain/question-audit';

const BATCH_SIZE = 40;
/** Сколько сессий считать одновременно: пул соединений нужен и ученикам. */
const PARALLEL = 4;

export interface RescoreResult {
  dryRun: boolean;
  /** Завершённых тестов с этим вопросом. */
  checked: number;
  /** Из них с изменившимся результатом. */
  updated: number;
  /** Не пересчитаны: выбранные учеником варианты с тех пор удалены. */
  skipped: number;
  /** Ответов в «тренировке дня», у которых изменилась верность. */
  practiceAnswers: number;
}

const SESSION_SELECT = {
  id: true,
  correctCount: true,
  rawScore: true,
  maxScore: true,
  score: true,
  answers: {
    select: {
      id: true,
      isCorrect: true,
      selectedIds: true,
      question: { select: { answerOptions: { select: { id: true } } } },
    },
  },
} satisfies Prisma.TestSessionSelect;

type StoredSession = Prisma.TestSessionGetPayload<{ select: typeof SESSION_SELECT }>;

/** Достаточно одного удалённого варианта: без него верный набор выглядел бы неполным. */
function hasDeletedChoice(session: StoredSession): boolean {
  return session.answers.some(({ selectedIds, question }) =>
    selectedIds.some((id) => !question.answerOptions.some((option) => option.id === id)),
  );
}

/** Пересчёт прошлых результатов после исправления ключа. */
@Injectable()
export class QuestionRescoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scorer: TestScorerService,
  ) {}

  async rescore(
    questionId: string,
    actorId: string,
    { dryRun = false }: { dryRun?: boolean } = {},
  ): Promise<RescoreResult> {
    const question = await this.prisma.question.findUnique({
      where: { id: questionId },
      select: { id: true },
    });
    if (!question) throw new NotFoundException('Question not found');

    const result: RescoreResult = { dryRun, checked: 0, updated: 0, skipped: 0, practiceAnswers: 0 };
    for await (const batch of this.finishedSessions(questionId)) {
      for (let i = 0; i < batch.length; i += PARALLEL) {
        const outcomes = await Promise.all(
          batch.slice(i, i + PARALLEL).map((session) => this.rescoreSession(session, dryRun)),
        );
        for (const outcome of outcomes) {
          result.checked++;
          if (outcome !== 'same') result[outcome]++;
        }
      }
    }
    result.practiceAnswers = await this.rescorePractice(questionId, dryRun);

    if (!dryRun) {
      await this.prisma.adminAudit.create({
        data: {
          actorUserId: actorId,
          targetType: QUESTION_AUDIT_TARGET,
          targetId: questionId,
          action: 'question.rescored',
          after: {
            checked: result.checked,
            updated: result.updated,
            skipped: result.skipped,
            practiceAnswers: result.practiceAnswers,
          },
        },
      });
    }
    return result;
  }

  private async *finishedSessions(questionId: string): AsyncGenerator<StoredSession[]> {
    let after: string | undefined;
    for (;;) {
      const batch = await this.prisma.testSession.findMany({
        where: {
          status: { in: ['completed', 'timed_out'] },
          answers: { some: { questionId } },
          ...(after ? { id: { gt: after } } : {}),
        },
        select: SESSION_SELECT,
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
      });
      if (batch.length === 0) return;
      yield batch;
      after = batch[batch.length - 1].id;
    }
  }

  private async rescoreSession(
    session: StoredSession,
    dryRun: boolean,
  ): Promise<'updated' | 'skipped' | 'same'> {
    if (hasDeletedChoice(session)) return 'skipped';
    const score = await this.scorer.calculateScore(session.id, undefined, { readOnly: true });
    if (score.hasLostOptions) return 'skipped';

    const stored = new Map(session.answers.map((answer) => [answer.id, answer]));
    const same =
      session.correctCount === score.correctCount &&
      session.rawScore === score.rawScore &&
      session.maxScore === score.maxScore &&
      session.score !== null &&
      Number(session.score) === score.score &&
      score.answerScores.every(({ answerId, errorCount }) => {
        const answer = stored.get(answerId);
        const isRight = errorCount === 0 && (answer?.selectedIds.length ?? 0) > 0;
        return (answer?.isCorrect === true) === isRight;
      });
    if (same) return 'same';
    if (dryRun) return 'updated';

    await this.prisma.$transaction(async (tx) => {
      const { correctCount, rawScore, maxScore, score: percent } = await this.scorer.calculateScore(
        session.id,
        tx,
      );
      await tx.testSession.update({
        where: { id: session.id },
        data: { correctCount, rawScore, maxScore, score: percent },
      });
    });
    return 'updated';
  }

  /** У тренировки нет баллов, но по верности её ответов строятся ошибки и повторения. */
  private async rescorePractice(questionId: string, dryRun: boolean): Promise<number> {
    const isRight = Prisma.sql`(ta.selected_ids @> key.correct_ids AND ta.selected_ids <@ key.correct_ids)`;
    const key = Prisma.sql`(
      SELECT array_agg(id) AS option_ids,
        COALESCE(array_agg(id) FILTER (WHERE is_correct), '{}') AS correct_ids
      FROM answer_options
      WHERE question_id = ${questionId}::uuid
    ) key`;
    const outdated = Prisma.sql`
      ta.question_id = ${questionId}::uuid
      AND ts.id = ta.session_id
      AND ts.status = ${PRACTICE_SESSION_STATUS}
      AND cardinality(ta.selected_ids) > 0
      AND ta.selected_ids <@ key.option_ids
      AND ta.is_correct IS DISTINCT FROM ${isRight}
    `;
    if (dryRun) {
      const [{ count }] = await this.prisma.$queryRaw<[{ count: number }]>`
        SELECT COUNT(*)::int AS count FROM test_answers ta, test_sessions ts, ${key} WHERE ${outdated}
      `;
      return count;
    }
    return this.prisma.$executeRaw`
      UPDATE test_answers ta SET is_correct = ${isRight} FROM test_sessions ts, ${key} WHERE ${outdated}
    `;
  }
}
