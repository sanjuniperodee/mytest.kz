import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../src/database/prisma.service';
import { pickDailySet } from '../src/modules/study/domain/daily-set';
import { scheduleReviews } from '../src/modules/study/domain/review-schedule';
import { addDays, currentStreak, daysBetween, studyDay } from '../src/modules/study/domain/study-day';
import { StudyRepository } from '../src/modules/study/infrastructure/study.repository';
import { StudyService } from '../src/modules/study/study.service';
import { AccessService } from '../src/modules/subscriptions/access.service';
import { MistakesService } from '../src/modules/tests/mistakes.service';
import { TestSessionService } from '../src/modules/tests/test-session.service';
import { staticMonetization } from './helpers/monetization';

describe('study day', () => {
  it('turns over at midnight in Almaty (UTC+5)', () => {
    expect(studyDay(new Date('2026-12-26T18:59:00Z'))).toBe('2026-12-26');
    expect(studyDay(new Date('2026-12-26T19:01:00Z'))).toBe('2026-12-27');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-12-26', '2027-05-10')).toBe(135);
  });

  it('keeps the streak alive until today is over', () => {
    const days = ['2026-12-23', '2026-12-24', '2026-12-25'];
    expect(currentStreak(days, '2026-12-26')).toBe(3);
    expect(currentStreak([...days, '2026-12-26'], '2026-12-26')).toBe(4);
    expect(currentStreak(days, '2026-12-27')).toBe(0);
  });
});

describe('review schedule', () => {
  const outcome = (day: string, isCorrect: boolean) => ({ questionId: 'q', day, isCorrect });

  it('returns a mistake in 1, 3 and 7 days and then lets it go', () => {
    const history = [outcome('2026-12-01', false)];
    expect(scheduleReviews(history).get('q')).toBe('2026-12-02');
    history.push(outcome('2026-12-02', true));
    expect(scheduleReviews(history).get('q')).toBe('2026-12-05');
    history.push(outcome('2026-12-05', true));
    expect(scheduleReviews(history).get('q')).toBe('2026-12-12');
    history.push(outcome('2026-12-12', true));
    expect(scheduleReviews(history).has('q')).toBe(false);
  });

  it('starts over after a new mistake and ignores answers given too early', () => {
    const early = [outcome('2026-12-01', false), outcome('2026-12-01', true)];
    expect(scheduleReviews(early).get('q')).toBe('2026-12-02');
    const again = [outcome('2026-12-01', false), outcome('2026-12-02', true), outcome('2026-12-05', false)];
    expect(scheduleReviews(again).get('q')).toBe('2026-12-06');
  });

  it('never schedules a question that was always right', () => {
    expect(scheduleReviews([outcome('2026-12-01', true)]).size).toBe(0);
  });
});

