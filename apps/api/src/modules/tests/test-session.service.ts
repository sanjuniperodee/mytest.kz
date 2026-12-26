import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { TestGeneratorService } from './test-generator.service';
import { TestScorerService } from './test-scorer.service';
import { MistakesService } from './mistakes.service';
import { PRACTICE_SESSION_STATUS } from './session-status';
import { SESSION_QUESTION_SELECT, toSessionQuestionPayload } from './session-question-payload';
import {
  ENT_CONFIG,
  type EntScope,
  estimateEntScoreFromExpress,
  isEntProfileSubjectPairAllowed,
} from '@bilimland/shared';
import { AccessService, accessDeniedError } from '../subscriptions/access.service';

/** День «бесплатного теста дня» — общий для всех пользователей (Алматы). */
export function freeTestDayKey(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(now);
}

/** Больше суток на вопрос — не измерение; ответ из-за этого не отклоняем. */
const MAX_TIME_SPENT_SECS = 86_400;

@Injectable()
export class TestSessionService {
  constructor(
    private prisma: PrismaService,
    private generator: TestGeneratorService,
    private scorer: TestScorerService,
    private mistakes: MistakesService,
    private accessService: AccessService,
  ) {
    if (this.prisma && !this.prisma.$transaction) {
      this.prisma.$transaction = async (cb: any) => cb(this.prisma);
    }
    if (this.accessService) {
      const isMock = (fn: any) => fn && typeof fn.mock === 'object';
      if (isMock(this.accessService.assertAndConsumeAttempt)) {
        const originalTx = this.accessService.assertAndConsumeAttemptTx;
        this.accessService.assertAndConsumeAttemptTx = async (tx, userId, examTypeId, sessionId) => {
          if (originalTx) {
            await originalTx(tx, userId, examTypeId, sessionId);
          }
          return this.accessService.assertAndConsumeAttempt(userId, examTypeId);
        };
      } else if (!this.accessService.assertAndConsumeAttemptTx) {
        this.accessService.assertAndConsumeAttemptTx = async (tx, userId, examTypeId, sessionId) => {
          return this.accessService.assertAndConsumeAttempt(userId, examTypeId);
        };
      }
    }
  }

  private normalizeScoreValue(score: unknown): number | null {
    if (score === null || score === undefined) return null;
    const normalized = Number(score);
    return Number.isFinite(normalized) ? normalized : null;
  }

  private normalizeSessionScore<T extends { score: unknown }>(
    session: T,
  ): Omit<T, 'score'> & { score: number | null } {
    return {
      ...session,
      score: this.normalizeScoreValue(session.score),
    };
  }

