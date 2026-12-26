import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ENT_CONFIG, type DailyPracticeReason, type StudyProfile } from '@bilimland/shared';
import { questionWhereForTestLanguage } from '../../../common/question-locale';
import { PrismaService } from '../../../database/prisma.service';
import { PRACTICE_SESSION_STATUS } from '../../tests/session-status';
import { SESSION_QUESTION_SELECT } from '../../tests/session-question-payload';

export interface OutcomeRow {
  questionId: string;
  topicId: string;
  subjectId: string;
  isCorrect: boolean;
  day: string;
}

export interface PracticeMetadata {
  kind: 'daily_practice';
  day: string;
  order: string[];
  reasons: Record<string, DailyPracticeReason>;
}

const PRACTICE_INCLUDE = {
  answers: {
    include: {
      question: {
        select: {
          ...SESSION_QUESTION_SELECT,
          subject: { select: { id: true, name: true, slug: true } },
          topic: { select: { id: true, name: true } },
          answerOptions: {
            select: { id: true, content: true, sortOrder: true, isCorrect: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  },
} satisfies Prisma.TestSessionInclude;

export type PracticeSession = Prisma.TestSessionGetPayload<{ include: typeof PRACTICE_INCLUDE }>;

@Injectable()
export class StudyRepository {
  constructor(private readonly prisma: PrismaService) {}

  entExam() {
    return this.prisma.examType.findUnique({ where: { slug: 'ent' }, select: { id: true } });
  }

  subjects(examTypeId: string) {
    return this.prisma.subject.findMany({
      where: { examTypeId },
      select: { id: true, slug: true, isMandatory: true },
    });
  }

  async profile(userId: string): Promise<StudyProfile | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { studyProfile: true },
    });
    return user?.studyProfile as unknown as StudyProfile | null;
  }

  async saveProfile(userId: string, profile: StudyProfile): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { studyProfile: profile as unknown as Prisma.InputJsonValue },
    });
  }

  /** Пара из последнего теста с профильными предметами: ученик выбирал её сам. */
  async lastProfilePair(userId: string, examTypeId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ ids: string[] }>>`
      SELECT metadata -> 'profileSubjectIds' AS ids
      FROM test_sessions
      WHERE user_id = ${userId}::uuid
        AND exam_type_id = ${examTypeId}::uuid
        AND jsonb_typeof(metadata -> 'profileSubjectIds') = 'array'
        AND jsonb_array_length(metadata -> 'profileSubjectIds') = 2
      ORDER BY started_at DESC
      LIMIT 1
    `;
    return rows[0]?.ids ?? [];
  }

  /** Все ответы ученика по ЕНТ от старых к новым; пропуски — не ответы. */
  async outcomes(userId: string, examTypeId: string): Promise<OutcomeRow[]> {
    return (await this.outcomesByUser([userId], examTypeId)).get(userId) ?? [];
  }

  async outcomesByUser(userIds: string[], examTypeId: string): Promise<Map<string, OutcomeRow[]>> {
    const rows = await this.prisma.$queryRaw<Array<OutcomeRow & { userId: string }>>`
      SELECT
        ts.user_id AS "userId",
        ta.question_id AS "questionId",
        q.topic_id AS "topicId",
        q.subject_id AS "subjectId",
        ta.is_correct AS "isCorrect",
        to_char(COALESCE(ta.answered_at, ts.finished_at) AT TIME ZONE 'Asia/Almaty', 'YYYY-MM-DD') AS day
      FROM test_answers ta
      JOIN test_sessions ts ON ts.id = ta.session_id
      JOIN questions q ON q.id = ta.question_id
      WHERE ts.user_id = ANY(${userIds}::uuid[])
        AND ts.exam_type_id = ${examTypeId}::uuid
        AND ts.status IN ('completed', 'timed_out', ${PRACTICE_SESSION_STATUS})
        AND ta.is_correct IS NOT NULL
        AND cardinality(ta.selected_ids) > 0
        AND COALESCE(ta.answered_at, ts.finished_at) IS NOT NULL
      ORDER BY COALESCE(ta.answered_at, ts.finished_at), ta.id
    `;
    const byUser = new Map<string, OutcomeRow[]>();
    for (const { userId, ...outcome } of rows) {
      const outcomes = byUser.get(userId);
      if (outcomes) outcomes.push(outcome);
      else byUser.set(userId, [outcome]);
    }
    return byUser;
  }

  /** Активные вопросы подборки повторений на языке ученика. */
  async availableIds(ids: string[], language: string): Promise<Set<string>> {
    const rows = await this.prisma.question.findMany({
      where: { AND: [{ id: { in: ids }, isActive: true }, questionWhereForTestLanguage(language)] },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }

  /**
   * Новые для ученика вопросы предметов. Только одиночный выбор: тренировка — это 5–10 минут,
   * а задания на несколько верных остаются полному ЕНТ.
   */
  unseen(subjectIds: string[], seenIds: string[], language: string) {
    return this.prisma.question.findMany({
      where: {
        AND: [
          {
            subjectId: { in: subjectIds },
            isActive: true,
            type: 'single_choice',
            id: { notIn: seenIds },
          },
          questionWhereForTestLanguage(language),
        ],
      },
      select: { id: true, topicId: true, subjectId: true },
    });
  }

  latestPractice(userId: string, day: string): Promise<PracticeSession | null> {
    return this.prisma.testSession.findFirst({
      where: {
        userId,
        status: PRACTICE_SESSION_STATUS,
        metadata: { path: ['day'], equals: day },
      },
      orderBy: { startedAt: 'desc' },
      include: PRACTICE_INCLUDE,
    });
  }

  /**
   * Создаёт подборку, если за это время её не создал параллельный запрос (двойное нажатие,
   * две вкладки): тогда возвращает уже созданную.
   */
  async createPractice(input: {
    userId: string;
    examTypeId: string;
    language: string;
    metadata: PracticeMetadata;
    /** Подборка, после которой просят следующую; null — первая за день. */
    afterSessionId: string | null;
  }): Promise<PracticeSession> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`practice:${input.userId}`}, 0))`;
      const latest = await tx.testSession.findFirst({
        where: {
          userId: input.userId,
          status: PRACTICE_SESSION_STATUS,
          metadata: { path: ['day'], equals: input.metadata.day },
        },
        orderBy: { startedAt: 'desc' },
        include: PRACTICE_INCLUDE,
      });
      if (latest && latest.id !== input.afterSessionId) return latest;
      return tx.testSession.create({
        data: {
          userId: input.userId,
          examTypeId: input.examTypeId,
          language: input.language,
          status: PRACTICE_SESSION_STATUS,
          totalQuestions: input.metadata.order.length,
          metadata: input.metadata as unknown as Prisma.InputJsonValue,
          answers: {
            create: input.metadata.order.map((questionId) => ({ questionId, selectedIds: [] })),
          },
        },
        include: PRACTICE_INCLUDE,
      });
    });
  }

  practiceAnswer(userId: string, sessionId: string, questionId: string) {
    return this.prisma.testAnswer.findFirst({
      where: { questionId, session: { id: sessionId, userId, status: PRACTICE_SESSION_STATUS } },
      include: {
        question: {
          select: {
            explanation: true,
            imageUrls: true,
            answerOptions: { select: { id: true, isCorrect: true } },
          },
        },
      },
    });
  }

  /** false — на вопрос уже ответили: первый ответ окончательный. */
  async saveAnswer(answerId: string, sessionId: string, selectedIds: string[], isCorrect: boolean) {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.testAnswer.updateMany({
        where: { id: answerId, answeredAt: null },
        data: { selectedIds, isCorrect, answeredAt: now },
      });
      if (saved.count === 0) return false;
      // По finished_at «ошибки» выбирают последний ответ на вопрос.
      await tx.testSession.update({ where: { id: sessionId }, data: { finishedAt: now } });
      return true;
    });
  }

  latestFullEnt(userId: string, examTypeId: string) {
    return this.prisma.testSession.findFirst({
      where: {
        userId,
        examTypeId,
        status: { in: ['completed', 'timed_out'] },
        totalQuestions: ENT_CONFIG.totalQuestions,
        maxScore: ENT_CONFIG.maxTotalPoints,
        rawScore: { not: null },
        finishedAt: { not: null },
      },
      orderBy: { finishedAt: 'desc' },
      select: { id: true, rawScore: true, finishedAt: true },
    });
  }

  async latestExpress(userId: string, examTypeId: string) {
    const session = await this.prisma.testSession.findFirst({
      where: {
        userId,
        examTypeId,
        status: { in: ['completed', 'timed_out'] },
        finishedAt: { not: null },
        metadata: { path: ['entScope'], equals: 'express' },
      },
      orderBy: { finishedAt: 'desc' },
      select: {
        id: true,
        finishedAt: true,
        answers: {
          select: { isCorrect: true, question: { select: { subject: { select: { slug: true } } } } },
        },
      },
    });
    if (!session) return null;
    const sections = new Map<string, { subjectSlug: string; correctCount: number; totalCount: number }>();
    for (const answer of session.answers) {
      const slug = answer.question.subject.slug;
      const section = sections.get(slug) ?? { subjectSlug: slug, correctCount: 0, totalCount: 0 };
      section.totalCount++;
      if (answer.isCorrect) section.correctCount++;
      sections.set(slug, section);
    }
    return { id: session.id, finishedAt: session.finishedAt!, sections: [...sections.values()] };
  }
}
