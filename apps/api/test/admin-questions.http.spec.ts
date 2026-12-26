import { randomUUID } from 'crypto';
import { PrismaService } from '../src/database/prisma.service';
import { guessChance, suspicionOf } from '../src/modules/questions/domain/suspicious-question';
import { QuestionQualityService } from '../src/modules/questions/question-quality.service';
import { QuestionRescoreService } from '../src/modules/questions/question-rescore.service';
import { QuestionsService } from '../src/modules/questions/questions.service';
import { TestScorerService } from '../src/modules/tests/test-scorer.service';

describe('suspicious question rules', () => {
  const single = (picks: number[], appeals = 0) => ({
    type: 'single_choice',
    answered: picks.reduce((sum, n) => sum + n, 0),
    correct: picks[0],
    appeals,
    options: picks.map((count, i) => ({ id: String(i), isCorrect: i === 0, count })),
  });

  it('knows the chance of a blind guess', () => {
    expect(guessChance('single_choice', 4, 1)).toBe(0.25);
    expect(guessChance('multiple_choice', 6, 3)).toBeCloseTo(1 / 20);
    expect(guessChance('multiple_choice', 8, 2)).toBeCloseTo(1 / 28);
  });

  it('leaves an ordinary hard question alone', () => {
    expect(suspicionOf(single([10, 9, 9, 8])).reasons).toEqual([]);
  });

  it('flags results below a blind guess and a wrong option chosen 1.5 times as often', () => {
    expect(suspicionOf(single([4, 6, 5, 5])).reasons).toEqual([
      'below_guess',
      'wrong_option_preferred',
    ]);
    expect(suspicionOf(single([8, 12, 0, 0])).reasons).toEqual(['wrong_option_preferred']);
    expect(suspicionOf(single([9, 13, 0, 0])).reasons).toEqual([]);
  });

  it('does not judge answers before there are 20 of them, but listens to appeals', () => {
    expect(suspicionOf(single([0, 19, 0, 0])).reasons).toEqual([]);
    expect(suspicionOf(single([3, 0, 0, 0], 2)).reasons).toEqual(['appeals']);
  });

  it('ranks a clearly wrong key above a borderline one', () => {
    expect(suspicionOf(single([1, 30, 2, 2])).severity).toBeGreaterThan(
      suspicionOf(single([8, 12, 0, 0])).severity,
    );
  });
});

/** Отдельная локальная база с миграциями — см. exam-integrity.http.spec.ts. */
const url = process.env.EXAM_TEST_DATABASE_URL;

