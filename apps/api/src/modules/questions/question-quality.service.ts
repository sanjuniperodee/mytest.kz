import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PRACTICE_SESSION_STATUS } from '../tests/session-status';
import {
  SUSPICIOUS_MIN_ANSWERS,
  SUSPICIOUS_MIN_APPEALS,
  SUSPICIOUS_MIN_UNHELPFUL,
  suspicionOf,
} from './domain/suspicious-question';

interface StatsRow {
  id: string;
  type: string;
  answered: number;
  correct: number;
  appeals: number;
  aiUnhelpful: number;
  optionIds: string[];
  correctIds: string[];
  picks: Record<string, number> | null;
}

@Injectable()
export class QuestionQualityService {
  constructor(private readonly prisma: PrismaService) {}

  /** Вопросы, где, судя по ответам и жалобам, неверен ключ или условие; самые вероятные сверху. */
  async suspicious(filters: { subjectId?: string; page?: number; limit?: number }) {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

    const flagged = (await this.stats(filters.subjectId))
      .map((row) => {
        const options = row.optionIds.map((id) => ({
          id,
          isCorrect: row.correctIds.includes(id),
          count: row.picks?.[id] ?? 0,
        }));
        return { row, options, ...suspicionOf({ ...row, options }) };
      })
      .filter((item) => item.reasons.length > 0)
      .sort((a, b) => b.severity - a.severity || (a.row.id < b.row.id ? -1 : 1));

    const shown = flagged.slice((page - 1) * limit, page * limit);
    const questions = new Map(
      (
        await this.prisma.question.findMany({
          where: { id: { in: shown.map((item) => item.row.id) } },
          select: {
            id: true,
            content: true,
            metadata: true,
            subject: { select: { id: true, name: true, slug: true } },
            topic: { select: { id: true, name: true } },
            answerOptions: {
              select: { id: true, content: true, isCorrect: true, sortOrder: true },
              orderBy: { sortOrder: 'asc' },
            },
          },
        })
      ).map((question) => [question.id, question]),
    );

    return {
      items: shown.flatMap(({ row, options, reasons, severity, guessChance }) => {
        const question = questions.get(row.id);
        if (!question) return [];
        const counts = new Map(options.map((option) => [option.id, option.count]));
        return [
          {
            ...question,
            type: row.type,
            answered: row.answered,
            correct: row.correct,
            accuracy: row.answered > 0 ? row.correct / row.answered : null,
            guessChance,
            appeals: row.appeals,
            aiUnhelpful: row.aiUnhelpful,
            reasons,
            severity,
            options: question.answerOptions.map((option) => {
              const count = counts.get(option.id) ?? 0;
              return { ...option, count, share: row.answered > 0 ? count / row.answered : 0 };
            }),
          },
        ];
      }),
      total: flagged.length,
      page,
      limit,
      minAnswers: SUSPICIOUS_MIN_ANSWERS,
    };
  }

  /**
   * Ответы сверяются с нынешним ключом, а не с сохранённым is_correct: после исправления ключа
   * вопрос сразу уходит из списка. Не ответы — пропуски и варианты, которых у вопроса больше нет.
   * Жалобы — непогашенные отказом и новее последней правки вопроса; оценки AI-разбора — тоже новее неё.
   */
  private stats(subjectId?: string): Promise<StatsRow[]> {
    return this.prisma.$queryRaw<StatsRow[]>`
      WITH keys AS (
        SELECT
          q.id,
          q.type,
          q.updated_at,
          array_agg(o.id ORDER BY o.sort_order) AS option_ids,
          COALESCE(array_agg(o.id) FILTER (WHERE o.is_correct), '{}') AS correct_ids
        FROM questions q
        JOIN answer_options o ON o.question_id = q.id
        WHERE q.is_active
          ${subjectId ? Prisma.sql`AND q.subject_id = ${subjectId}::uuid` : Prisma.empty}
        GROUP BY q.id
      ),
      answered AS MATERIALIZED (
        SELECT
          ta.question_id,
          ta.selected_ids,
          ta.selected_ids @> k.correct_ids AND ta.selected_ids <@ k.correct_ids AS is_right
        FROM test_answers ta
        JOIN test_sessions ts ON ts.id = ta.session_id
        JOIN keys k ON k.id = ta.question_id
        WHERE ts.status IN ('completed', 'timed_out', ${PRACTICE_SESSION_STATUS})
          AND cardinality(ta.selected_ids) > 0
          AND ta.selected_ids <@ k.option_ids
      ),
      totals AS (
        SELECT question_id, COUNT(*)::int AS answered, COUNT(*) FILTER (WHERE is_right)::int AS correct
        FROM answered
        GROUP BY question_id
      ),
      picks AS (
        SELECT question_id, jsonb_object_agg(option_id, picked) AS picks
        FROM (
          SELECT a.question_id, option_id, COUNT(*)::int AS picked
          FROM answered a
          CROSS JOIN LATERAL unnest(a.selected_ids) AS option_id
          GROUP BY a.question_id, option_id
        ) counted
        GROUP BY question_id
      ),
      complaints AS (
        SELECT qa.question_id, COUNT(*)::int AS appeals
        FROM question_appeals qa
        JOIN keys k ON k.id = qa.question_id
        WHERE qa.status <> 'rejected' AND qa.created_at >= k.updated_at
        GROUP BY qa.question_id
      ),
      unhelpful AS (
        SELECT k.id AS question_id, COUNT(DISTINCT v.user_id)::int AS votes
        FROM funnel_steps fs
        JOIN visit_events v ON v.id = fs.visit_id
        JOIN keys k ON k.id::text = fs.metadata ->> 'questionId'
        WHERE fs.step = 'ai_explanation_rated'
          AND fs.metadata ->> 'helpful' = 'no'
          AND fs.timestamp >= k.updated_at
        GROUP BY k.id
      )
      SELECT
        k.id,
        k.type,
        COALESCE(t.answered, 0) AS answered,
        COALESCE(t.correct, 0) AS correct,
        COALESCE(c.appeals, 0) AS appeals,
        COALESCE(u.votes, 0) AS "aiUnhelpful",
        k.option_ids AS "optionIds",
        k.correct_ids AS "correctIds",
        p.picks
      FROM keys k
      LEFT JOIN totals t ON t.question_id = k.id
      LEFT JOIN picks p ON p.question_id = k.id
      LEFT JOIN complaints c ON c.question_id = k.id
      LEFT JOIN unhelpful u ON u.question_id = k.id
      WHERE t.answered >= ${SUSPICIOUS_MIN_ANSWERS} OR c.appeals >= ${SUSPICIOUS_MIN_APPEALS}
        OR u.votes >= ${SUSPICIOUS_MIN_UNHELPFUL}
    `;
  }
}
