import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../src/database/prisma.service';
import { AccessService } from '../src/modules/subscriptions/access.service';
import { MistakesService } from '../src/modules/tests/mistakes.service';
import { TestGeneratorService } from '../src/modules/tests/test-generator.service';
import { TestScorerService } from '../src/modules/tests/test-scorer.service';
import { TestSessionService } from '../src/modules/tests/test-session.service';
import { QuestionRescoreService } from '../src/modules/questions/question-rescore.service';
import { QuestionsService } from '../src/modules/questions/questions.service';
import { staticMonetization } from './helpers/monetization';

/**
 * Целостность результата ученика на настоящем Postgres: правка вопроса, гонка ответов,
 * пропуски, первый экспресс. Нужна отдельная локальная база с миграциями:
 * EXAM_TEST_DATABASE_URL=postgresql://…@127.0.0.1/… npm run test:api -- exam-integrity
 */
const url = process.env.EXAM_TEST_DATABASE_URL;

(url ? describe : describe.skip)('exam integrity on PostgreSQL', () => {
  let db: PrismaService;
  let sessions: TestSessionService;
  let questions: QuestionsService;
  let mistakes: MistakesService;
  const examTypeId = randomUUID();
  const templateId = randomUUID();
  const subject = {
    history_kz: randomUUID(),
    reading_literacy: randomUUID(),
    math_literacy: randomUUID(),
    math: randomUUID(),
    physics: randomUUID(),
  };
  const mandatory = ['history_kz', 'reading_literacy', 'math_literacy'];
  const users: string[] = [];

  const newUser = async () => {
    const id = randomUUID();
    users.push(id);
    await db.user.create({ data: { id } });
    return id;
  };

  const addQuestions = async (
    slug: keyof typeof subject,
    count: number,
    shape: { options: number; correct: number; locale: 'ru' | 'kk' },
  ) => {
    const topic = await db.topic.create({
      data: { subjectId: subject[slug], name: { ru: slug, kk: slug } },
    });
    for (let i = 0; i < count; i++) {
      await db.question.create({
        data: {
          examTypeId,
          subjectId: subject[slug],
          topicId: topic.id,
          difficulty: 1,
          type: shape.correct > 1 ? 'multiple_choice' : 'single_choice',
          content: { ru: { text: `${slug} ${i}?` }, kk: { text: `${slug} ${i}?` } },
          metadata: { contentLocale: shape.locale },
          answerOptions: {
            create: Array.from({ length: shape.options }, (_, o) => ({
              content: { ru: `вариант ${o}`, kk: `вариант ${o}` },
              isCorrect: o < shape.correct,
              sortOrder: o,
            })),
          },
        },
      });
    }
  };

  /** Завершённый тест из `count` вопросов математики; ответ i задаёт `pick`. */
  const finished = async (userId: string, pick: (i: number) => 'right' | 'wrong' | 'blank') => {
    const bank = await db.question.findMany({
      where: { subjectId: subject.math, type: 'single_choice' },
      include: { answerOptions: true },
      orderBy: { id: 'asc' },
      take: 6,
    });
    const session = await db.testSession.create({
      data: {
        userId,
        examTypeId,
        language: 'ru',
        totalQuestions: bank.length,
        answers: {
          create: bank.map((question, i) => {
            const kind = pick(i);
            const option = question.answerOptions.find((o) => o.isCorrect === (kind === 'right'))!;
            return { questionId: question.id, selectedIds: kind === 'blank' ? [] : [option.id] };
          }),
        },
      },
    });
    await sessions.finishTest(session.id, userId);
    return { sessionId: session.id, bank };
  };

  /** База временная и только локальная (проверено в beforeAll) — чистим её целиком. */
  const wipe = () => db.$executeRaw`TRUNCATE exam_types, users CASCADE`;

  beforeAll(async () => {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('Isolated local database only');
    }
    process.env.DATABASE_URL = url;
    db = new PrismaService();
    await db.$connect();
    await wipe();
    await db.examType.create({ data: { id: examTypeId, slug: 'ent', name: { ru: 'ЕНТ' } } });
    for (const [slug, id] of Object.entries(subject)) {
      await db.subject.create({
        data: { id, examTypeId, slug, name: { ru: slug }, isMandatory: mandatory.includes(slug) },
      });
    }
    await db.testTemplate.create({
      data: {
        id: templateId,
        examTypeId,
        name: { ru: 'ЕНТ' },
        durationMins: 240,
        sections: {
          create: [
            { subjectId: subject.history_kz, questionCount: 20, sortOrder: 0 },
            { subjectId: subject.reading_literacy, questionCount: 10, sortOrder: 1 },
            { subjectId: subject.math_literacy, questionCount: 10, sortOrder: 2 },
          ],
        },
      },
    });
    for (const slug of Object.keys(subject) as Array<keyof typeof subject>) {
      await addQuestions(slug, 34, { options: 4, correct: 1, locale: 'ru' });
    }
    for (const slug of ['math', 'physics'] as const) {
      await addQuestions(slug, 5, { options: 6, correct: 3, locale: 'ru' });
      await addQuestions(slug, 40, { options: 4, correct: 1, locale: 'kk' });
      await addQuestions(slug, 6, { options: 8, correct: 2, locale: 'kk' });
      await addQuestions(slug, 6, { options: 6, correct: 3, locale: 'kk' });
      // На один вопрос меньше, чем нужно полному ЕНТ (5): русский банк «тонкий».
      await addQuestions(slug, 4, { options: 8, correct: 2, locale: 'ru' });
    }

    const access = new AccessService(
      db,
      new ConfigService({ SUBSCRIPTION_ENGINE_MODE: 'V2' }),
      staticMonetization(),
    );
    mistakes = new MistakesService(db);
    questions = new QuestionsService(db);
    sessions = new TestSessionService(
      db,
      new TestGeneratorService(db),
      new TestScorerService(db),
      mistakes,
      access,
    );
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    await wipe();
    await db.$disconnect();
  });

  describe('editing a question', () => {
    const optionsPayload = (
      options: Array<{ id: string; content: unknown; isCorrect: boolean; sortOrder: number }>,
      withIds: boolean,
    ) =>
      options
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(({ id, content, isCorrect, sortOrder }) => ({
          ...(withIds ? { id } : {}),
          content: content as object,
          isCorrect,
          sortOrder,
        }));

    it.each([true, false])('keeps past results when saved unchanged (ids sent: %s)', async (withIds) => {
      const userId = await newUser();
      const { sessionId, bank } = await finished(userId, (i) => (i < 4 ? 'right' : 'wrong'));
      const before = await sessions.getReview(sessionId, userId);

      await questions.updateFull(bank[0].id, {
        answerOptions: optionsPayload(bank[0].answerOptions, withIds),
      });

      const after = await sessions.getReview(sessionId, userId);
      expect(before.correctCount).toBe(4);
      expect(after.correctCount).toBe(4);
      expect(after.rawScore).toBe(before.rawScore);
    });

    it('fixes a typo in place, adds and removes options', async () => {
      const userId = await newUser();
      const { sessionId, bank } = await finished(userId, () => 'right');
      const sorted = optionsPayload(bank[1].answerOptions, true);
      const updated = await questions.updateFull(bank[1].id, {
        answerOptions: [
          { ...sorted[0], content: { ru: 'без опечатки' } },
          sorted[1],
          sorted[2],
          { content: { ru: 'новый' }, isCorrect: false, sortOrder: 3 },
        ],
      });
      expect(updated.answerOptions.map((o) => o.id).slice(0, 3)).toEqual(
        sorted.slice(0, 3).map((o) => (o as { id: string }).id),
      );
      expect(updated.answerOptions).toHaveLength(4);
      expect(updated.answerOptions[0].content).toEqual({ ru: 'без опечатки' });
      expect((await sessions.getReview(sessionId, userId)).correctCount).toBe(6);
    });

    it('shows the saved score for tests whose options were already lost', async () => {
      const userId = await newUser();
      const { sessionId, bank } = await finished(userId, (i) => (i < 3 ? 'right' : 'wrong'));
      // Так выглядят данные, испорченные прежним «удалить и создать заново».
      await db.testAnswer.updateMany({
        where: { sessionId, questionId: bank[0].id },
        data: { selectedIds: [randomUUID()] },
      });
      const review = await sessions.getReview(sessionId, userId);
      expect(review.correctCount).toBe(3);
      expect(review.rawScore).toBe(3);
      const answer = review.answers.find((a: { questionId: string }) => a.questionId === bank[0].id);
      expect(answer).toMatchObject({ isCorrect: true, reviewStatus: 'correct', earnedPoints: 1 });
    });
  });

  it('keeps the saved score when a question of the test was deleted from the bank', async () => {
    const userId = await newUser();
    const { sessionId, bank } = await finished(userId, (i) => (i < 5 ? 'right' : 'wrong'));
    // Удаление вопроса из банка стирает и его ответ (onDelete: Cascade).
    await db.testAnswer.deleteMany({ where: { sessionId, questionId: bank[0].id } });

    const review = await sessions.getReview(sessionId, userId);
    expect(review).toMatchObject({ correctCount: 5, rawScore: 5, maxScore: 6 });

    const admin = await newUser();
    const rescore = new QuestionRescoreService(db, new TestScorerService(db));
    expect(await rescore.rescore(bank[1].id, admin)).toMatchObject({ updated: 0 });
    expect(await db.testSession.findUnique({ where: { id: sessionId } })).toMatchObject({ rawScore: 5, maxScore: 6 });
  });

  it('saves every answer when they arrive at once', async () => {
    const userId = await newUser();
    const bank = await db.question.findMany({
      where: { subjectId: subject.math },
      include: { answerOptions: true },
      take: 12,
    });
    const session = await db.testSession.create({
      data: {
        userId,
        examTypeId,
        language: 'ru',
        totalQuestions: bank.length,
        answers: { create: bank.map((q) => ({ questionId: q.id, selectedIds: [] })) },
      },
    });
    const results = await Promise.allSettled(
      bank.map((q) => sessions.submitAnswer(session.id, userId, q.id, [q.answerOptions[0].id])),
    );
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    const stored = await db.testAnswer.findMany({ where: { sessionId: session.id } });
    expect(stored.filter((a) => a.selectedIds.length === 1)).toHaveLength(bank.length);
  });

  it('keeps the longest time per question, so a resent answer never doubles or shortens it', async () => {
    const userId = await newUser();
    const question = await db.question.findFirstOrThrow({
      where: { subjectId: subject.math },
      include: { answerOptions: true },
    });
    const session = await db.testSession.create({
      data: {
        userId,
        examTypeId,
        language: 'ru',
        totalQuestions: 1,
        answers: { create: [{ questionId: question.id, selectedIds: [] }] },
      },
    });
    const answer = (secs?: number) =>
      sessions.submitAnswer(session.id, userId, question.id, [question.answerOptions[0].id], secs);
    const stored = async () =>
      (await db.testAnswer.findFirstOrThrow({ where: { sessionId: session.id } })).timeSpentSecs;

    await answer();
    expect(await stored()).toBeNull();
    await answer(40);
    await answer(40);
    expect(await stored()).toBe(40);
    await answer(5);
    await answer();
    expect(await stored()).toBe(40);
    await answer(65);
    expect(await stored()).toBe(65);
    await answer(1e9);
    expect(await stored()).toBe(86_400);
  });

  it('never accepts an answer after the test is finished', async () => {
    const userId = await newUser();
    const { sessionId, bank } = await finished(userId, () => 'right');
    await expect(
      sessions.submitAnswer(sessionId, userId, bank[0].id, [bank[0].answerOptions[0].id]),
    ).rejects.toThrow('Session not available');
  });

  it('does not count skipped questions as mistakes', async () => {
    const userId = await newUser();
    await finished(userId, (i) => (i < 2 ? 'right' : i < 4 ? 'wrong' : 'blank'));
    expect((await mistakes.getSummary(userId)).openTotal).toBe(2);
    const detail = await mistakes.getSubjectDetail(userId, subject.math, examTypeId);
    expect(detail.openTotal).toBe(2);
    const { items } = await mistakes.getSubjectQuestions(userId, subject.math);
    expect(items).toHaveLength(2);
  });

  it('gives the first express for free and keeps the full attempt', async () => {
    const userId = await newUser();
    const start = (scope: 'express' | 'full') =>
      sessions.startTest(userId, templateId, 'kk', [subject.math, subject.physics], scope);
    // Обязательные предметы в этом банке только русские — берём их с запасным языком.
    await start('express');
    const full = await start('full');
    expect(full.totalQuestions).toBe(120);
    await expect(start('express')).rejects.toMatchObject({
      response: { code: 'DAILY_LIMIT_REACHED' },
    });
  });

  it('does not treat an exam that is open to everyone as a paid plan (LEGACY mode)', async () => {
    await db.examType.create({ data: { slug: 'nis', name: { ru: 'НИШ' } } });
    const access = new AccessService(db, new ConfigService({}), staticMonetization());
    const byExam = await access.getUserAccessByExam(await newUser());
    expect(byExam.map((exam) => [exam.examSlug, exam.hasAccess, exam.hasPaidTier]).sort()).toEqual([
      ['ent', true, false],
      ['nis', true, false],
    ]);
  });

  it('tops up a thin Russian bank instead of switching the whole subject to Kazakh', async () => {
    const userId = await newUser();
    const session = await sessions.startTest(
      userId,
      templateId,
      'ru',
      [subject.math, subject.physics],
      'full',
    );
    const locales = await db.question.findMany({
      where: { testAnswers: { some: { sessionId: session.id } }, subjectId: subject.math },
      select: { metadata: true },
    });
    const kk = locales.filter((q) => (q.metadata as { contentLocale: string }).contentLocale === 'kk');
    expect(locales).toHaveLength(40);
    expect(kk).toHaveLength(1);
  });
});