(url ? describe : describe.skip)('admin question tools on PostgreSQL', () => {
  let db: PrismaService;
  let questions: QuestionsService;
  let rescore: QuestionRescoreService;
  let quality: QuestionQualityService;
  const examTypeId = randomUUID();
  const subjectId = randomUUID();
  const otherSubjectId = randomUUID();
  const topicId = randomUUID();
  const adminId = randomUUID();

  const wipe = () => db.$executeRaw`TRUNCATE exam_types, users CASCADE`;

  const newUser = async () => (await db.user.create({ data: { id: randomUUID() } })).id;

  const newQuestion = (options = 4, correct = 1) =>
    db.question.create({
      data: {
        examTypeId,
        subjectId,
        topicId,
        difficulty: 1,
        type: correct > 1 ? 'multiple_choice' : 'single_choice',
        content: { ru: { text: `вопрос ${randomUUID()}` } },
        answerOptions: {
          create: Array.from({ length: options }, (_, i) => ({
            content: { ru: `вариант ${i}` },
            isCorrect: i < correct,
            sortOrder: i,
          })),
        },
      },
      include: { answerOptions: { orderBy: { sortOrder: 'asc' } } },
    });
  type Q = Awaited<ReturnType<typeof newQuestion>>;

  /** Сессия с ответами: у каждого вопроса — номера выбранных вариантов. */
  const session = async (
    answers: Array<{ question: Q; picks: number[] }>,
    status = 'completed',
  ) => {
    const created = await db.testSession.create({
      data: {
        userId: await newUser(),
        examTypeId,
        language: 'ru',
        status,
        finishedAt: new Date(),
        totalQuestions: answers.length,
        answers: {
          create: answers.map(({ question, picks }) => ({
            questionId: question.id,
            selectedIds: picks.map((i) => question.answerOptions[i].id),
            answeredAt: picks.length ? new Date() : null,
          })),
        },
      },
    });
    const scorer = new TestScorerService(db);
    const score = await scorer.calculateScore(created.id);
    if (status === 'practice') return created.id;
    await db.testSession.update({
      where: { id: created.id },
      data: {
        correctCount: score.correctCount,
        rawScore: score.rawScore,
        maxScore: score.maxScore,
        score: score.score,
      },
    });
    return created.id;
  };

  const optionsWithKey = (question: Q, correctIndex: number) =>
    question.answerOptions.map((option, i) => ({
      id: option.id,
      content: option.content as object,
      isCorrect: i === correctIndex,
      sortOrder: option.sortOrder,
    }));

  beforeAll(async () => {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('Isolated local database only');
    }
    process.env.DATABASE_URL = url;
    db = new PrismaService();
    await db.$connect();
    questions = new QuestionsService(db);
    rescore = new QuestionRescoreService(db, new TestScorerService(db));
    quality = new QuestionQualityService(db);
  });

  beforeEach(async () => {
    await wipe();
    await db.user.create({ data: { id: adminId, isAdmin: true, firstName: 'Админ' } });
    await db.examType.create({ data: { id: examTypeId, slug: 'ent', name: { ru: 'ЕНТ' } } });
    for (const id of [subjectId, otherSubjectId]) {
      await db.subject.create({ data: { id, examTypeId, slug: id.slice(0, 8), name: { ru: 'Предмет' } } });
    }
    await db.topic.create({ data: { id: topicId, subjectId, name: { ru: 'Тема' } } });
  });

  afterAll(async () => {
    if (!db) return;
    await wipe();
    await db.$disconnect();
  });

  describe('rescore', () => {
    it('recomputes saved scores after the key is corrected, once', async () => {
      const [wrongKey, other] = [await newQuestion(), await newQuestion()];
      const unlucky = await session([
        { question: wrongKey, picks: [1] },
        { question: other, picks: [0] },
      ]);
      const lucky = await session([
        { question: wrongKey, picks: [0] },
        { question: other, picks: [] },
      ], 'timed_out');
      const unaffected = await session([{ question: wrongKey, picks: [2] }]);
      const elsewhere = await session([{ question: other, picks: [1] }]);
      await questions.updateFull(wrongKey.id, { answerOptions: optionsWithKey(wrongKey, 1) }, adminId);

      const before = await db.testSession.findMany({ orderBy: { id: 'asc' } });
      expect(await rescore.rescore(wrongKey.id, adminId, { dryRun: true })).toMatchObject({
        dryRun: true,
        checked: 3,
        updated: 2,
        skipped: 0,
      });
      expect(await db.testSession.findMany({ orderBy: { id: 'asc' } })).toEqual(before);

      expect(await rescore.rescore(wrongKey.id, adminId)).toMatchObject({
        checked: 3,
        updated: 2,
        skipped: 0,
      });
      const stored = async (id: string) => {
        const row = await db.testSession.findUniqueOrThrow({ where: { id } });
        return [row.correctCount, row.rawScore, row.maxScore, Number(row.score)];
      };
      expect(await stored(unlucky)).toEqual([2, 2, 2, 100]);
      expect(await stored(lucky)).toEqual([0, 0, 2, 0]);
      expect(await stored(unaffected)).toEqual([0, 0, 1, 0]);
      expect(await stored(elsewhere)).toEqual([0, 0, 1, 0]);
      const answer = await db.testAnswer.findFirstOrThrow({
        where: { sessionId: unlucky, questionId: wrongKey.id },
      });
      expect(answer.isCorrect).toBe(true);

      expect(await rescore.rescore(wrongKey.id, adminId)).toMatchObject({ checked: 3, updated: 0 });
    });

    it('does not touch tests whose chosen options were lost earlier', async () => {
      const question = await newQuestion();
      const damaged = await session([{ question, picks: [0] }]);
      await db.testAnswer.updateMany({
        where: { sessionId: damaged },
        data: { selectedIds: [randomUUID()] },
      });
      await questions.updateFull(question.id, { answerOptions: optionsWithKey(question, 1) }, adminId);
      expect(await rescore.rescore(question.id, adminId)).toMatchObject({
        checked: 1,
        updated: 0,
        skipped: 1,
      });
      const row = await db.testSession.findUniqueOrThrow({ where: { id: damaged } });
      expect([row.correctCount, row.rawScore]).toEqual([1, 1]);
    });

    it('keeps the result when only some of the chosen options are gone', async () => {
      const question = await newQuestion(6, 2);
      const sessionId = await session([{ question, picks: [0, 1] }]);
      await db.answerOption.delete({ where: { id: question.answerOptions[1].id } });
      expect(await rescore.rescore(question.id, adminId)).toMatchObject({
        checked: 1,
        updated: 0,
        skipped: 1,
      });
      const row = await db.testSession.findUniqueOrThrow({ where: { id: sessionId } });
      expect([row.correctCount, row.rawScore]).toEqual([1, 1]);
    });

    it('fixes daily practice answers without giving the practice a score', async () => {
      const question = await newQuestion();
      const practice = await session([{ question, picks: [1] }], 'practice');
      const running = await session([{ question, picks: [1] }], 'in_progress');
      await questions.updateFull(question.id, { answerOptions: optionsWithKey(question, 1) }, adminId);
      expect(await rescore.rescore(question.id, adminId, { dryRun: true })).toMatchObject({
        checked: 0,
        practiceAnswers: 1,
      });
      expect(await rescore.rescore(question.id, adminId)).toMatchObject({
        checked: 0,
        practiceAnswers: 1,
      });
      const correctness = async (sessionId: string) =>
        (await db.testAnswer.findFirstOrThrow({ where: { sessionId } })).isCorrect;
      expect(await correctness(practice)).toBe(true);
      expect(await correctness(running)).toBe(false);
      expect((await db.testSession.findUniqueOrThrow({ where: { id: practice } })).score).toBeNull();
    });

    it('goes through every batch', async () => {
      const question = await newQuestion();
      for (let i = 0; i < 60; i++) await session([{ question, picks: [1] }]);
      await questions.updateFull(question.id, { answerOptions: optionsWithKey(question, 1) }, adminId);
      expect(await rescore.rescore(question.id, adminId)).toMatchObject({ checked: 60, updated: 60 });
    });

    it('refuses an unknown question', async () => {
      await expect(rescore.rescore(randomUUID(), adminId)).rejects.toThrow('Question not found');
    });
  });

  describe('suspicious questions', () => {
    const answer = async (question: Q, counts: number[], status = 'completed') => {
      for (const [i, count] of counts.entries()) {
        for (let n = 0; n < count; n++) await session([{ question, picks: [i] }], status);
      }
    };
    const appeal = async (question: Q) => {
      const sessionId = await session([{ question, picks: [0] }]);
      const { userId } = await db.testSession.findUniqueOrThrow({ where: { id: sessionId } });
      await db.questionAppeal.create({
        data: { userId, sessionId, questionId: question.id, examTypeId, subjectId, reason: 'incorrect_answer', message: 'ключ' },
      });
    };

    it('lists wrong keys first, with how often each option was chosen', async () => {
      const [wrongKey, fine, borderline, appealed, archived] = [
        await newQuestion(), await newQuestion(), await newQuestion(), await newQuestion(), await newQuestion(),
      ];
      await answer(wrongKey, [1, 12, 1, 0]);
      await answer(wrongKey, [0, 6, 0, 0], 'practice');
      await answer(fine, [15, 5, 0, 0]);
      await answer(borderline, [8, 12, 0, 0]);
      await appeal(appealed);
      await appeal(appealed);
      await answer(archived, [0, 20, 0, 0]);
      await questions.delete(archived.id, adminId);
      // Не ответы: пропуск, незавершённый тест и вариант, которого больше нет.
      await session([{ question: fine, picks: [] }]);
      await answer(fine, [0, 9, 0, 0], 'in_progress');
      const lost = await session([{ question: fine, picks: [1] }]);
      await db.testAnswer.updateMany({ where: { sessionId: lost }, data: { selectedIds: [randomUUID()] } });

      const { items, total } = await quality.suspicious({});
      expect(total).toBe(3);
      expect(items[0]).toMatchObject({
        id: wrongKey.id,
        answered: 20,
        correct: 1,
        accuracy: 0.05,
        guessChance: 0.25,
        reasons: ['below_guess', 'wrong_option_preferred'],
      });
      expect(items[0].options.map((option) => option.count)).toEqual([1, 18, 1, 0]);
      expect(items[0].options[0]).toMatchObject({ isCorrect: true, share: 0.05 });
      expect(items.map((item) => item.id).sort()).toEqual(
        [wrongKey.id, borderline.id, appealed.id].sort(),
      );
      expect(items.find((item) => item.id === appealed.id)).toMatchObject({
        appeals: 2,
        reasons: ['appeals'],
      });
    });

    it('lists a question whose AI explanation did not help two students, until it is edited', async () => {
      const [bad, once] = [await newQuestion(), await newQuestion()];
      const rate = async (questionId: string, userId: string, helpful: 'yes' | 'no') =>
        db.visitEvent.create({
          data: {
            visitorId: userId,
            userId,
            landingPath: '/dashboard/mistakes',
            funnelSteps: { create: { step: 'ai_explanation_rated', metadata: { questionId, helpful } } },
          },
        });
      const [first, second] = [await newUser(), await newUser()];
      await rate(bad.id, first, 'no');
      await rate(bad.id, second, 'no');
      await rate(once.id, first, 'no');
      await rate(once.id, first, 'no');
      await rate(once.id, second, 'yes');

      const { items } = await quality.suspicious({});
      expect(items.map((item) => item.id)).toEqual([bad.id]);
      expect(items[0]).toMatchObject({ aiUnhelpful: 2, reasons: ['ai_unhelpful'] });

      await questions.updateFull(bad.id, { answerOptions: optionsWithKey(bad, 1) }, adminId);
      expect((await quality.suspicious({})).total).toBe(0);
    });

    it('judges by the current key, so a corrected question leaves the list', async () => {
      const question = await newQuestion();
      await answer(question, [2, 18, 0, 0]);
      expect((await quality.suspicious({})).total).toBe(1);
      await questions.updateFull(question.id, { answerOptions: optionsWithKey(question, 1) }, adminId);
      expect((await quality.suspicious({})).total).toBe(0);
    });

    it('pages and filters by subject', async () => {
      for (let i = 0; i < 3; i++) await answer(await newQuestion(), [0, 20, 0, 0]);
      const second = await quality.suspicious({ page: 2, limit: 2 });
      expect(second).toMatchObject({ total: 3, page: 2, limit: 2 });
      expect(second.items).toHaveLength(1);
      expect((await quality.suspicious({ subjectId: otherSubjectId })).total).toBe(0);
    });
  });

  describe('history and archive', () => {
    it('writes who changed what, and nothing when nothing changed', async () => {
      const created = await questions.create(
        {
          topicId,
          subjectId,
          examTypeId,
          difficulty: 2,
          type: 'single_choice',
          content: { ru: { text: 'Сколько?' } },
          answerOptions: [
            { content: { ru: '1' }, isCorrect: true, sortOrder: 0 },
            { content: { ru: '2' }, isCorrect: false, sortOrder: 1 },
          ],
        },
        adminId,
      );
      await questions.updateFull(created.id, { difficulty: 2, content: { ru: { text: 'Сколько?' } } }, adminId);
      await questions.updateFull(created.id, { difficulty: 4 }, adminId);
      const swapped = created.answerOptions.map((option) => ({
        id: option.id,
        content: option.content as object,
        isCorrect: !option.isCorrect,
        sortOrder: option.sortOrder,
      }));
      await questions.updateFull(created.id, { answerOptions: swapped }, adminId);
      await questions.delete(created.id, adminId);
      await questions.updateFull(created.id, { isActive: true }, adminId);
      await rescore.rescore(created.id, adminId);

      const history = await questions.history(created.id);
      expect(history.map((entry) => entry.action)).toEqual([
        'question.rescored',
        'question.restored',
        'question.archived',
        'question.updated',
        'question.updated',
        'question.created',
      ]);
      expect(history[4]).toMatchObject({
        actor: { id: adminId, name: 'Админ' },
        before: { difficulty: 2 },
        after: { difficulty: 4 },
      });
      const correctBefore = (history[3].before as { answerOptions: Array<{ isCorrect: boolean }> }).answerOptions;
      expect(correctBefore.map((option) => option.isCorrect)).toEqual([true, false]);
      expect(Object.keys(history[3].after as object)).toEqual(['answerOptions']);
    });

    it('shows archived questions only when asked and restores them', async () => {
      const question = await newQuestion();
      await questions.delete(question.id, adminId);
      expect((await questions.findMany({})).total).toBe(0);
      expect((await questions.findMany({ id: question.id })).items[0].isActive).toBe(false);
      expect((await questions.findMany({ status: 'archived' })).items[0].id).toBe(question.id);
      await questions.updateFull(question.id, { isActive: true }, adminId);
      expect((await questions.findMany({ status: 'archived' })).total).toBe(0);
      expect((await questions.findMany({})).total).toBe(1);
    });

    it('does not let several right options hide behind «one answer»', async () => {
      const question = await newQuestion(6, 3);
      await expect(
        questions.updateFull(question.id, { type: 'single_choice' }, adminId),
      ).rejects.toThrow('SINGLE_CHOICE_REQUIRES_EXACTLY_ONE_CORRECT_ANSWER');
    });
  });
});
