import { PrismaService } from '../../database/prisma.service';
import { PRACTICE_SESSION_STATUS } from '../tests/session-status';

export const RETENTION_MAX_WEEKS = 26;
const PAYWALL_DAYS = 30;
const PAYWALL_FEATURES = ['result_upsell', 'attempt_limit'] as const;

/**
 * Пользователи, зарегистрированные за одну неделю (понедельник — воскресенье по Алматы), без администраторов.
 * Все значения, кроме `week`, — число людей из когорты по состоянию на сейчас.
 * «Тест» — любая сессия, кроме тренировки дня.
 */
export interface RetentionCohort {
  /** Понедельник недели регистрации, YYYY-MM-DD. */
  week: string;
  signups: number;
  /** Начали хотя бы один тест. */
  started: number;
  /** Завершили хотя бы один тест, включая остановленные по времени. */
  finished: number;
  /** Завершили два теста и больше. */
  finishedTwice: number;
  /** Ответили хотя бы на один вопрос тренировки дня. */
  dailyPractice: number;
  /**
   * Начали тест или ответили на вопрос тренировки на следующий после регистрации календарный день
   * (по Алматы). null — этот день ещё не закончился у всей когорты.
   */
  activeDay1: number | null;
  /**
   * То же на 7-й календарный день после регистрации или позже.
   * null — 7-й день ещё не закончился у всей когорты.
   */
  activeDay7Plus: number | null;
  /** Есть оплаченный заказ с суммой больше нуля. */
  paid: number;
}

export interface PaywallFeatureStats {
  feature: (typeof PAYWALL_FEATURES)[number];
  /** Ученики, видевшие платное окно за последние 30 дней. */
  shown: number;
  /** Из них нажавшие на тариф после показа. */
  clicked: number;
}

export interface RetentionReport {
  cohorts: RetentionCohort[];
  paywall: PaywallFeatureStats[];
}

export function retentionCohorts(db: PrismaService, weeks: number, now: Date): Promise<RetentionCohort[]> {
  return db.$queryRaw<RetentionCohort[]>`
    WITH clock AS (
      SELECT (${now}::timestamptz AT TIME ZONE 'Asia/Almaty')::date AS today
    ),
    weeks AS (
      SELECT date_trunc('week', today)::date - 7 * n AS week, today
      FROM clock, generate_series(0, ${weeks}::int - 1) n
    ),
    cohort AS (
      SELECT id, (created_at AT TIME ZONE 'Asia/Almaty')::date AS day
      FROM users
      WHERE NOT is_admin
        AND created_at >= (SELECT min(week)::timestamp AT TIME ZONE 'Asia/Almaty' FROM weeks)
        AND created_at <= ${now}
    ),
    sessions AS (
      SELECT c.id, c.day, s.id AS session_id, s.status, s.started_at
      FROM cohort c JOIN test_sessions s ON s.user_id = c.id
    ),
    tests AS (
      SELECT id, count(*) AS started,
        count(*) FILTER (WHERE status IN ('completed', 'timed_out')) AS finished
      FROM sessions
      WHERE status <> ${PRACTICE_SESSION_STATUS}
      GROUP BY id
    ),
    activity AS (
      SELECT id, (started_at AT TIME ZONE 'Asia/Almaty')::date - day AS day_number, false AS practice
      FROM sessions
      WHERE status <> ${PRACTICE_SESSION_STATUS}
      UNION ALL
      SELECT s.id, (a.answered_at AT TIME ZONE 'Asia/Almaty')::date - s.day, true
      FROM sessions s JOIN test_answers a ON a.session_id = s.session_id AND a.answered_at IS NOT NULL
      WHERE s.status = ${PRACTICE_SESSION_STATUS}
    ),
    active AS (
      SELECT id, bool_or(practice) AS practice, bool_or(day_number = 1) AS day1, bool_or(day_number >= 7) AS day7
      FROM activity
      GROUP BY id
    ),
    paid AS (
      SELECT DISTINCT p.user_id AS id
      FROM payment_orders p JOIN cohort c ON c.id = p.user_id
      WHERE p.status = 'paid' AND p.amount > 0
    )
    SELECT
      to_char(w.week, 'YYYY-MM-DD') AS week,
      count(c.id)::int AS signups,
      count(*) FILTER (WHERE t.started > 0)::int AS started,
      count(*) FILTER (WHERE t.finished >= 1)::int AS finished,
      count(*) FILTER (WHERE t.finished >= 2)::int AS "finishedTwice",
      count(*) FILTER (WHERE a.practice)::int AS "dailyPractice",
      CASE WHEN w.today > w.week + 7 THEN count(*) FILTER (WHERE a.day1)::int END AS "activeDay1",
      CASE WHEN w.today > w.week + 13 THEN count(*) FILTER (WHERE a.day7)::int END AS "activeDay7Plus",
      count(p.id)::int AS paid
    FROM weeks w
    LEFT JOIN cohort c ON c.day >= w.week AND c.day < w.week + 7
    LEFT JOIN tests t ON t.id = c.id
    LEFT JOIN active a ON a.id = c.id
    LEFT JOIN paid p ON p.id = c.id
    GROUP BY w.week, w.today
    ORDER BY w.week`;
}

export async function paywallStats(db: PrismaService, now: Date): Promise<PaywallFeatureStats[]> {
  const since = new Date(now.getTime() - PAYWALL_DAYS * 86_400_000);
  const rows = await db.$queryRaw<PaywallFeatureStats[]>`
    WITH events AS (
      SELECT v.user_id, fs.metadata->>'feature' AS feature, fs.step, fs.timestamp
      FROM funnel_steps fs
      JOIN visit_events v ON v.id = fs.visit_id
      JOIN users u ON u.id = v.user_id
      WHERE NOT u.is_admin AND fs.step IN ('premium_gate_shown', 'premium_gate')
        AND fs.timestamp >= ${since} AND fs.timestamp <= ${now}
    ),
    viewers AS (
      SELECT user_id, feature, min(timestamp) AS first_shown
      FROM events
      WHERE step = 'premium_gate_shown'
      GROUP BY user_id, feature
    )
    SELECT v.feature, count(DISTINCT v.user_id)::int AS shown, count(DISTINCT e.user_id)::int AS clicked
    FROM viewers v
    LEFT JOIN events e ON e.user_id = v.user_id AND e.feature = v.feature
      AND e.step = 'premium_gate' AND e.timestamp >= v.first_shown
    GROUP BY v.feature`;
  return PAYWALL_FEATURES.map(
    (feature) => rows.find((row) => row.feature === feature) ?? { feature, shown: 0, clicked: 0 },
  );
}
