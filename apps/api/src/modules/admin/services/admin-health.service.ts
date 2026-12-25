import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { BillingService } from '../../billing/billing.service';
import { PRACTICE_SESSION_STATUS } from '../../tests/session-status';

const KASPI_TIMEOUT_MS = 4_000;

export interface HealthPeriod {
  from: Date;
  to: Date;
  /** Новые аккаунты. */
  signups: number;
  /** Ученики, начавшие тест (тренировка дня — не тест). */
  started: number;
  /** Ученики, завершившие тест, включая остановленные по времени. */
  finished: number;
  /** Ученики, которые занимались (тест или тренировка дня) через 7 и более суток после регистрации. */
  returned: number;
  paidOrders: number;
  revenueKzt: number;
}

export interface HealthQueues {
  appealsPending: number;
  appealsUnderReview: number;
  leadsNew: number;
  /** Новые заявки, которым больше суток. */
  leadsOverdue: number;
  reportsPosts: number;
  reportsMessages: number;
}

export interface KaspiHealth {
  configured: boolean;
  sessionActive: boolean;
}

export interface HealthSummary {
  current: HealthPeriod;
  previous: HealthPeriod;
  queues: HealthQueues;
  /** null — статус не удалось узнать. */
  kaspi: KaspiHealth | null;
}

@Injectable()
export class AdminHealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
  ) {}

  async summary(now = new Date(), kaspiTimeoutMs = KASPI_TIMEOUT_MS): Promise<HealthSummary> {
    const [[current, previous], queues, kaspi] = await Promise.all([
      this.periods(now),
      this.queues(now),
      this.kaspi(kaspiTimeoutMs),
    ]);
    return { current, previous, queues, kaspi };
  }

  /**
   * Сегодня и 6 дней до него по Алматы против такого же отрезка неделей раньше — до того же часа,
   * иначе неполный сегодняшний день всегда выглядел бы падением.
   */
  private periods(now: Date): Promise<HealthPeriod[]> {
    return this.prisma.$queryRaw<HealthPeriod[]>`
      WITH week AS (
        SELECT
          (date_trunc('day', ${now}::timestamptz AT TIME ZONE 'Asia/Almaty') - interval '6 days')
            AT TIME ZONE 'Asia/Almaty' AS from_at,
          ${now}::timestamptz AS to_at
      ),
      periods AS (
        SELECT 0 AS weeks_ago, from_at, to_at FROM week
        UNION ALL
        SELECT 1, from_at - interval '7 days', to_at - interval '7 days' FROM week
      )
      SELECT
        p.from_at AS "from",
        p.to_at AS "to",
        (
          SELECT COUNT(*)::int FROM users u WHERE u.created_at >= p.from_at AND u.created_at < p.to_at
        ) AS signups,
        (
          SELECT COUNT(DISTINCT ts.user_id)::int FROM test_sessions ts
          WHERE ts.status <> ${PRACTICE_SESSION_STATUS}
            AND ts.started_at >= p.from_at AND ts.started_at < p.to_at
        ) AS started,
        (
          SELECT COUNT(DISTINCT ts.user_id)::int FROM test_sessions ts
          WHERE ts.status IN ('completed', 'timed_out')
            AND ts.finished_at >= p.from_at AND ts.finished_at < p.to_at
        ) AS finished,
        (
          SELECT COUNT(DISTINCT ts.user_id)::int
          FROM test_sessions ts
          JOIN users u ON u.id = ts.user_id
          CROSS JOIN LATERAL (
            VALUES
              (CASE WHEN ts.status <> ${PRACTICE_SESSION_STATUS} THEN ts.started_at END),
              (CASE WHEN ts.status IN ('completed', ${PRACTICE_SESSION_STATUS}) THEN ts.finished_at END)
          ) AS activity(at)
          WHERE activity.at >= p.from_at AND activity.at < p.to_at
            AND activity.at >= u.created_at + interval '7 days'
        ) AS returned,
        paid.orders AS "paidOrders",
        paid.revenue AS "revenueKzt"
      FROM periods p
      CROSS JOIN LATERAL (
        SELECT COUNT(*)::int AS orders, COALESCE(SUM(o.amount), 0)::float8 AS revenue
        FROM payment_orders o
        WHERE o.status = 'paid' AND o.paid_at >= p.from_at AND o.paid_at < p.to_at
      ) paid
      ORDER BY p.weeks_ago
    `;
  }

  private async queues(now: Date): Promise<HealthQueues> {
    const [row] = await this.prisma.$queryRaw<[HealthQueues]>`
      SELECT
        appeals.pending AS "appealsPending",
        appeals.under_review AS "appealsUnderReview",
        fresh.total AS "leadsNew",
        fresh.overdue AS "leadsOverdue",
        (SELECT COUNT(*)::int FROM "SocialReport") AS "reportsPosts",
        (SELECT COUNT(*)::int FROM "ChatMessageReport") AS "reportsMessages"
      FROM (
        SELECT
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE status = 'under_review')::int AS under_review
        FROM question_appeals
        WHERE status IN ('pending', 'under_review')
      ) appeals
      CROSS JOIN (
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE created_at < ${now}::timestamptz - interval '24 hours')::int AS overdue
        FROM leads
        WHERE status = 'new'
      ) fresh
    `;
    return row;
  }

  /** Сайдкар Kaspi может отвечать долго: главный экран его не ждёт. */
  private async kaspi(timeoutMs: number): Promise<KaspiHealth | null> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    try {
      return await Promise.race([this.billing.kaspiSetupStatus(), timeout]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
