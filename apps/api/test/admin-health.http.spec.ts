import { randomUUID } from 'crypto';
import { PrismaService } from '../src/database/prisma.service';
import { AdminHealthService } from '../src/modules/admin/services/admin-health.service';
import type { BillingService } from '../src/modules/billing/billing.service';

const url = process.env.EXAM_TEST_DATABASE_URL;

type KaspiStatus = { configured: boolean; sessionActive: boolean };

(url ? describe : describe.skip)('admin health summary on PostgreSQL', () => {
  let db: PrismaService;
  const examTypeId = randomUUID();
  /** 15:00 в Алматы, суббота: текущая неделя — с 20 декабря 00:00 по Алматы. */
  const now = new Date('2026-12-26T10:00:00Z');
  const wipe = () => db.$executeRaw`TRUNCATE exam_types, users, leads CASCADE`;

  const health = (status: () => Promise<KaspiStatus> = async () => ({ configured: true, sessionActive: true })) =>
    new AdminHealthService(db, { kaspiSetupStatus: status } as unknown as BillingService);

  const user = async (createdAt: string) =>
    (await db.user.create({ data: { id: randomUUID(), createdAt: new Date(createdAt) } })).id;

  const test = (userId: string, startedAt: string, finishedAt: string | null, status: string) =>
    db.testSession.create({
      data: {
        userId,
        examTypeId,
        language: 'ru',
        status,
        totalQuestions: 1,
        startedAt: new Date(startedAt),
        finishedAt: finishedAt ? new Date(finishedAt) : null,
      },
    });

  const order = (userId: string, status: 'paid' | 'pending', amount: number, paidAt: string | null) =>
    db.paymentOrder.create({
      data: { userId, planCode: 'week', amount, status, providerOrderId: randomUUID(), paidAt: paidAt ? new Date(paidAt) : null },
    });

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
  });

  afterAll(async () => {
    if (!db) return;
    await wipe();
    await db.$disconnect();
  });

  it('compares seven Almaty days with the seven before, up to the same hour', async () => {
    // Граница недели: 19 декабря 19:00 UTC = 20 декабря 00:00 в Алматы.
    const old = await user('2026-11-01T00:00:00Z');
    const lastMinuteBefore = await user('2026-12-19T18:59:00Z'); // уже не эта неделя и позже «того же часа» прошлой
    const fresh = await user('2026-12-19T19:00:00Z');
    const previous = await user('2026-12-15T00:00:00Z');

    await test(old, '2026-12-21T05:00:00Z', '2026-12-21T06:00:00Z', 'completed');
    await test(old, '2026-12-22T05:00:00Z', '2026-12-22T06:00:00Z', 'timed_out');
    await test(fresh, '2026-12-20T05:00:00Z', null, 'in_progress');
    await test(previous, '2026-12-15T05:00:00Z', '2026-12-15T06:00:00Z', 'completed');
    // Тренировка дня — не старт и не финиш теста, но возвращение на 9-й день.
    await test(previous, '2026-12-24T05:00:00Z', '2026-12-24T05:10:00Z', 'practice');
    // Открытая, но не решённая тренировка — не активность.
    await test(lastMinuteBefore, '2026-12-26T09:59:00Z', null, 'practice');

    await order(fresh, 'paid', 1990, '2026-12-25T00:00:00Z');
    await order(old, 'paid', 990, '2026-12-14T00:00:00Z');
    await order(old, 'pending', 5000, null);

    const summary = await health().summary(now);
    expect(summary.current).toMatchObject({
      from: new Date('2026-12-19T19:00:00Z'),
      to: now,
      signups: 1,
      started: 2,
      finished: 1,
      returned: 2,
      paidOrders: 1,
      revenueKzt: 1990,
    });
    expect(summary.previous).toMatchObject({
      from: new Date('2026-12-12T19:00:00Z'),
      to: new Date('2026-12-19T10:00:00Z'),
      signups: 1,
      started: 1,
      finished: 1,
      returned: 0,
      paidOrders: 1,
      revenueKzt: 990,
    });
  });

  it('counts the queues', async () => {
    const lead = (status: 'new' | 'contacted', createdAt: string) =>
      db.lead.create({ data: { name: 'Имя', phone: '77001234567', status, createdAt: new Date(createdAt) } });
    await lead('new', '2026-12-26T08:00:00Z');
    await lead('new', '2026-12-24T08:00:00Z');
    await lead('contacted', '2026-12-24T08:00:00Z');
    const reporter = await user('2026-11-01T00:00:00Z');
    const post = await db.socialPost.create({ data: { authorId: reporter, body: 'пост' } });
    await db.socialReport.create({ data: { userId: reporter, postId: post.id, reason: 'спам' } });

    expect((await health().summary(now)).queues).toEqual({
      appealsPending: 0,
      appealsUnderReview: 0,
      leadsNew: 2,
      leadsOverdue: 1,
      reportsPosts: 1,
      reportsMessages: 0,
    });
  });

  it('reports Kaspi and never waits for it', async () => {
    expect((await health(async () => ({ configured: true, sessionActive: false })).summary(now)).kaspi).toEqual({
      configured: true,
      sessionActive: false,
    });
    expect((await health(() => Promise.reject(new Error('down'))).summary(now)).kaspi).toBeNull();
    const started = Date.now();
    expect((await health(() => new Promise(() => undefined)).summary(now, 50)).kaspi).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
