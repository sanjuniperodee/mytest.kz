/** С меньшим числом ответов доли вариантов — ещё шум. */
export const SUSPICIOUS_MIN_ANSWERS = 20;
/** Во сколько раз неверный вариант должен обгонять ключ. */
export const SUSPICIOUS_WRONG_RATIO = 1.5;
export const SUSPICIOUS_MIN_APPEALS = 2;
/** Сколько учеников должны отметить, что AI-разбор вопроса не помог. */
export const SUSPICIOUS_MIN_UNHELPFUL = 2;

export type SuspicionReason = 'below_guess' | 'wrong_option_preferred' | 'appeals' | 'ai_unhelpful';

export interface QuestionAnswerStats {
  type: string;
  answered: number;
  correct: number;
  appeals: number;
  aiUnhelpful?: number;
  options: Array<{ id: string; isCorrect: boolean; count: number }>;
}

/** Вероятность полностью верного ответа наугад: 1 из C(вариантов, верных). */
export function guessChance(type: string, options: number, correct: number): number {
  if (options < 1 || correct < 1 || correct > options) return 0;
  const picks = type === 'single_choice' ? 1 : correct;
  let combinations = 1;
  for (let i = 1; i <= picks; i++) combinations = (combinations * (options - picks + i)) / i;
  return 1 / combinations;
}

/**
 * Почему вопрос похож на ошибочный. Тяжесть складывается из трёх долей (каждая 0–1): насколько
 * неверный вариант обогнал ключ, насколько результат хуже угадывания и сколько жалоб. Плохой
 * AI-разбор — слабый признак: он добавляет вопрос в список, но не поднимает над остальными.
 */
export function suspicionOf(stats: QuestionAnswerStats): {
  reasons: SuspicionReason[];
  severity: number;
  guessChance: number;
} {
  const keyed = stats.options.filter((option) => option.isCorrect);
  const chance = guessChance(stats.type, stats.options.length, keyed.length);
  const reasons: SuspicionReason[] = [];
  let severity = 0;

  if (stats.answered >= SUSPICIOUS_MIN_ANSWERS) {
    const accuracy = stats.correct / stats.answered;
    if (accuracy < chance) {
      reasons.push('below_guess');
      severity += (chance - accuracy) / chance;
    }
    if (stats.type === 'single_choice') {
      const keyedCount = keyed.reduce((sum, option) => sum + option.count, 0);
      const topWrong = Math.max(
        0,
        ...stats.options.filter((option) => !option.isCorrect).map((option) => option.count),
      );
      if (topWrong > 0 && topWrong >= keyedCount * SUSPICIOUS_WRONG_RATIO) {
        reasons.push('wrong_option_preferred');
        severity += (topWrong - keyedCount) / stats.answered;
      }
    }
  }
  if (stats.appeals >= SUSPICIOUS_MIN_APPEALS) {
    reasons.push('appeals');
    severity += Math.min(stats.appeals, 5) / 5;
  }
  if ((stats.aiUnhelpful ?? 0) >= SUSPICIOUS_MIN_UNHELPFUL) reasons.push('ai_unhelpful');
  return { reasons, severity, guessChance: chance };
}
