import { randomUUID } from 'crypto';
import { PrismaService } from '../src/database/prisma.service';
import { AdminFinanceService } from '../src/modules/admin/services/admin-finance.service';
import type { KaspiPosService } from '../src/modules/billing/kaspi-pos.service';
import type { AccessService } from '../src/modules/subscriptions/access.service';

const url = process.env.EXAM_TEST_DATABASE_URL;

(url ? describe : describe.skip)('paid orders without access on PostgreSQL', () => {
  let db: PrismaService;
  let finance: AdminFinanceService;
  const userId = randomUUID();
  const paidAt = new Date('2026-12-20T10:00:00Z');
  const wipe = () => db.$executeRaw`TRUNCATE exam_types, users CASCADE`;

  const order = (data: { planCode?: string; status?: 'paid' | 'pending'; providerPayload?: object } = {}) =>
    db.paymentOrder.create({
      data: {
        userId,
        planCode: data.planCode ?? 'week',
        amount: 1990,
        status: data.status ?? 'paid',
        providerOrderId: randomUUID(),
        providerPayload: data.providerPayload,
        paidAt,
        createdAt: paidAt,
      },
    });

  const subscription = (planType: string, createdAt: Date, paymentOrderId?: string) =>
    db.subscription.create({
      data: {
        userId,
        planType,
        paymentOrderId,
        createdAt,
        startsAt: createdAt,
        expiresAt: new Date(createdAt.getTime() + 7 * 86_400_000),
      },
    });

  beforeAll(async () => {
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('Isolated local database only');
    }
    process.env.DATABASE_URL = url;
    db = new PrismaService();
    await db.$connect();
    await wipe();
    finance = new AdminFinanceService(db, {} as KaspiPosService, {} as AccessService);
  });

  afterAll(async () => {
    if (!db) return;
    await wipe();
    await db.$disconnect();
  });

  it('finds only orders where the money came and the access did not', async () => {
    await db.user.create({ data: { id: userId } });
    const undelivered = await order();
    await order({ planCode: 'month', status: 'pending' });
    await order({ planCode: 'month', providerPayload: { isRefunded: true } });
    const late = await order({ planCode: 'year' });
    await subscription('year', new Date('2026-12-22T10:00:00Z'), late.id);
    await order({ planCode: 'legacy' });
    await subscription('legacy', new Date('2026-12-20T10:05:00Z'));

    const found = await finance.getFinanceOrders({ undelivered: true });
    expect(found.items.map((item) => item.id)).toEqual([undelivered.id]);

    const sibling = await order();
    const { id: siblingAccess } = await subscription('week', new Date('2026-12-20T10:05:00Z'), sibling.id);
    const all = await finance.getFinanceOrders({});
    expect(all.total).toBe(6);
    const access = (id: string) => all.items.find((item) => item.id === id)?.linkedSubscription?.id;
    expect(access(undelivered.id)).toBeUndefined();
    expect(access(sibling.id)).toBe(siblingAccess);
    expect(all.items.find((item) => item.id === late.id)?.linkedSubscription).not.toBeNull();
  });
});