describe('daily set', () => {
  const due = ['d1', 'd2', 'd3', 'd4', 'd5'];

  it('mixes reviews with new questions from different weak topics', () => {
    const picks = pickDailySet({ due, weakTopics: [['a1', 'a2'], ['b1']], fresh: ['f1', 'a1'] }, 5);
    expect(picks.map((p) => p.questionId)).toEqual(['d1', 'd2', 'd3', 'a1', 'b1']);
    expect(picks.map((p) => p.reason)).toEqual(['review', 'review', 'review', 'weak_topic', 'weak_topic']);
  });

  it('fills up with reviews when there is nothing new, without repeats', () => {
    const picks = pickDailySet({ due, weakTopics: [], fresh: ['d1'] }, 5);
    expect(picks.map((p) => p.questionId)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
  });
});

const url = process.env.EXAM_TEST_DATABASE_URL;

(url ? describe : describe.skip)('daily practice on PostgreSQL', () => {
  let db: PrismaService;
  let study: StudyService;
  let mistakes: MistakesService;
  const examTypeId = randomUUID();
  const history = randomUUID();
  const math = randomUUID();
  const physics = randomUUID();
  const chemistry = randomUUID();
  const day = (n: number) => new Date(Date.UTC(2026, 11, n, 6));

  const newUser = async (paid = false) => {
    const { id } = await db.user.create({ data: {} });
    if (paid) {
      await db.subscription.create({
        data: {
          userId: id,
          planType: 'premium',
          startsAt: new Date('2026-01-01'),
          expiresAt: new Date('2099-01-01'),
        },
      });
    }
    return id;
  };

  beforeAll(async () => {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('Isolated local database only');
    }
    process.env.DATABASE_URL = url;
    db = new PrismaService();
    await db.$connect();
    await db.$executeRaw`TRUNCATE exam_types, users CASCADE`;
    await db.examType.create({ data: { id: examTypeId, slug: 'ent', name: { ru: 'ЕНТ' } } });
    const subjects = { history_kz: history, math, physics, chemistry };
    for (const [slug, id] of Object.entries(subjects)) {
      const topicId = randomUUID();
      await db.subject.create({
        data: {
          id,
          examTypeId,
          slug,
          name: { ru: slug },
          isMandatory: slug === 'history_kz',
          topics: { create: { id: topicId, name: { ru: `тема ${slug}` } } },
        },
      });
      for (let i = 0; i < 25; i++) {
        await db.question.create({
          data: {
            examTypeId,
            subjectId: id,
            topicId,
            difficulty: 1,
            content: { ru: { text: `${slug} ${i}?` } },
            explanation: { ru: `разбор ${slug} ${i}` },
            metadata: { contentLocale: 'ru' },
            answerOptions: {
              create: [0, 1, 2, 3].map((o) => ({
                content: { ru: `вариант ${o}` },
                isCorrect: o === 0,
                sortOrder: o,
              })),
            },
          },
        });
      }
    }
    const monetization = staticMonetization();
    mistakes = new MistakesService(db);
    study = new StudyService(
      new StudyRepository(db),
      new AccessService(db, new ConfigService({}), monetization),
      monetization,
    );
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    await db.$executeRaw`TRUNCATE exam_types, users CASCADE`;
    await db.$disconnect();
  });

  const options = (questionId: string) => db.answerOption.findMany({ where: { questionId }, orderBy: { sortOrder: 'asc' } });

  it('gives a free student five questions without answers or explanations inside', async () => {
    const userId = await newUser();
    await study.updateProfile(userId, { profileSubjectIds: [math, physics] });
    const set = await study.openDaily(userId, 'ru', false);
    expect(set.items).toHaveLength(5);
    expect(set.canContinue).toBe(false);
    expect(JSON.stringify(set)).not.toContain('isCorrect');
    expect(JSON.stringify(set)).not.toContain('разбор');
    const subjects = new Set(set.items.map((item) => (item.question as { subjectId: string }).subjectId));
    expect(subjects.has(chemistry)).toBe(false);
    // Повторное открытие — та же подборка.
    expect((await study.openDaily(userId, 'ru', false)).sessionId).toBe(set.sessionId);
  });

  it('creates one set for two simultaneous requests', async () => {
    const userId = await newUser();
    const [a, b] = await Promise.all([
      study.openDaily(userId, 'ru', false),
      study.openDaily(userId, 'ru', false),
    ]);
    expect(a.sessionId).toBe(b.sessionId);
  });

  it('grades at once, keeps the first answer and brings the mistake back the next day', async () => {
    const userId = await newUser();
    const set = await study.openDaily(userId, 'ru', false);
    const questionId = (set.items[0].question as { id: string }).id;
    const [right, wrong] = await options(questionId);

    const result = await study.answer(userId, set.sessionId, questionId, [wrong.id]);
    expect(result).toMatchObject({ isCorrect: false, correctIds: [right.id] });
    expect(JSON.stringify(result.explanation)).toContain('разбор');
    expect(result.nextReviewOn).toBe(addDays(studyDay(new Date()), 1));

    const retry = await study.answer(userId, set.sessionId, questionId, [right.id]);
    expect(retry).toMatchObject({ isCorrect: false, selectedIds: [wrong.id] });

    expect((await mistakes.getSummary(userId)).openTotal).toBe(1);
    const tomorrow = new Date(Date.now() + 86_400_000);
    const next = await study.openDaily(userId, 'ru', false, tomorrow);
    expect(next.items[0]).toMatchObject({ reason: 'review', question: { id: questionId } });
  });

  it('stops a free student after one set and lets a paid one continue', async () => {
    const finish = async (userId: string) => {
      const set = await study.openDaily(userId, 'ru', false);
      for (const item of set.items) {
        const questionId = (item.question as { id: string }).id;
        await study.answer(userId, set.sessionId, questionId, [(await options(questionId))[0].id]);
      }
      return set;
    };
    const free = await newUser();
    await finish(free);
    await expect(study.openDaily(free, 'ru', true)).rejects.toMatchObject({
      response: { code: 'DAILY_PRACTICE_DONE' },
    });

    const paid = await newUser(true);
    const first = await finish(paid);
    expect(first.items).toHaveLength(10);
    const second = await study.openDaily(paid, 'ru', true);
    expect(second.sessionId).not.toBe(first.sessionId);
    const seen = new Set(first.items.map((item) => (item.question as { id: string }).id));
    expect(second.items.some((item) => seen.has((item.question as { id: string }).id))).toBe(false);
  });

  it("does not open someone else's set or accept foreign options", async () => {
    const userId = await newUser();
    const set = await study.openDaily(userId, 'ru', false);
    const questionId = (set.items[0].question as { id: string }).id;
    const [right] = await options(questionId);
    await expect(study.answer(await newUser(), set.sessionId, questionId, [right.id])).rejects.toThrow('not in this practice');
    await expect(study.answer(userId, set.sessionId, questionId, [randomUUID()])).rejects.toThrow('INVALID_SELECTION');
    await expect(study.answer(userId, set.sessionId, questionId, [])).rejects.toThrow('INVALID_SELECTION');
  });

  it('summarises the plan: exam date, streak, estimate from the express', async () => {
    const userId = await newUser();
    expect((await study.overview(userId, day(26))).score).toBeNull();
    await study.updateProfile(userId, { examDate: '2027-05-10' });
    const bank = await db.question.findMany({ where: { subjectId: history }, include: { answerOptions: true }, take: 8 });
    await db.testSession.create({
      data: {
        userId,
        examTypeId,
        language: 'ru',
        status: 'completed',
        totalQuestions: 8,
        rawScore: 4,
        maxScore: 32,
        finishedAt: day(25),
        metadata: { entScope: 'express', profileSubjectIds: [math, physics] },
        answers: {
          create: bank.map((question, i) => ({
            questionId: question.id,
            selectedIds: [question.answerOptions.find((o) => o.isCorrect === i < 4)!.id],
            isCorrect: i < 4,
            answeredAt: day(25),
          })),
        },
      },
    });
    const overview = await study.overview(userId, day(26));
    expect(overview).toMatchObject({
      day: '2026-12-26',
      daysLeft: 135,
      profile: { profileSubjectIds: [math, physics], examDate: '2027-05-10' },
      streak: { current: 1, doneToday: false },
      score: { value: 10, max: 140, estimated: true },
      daily: { questions: 5, answered: 0, dueReviews: 4 },
    });
  });

  it('is not a test: absent from history and paid attempts, but its answer closes the mistake', async () => {
    const userId = await newUser();
    const [question] = await db.question.findMany({ where: { subjectId: history }, include: { answerOptions: true }, take: 1 });
    const right = question.answerOptions.find((option) => option.isCorrect)!.id;
    const wrong = question.answerOptions.find((option) => !option.isCorrect)!.id;
    const ent = await db.testSession.create({
      data: {
        userId, examTypeId, language: 'ru', status: 'completed', totalQuestions: 1, finishedAt: day(20),
        answers: { create: { questionId: question.id, selectedIds: [wrong], isCorrect: false, answeredAt: day(20) } },
      },
    });
    await db.subscription.create({
      data: { userId, planType: 'basic', startsAt: day(1), expiresAt: new Date('2099-01-01'), planSnapshot: { attemptsLimit: 2 } },
    });
    const access = new AccessService(db, new ConfigService({}), staticMonetization());
    const remaining = async () =>
      (await access.getUserAccessByExam(userId)).find((exam) => exam.examSlug === 'ent')!.total.remaining;
    const before = await remaining();
    expect((await mistakes.getSubjectQuestions(userId, history)).items).toMatchObject([{ sessionId: ent.id }]);

    const set = await study.openDaily(userId, 'ru', false);
    await study.answer(userId, set.sessionId, question.id, [right]);

    expect(await remaining()).toBe(before);
    expect((await mistakes.getSubjectQuestions(userId, history)).items).toEqual([]);
    const sessions = new TestSessionService(db, {} as never, {} as never, mistakes, access);
    expect((await sessions.getSessions(userId)).items.map((session) => session.id)).toEqual([ent.id]);
    await expect(sessions.startEntRetakeSession(userId, set.sessionId)).rejects.toThrow('SOURCE_SESSION_NOT_FINISHED');
  });

  it('rejects a pair that ENT does not offer', async () => {
    const userId = await newUser();
    await expect(study.updateProfile(userId, { profileSubjectIds: [history, math] })).rejects.toThrow('INVALID_PROFILE_PAIR');
  });
});
