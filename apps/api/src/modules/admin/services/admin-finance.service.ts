import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentOrderStatus, PaymentRefundStatus, Prisma } from '@prisma/client';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import { PrismaService } from '../../../database/prisma.service';
import { AccessService } from '../../subscriptions/access.service';
import { KaspiPosService } from '../../billing/kaspi-pos.service';

function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  if (value && typeof value === 'object' && 'toString' in value) {
    const parsed = Number(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function startOfTodayAlmaty(now = new Date()) {
  const local = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Almaty' }));
  local.setHours(0, 0, 0, 0);
  const offsetNow = now.getTime() - new Date(now.toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
  const offsetLocal = local.getTime() - new Date(local.toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
  return new Date(local.getTime() - (offsetLocal - offsetNow));
}

@Injectable()
export class AdminFinanceService {
  constructor(
    private prisma: PrismaService,
    private kaspiPosService: KaspiPosService,
    private accessService: AccessService,
  ) {}

  async refundKaspiOrder(adminId: string, orderId: string) {
    const order = await this.prisma.paymentOrder.findUnique({
      where: { id: orderId },
    });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    if (order.provider !== 'kaspi') {
      throw new BadRequestException('KASPI_REFUND_PROVIDER_ONLY');
    }
    if (order.status !== PaymentOrderStatus.paid) {
      throw new BadRequestException('KASPI_REFUND_ONLY_PAID');
    }

    const payload = asRecord(order.providerPayload);
    if (payload?.isRefunded === true) {
      return {
        ok: true,
        orderId: order.id,
        providerOrderId: order.providerOrderId,
        alreadyRefunded: true,
      };
    }

    let refund = await this.prisma.paymentRefund.findUnique({
      where: { paymentOrderId: order.id },
    });
    if (refund?.status === PaymentRefundStatus.succeeded) {
      return {
        ok: true,
        orderId: order.id,
        providerOrderId: order.providerOrderId,
        alreadyRefunded: true,
      };
    }
    if (refund?.status === PaymentRefundStatus.pending) {
      throw new BadRequestException('KASPI_REFUND_ALREADY_IN_PROGRESS');
    }

    try {
      refund = await this.prisma.paymentRefund.upsert({
        where: { paymentOrderId: order.id },
        create: {
          paymentOrderId: order.id,
          provider: 'kaspi',
          status: PaymentRefundStatus.pending,
          amount: order.amount,
          currency: order.currency,
          requestedBy: adminId,
        },
        update: {
          status: PaymentRefundStatus.pending,
          requestedBy: adminId,
          requestedAt: new Date(),
          completedAt: null,
          failureReason: null,
          providerPayload: Prisma.DbNull,
        },
      });
    } catch (error) {
      if (
        error instanceof PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('KASPI_REFUND_ALREADY_IN_PROGRESS');
      }
      throw error;
    }

    let refundPayload: Record<string, unknown> | null = null;
    try {
      refundPayload = asRecord(
        await this.kaspiPosService.refundInvoice(order.providerOrderId, toNumber(order.amount)),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.paymentRefund.update({
        where: { id: refund.id },
        data: {
          status: PaymentRefundStatus.failed,
          failureReason: message,
          providerPayload: refundPayload
            ? (refundPayload as Prisma.InputJsonObject)
            : Prisma.DbNull,
        },
      });
      throw new BadRequestException(`KASPI_REFUND_ERROR:${message}`);
    }

    const statusCode = Number(refundPayload?.StatusCode ?? refundPayload?.statusCode ?? 0);
    const refundData = asRecord(refundPayload?.Data) ?? asRecord(refundPayload?.data) ?? refundPayload;
    const refundStatus = getString(refundData?.Status ?? refundData?.status) ?? 'UNKNOWN';
    if (statusCode !== 0) {
      await this.prisma.paymentRefund.update({
        where: { id: refund.id },
        data: {
          status: PaymentRefundStatus.failed,
          failureReason: refundStatus,
          providerPayload: refundPayload as Prisma.InputJsonObject,
        },
      });
      throw new BadRequestException(`KASPI_REFUND_NOT_CONFIRMED:${refundStatus}`);
    }

    const now = new Date();
    const previousPayload = asRecord(order.providerPayload);
     await this.prisma.$transaction(async (tx) => {
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: {
          providerPayload: {
            ...(previousPayload ?? {}),
            refundResponse: refundPayload,
            refundedAt: now.toISOString(),
            refundedBy: adminId,
            refundStatus,
            isRefunded: true,
          } as Prisma.InputJsonObject,
        },
      });
      await tx.paymentRefund.update({
        where: { id: refund.id },
        data: {
          status: PaymentRefundStatus.succeeded,
          providerRefundId:
            getString(refundData?.RefundId ?? refundData?.refundId) ??
            getString(refundData?.Id ?? refundData?.id),
          completedAt: now,
          failureReason: null,
          providerPayload: refundPayload as Prisma.InputJsonObject,
        },
      });
      await tx.adminAudit.create({
        data: {
          actorUserId: adminId,
          targetType: 'refund',
          targetId: refund.id,
          action: 'refund_kaspi_order',
          before: {
            orderId: order.id,
            amount: order.amount,
            status: order.status,
          },
          after: {
            refundStatus: 'succeeded',
            amount: order.amount,
          },
        },
      });
    });

    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        userId: order.userId,
        paymentOrderId: order.id,
      },
      orderBy: { createdAt: 'asc' },
    });

    for (const subscription of subscriptions) {
      await this.prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          isActive: false,
          expiresAt: subscription.expiresAt > now ? now : subscription.expiresAt,
          paymentNote: subscription.paymentNote
            ? `${subscription.paymentNote} | REFUND:${now.toISOString()}`
            : `REFUND:${now.toISOString()}`,
        },
      });
      await this.accessService.syncSubscriptionEntitlements(subscription.id);
    }

    return {
      ok: true,
      orderId: order.id,
      providerOrderId: order.providerOrderId,
      refundedAt: now.toISOString(),
      revokedSubscriptions: subscriptions.length,
      refundStatus,
    };
  }

  /**
   * Деньги пришли, а доступа нет. У подписок до июня 2026 нет ссылки на заказ, поэтому их узнаём
   * по тарифу и времени выдачи.
   */
  private async undeliveredOrderIds(): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT o.id
      FROM payment_orders o
      WHERE o.status = 'paid'
        AND COALESCE(o.provider_payload ->> 'isRefunded', 'false') <> 'true'
        AND NOT EXISTS (
          SELECT 1 FROM payment_refunds r WHERE r.payment_order_id = o.id AND r.status = 'succeeded'
        )
        AND NOT EXISTS (
          SELECT 1 FROM subscriptions s
          WHERE s.payment_order_id = o.id
            OR (
              s.user_id = o.user_id
              AND s.plan_type = o.plan_code
              AND s.payment_order_id IS NULL
              AND s.created_at BETWEEN o.created_at - interval '1 minute'
                AND COALESCE(o.paid_at, o.updated_at) + interval '30 minutes'
            )
        )
    `;
    return rows.map((row) => row.id);
  }

  async getFinanceOrders(params: {
    search?: string;
    page?: number;
    limit?: number;
    status?: PaymentOrderStatus | 'all';
    provider?: string;
    compact?: boolean;
    /** Только оплаченные и невозвращённые заказы, по которым нет подписки. */
    undelivered?: boolean;
  }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 25));
    const search = params.search?.trim();
    const digits = search?.replace(/\D/g, '') ?? '';
    const compact = params.compact === true;

    const where = {
      ...(params.undelivered ? { id: { in: await this.undeliveredOrderIds() } } : {}),
      ...(params.status && params.status !== 'all' ? { status: params.status } : {}),
      ...(params.provider && params.provider !== 'all' ? { provider: params.provider } : {}),
      ...(search
        ? {
            OR: [
              { providerOrderId: { contains: search, mode: 'insensitive' as const } },
              { providerPaymentId: { contains: search, mode: 'insensitive' as const } },
              { planCode: { contains: search, mode: 'insensitive' as const } },
              {
                user: {
                  OR: [
                    { telegramUsername: { contains: search, mode: 'insensitive' as const } },
                    { email: { contains: search, mode: 'insensitive' as const } },
                    { firstName: { contains: search, mode: 'insensitive' as const } },
                    { lastName: { contains: search, mode: 'insensitive' as const } },
                    ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
                  ],
                },
              },
            ],
          }
        : {}),
    };

    const [orders, total, paidAgg, statusAgg, providers] = await Promise.all([
      this.prisma.paymentOrder.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              telegramUsername: true,
              phone: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.paymentOrder.count({ where }),
      this.prisma.paymentOrder.aggregate({
        where: { ...where, status: PaymentOrderStatus.paid },
        _sum: { amount: true },
        _avg: { amount: true },
        _count: { _all: true },
      }),
      this.prisma.paymentOrder.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      compact
        ? Promise.resolve([])
        : this.prisma.paymentOrder.findMany({
            distinct: ['provider'],
            select: { provider: true },
            orderBy: { provider: 'asc' },
          }),
    ]);

    const todayStart = startOfTodayAlmaty();
    const paidTodayAgg = await this.prisma.paymentOrder.aggregate({
      where: {
        ...where,
        status: PaymentOrderStatus.paid,
        paidAt: { gte: todayStart },
      },
      _sum: { amount: true },
    });

    const subscriptionsByUser = new Map<
      string,
      Array<{
        id: string;
        userId: string;
        planType: string;
        paymentOrderId: string | null;
        isActive: boolean;
        startsAt: Date;
        expiresAt: Date;
        createdAt: Date;
      }>
    >();
    if (!compact) {
      const userIds = [...new Set(orders.map((order) => order.userId))];
      const subsByUser = userIds.length
        ? await this.prisma.subscription.findMany({
            where: { userId: { in: userIds } },
            select: {
              id: true,
              userId: true,
              planType: true,
              paymentOrderId: true,
              isActive: true,
              startsAt: true,
              expiresAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
          })
        : [];

      for (const sub of subsByUser) {
        const bucket = subscriptionsByUser.get(sub.userId) ?? [];
        bucket.push(sub);
        subscriptionsByUser.set(sub.userId, bucket);
      }
    }

    const items = orders.map((order) => {
      const providerPayload = asRecord(order.providerPayload);
      const refundStatus = getString(providerPayload?.refundStatus);
      const refundedAt = getString(providerPayload?.refundedAt);
      const isRefunded = providerPayload?.isRefunded === true || Boolean(refundedAt) || Boolean(refundStatus);

      let linkedSubscription: {
        id: string;
        isActive: boolean;
        startsAt: Date;
        expiresAt: Date;
        createdAt: Date;
      } | null = null;

      if (!compact && order.status === PaymentOrderStatus.paid) {
        const userSubscriptions = subscriptionsByUser.get(order.userId) ?? [];
        const candidates =
          userSubscriptions
            .filter((sub) => {
              if (sub.paymentOrderId !== null || sub.planType !== order.planCode) return false;
              const from = order.createdAt.getTime() - 60_000;
              const to = (order.paidAt ?? order.updatedAt ?? order.createdAt).getTime() + 30 * 60_000;
              const ts = sub.createdAt.getTime();
              return ts >= from && ts <= to;
            })
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        linkedSubscription =
          userSubscriptions.find((sub) => sub.paymentOrderId === order.id) ?? candidates[0] ?? null;
      }

      const fullName = [order.user.firstName, order.user.lastName].filter(Boolean).join(' ').trim();
      return {
        id: order.id,
        planCode: order.planCode,
        amount: toNumber(order.amount),
        currency: order.currency,
        provider: order.provider,
        providerOrderId: order.providerOrderId,
        providerPaymentId: order.providerPaymentId,
        checkoutUrl: order.checkoutUrl,
        status: order.status,
        paidAt: order.paidAt,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        isRefunded,
        refundStatus,
        refundedAt,
        user: {
          id: order.user.id,
          displayName: fullName || order.user.telegramUsername || order.user.email || order.user.phone || order.user.id,
          telegramUsername: order.user.telegramUsername,
          phone: order.user.phone,
          email: order.user.email,
        },
        linkedSubscription: linkedSubscription
          ? {
              id: linkedSubscription.id,
              isActive: linkedSubscription.isActive,
              startsAt: linkedSubscription.startsAt,
              expiresAt: linkedSubscription.expiresAt,
              createdAt: linkedSubscription.createdAt,
            }
          : null,
      };
    });

    const statusCounts = Object.values(PaymentOrderStatus).reduce<Record<string, number>>((acc, status) => {
      acc[status] = 0;
      return acc;
    }, {});
    for (const row of statusAgg) statusCounts[row.status] = row._count._all;

    return {
      items,
      total,
      page,
      limit,
      providers: providers.map((row) => row.provider).filter(Boolean),
      summary: {
        totalOrders: total,
        paidOrders: paidAgg._count._all,
        grossRevenueKzt: toNumber(paidAgg._sum.amount),
        averagePaidCheckKzt: toNumber(paidAgg._avg.amount),
        paidTodayKzt: toNumber(paidTodayAgg._sum.amount),
        statusCounts,
      },
    };
  }
}