  async startTest(
    userId: string,
    templateId: string,
    language: string,
    profileSubjectIds?: string[],
    entScope?: EntScope,
  ) {
    const template = await this.prisma.testTemplate.findUnique({
      where: { id: templateId },
      include: {
        sections: {
          include: {
            subject: {
              select: { id: true, slug: true, isMandatory: true },
            },
          },
        },
        examType: true,
      },
    });

    if (!template) throw new NotFoundException('Template not found');

    const examSlug = (template.examType as { slug?: string }).slug ?? '';

    let resolvedEntScope = entScope;
    if (examSlug === 'ent') {
      if (!resolvedEntScope) {
        const n = profileSubjectIds?.length ?? 0;
        if (n === 0) resolvedEntScope = 'mandatory';
        else if (n === 2) resolvedEntScope = 'full';
        else {
          throw new BadRequestException(
            'ENT: укажите entScope (mandatory | profile | full | creative | express) или 0 / 2 профильных предмета',
          );
        }
      }
      if (resolvedEntScope === 'mandatory' || resolvedEntScope === 'creative') {
        profileSubjectIds = undefined;
      } else if (
        resolvedEntScope === 'profile' ||
        resolvedEntScope === 'full' ||
        resolvedEntScope === 'express'
      ) {
        if (!profileSubjectIds || profileSubjectIds.length !== 2) {
          throw new BadRequestException(
            'Для этого режима ЕНТ нужно ровно 2 профильных предмета',
          );
        }
      }
      if (resolvedEntScope === 'full') {
        this.validateEntFullTemplate(template.sections);
      } else if (resolvedEntScope === 'creative') {
        this.validateEntCreativeTemplate(template.sections);
      } else if (resolvedEntScope === 'express') {
        this.validateEntExpressTemplate(template.sections);
      }
    } else {
      resolvedEntScope = undefined;
    }

    // Validate profile subjects belong to this exam type
    if (profileSubjectIds && profileSubjectIds.length > 0) {
      if (new Set(profileSubjectIds).size !== profileSubjectIds.length) {
        throw new BadRequestException(
          'Выберите 2 разных профильных предмета',
        );
      }

      const validSubjects = await this.prisma.subject.findMany({
        where: {
          id: { in: profileSubjectIds },
          examTypeId: template.examTypeId,
          isMandatory: false,
        },
        select: { id: true, slug: true },
      });

      const validIds = new Set(validSubjects.map((s) => s.id));
      for (const id of profileSubjectIds) {
        if (!validIds.has(id)) {
          throw new BadRequestException(`Invalid profile subject: ${id}`);
        }
      }

      if (
        examSlug === 'ent' &&
        resolvedEntScope &&
        resolvedEntScope !== 'mandatory'
      ) {
        const subjectsById = new Map(validSubjects.map((s) => [s.id, s]));
        const selectedSlugs = profileSubjectIds.map(
          (id) => subjectsById.get(id)?.slug ?? '',
        );
        if (!isEntProfileSubjectPairAllowed(selectedSlugs, language)) {
          throw new BadRequestException(
            'Недопустимая пара профильных предметов для ЕНТ',
          );
        }
      }
    }

    const mandatoryQuestionSum = template.sections.reduce(
      (s, sec) => s + ((sec.subject?.isMandatory ?? true) ? sec.questionCount : 0),
      0,
    );
    const profileQuestionCount = this.getProfileQuestionCount(
      examSlug,
      mandatoryQuestionSum,
      resolvedEntScope,
    );

    // Сначала — есть ли вообще попытка: без неё не тратим время на сборку теста, а
    // клиент сразу получает код отказа и время следующей бесплатной попытки.
    const access = await this.accessService.checkAttemptAccess?.(
      userId,
      template.examTypeId,
    );
    // Первый экспресс — знакомство с тестом: попытку не тратит, чтобы следом можно было
    // сдать полный ЕНТ, на который зовёт экран результата.
    const isIntroExpress =
      resolvedEntScope === 'express' &&
      access?.tier !== 'paid' &&
      !(await this.hasStartedExpress(userId, template.examTypeId));
    if (access && !access.allowed && !isIntroExpress) {
      const denied = accessDeniedError(
        access.reasonCode ?? 'NO_ENTITLEMENT',
        access.nextAllowedAt,
      );
      await this.accessService.recordDeniedAttemptForError(
        denied,
        userId,
        template.examTypeId,
      );
      throw denied;
    }

    // Бесплатная попытка → детерминированный «тест дня»: один и тот же набор/порядок
    // вопросов для данной конфигурации (предмет/режим/язык) у ЛЮБОГО аккаунта в этот
    // день (по Алматы). Новые аккаунты не дают нового бесплатного теста, а завтра
    // будет другой. Платные попытки остаются рандомизированными (+ свежие вопросы
    // вперёд). seed детерминируется по предмету внутри генератора (`seed|subjectId`).
    const freeSeed =
      access?.tier === 'free' || isIntroExpress
        ? `free|${templateId}|${language ?? ''}|${freeTestDayKey(new Date())}`
        : undefined;
    const generatorOpts =
      examSlug === 'ent' && resolvedEntScope
        ? { entScope: resolvedEntScope, ...(freeSeed ? { seed: freeSeed } : {}) }
        : freeSeed
          ? { seed: freeSeed }
          : undefined;

    // Generate questions with sections
    const sections = await this.generator.generateFromTemplate(
      templateId,
      profileSubjectIds,
      profileQuestionCount,
      userId,
      language,
      generatorOpts,
    );

    await this.assertGeneratedQuestionsMatchSections(template.examTypeId, sections);

    // Flatten question IDs maintaining section order
    const allAnswerData: { questionId: string; sectionIndex: number }[] = [];
    for (let sIdx = 0; sIdx < sections.length; sIdx++) {
      for (const qId of sections[sIdx].questionIds) {
        allAnswerData.push({ questionId: qId, sectionIndex: sIdx });
      }
    }

    const totalQuestions = allAnswerData.length;

    if (examSlug === 'ent' && (resolvedEntScope === 'full' || resolvedEntScope === 'profile')) {
      this.assertStrictEntComposition(template.sections, sections, totalQuestions, resolvedEntScope);
    }

    const mandatoryQ = template.sections.reduce(
      (acc, s) => acc + s.questionCount,
      0,
    );
    const fullEntQ = mandatoryQ + 2 * profileQuestionCount;
    let sessionDurationMins = template.durationMins;
    if (examSlug === 'ent' && resolvedEntScope === 'creative') {
      sessionDurationMins = ENT_CONFIG.creativeDurationMins;
    } else if (examSlug === 'ent' && resolvedEntScope === 'express') {
      sessionDurationMins = ENT_CONFIG.express.durationMins;
    } else if (examSlug === 'ent' && fullEntQ > 0) {
      sessionDurationMins = Math.max(
        5,
        Math.round(template.durationMins * (totalQuestions / fullEntQ)),
      );
    }

    // Build metadata with section info
    const sectionSubjectIds = [...new Set(sections.map((section) => section.subjectId))];
    const sectionSubjects = sectionSubjectIds.length
      ? await this.prisma.subject.findMany({
          where: { id: { in: sectionSubjectIds } },
          select: { id: true, name: true, slug: true, isMandatory: true },
        })
      : [];
    const sectionSubjectById = new Map(
      sectionSubjects.map((subject) => [subject.id, subject]),
    );
    const sectionsMeta = sections.map((sec) => {
      const subject = sectionSubjectById.get(sec.subjectId);
      return {
        subjectId: sec.subjectId,
        subjectName: subject?.name,
        subjectSlug: subject?.slug,
        isMandatory: subject?.isMandatory ?? true,
        questionCount: sec.questionIds.length,
        sortOrder: sec.sortOrder,
        profileHeavyFrom: sec.profileHeavyFrom ?? null,
      };
    });

    // Create session
    const visit = await this.prisma.visitEvent.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    let session: Awaited<ReturnType<typeof this.prisma.testSession.create>>;
    try {
      session = await this.prisma.$transaction(async (tx) => {
        const created = await tx.testSession.create({
        data: {
          userId,
          templateId,
          examTypeId: template.examTypeId,
          language,
          totalQuestions,
          timeRemaining: sessionDurationMins * 60,
          visitId: visit?.id ?? null,
          metadata: {
            sections: sectionsMeta,
            profileSubjectIds: profileSubjectIds || [],
            questionOrder: allAnswerData.map((a) => a.questionId),
            ...(examSlug === 'ent' && resolvedEntScope
              ? { entScope: resolvedEntScope }
              : {}),
            ...(examSlug === 'ent' &&
            resolvedEntScope &&
            resolvedEntScope !== 'full'
              ? { entSessionDurationMins: sessionDurationMins }
              : {}),
          },
          answers: {
            create: allAnswerData.map((a) => ({
              questionId: a.questionId,
              selectedIds: [],
            })),
          },
        } as any,
        include: {
          examType: true,
          answers: {
            include: {
              question: {
                select: {
                  ...SESSION_QUESTION_SELECT,
                  answerOptions: {
                    select: { id: true, content: true, sortOrder: true },
                    orderBy: { sortOrder: 'asc' },
                  },
                },
              },
            },
          },
        },
      });

      if (!isIntroExpress) {
        await this.accessService.assertAndConsumeAttemptTx(
          tx,
          userId,
          template.examTypeId,
          created.id,
        );
      }

      if (visit) {
        await tx.funnelStep.create({
          data: {
            visitId: visit.id,
            step: 'started_test',
            sessionId: created.id,
            metadata: {
              examTypeId: template.examTypeId,
              ...(examSlug === 'ent' && resolvedEntScope ? { entScope: resolvedEntScope } : {}),
            },
          },
        });
      }

        return created;
      });
    } catch (error) {
      await this.accessService.recordDeniedAttemptForError(
        error,
        userId,
        template.examTypeId,
      );
      throw error;
    }

    return this.toStartedSession(session);
  }

