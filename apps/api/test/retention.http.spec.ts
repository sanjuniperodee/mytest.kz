import { randomUUID } from 'crypto';
import { PrismaService } from '../src/database/prisma.service';
import { GrowthAnalyticsService } from '../src/modules/analytics/growth-analytics.service';

const url = process.env.EXAM_TEST_DATABASE_URL;

(url ? describe : describe.skip)('retention report on PostgreSQL', () => {
  let db: PrismaService;
  const examTypeId = randomUUID();
  const questionIds = [randomUUID(), randomUUID()];
  /** Суббота, 15:00 в Алматы: текущая неделя начинается в понедельник 21 декабря. */
  const now = new Date('2026-12-26T10:00:00Z');
  const wipe = () => db.$executeRaw`TRUNCATE exam_types, users CASCADE`;
  const report = (weeks = 3) => new GrowthAnalyticsService(db).retention(weeks, now);

  const user = async (createdAt: string, isAdmin = false) =>
    (await db.user.create({ data: { id: randomUUID(), createdAt: new Date(createdAt), isAdmin } })).id;

  const session = (userId: string, startedAt: string, status: string, answeredAt: (string | null)[] = []) =>
    db.testSession.create({
      data: {
        userId,
        examTypeId,
        language: 'ru',
        status,
        totalQuestions: 2,
        startedAt: new Date(startedAt),
        answers: {
          create: answeredAt.map((at, i) => ({
            questionId: questionIds[i],
            selectedIds: [],
            answeredAt: at ? new Date(at) : null,
          })),
        },
      },
    });

  const order = (userId: string, status: 'paid' | 'pending', amount: number) =>
    db.paymentOrder.create({
      data: {
        userId,
        planCode: 'week',
        amount,
        status,
        providerOrderId: randomUUID(),
        paidAt: status === 'paid' ? new Date('2026-12-25T00:00:00Z') : null,
      },
    });

  const event = async (userId: string, step: string, feature: string, at: string) => {
    await db.visitEvent.create({
      data: {
        visitorId: randomUUID(),
        userId,
        landingPath: '/',
        funnelSteps: { create: { step, timestamp: new Date(at), metadata: { feature } } },
      },
    });
  };

  beforeAll(async () => {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('Isolated local database only');
    }
    process.env.DATABASE_URL = url;
    db = new PrismaService();
    await db.$connect();
  });

  beforeEach(async () => {
    await wipe();
    await db.examType.create({ data: { id: examTypeId, slug: 'ent', name: { ru: 'ЕНТ' } } });
    const subject = await db.subject.create({ data: { examTypeId, slug: 'math', name: { ru: 'Математика' } } });
    const topic = await db.topic.create({ data: { subjectId: subject.id, name: { ru: 'Тема' } } });
    for (const id of questionIds) {
      await db.question.create({
        data: { id, examTypeId, subjectId: subject.id, topicId: topic.id, difficulty: 1, content: { ru: { text: '?' } } },
      });
    }
  });

  afterAll(async () => {
    if (!db) return;
    await wipe();
    await db.$disconnect();
  });

  it('counts an Almaty week cohort and never treats daily practice as a test', async () => {
    // 6 декабря 19:00 UTC — уже понедельник 7 декабря в Алматы.
    const active = await user('2026-12-06T19:00:00Z');
    const practiceOnly = await user('2026-12-08T05:00:00Z');
    const openedOnly = await user('2026-12-09T05:00:00Z');
    await user('2026-12-06T18:59:00Z'); // предыдущая неделя, в отчёт из трёх недель не входит
    const admin = await user('2026-12-08T05:00:00Z', true);

    // День 1 по календарю Алматы: регистрация 7-го, тест 8-го в 00:30.
    await session(active, '2026-12-07T19:30:00Z', 'completed');
    await session(active, '2026-12-09T05:00:00Z', 'timed_out');
    await session(practiceOnly, '2026-12-08T05:30:00Z', 'practice', ['2026-12-15T05:00:00Z', null]);
    await session(openedOnly, '2026-12-10T05:00:00Z', 'practice', [null]);
    await session(admin, '2026-12-09T05:00:00Z', 'completed');
    await order(active, 'paid', 990);
    await order(active, 'paid', 1990);
    await order(practiceOnly, 'pending', 990);
    await order(openedOnly, 'paid', 0);

    const [first] = (await report()).cohorts;
    expect(first).toEqual({
      week: '2026-12-07',
      signups: 3,
      started: 1,
      finished: 1,
      finishedTwice: 1,
      dailyPractice: 1,
      activeDay1: 1,
      activeDay7Plus: 1,
      paid: 1,
    });
  });

  it('returns null for metrics a cohort is too young for', async () => {
    await user('2026-12-15T05:00:00Z');
    await user('2026-12-22T05:00:00Z');

    const { cohorts } = await report();
    expect(cohorts.map((c) => [c.week, c.signups, c.activeDay1, c.activeDay7Plus])).toEqual([
      ['2026-12-07', 0, 0, 0],
      ['2026-12-14', 1, 0, null],
      ['2026-12-21', 1, null, null],
    ]);
  });

  it('compares paywall views with clicks made after them in the last 30 days', async () => {
    const clicked = await user('2026-11-01T00:00:00Z');
    const looked = await user('2026-11-01T00:00:00Z');
    const clickedBefore = await user('2026-11-01T00:00:00Z');
    const stale = await user('2026-09-01T00:00:00Z');
    const admin = await user('2026-11-01T00:00:00Z', true);

    await event(clicked, 'premium_gate_shown', 'result_upsell', '2026-12-20T05:00:00Z');
    await event(clicked, 'premium_gate_shown', 'result_upsell', '2026-12-21T05:00:00Z');
    await event(clicked, 'premium_gate', 'result_upsell', '2026-12-20T05:01:00Z');
    await event(looked, 'premium_gate_shown', 'result_upsell', '2026-12-20T05:00:00Z');
    await event(looked, 'premium_gate', 'attempt_limit', '2026-12-20T05:01:00Z');
    await event(clickedBefore, 'premium_gate', 'attempt_limit', '2026-12-18T05:00:00Z');
    await event(clickedBefore, 'premium_gate_shown', 'attempt_limit', '2026-12-19T05:00:00Z');
    await event(stale, 'premium_gate_shown', 'attempt_limit', '2026-10-01T05:00:00Z');
    await event(admin, 'premium_gate_shown', 'attempt_limit', '2026-12-20T05:00:00Z');

    expect((await report()).paywall).toEqual([
      { feature: 'result_upsell', shown: 2, clicked: 1 },
      { feature: 'attempt_limit', shown: 1, clicked: 0 },
    ]);
  });

  it('accepts from 1 to 26 weeks', async () => {
    expect((await report(1)).cohorts).toHaveLength(1);
    await expect(report(0)).rejects.toThrow('от 1 до 26');
    await expect(report(1.5)).rejects.toThrow('от 1 до 26');
    await expect(report(27)).rejects.toThrow('от 1 до 26');
  });
});
