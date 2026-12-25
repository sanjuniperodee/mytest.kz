import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { planAnswerOptionChanges, type AnswerOptionInput } from './domain/answer-options';
import {
  QUESTION_AUDIT_TARGET,
  questionChange,
  questionSnapshot,
  type QuestionChange,
} from './domain/question-audit';
import { PrismaService } from '../../database/prisma.service';
import {
  QUESTION_METADATA_LOCALE_KEY,
  type QuestionContentLocale,
} from '../../common/question-locale';
import {
  extractSlot,
  haystackForAdminSearch,
  previewFromSlot,
  questionTextSimilarity,
  type AdminTextSearchMode,
} from '../../common/question-similarity';

function tokenizeSearchNeedle(value: string): string[] {
  return [...new Set(
    value
      .toLowerCase()
      .split(/[^a-zа-яәіңғүұқөһ0-9]+/i)
      .map((part) => part.trim())
      .filter((part) => part.length >= 2)
      .sort((a, b) => b.length - a.length),
  )];
}

const ADMIN_QUESTION_INCLUDE = {
  answerOptions: { orderBy: { sortOrder: 'asc' } },
  subject: { select: { id: true, name: true, slug: true } },
  examType: { select: { id: true, name: true, slug: true } },
  topic: { select: { id: true, name: true } },
} satisfies Prisma.QuestionInclude;

@Injectable()
export class QuestionsService {
  constructor(private prisma: PrismaService) {}

  private assertAnswerOptions(
    type: string,
    answerOptions: { isCorrect: boolean }[] | undefined,
  ) {
    if (!Array.isArray(answerOptions) || answerOptions.length < 2) {
      throw new BadRequestException('QUESTION_REQUIRES_AT_LEAST_TWO_ANSWERS');
    }
    const correctCount = answerOptions.filter((option) => option.isCorrect).length;
    if (correctCount < 1) {
      throw new BadRequestException('QUESTION_REQUIRES_CORRECT_ANSWER');
    }
    if (type === 'single_choice' && correctCount !== 1) {
      throw new BadRequestException('SINGLE_CHOICE_REQUIRES_EXACTLY_ONE_CORRECT_ANSWER');
    }
    if (type !== 'single_choice' && type !== 'multiple_choice') {
      throw new BadRequestException('UNSUPPORTED_QUESTION_TYPE');
    }
  }