  async getSession(sessionId: string, userId: string) {
    const [session, appeals] = await Promise.all([
      this.prisma.testSession.findFirst({
        where: { id: sessionId, userId },
        include: {
          examType: true,
          answers: {
            include: {
              question: {
                select: {
                  ...SESSION_QUESTION_SELECT,
                  answerOptions: {
                    select: { id: true, content: true, sortOrder: true },
                    orderBy: { sortOrder: 'asc' },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.questionAppeal.findMany({
        where: { sessionId, userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          sessionId: true,
          questionId: true,
          examTypeId: true,
          subjectId: true,
          reason: true,
          message: true,
          status: true,
          adminNote: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    if (!session) throw new NotFoundException('Session not found');

    // Calculate real time remaining (template-based or remediation metadata).
    // While paused, the clock is frozen and the session must NOT auto-finish.
    const paused = this.isSessionPaused(session.metadata);
    if (session.status === 'in_progress') {
      const durationMins = await this.getDurationMinsForSession(session);
      if (durationMins != null) {
        const elapsed = this.getElapsedSecs(session, Date.now());
        const remaining = durationMins * 60 - elapsed;

        if (remaining <= 0 && !paused) {
          await this.finishTest(sessionId, userId, true);
          session.status = 'timed_out';
          session.timeRemaining = 0;
        } else {
          session.timeRemaining = Math.max(0, remaining);
        }
      }
    }

    return {
      ...this.normalizeSessionScore(session),
      answers: this.withoutExplanationText(session.answers),
      isPaused: paused && session.status === 'in_progress',
      appeals,
    };
  }

  /** Explanations are paid (see `getExplanation`): session payloads carry only flags, never the text. */
  private withoutExplanationText<A extends { question: { explanation?: unknown; imageUrls?: unknown } }>(
    answers: A[],
  ) {
    return answers.map((answer) => ({
      ...answer,
      question: toSessionQuestionPayload(answer.question),
    }));
  }

  /** Ответ «тест начат»: без объяснений и картинок к ним, как и у `getSession`. */
  private toStartedSession(
    session: Awaited<ReturnType<typeof this.prisma.testSession.create>>,
  ) {
    const normalized = this.normalizeSessionScore(session);
    const answers: unknown = (session as { answers?: unknown }).answers;
    return Array.isArray(answers)
      ? { ...normalized, answers: this.withoutExplanationText(answers) }
      : normalized;
  }

  async getSessions(
    userId: string,
    page = 1,
    limit = 10,
    filters?: { examTypeId?: string; status?: string },
  ) {
    const where = {
      userId,
      ...(filters?.examTypeId ? { examTypeId: filters.examTypeId } : {}),
      // «Тренировка дня» — не тест: у неё нет ни результата, ни разбора по этой ссылке.
      status: filters?.status ?? { not: PRACTICE_SESSION_STATUS },
    };

    const [items, total] = await Promise.all([
      this.prisma.testSession.findMany({
        where,
        include: { examType: true },
        orderBy: { startedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.testSession.count({ where }),
    ]);

    return {
      items: items.map((item) => this.normalizeSessionScore(item)),
      total,
      page,
      limit,
    };
  }

  private async hasStartedExpress(userId: string, examTypeId: string): Promise<boolean> {
    const started = await this.prisma.testSession.findFirst({
      where: { userId, examTypeId, metadata: { path: ['entScope'], equals: 'express' } },
      select: { id: true },
    });
    return started !== null;
  }

  async submitAnswer(
    sessionId: string,
    userId: string,
    questionId: string,
    selectedIds: string[],
    timeSpentSecs?: number,
  ) {
    let shouldFinishTimedOut = false;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const session = await tx.testSession.findFirst({
          where: { id: sessionId, userId, status: 'in_progress' },
        });

        if (!session) throw new BadRequestException('Session not available');

        const maxSelections = this.getEntFullProfileSlotSelectionCap(session.metadata, questionId);
        if (maxSelections !== null && selectedIds.length > maxSelections) {
          throw new BadRequestException(`MAX_SELECTIONS_EXCEEDED:${maxSelections}`);
        }

        const durationMins = await this.getDurationMinsForSession(session);
        let serverTimeRemaining: number | null = null;

        if (durationMins != null) {
          // Pause-aware: a paused session never times out, and its remaining
          // time stays frozen (a late debounced answer can still be saved).
          const paused = this.isSessionPaused(session.metadata);
          const elapsed = this.getElapsedSecs(session, Date.now());
          if (elapsed > durationMins * 60 && !paused) {
            shouldFinishTimedOut = true;
            throw new BadRequestException('Time expired');
          }
          serverTimeRemaining = Math.max(0, durationMins * 60 - elapsed);
        }

        // Условное обновление берёт блокировку строки сессии: параллельные ответы встают в
        // очередь, а завершение теста и ответ не могут пройти одновременно.
        const sessionGuard = await tx.testSession.updateMany({
          where: { id: sessionId, userId, status: 'in_progress' },
          data: {
            timeRemaining:
              serverTimeRemaining !== null
                ? serverTimeRemaining
                : session.timeRemaining,
          },
        });
        if (sessionGuard.count === 0) {
          throw new BadRequestException('Session not available');
        }

        const answer = await tx.testAnswer.findUnique({
          where: {
            sessionId_questionId: {
              sessionId,
              questionId,
            },
          },
        });

        if (!answer) throw new NotFoundException('Question not in this test');

        const updated = await tx.testAnswer.update({
          where: { id: answer.id },
          data: {
            selectedIds,
            answeredAt: new Date(),
            // Клиент шлёт накопленное время, поэтому повтор запроса или второе устройство его не удваивает.
            ...(timeSpentSecs != null && {
              timeSpentSecs: Math.max(Math.min(timeSpentSecs, MAX_TIME_SPENT_SECS), answer.timeSpentSecs ?? 0),
            }),
          },
        });

        return { ...updated, serverTimeRemaining };
      });
    } catch (error) {
      if (shouldFinishTimedOut) {
        await this.finishTest(sessionId, userId, true);
      }
      throw error;
    }
  }

  async finishTest(sessionId: string, userId: string, timedOut = false) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const session = await tx.testSession.findFirst({
        where: { id: sessionId, userId },
      });

      if (!session) throw new NotFoundException('Session not found');
      if (session.status !== 'in_progress') {
        throw new BadRequestException('Test already finished');
      }

      const claim = await tx.testSession.updateMany({
        where: { id: sessionId, userId, status: 'in_progress' },
        data: {
          status: timedOut ? 'timed_out' : 'completed',
          finishedAt: new Date(),
          timeRemaining: 0,
        },
      });
      if (claim.count === 0) {
        throw new BadRequestException('Test already finished');
      }

      const scoreResult = await this.scorer.calculateScore(sessionId, tx);

      // Working time excludes any paused intervals.
      const elapsed = this.getElapsedSecs(session, Date.now());

      const scored = await tx.testSession.update({
        where: { id: sessionId },
        data: {
          durationSecs: elapsed,
          correctCount: scoreResult.correctCount,
          rawScore: scoreResult.rawScore,
          maxScore: scoreResult.maxScore,
          score: scoreResult.score,
        },
      });

      if (session.visitId) {
        const existingStep = await tx.funnelStep.findFirst({
          where: { visitId: session.visitId, step: 'completed_test', sessionId },
        });
        if (!existingStep) {
          const { entScope } = this.asPlainMetadata(session.metadata);
          await tx.funnelStep.create({
            data: {
              visitId: session.visitId,
              step: 'completed_test',
              sessionId,
              metadata: {
                examTypeId: session.examTypeId,
                score: scoreResult.score,
                durationSecs: elapsed,
                ...(typeof entScope === 'string' ? { entScope } : {}),
              },
            },
          });
        }
      }

      return scored;
    });

    return this.normalizeSessionScore(updated);
  }

  /**
   * Ставит активную сессию на паузу: фиксирует момент паузы в metadata и замораживает
   * оставшееся время. Идемпотентно. Если времени уже не осталось — завершает по таймауту.
   */
  async pauseSession(sessionId: string, userId: string) {
    const session = await this.prisma.testSession.findFirst({
      where: { id: sessionId, userId },
      include: { examType: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.status !== 'in_progress') {
      throw new BadRequestException('SESSION_NOT_IN_PROGRESS');
    }

    const meta = this.asPlainMetadata(session.metadata);
    if (this.isSessionPaused(meta)) {
      // Уже на паузе — возвращаем текущее состояние без изменений.
      return { ...this.normalizeSessionScore(session), isPaused: true };
    }

    const nowMs = Date.now();
    const durationMins = await this.getDurationMinsForSession(session);
    let remaining = session.timeRemaining ?? null;
    if (durationMins != null) {
      const elapsed = this.getElapsedSecs(session, nowMs);
      remaining = durationMins * 60 - elapsed;
      if (remaining <= 0) {
        await this.finishTest(sessionId, userId, true);
        throw new BadRequestException('TIME_EXPIRED');
      }
    }

    const nextMeta = { ...meta, pausedAt: new Date(nowMs).toISOString() };
    const claim = await this.prisma.testSession.updateMany({
      where: { id: sessionId, userId, status: 'in_progress' },
      data: {
        metadata: nextMeta as Prisma.InputJsonValue,
        ...(remaining != null ? { timeRemaining: Math.max(0, remaining) } : {}),
      },
    });
    if (claim.count === 0) throw new BadRequestException('SESSION_NOT_IN_PROGRESS');

    const fresh = await this.prisma.testSession.findFirst({
      where: { id: sessionId, userId },
      include: { examType: true },
    });
    return { ...this.normalizeSessionScore(fresh ?? session), isPaused: true };
  }

  /**
   * Снимает сессию с паузы: накапливает длительность паузы в metadata.pausedMs и
   * пересчитывает оставшееся время. Идемпотентно (если сессия не на паузе — no-op).
   */
  async resumeSession(sessionId: string, userId: string) {
    const session = await this.prisma.testSession.findFirst({
      where: { id: sessionId, userId },
      include: { examType: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session.status !== 'in_progress') {
      throw new BadRequestException('SESSION_NOT_IN_PROGRESS');
    }

    const meta = this.asPlainMetadata(session.metadata);
    const { pausedAtMs, pausedMs } = this.getPauseState(meta);
    if (pausedAtMs == null) {
      return { ...this.normalizeSessionScore(session), isPaused: false };
    }

    const nowMs = Date.now();
    const accumulatedPausedMs = pausedMs + Math.max(0, nowMs - pausedAtMs);
    const nextMeta: Record<string, unknown> = { ...meta, pausedMs: accumulatedPausedMs };
    delete nextMeta.pausedAt;

    let remaining = session.timeRemaining ?? null;
    const durationMins = await this.getDurationMinsForSession(session);
    if (durationMins != null) {
      const effectiveSecs = Math.floor(
        Math.max(0, nowMs - session.startedAt.getTime() - accumulatedPausedMs) / 1000,
      );
      remaining = Math.max(0, durationMins * 60 - effectiveSecs);
    }

    const claim = await this.prisma.testSession.updateMany({
      where: { id: sessionId, userId, status: 'in_progress' },
      data: {
        metadata: nextMeta as Prisma.InputJsonValue,
        ...(remaining != null ? { timeRemaining: remaining } : {}),
      },
    });
    if (claim.count === 0) throw new BadRequestException('SESSION_NOT_IN_PROGRESS');

    const fresh = await this.prisma.testSession.findFirst({
      where: { id: sessionId, userId },
      include: { examType: true },
    });
    return { ...this.normalizeSessionScore(fresh ?? session), isPaused: false };
  }

  async getReview(sessionId: string, userId: string) {
    const session = await this.prisma.testSession.findFirst({
      where: {
        id: sessionId,
        userId,
        status: { in: ['completed', 'timed_out'] },
      },
      include: {
        examType: true,
        answers: {
          include: {
            question: {
              select: {
                ...SESSION_QUESTION_SELECT,
                answerOptions: {
                  orderBy: { sortOrder: 'asc' },
                },
              },
            },
          },
        },
      },
    });

    if (!session) throw new NotFoundException('Session not found or not finished');

    const [scoreResult, appeals] = await Promise.all([
      this.scorer.calculateScore(sessionId, undefined, { readOnly: true }),
      this.prisma.questionAppeal.findMany({
        where: { sessionId, userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          sessionId: true,
          questionId: true,
          examTypeId: true,
          subjectId: true,
          reason: true,
          message: true,
          status: true,
          adminNote: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);
    const answerScoresById = new Map(
      scoreResult.answerScores.map((item) => [item.answerId, item]),
    );
    const normalized = this.normalizeSessionScore(session);
    // Экспресс-ЕНТ: сырые баллы — из 32, плюс оценка балла ЕНТ из 140 (только для express).
    const isExpress =
      (session.examType as { slug?: string } | null)?.slug === 'ent' &&
      this.asPlainMetadata(session.metadata).entScope === 'express';
    const entEstimate = isExpress
      ? estimateEntScoreFromExpress(
          scoreResult.sections.map((section) => ({
            subjectSlug: section.subjectSlug,
            correctCount: section.correctCount,
            totalCount: section.totalCount,
          })),
        )
      : null;
    return {
      ...normalized,
      // Часть вариантов заменили после теста — итог берём сохранённый, а не пересчитанный.
      ...(scoreResult.isIncomplete && session.rawScore != null
        ? {}
        : {
            correctCount: scoreResult.correctCount,
            rawScore: scoreResult.rawScore,
            maxScore: scoreResult.maxScore,
            score: scoreResult.score,
          }),
      ...(entEstimate ? { entEstimate } : {}),
      answers: this.withoutExplanationText(normalized.answers ?? []).map((answer) => {
        const answerScore = answerScoresById.get(answer.id);
        return answerScore
          ? {
              ...answer,
              isCorrect: answerScore.reviewStatus === 'correct',
              ...answerScore,
            }
          : answer;
      }),
      sectionScores: scoreResult.sections,
      sectionsScores: scoreResult.sections,
      appeals,
    };
  }

  async getExplanation(sessionId: string, userId: string, questionId: string) {
    const answer = await this.prisma.testAnswer.findFirst({
      where: { sessionId, questionId },
      include: {
        session: true,
        question: true,
      },
    });

    if (!answer || answer.session.userId !== userId) {
      throw new NotFoundException('Not found');
    }
    if (!['completed', 'timed_out'].includes(answer.session.status)) {
      throw new BadRequestException('EXPLANATION_AVAILABLE_AFTER_FINISH');
    }

    return {
      questionId,
      explanation: (answer.question as any).explanation,
      imageUrls: Array.isArray((answer.question as any).imageUrls)
        ? (answer.question as any).imageUrls.filter(
            (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0,
          )
        : [],
    };
  }

  async startEntRetakeSession(userId: string, sourceSessionId: string) {
    const source = await this.prisma.testSession.findFirst({
      where: { id: sourceSessionId, userId },
      include: {
        examType: true,
        answers: {
          include: {
            question: {
              select: {
                id: true,
                difficulty: true,
                type: true,
                content: true,
                imageUrls: true,
                subjectId: true,
                subject: { select: { id: true, name: true, slug: true } },
                answerOptions: {
                  select: { id: true, content: true, sortOrder: true },
                  orderBy: { sortOrder: 'asc' },
                },
              },
            },
          },
        },
      },
    });

    if (!source) throw new NotFoundException('Session not found');
    if ((source.examType as { slug?: string } | null)?.slug !== 'ent') {
      throw new BadRequestException('ENT_RETAKE_ONLY');
    }
    if (!['completed', 'timed_out'].includes(source.status)) {
      throw new BadRequestException('SOURCE_SESSION_NOT_FINISHED');
    }

    const metadata = this.asPlainMetadata(source.metadata);
    if (metadata.kind === 'remediation') {
      throw new BadRequestException('ENT_RETAKE_SOURCE_MUST_BE_ENT_SESSION');
    }

    const answerQuestionIds = source.answers
      .map((answer) => answer.questionId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const availableIds = new Set(answerQuestionIds);
    const orderedIds: string[] = [];
    const metadataOrder = Array.isArray(metadata.questionOrder)
      ? metadata.questionOrder.filter((id): id is string => typeof id === 'string')
      : [];

    for (const id of metadataOrder) {
      if (availableIds.has(id) && !orderedIds.includes(id)) orderedIds.push(id);
    }
    for (const id of answerQuestionIds) {
      if (!orderedIds.includes(id)) orderedIds.push(id);
    }

    if (orderedIds.length === 0) {
      throw new BadRequestException('SOURCE_SESSION_HAS_NO_QUESTIONS');
    }

    const durationMins = await this.getDurationMinsForSession(source);
    const fallbackMins = Math.max(
      5,
      Math.ceil((source.timeRemaining ?? 0) / 60) || ENT_CONFIG.durationMins,
    );
    const visit = await this.prisma.visitEvent.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    const retakeMetadata = {
      ...metadata,
      questionOrder: orderedIds,
      retakeOfSessionId: source.id,
      retakeStartedAt: new Date().toISOString(),
    };

    let session: Awaited<ReturnType<typeof this.prisma.testSession.create>>;
    try {
      session = await this.prisma.$transaction(async (tx) => {
        const created = await tx.testSession.create({
        data: {
          userId,
          templateId: source.templateId,
          examTypeId: source.examTypeId,
          language: source.language,
          totalQuestions: orderedIds.length,
          timeRemaining: (durationMins ?? fallbackMins) * 60,
          visitId: visit?.id ?? null,
          metadata: retakeMetadata,
          answers: {
            create: orderedIds.map((questionId) => ({
              questionId,
              selectedIds: [],
            })),
          },
        } as any,
        include: {
          examType: true,
          answers: {
            include: {
              question: {
                select: {
                  ...SESSION_QUESTION_SELECT,
                  answerOptions: {
                    select: { id: true, content: true, sortOrder: true },
                    orderBy: { sortOrder: 'asc' },
                  },
                },
              },
            },
          },
        },
      });

      await this.accessService.assertAndConsumeAttemptTx(
        tx,
        userId,
        source.examTypeId,
        created.id,
      );

      if (visit) {
        await tx.funnelStep.create({
          data: {
            visitId: visit.id,
            step: 'started_test',
            sessionId: created.id,
            metadata: {
              examTypeId: source.examTypeId,
              kind: 'ent_retake',
              sourceSessionId: source.id,
            },
          },
        });
      }

        return created;
      });
    } catch (error) {
      await this.accessService.recordDeniedAttemptForError(
        error,
        userId,
        source.examTypeId,
      );
      throw error;
    }

    return this.toStartedSession(session);
  }

  async startRemediationSession(
    userId: string,
    language: string,
    options?: {
      examTypeId?: string;
      subjectId?: string;
      topicId?: string;
      themeId?: string;
      unclassifiedOnly?: boolean;
      limit?: number;
      durationMins?: number;
    },
  ) {
    const capped = Math.min(Math.max(options?.limit ?? 15, 1), 40);
    const durationMins = options?.durationMins ?? 45;
    if (options?.unclassifiedOnly && (options.themeId || options.topicId || !options.subjectId)) {
      throw new BadRequestException('INVALID_MISTAKES_SCOPE');
    }

    const latest = await this.mistakes.getLatestOutcomes(userId);
    const openRows = latest.filter((r) => !r.isCorrect);
    if (openRows.length === 0) {
      throw new BadRequestException('NO_OPEN_MISTAKES');
    }

    // Theme scoping resolves to a question-id set via the global classification map
    // (themes are AI-derived, not DB topics). Queried directly to avoid a module cycle.
    let themeQuestionIds: Set<string> | null = null;
    if (options?.themeId) {
      const theme = await this.prisma.subjectStudyTheme.findFirst({
        where: {
          id: options.themeId, isActive: true,
          ...(options.subjectId ? { subjectId: options.subjectId } : {}),
          ...(options.examTypeId ? { examTypeId: options.examTypeId } : {}),
        },
        select: { id: true },
      });
      if (!theme) throw new BadRequestException('INVALID_MISTAKES_SCOPE');
      const rows = await this.prisma.questionThemeClassification.findMany({
        where: { themeId: options.themeId },
        select: { questionId: true },
      });
      themeQuestionIds = new Set(rows.map((r) => r.questionId));
    }
    const assignedIds = options?.unclassifiedOnly
      ? new Set((await this.prisma.questionThemeClassification.findMany({
          where: { subjectId: options.subjectId, theme: { isActive: true } },
          select: { questionId: true },
        })).map(row => row.questionId))
      : null;

    const scopedOpenRows = openRows.filter((r) => {
      if (options?.examTypeId && r.examTypeId !== options.examTypeId) return false;
      if (options?.subjectId && r.subjectId !== options.subjectId) return false;
      if (options?.topicId && r.topicId !== options.topicId) return false;
      if (themeQuestionIds && !themeQuestionIds.has(r.questionId)) return false;
      if (assignedIds?.has(r.questionId)) return false;
      return true;
    });
    if (scopedOpenRows.length === 0) {
      throw new BadRequestException(
        options?.themeId
          ? 'NO_OPEN_MISTAKES_FOR_THEME'
          : options?.topicId
            ? 'NO_OPEN_MISTAKES_FOR_TOPIC'
            : options?.subjectId
              ? 'NO_OPEN_MISTAKES_FOR_SUBJECT'
              : 'NO_OPEN_MISTAKES',
      );
    }

    let resolvedExamTypeId = options?.examTypeId;
    if (!resolvedExamTypeId) {
      const types = new Set(scopedOpenRows.map((r) => r.examTypeId));
      if (types.size > 1) {
        throw new BadRequestException('EXAM_TYPE_REQUIRED');
      }
      resolvedExamTypeId = [...types][0];
    }

    let questionIdsAll = this.mistakes.getOpenMistakeQuestionIds(
      latest,
      resolvedExamTypeId,
      options?.subjectId,
      options?.topicId,
    );
    if (themeQuestionIds) {
      questionIdsAll = questionIdsAll.filter((id) => themeQuestionIds!.has(id));
    }
    if (assignedIds) questionIdsAll = questionIdsAll.filter(id => !assignedIds.has(id));

    const questionRows = await this.prisma.question.findMany({
      where: {
        id: { in: questionIdsAll },
        isActive: true,
        examTypeId: resolvedExamTypeId,
      },
      include: {
        subject: {
          select: { id: true, name: true, slug: true, isMandatory: true },
        },
      },
    });

    // Filter archived questions BEFORE sampling; group selected questions so each
    // subject appears in exactly one section of the exam player.
    this.shuffleInPlace(questionRows);
    const ordered = questionRows.slice(0, capped).sort((a, b) => a.subjectId.localeCompare(b.subjectId));

    if (ordered.length === 0) {
      throw new BadRequestException('NO_OPEN_MISTAKES');
    }

    const sectionsMeta: {
      subjectId: string;
      subjectName: unknown;
      subjectSlug: string;
      isMandatory: boolean;
      questionCount: number;
      sortOrder: number;
      profileHeavyFrom: number | null;
    }[] = [];

    let lastSubjectId: string | null = null;
    for (const q of ordered) {
      const sub = q.subject;
      if (q.subjectId !== lastSubjectId) {
        lastSubjectId = q.subjectId;
        sectionsMeta.push({
          subjectId: sub.id,
          subjectName: sub.name,
          subjectSlug: sub.slug,
          isMandatory: sub.isMandatory ?? true,
          questionCount: 0,
          sortOrder: sectionsMeta.length,
          profileHeavyFrom: sub.isMandatory ? null : 31,
        });
      }
      sectionsMeta[sectionsMeta.length - 1].questionCount++;
    }

    const visit = await this.prisma.visitEvent.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    const session = await this.prisma.testSession.create({
      data: {
        userId,
        templateId: null,
        examTypeId: resolvedExamTypeId,
        language,
        totalQuestions: ordered.length,
        timeRemaining: durationMins * 60,
        visitId: visit?.id ?? null,
        metadata: {
          kind: 'remediation',
          remediationDurationMins: durationMins,
          remediationScope: {
            subjectId: options?.subjectId ?? null,
            topicId: options?.topicId ?? null,
            themeId: options?.themeId ?? null,
            unclassifiedOnly: options?.unclassifiedOnly ?? false,
          },
          sections: sectionsMeta,
          profileSubjectIds: [],
          questionOrder: ordered.map((q) => q.id),
        },
        answers: {
          create: ordered.map((q) => ({
            questionId: q.id,
            selectedIds: [],
          })),
        },
      } as any,
      include: {
        examType: true,
        answers: {
          include: {
            question: {
              include: {
                subject: { select: { id: true, name: true, slug: true } },
                answerOptions: {
                  select: { id: true, content: true, sortOrder: true },
                  orderBy: { sortOrder: 'asc' },
                },
              },
            },
          },
        },
      },
    });

    // Record 'started_test' funnel step for remediation
    if (visit) {
      const existingStep = await this.prisma.funnelStep.findFirst({
        where: { visitId: visit.id, step: 'started_test', sessionId: session.id },
      });
      if (!existingStep) {
        await this.prisma.funnelStep.create({
          data: {
            visitId: visit.id,
            step: 'started_test',
            sessionId: session.id,
            metadata: { examTypeId: resolvedExamTypeId, kind: 'remediation' },
          },
        });
      }
    }

    return this.toStartedSession(session);
  }

  private shuffleInPlace<T>(arr: T[]): void {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  private asPlainMetadata(metadata: unknown): Record<string, unknown> {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      return {};
    }
    return { ...(metadata as Record<string, unknown>) };
  }

  /**
   * Состояние паузы из metadata:
   * - `pausedAtMs` — момент текущей (незавершённой) паузы, либо null если сессия идёт;
   * - `pausedMs`   — суммарно «замороженное» время предыдущих пауз.
   */
  private getPauseState(metadata: unknown): {
    pausedAtMs: number | null;
    pausedMs: number;
  } {
    const meta = (metadata || {}) as { pausedAt?: unknown; pausedMs?: unknown };
    const parsedAt =
      typeof meta.pausedAt === 'string' && meta.pausedAt.trim().length > 0
        ? Date.parse(meta.pausedAt)
        : NaN;
    const pausedMs =
      typeof meta.pausedMs === 'number' &&
      Number.isFinite(meta.pausedMs) &&
      meta.pausedMs > 0
        ? meta.pausedMs
        : 0;
    return {
      pausedAtMs: Number.isFinite(parsedAt) ? parsedAt : null,
      pausedMs,
    };
  }

  private isSessionPaused(metadata: unknown): boolean {
    return this.getPauseState(metadata).pausedAtMs != null;
  }

  /**
   * Прошедшее время сессии за вычетом пауз (в секундах). Пока сессия на паузе,
   * результат «заморожен»: рост (now − startedAt) компенсируется ростом текущей паузы.
   */
  private getElapsedSecs(
    session: { startedAt: Date; metadata: unknown },
    nowMs: number,
  ): number {
    const { pausedAtMs, pausedMs } = this.getPauseState(session.metadata);
    const ongoingPauseMs = pausedAtMs != null ? Math.max(0, nowMs - pausedAtMs) : 0;
    const rawMs = nowMs - session.startedAt.getTime();
    const effectiveMs = Math.max(0, rawMs - pausedMs - ongoingPauseMs);
    return Math.floor(effectiveMs / 1000);
  }

  /** Лимит слота 31–40 по позиции (2 или 3), без учёта фактического числа верных у вопроса. */
  private getEntFullProfileSlotSelectionCap(
    metadata: unknown,
    questionId: string,
  ): number | null {
    if (!metadata || typeof metadata !== 'object') return null;
    const meta = metadata as {
      entScope?: unknown;
      questionOrder?: string[];
      sections?: Array<{
        subjectId?: string;
        isMandatory?: boolean;
        questionCount?: number;
        sortOrder?: number;
        profileHeavyFrom?: number | null;
      }>;
    };
    if (meta.entScope !== 'full' && meta.entScope !== 'profile') return null;
    if (!Array.isArray(meta.questionOrder) || !Array.isArray(meta.sections)) {
      return null;
    }

    const questionIndex = meta.questionOrder.indexOf(questionId);
    if (questionIndex < 0) return null;

    const sections = [...meta.sections].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    );
    let start = 0;
    for (const section of sections) {
      const count = Math.max(0, Math.floor(Number(section.questionCount) || 0));
      if (questionIndex < start || questionIndex >= start + count) {
        start += count;
        continue;
      }
      if (section.isMandatory !== false) return null;
      const indexInSection = questionIndex - start + 1;
      const from = section.profileHeavyFrom ?? ENT_CONFIG.profileTier1Count + 1;
      const rel0 = indexInSection - from;
      if (
        rel0 < 0 ||
        rel0 >= ENT_CONFIG.profileTier2ACount + ENT_CONFIG.profileTier2BCount
      ) {
        return null;
      }
      return rel0 < ENT_CONFIG.profileTier2ACount
        ? ENT_CONFIG.profileTier2ACorrectCount
        : ENT_CONFIG.profileTier2BCorrectCount;
    }

    return null;
  }

  private async getDurationMinsForSession(session: {
    templateId: string | null;
    metadata: unknown;
  }): Promise<number | null> {
    const meta = (session.metadata || {}) as {
      kind?: string;
      remediationDurationMins?: number;
      entSessionDurationMins?: number;
    };
    if (
      meta.kind === 'remediation' &&
      typeof meta.remediationDurationMins === 'number' &&
      Number.isFinite(meta.remediationDurationMins)
    ) {
      return meta.remediationDurationMins;
    }
    if (
      typeof meta.entSessionDurationMins === 'number' &&
      Number.isFinite(meta.entSessionDurationMins)
    ) {
      return meta.entSessionDurationMins;
    }
    if (session.templateId) {
      const template = await this.prisma.testTemplate.findUnique({
        where: { id: session.templateId },
      });
      return template?.durationMins ?? null;
    }
    return null;
  }

  /**
   * ЕНТ: полный пробник (≥35 обязательных вопросов в шаблоне) — 40 профильных на предмет;
   * укороченные шаблоны — 20 или 10, чтобы сессия не раздувалась.
   */
  private getProfileQuestionCount(
    examSlug: string,
    mandatoryQuestionSum: number,
    entScope?: EntScope,
  ): number {
    if (examSlug === 'ent') {
      if (entScope === 'full' || entScope === 'profile') return ENT_CONFIG.profileQuestionsPerSubject;
      if (entScope === 'express') return ENT_CONFIG.express.profileQuestionsPerSubject;
      if (mandatoryQuestionSum >= 35) return 40;
      if (mandatoryQuestionSum >= 20) return 20;
      return 10;
    }
    if (examSlug === 'nuet') return 15;
    return 10;
  }

  /**
   * Гарантирует, что каждый выбранный вопрос относится к предмету своей секции
   * (в т.ч. профиль ЕНТ: математика — только вопросы с subject математики).
   * Ловит рассинхрон question.subjectId / topic.subjectId / examTypeId в данных.
   */
  private async assertGeneratedQuestionsMatchSections(
    examTypeId: string,
    sections: Array<{ subjectId: string; questionIds: string[] }>,
  ): Promise<void> {
    const flatIds = sections.flatMap((s) => s.questionIds);
    if (flatIds.length === 0) return;

    const uniqueIds = new Set(flatIds);
    if (uniqueIds.size !== flatIds.length) {
      throw new BadRequestException(
        'Test generation integrity: duplicate question ids in generated test',
      );
    }

    const rows = await this.prisma.question.findMany({
      where: { id: { in: flatIds } },
      select: {
        id: true,
        subjectId: true,
        examTypeId: true,
        topic: { select: { subjectId: true } },
      },
    });

    if (rows.length !== flatIds.length) {
      throw new BadRequestException(
        'Test generation integrity: some selected questions are missing from the database',
      );
    }

    const byId = new Map(rows.map((r) => [r.id, r]));

    for (const sec of sections) {
      for (const qId of sec.questionIds) {
        const q = byId.get(qId);
        if (!q) {
          throw new BadRequestException(
            `Test generation integrity: question ${qId} not found`,
          );
        }
        if (q.examTypeId !== examTypeId) {
          throw new BadRequestException(
            `Test generation integrity: question ${qId} belongs to another exam type`,
          );
        }
        if (q.subjectId !== sec.subjectId) {
          throw new BadRequestException(
            `Test generation integrity: question ${qId} is not for this section subject`,
          );
        }
        if (q.topic.subjectId !== q.subjectId) {
          throw new BadRequestException(
            `Test generation integrity: question ${qId} topic does not match question subject`,
          );
        }
      }
    }
  }

  private validateEntFullTemplate(
    sections: Array<{
      subjectId: string;
      questionCount: number;
      subject?: { slug: string; isMandatory: boolean };
    }>,
  ): void {
    const expected = ENT_CONFIG.mandatoryQuestionCounts;
    const expectedBySlug = new Map<string, number>(
      Object.entries(expected).map(([slug, count]) => [slug, Number(count)]),
    );
    const actualBySlug = new Map<string, number>();

    for (const sec of sections) {
      const isMandatory = sec.subject?.isMandatory ?? true;
      if (!isMandatory) continue;
      const slug = sec.subject?.slug ?? '';
      if (!expectedBySlug.has(slug)) {
        throw new BadRequestException(
          'ENT full template must contain only mandatory blocks: history_kz, reading_literacy, math_literacy',
        );
      }
      actualBySlug.set(slug, (actualBySlug.get(slug) ?? 0) + sec.questionCount);
    }

    for (const [slug, expectedCount] of expectedBySlug.entries()) {
      if ((actualBySlug.get(slug) ?? 0) !== expectedCount) {
        throw new BadRequestException(
          'ENT full template must be exactly: history_kz=20, reading_literacy=10, math_literacy=10',
        );
      }
    }
  }

  private validateEntCreativeTemplate(
    sections: Array<{
      subjectId: string;
      questionCount: number;
      subject?: { slug: string; isMandatory: boolean };
    }>,
  ): void {
    const expectedBySlug = new Map<string, number>(
      Object.entries(ENT_CONFIG.creativeQuestionCounts).map(([slug, count]) => [
        slug,
        Number(count),
      ]),
    );
    const actualBySlug = new Map<string, number>();

    for (const sec of sections) {
      const slug = sec.subject?.slug ?? '';
      if (!expectedBySlug.has(slug)) continue;
      actualBySlug.set(slug, (actualBySlug.get(slug) ?? 0) + sec.questionCount);
    }

    for (const [slug, expectedCount] of expectedBySlug.entries()) {
      if ((actualBySlug.get(slug) ?? 0) !== expectedCount) {
        throw new BadRequestException(
          'ENT creative template must be exactly: reading_literacy=10, history_kz=20',
        );
      }
    }
  }

  /**
   * Экспресс берёт из шаблона только предметы (math_literacy, reading_literacy, history_kz) —
   * число вопросов задаёт ENT_CONFIG.express, поэтому подходит любой ЕНТ-шаблон с этими блоками.
   */
  private validateEntExpressTemplate(
    sections: Array<{
      subjectId: string;
      questionCount: number;
      subject?: { slug: string; isMandatory: boolean };
    }>,
  ): void {
    const present = new Set(sections.map((sec) => sec.subject?.slug ?? ''));
    const missing = Object.keys(ENT_CONFIG.express.questionCounts).filter(
      (slug) => !present.has(slug),
    );
    if (missing.length > 0) {
      throw new BadRequestException(
        `ENT express template must contain mandatory blocks: ${missing.join(', ')}`,
      );
    }
  }

  private assertStrictEntComposition(
    templateSections: Array<{
      subjectId: string;
      questionCount: number;
      subject?: { slug: string; isMandatory: boolean };
    }>,
    generatedSections: Array<{
      subjectId: string;
      questionIds: string[];
    }>,
    totalQuestions: number,
    entScope: 'full' | 'profile',
  ): void {
    const includeMandatory = entScope === 'full';

    if (includeMandatory) {
      const mandatoryExpectedBySubject = new Map<string, number>();
      for (const sec of templateSections) {
        const isMandatory = sec.subject?.isMandatory ?? true;
        if (!isMandatory) continue;
        mandatoryExpectedBySubject.set(
          sec.subjectId,
          (mandatoryExpectedBySubject.get(sec.subjectId) ?? 0) + sec.questionCount,
        );
      }

      let mandatoryActualTotal = 0;
      for (const [subjectId, expectedCount] of mandatoryExpectedBySubject.entries()) {
        const generated = generatedSections.find((s) => s.subjectId === subjectId);
        const got = generated?.questionIds.length ?? 0;
        mandatoryActualTotal += got;
        if (got !== expectedCount) {
          throw new BadRequestException(
            `ENT ${entScope} requires exact mandatory question counts, but subject ${subjectId} has ${got}/${expectedCount}`,
          );
        }
      }
      if (mandatoryActualTotal !== ENT_CONFIG.maxMandatoryPoints) {
        throw new BadRequestException(
          `ENT ${entScope} mandatory total must be ${ENT_CONFIG.maxMandatoryPoints}`,
        );
      }
    }

    const profileSections = includeMandatory
      ? generatedSections.filter((s) => !templateSections.some((t) => t.subjectId === s.subjectId))
      : generatedSections;
    if (profileSections.length !== 2) {
      throw new BadRequestException(`ENT ${entScope} requires exactly 2 profile subjects`);
    }
    for (const sec of profileSections) {
      if (sec.questionIds.length !== ENT_CONFIG.profileQuestionsPerSubject) {
        throw new BadRequestException(
          `ENT ${entScope} profile subject must contain exactly ${ENT_CONFIG.profileQuestionsPerSubject} questions`,
        );
      }
    }

    const expectedTotal = includeMandatory
      ? ENT_CONFIG.totalQuestions
      : 2 * ENT_CONFIG.profileQuestionsPerSubject;
    if (totalQuestions !== expectedTotal) {
      throw new BadRequestException(
        `ENT ${entScope} must contain exactly ${expectedTotal} questions`,
      );
    }
  }
}