  async create(data: {
    topicId: string;
    subjectId: string;
    examTypeId: string;
    difficulty: number;
    type: string;
    content: Prisma.InputJsonValue;
    explanation?: Prisma.InputJsonValue;
    imageUrls?: string[];
    /** kk | ru — для выборки вопросов по языку теста */
    contentLocale?: QuestionContentLocale;
    answerOptions: { content: Prisma.InputJsonValue; isCorrect: boolean; sortOrder: number }[];
    /** ЕНТ: явный вес в баллах (1–5); null — по правилу секции шаблона */
    scoreWeight?: number | null;
  }, actorId?: string) {
    const loc = data.contentLocale ?? 'ru';
    const sw =
      data.scoreWeight === undefined || data.scoreWeight === null
        ? null
        : Math.round(Number(data.scoreWeight));
    await this.assertQuestionTopicScope({
      topicId: data.topicId,
      subjectId: data.subjectId,
      examTypeId: data.examTypeId,
    });
    this.assertAnswerOptions(data.type, data.answerOptions);
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.question.create({
        data: {
          topicId: data.topicId,
          subjectId: data.subjectId,
          examTypeId: data.examTypeId,
          difficulty: data.difficulty,
          type: data.type,
          scoreWeight: sw !== null && Number.isFinite(sw) ? Math.max(1, Math.min(5, sw)) : null,
          content: data.content,
          explanation: data.explanation ?? Prisma.DbNull,
          imageUrls: data.imageUrls ?? Prisma.DbNull,
          metadata: {
            [QUESTION_METADATA_LOCALE_KEY]: loc,
          } as Prisma.InputJsonValue,
          answerOptions: {
            create: data.answerOptions.map((opt) => ({
              content: opt.content,
              isCorrect: opt.isCorrect,
              sortOrder: opt.sortOrder,
            })),
          },
        },
        include: { answerOptions: true },
      });
      await this.audit(tx, actorId, created.id, {
        action: 'question.created',
        before: {},
        after: questionSnapshot(created) as unknown as Prisma.InputJsonObject,
      });
      return created;
    });
  }

  /** Кто и что менял в вопросе, от новых к старым. */
  async history(questionId: string) {
    const entries = await this.prisma.adminAudit.findMany({
      where: { targetType: QUESTION_AUDIT_TARGET, targetId: questionId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        actor: { select: { id: true, firstName: true, lastName: true, telegramUsername: true } },
      },
    });
    return entries.map(({ id, action, before, after, createdAt, actor }) => ({
      id,
      action,
      before,
      after,
      createdAt,
      actor: {
        id: actor.id,
        name:
          [actor.firstName, actor.lastName].filter(Boolean).join(' ') || actor.telegramUsername || null,
      },
    }));
  }

  /** Без автора пишут только импорты: они создают вопросы пачками. */
  private async audit(
    tx: Prisma.TransactionClient,
    actorId: string | undefined,
    questionId: string,
    change: QuestionChange | null,
  ) {
    if (!actorId || !change) return;
    await tx.adminAudit.create({
      data: {
        actorUserId: actorId,
        targetType: QUESTION_AUDIT_TARGET,
        targetId: questionId,
        ...change,
      },
    });
  }

  async findMany(filters: {
    id?: string;
    examTypeId?: string;
    subjectId?: string;
    topicId?: string;
    difficulty?: number;
    hasExplanation?: boolean;
    /** kk | ru — только с меткой; unset — без metadata (legacy) */
    contentLocale?: 'kk' | 'ru' | 'unset';
    /** По умолчанию — активные, а при поиске по id — любые. */
    status?: 'active' | 'archived';
    page?: number;
    limit?: number;
  }) {
    const { page = 1, limit = 20, contentLocale, ...where } = filters;
    const status = where.status ?? (where.id ? undefined : 'active');
    const whereClause: Prisma.QuestionWhereInput = status ? { isActive: status === 'active' } : {};

    if (where.id) whereClause.id = where.id;
    if (where.examTypeId) whereClause.examTypeId = where.examTypeId;
    if (where.subjectId) whereClause.subjectId = where.subjectId;
    if (where.topicId) whereClause.topicId = where.topicId;
    if (where.difficulty) whereClause.difficulty = where.difficulty;
    if (where.hasExplanation === true) {
      whereClause.explanation = { not: Prisma.DbNull };
    }

    if (contentLocale === 'kk') {
      whereClause.metadata = {
        path: [QUESTION_METADATA_LOCALE_KEY],
        equals: 'kk',
      };
    } else if (contentLocale === 'ru') {
      whereClause.metadata = {
        path: [QUESTION_METADATA_LOCALE_KEY],
        equals: 'ru',
      };
    } else if (contentLocale === 'unset') {
      whereClause.metadata = { equals: Prisma.DbNull };
    }

    const [items, total] = await Promise.all([
      this.prisma.question.findMany({
        where: whereClause,
        include: ADMIN_QUESTION_INCLUDE,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.question.count({ where: whereClause }),
    ]);

    return { items, total, page, limit };
  }

  async update(
    id: string,
    data: Prisma.QuestionUpdateInput | Prisma.QuestionUncheckedUpdateInput,
  ) {
    const existing = await this.prisma.question.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Question not found');
    const scalarData = data as Partial<Prisma.QuestionUncheckedUpdateInput>;
    const nextTopicId =
      typeof scalarData.topicId === 'string' ? scalarData.topicId : existing.topicId;
    const nextSubjectId =
      typeof scalarData.subjectId === 'string' ? scalarData.subjectId : existing.subjectId;
    const nextExamTypeId =
      typeof scalarData.examTypeId === 'string' ? scalarData.examTypeId : existing.examTypeId;
    await this.assertQuestionTopicScope({
      topicId: nextTopicId,
      subjectId: nextSubjectId,
      examTypeId: nextExamTypeId,
    });

    // Build an allowlist of editable scalar fields instead of passing the raw body into
    // prisma.update (otherwise a caller could set isActive, createdAt, metadata, FK columns…).
    // Content/answers/explanation/imageUrls are owned by updateFull().
    const updateData: Prisma.QuestionUncheckedUpdateInput = {};
    if (typeof scalarData.topicId === 'string') updateData.topicId = scalarData.topicId;
    if (typeof scalarData.subjectId === 'string') updateData.subjectId = scalarData.subjectId;
    if (typeof scalarData.examTypeId === 'string') updateData.examTypeId = scalarData.examTypeId;
    if (typeof scalarData.type === 'string') updateData.type = scalarData.type;
    if (scalarData.difficulty !== undefined && scalarData.difficulty !== null) {
      const d = Math.round(Number(scalarData.difficulty));
      if (Number.isFinite(d)) updateData.difficulty = d;
    }
    if (scalarData.scoreWeight !== undefined) {
      if (scalarData.scoreWeight === null) {
        updateData.scoreWeight = null;
      } else {
        const sw = Math.round(Number(scalarData.scoreWeight));
        updateData.scoreWeight = Number.isFinite(sw) ? Math.max(1, Math.min(5, sw)) : null;
      }
    }

    return this.prisma.question.update({
      where: { id },
      data: updateData,
      include: { answerOptions: true },
    });
  }

  /**
   * Правка вопроса из админки: меняются только переданные поля. Список вариантов передаётся целиком.
   */
  async updateFull(
    id: string,
    data: {
      topicId?: string;
      subjectId?: string;
      examTypeId?: string;
      difficulty?: number;
      type?: string;
      content?: Prisma.InputJsonValue;
      explanation?: Prisma.InputJsonValue | null;
      imageUrls?: string[] | null;
      contentLocale?: QuestionContentLocale;
      answerOptions?: AnswerOptionInput[];
      scoreWeight?: number | null;
      isActive?: boolean;
    },
    actorId?: string,
  ) {
    const existing = await this.prisma.question.findUnique({
      where: { id },
      include: { answerOptions: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!existing) throw new NotFoundException('Question not found');
    await this.assertQuestionTopicScope({
      topicId: data.topicId ?? existing.topicId,
      subjectId: data.subjectId ?? existing.subjectId,
      examTypeId: data.examTypeId ?? existing.examTypeId,
    });

    const prevMeta =
      existing.metadata && typeof existing.metadata === 'object' && existing.metadata !== null
        ? { ...(existing.metadata as Record<string, unknown>) }
        : {};

    if (data.contentLocale !== undefined) {
      prevMeta[QUESTION_METADATA_LOCALE_KEY] = data.contentLocale;
    }

    const type = data.type ?? existing.type;
    if (data.answerOptions || type !== existing.type) {
      this.assertAnswerOptions(type, data.answerOptions ?? existing.answerOptions);
    }

    return this.prisma.$transaction(async (tx) => {
      if (data.answerOptions) {
        const stored = await tx.answerOption.findMany({
          where: { questionId: id },
          orderBy: { sortOrder: 'asc' },
        });
        const changes = planAnswerOptionChanges(stored, data.answerOptions);
        await tx.answerOption.deleteMany({ where: { id: { in: changes.deleteIds } } });
        for (const { id: optionId, data: option } of changes.update) {
          await tx.answerOption.update({ where: { id: optionId }, data: option });
        }
        await tx.answerOption.createMany({
          data: changes.create.map((option) => ({ ...option, questionId: id })),
        });
      }

      const updated = await tx.question.update({
        where: { id },
        data: {
          ...(data.topicId != null ? { topicId: data.topicId } : {}),
          ...(data.subjectId != null ? { subjectId: data.subjectId } : {}),
          ...(data.examTypeId != null ? { examTypeId: data.examTypeId } : {}),
          ...(data.difficulty != null ? { difficulty: data.difficulty } : {}),
          ...(data.type != null ? { type: data.type } : {}),
          ...(data.scoreWeight !== undefined
            ? {
                scoreWeight:
                  data.scoreWeight === null
                    ? null
                    : (() => {
                        const sw = Math.round(Number(data.scoreWeight));
                        return Number.isFinite(sw) ? Math.max(1, Math.min(5, sw)) : null;
                      })(),
              }
            : {}),
          ...(data.content !== undefined ? { content: data.content } : {}),
          ...(data.explanation !== undefined
            ? { explanation: data.explanation === null ? Prisma.DbNull : data.explanation }
            : {}),
          ...(data.imageUrls !== undefined
            ? {
                imageUrls:
                  data.imageUrls === null ? Prisma.DbNull : (data.imageUrls as unknown as Prisma.InputJsonValue),
              }
            : {}),
          ...(data.contentLocale !== undefined ? { metadata: prevMeta as Prisma.InputJsonValue } : {}),
          ...(data.isActive != null ? { isActive: data.isActive } : {}),
          updatedAt: new Date(),
        },
        include: ADMIN_QUESTION_INCLUDE,
      });
      await this.audit(
        tx,
        actorId,
        id,
        questionChange(questionSnapshot(existing), questionSnapshot(updated)),
      );
      return updated;
    });
  }

  private async assertQuestionTopicScope(params: {
    topicId: string;
    subjectId: string;
    examTypeId: string;
  }) {
    const topic = await this.prisma.topic.findUnique({
      where: { id: params.topicId },
      select: {
        subjectId: true,
        subject: { select: { examTypeId: true } },
      },
    });
    if (!topic) throw new NotFoundException('Topic not found');
    if (topic.subjectId !== params.subjectId) {
      throw new BadRequestException('QUESTION_TOPIC_SUBJECT_MISMATCH');
    }
    if (topic.subject.examTypeId !== params.examTypeId) {
      throw new BadRequestException('QUESTION_TOPIC_EXAM_MISMATCH');
    }
  }

  /**
   * Похожие вопросы по тексту условия (тот же экзамен + предмет). Без pg_trgm: до 900 строк, скоринг в памяти.
   */
  async findSimilar(params: {
    examTypeId: string;
    /** Если не задан — поиск по всем предметам этого типа экзамена (до take строк). */
    subjectId?: string;
    locale: 'ru' | 'kk';
    text: string;
    excludeId?: string;
    threshold?: number;
    limit?: number;
    /** topic — только topicLine; stem — материал + условие + подсказка; all — всё (по умолчанию). */
    searchIn?: AdminTextSearchMode;
    }) {
    const mode: AdminTextSearchMode = params.searchIn ?? 'all';
    const defaultThreshold = mode === 'topic' ? 0.32 : 0.4;
    const threshold = params.threshold ?? defaultThreshold;
    const limit = Math.min(Math.max(1, params.limit ?? 12), 60);
    const needle = params.text.trim();
    const minLen = mode === 'topic' ? 2 : 4;
    const candidateTake = 250;

    if (!needle || needle.length < minLen) {
      return {
        items: [] as {
          id: string;
          score: number;
          preview: string;
          subjectSlug: string | null;
          subjectName: unknown;
          topicName: unknown;
        }[],
      };
    }

    type SimilarCandidateRow = {
      id: string;
      content: unknown;
      subjectSlug: string | null;
      subjectName: unknown;
      topicName: unknown;
    };

    const baseWhere = {
      examTypeId: params.examTypeId,
      ...(params.subjectId ? { subjectId: params.subjectId } : {}),
      isActive: true,
      ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
    } satisfies Prisma.QuestionWhereInput;

    const tokens = tokenizeSearchNeedle(needle).slice(0, mode === 'topic' ? 6 : 4);
    const tokenClauses =
      tokens.length > 0
        ? Prisma.join(
            tokens.map((token) => Prisma.sql`q.content::text ILIKE ${`%${token}%`}`),
            ' OR ',
          )
        : null;

    let rows: SimilarCandidateRow[] = [];
    if (tokenClauses) {
      rows = await this.prisma.$queryRaw<SimilarCandidateRow[]>(
        Prisma.sql`
          SELECT
            q.id,
            q.content,
            s.slug AS "subjectSlug",
            s.name AS "subjectName",
            t.name AS "topicName"
          FROM questions q
          LEFT JOIN subjects s ON s.id = q.subject_id
          LEFT JOIN topics t ON t.id = q.topic_id
          WHERE q.exam_type_id = ${params.examTypeId}::uuid
            ${params.subjectId ? Prisma.sql`AND q.subject_id = ${params.subjectId}::uuid` : Prisma.empty}
            ${params.excludeId ? Prisma.sql`AND q.id <> ${params.excludeId}::uuid` : Prisma.empty}
            AND q.is_active = true
            AND (${tokenClauses})
          ORDER BY q.updated_at DESC
          LIMIT ${candidateTake}
        `,
      );
    }

    if (rows.length < Math.max(limit * 2, 40)) {
      const fallbackRows = await this.prisma.question.findMany({
        where: baseWhere,
        select: {
          id: true,
          content: true,
          subject: { select: { slug: true, name: true } },
          topic: { select: { name: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 450,
      });
      const mappedFallbackRows: SimilarCandidateRow[] = fallbackRows.map((row) => ({
        id: row.id,
        content: row.content,
        subjectSlug: row.subject?.slug ?? null,
        subjectName: row.subject?.name ?? null,
        topicName: row.topic?.name ?? null,
      }));
      rows = mappedFallbackRows;
    }

    const scored = rows
      .map((row) => {
        const slotRu = extractSlot(row.content, 'ru');
        const slotKk = extractSlot(row.content, 'kk');
        const hayRu = haystackForAdminSearch(slotRu, mode);
        const hayKk = haystackForAdminSearch(slotKk, mode);
        const scoreRu = questionTextSimilarity(needle, hayRu);
        const scoreKk = questionTextSimilarity(needle, hayKk);
        let score = Math.max(scoreRu, scoreKk);
        let previewSlot = slotKk;
        if (scoreRu > scoreKk) previewSlot = slotRu;
        else if (scoreRu === scoreKk && scoreRu > 0) {
          previewSlot = params.locale === 'kk' ? slotKk : slotRu;
        }
        return {
          id: row.id,
          score,
          preview: previewFromSlot(previewSlot, 160),
          subjectSlug: row.subjectSlug,
          subjectName: row.subjectName,
          topicName: row.topicName,
        };
      })
      .filter((x) => x.score >= threshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return { items: scored };
  }

  /** Вопрос уходит в архив: на него ссылаются прошлые тесты. */
  async delete(id: string, actorId?: string) {
    return this.updateFull(id, { isActive: false }, actorId);
  }

  async *exportQuestions(filters: {
    examTypeId?: string;
    subjectId?: string;
    contentLocale?: 'kk' | 'ru' | 'unset';
  }): AsyncGenerator<any, void, unknown> {
    const whereClause: Prisma.QuestionWhereInput = { isActive: true };

    if (filters.examTypeId) whereClause.examTypeId = filters.examTypeId;
    if (filters.subjectId) whereClause.subjectId = filters.subjectId;

    if (filters.contentLocale === 'kk') {
      whereClause.metadata = { path: [QUESTION_METADATA_LOCALE_KEY], equals: 'kk' };
    } else if (filters.contentLocale === 'ru') {
      whereClause.metadata = { path: [QUESTION_METADATA_LOCALE_KEY], equals: 'ru' };
    } else if (filters.contentLocale === 'unset') {
      whereClause.metadata = { equals: Prisma.DbNull };
    }

    let cursorId: string | undefined = undefined;
    const batchSize = 1000;

    while (true) {
      const query: any = {
        where: whereClause,
        include: {
          answerOptions: { orderBy: { sortOrder: 'asc' } },
          subject: { select: { name: true } },
          examType: { select: { name: true } },
        },
        orderBy: { id: 'asc' },
        take: batchSize,
      };

      if (cursorId) {
        query.skip = 1;
        query.cursor = { id: cursorId };
      }

      const rows: any[] = await this.prisma.question.findMany(query);

      if (rows.length === 0) break;

      for (const row of rows) {
        yield row;
      }

      cursorId = rows[rows.length - 1].id;
    }
  }
}
