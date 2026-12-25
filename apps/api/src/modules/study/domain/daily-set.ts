import type { DailyPracticeReason } from '@bilimland/shared';

/** Повторения занимают не больше этой доли подборки, чтобы каждый день было и новое. */
const REVIEW_SHARE = 0.6;

export interface DailyCandidates {
  /** Просроченные и сегодняшние повторения, самые давние — первыми. */
  due: string[];
  /** Ещё не виденные вопросы тем, где ученик ошибается, слабейшая тема — первой. */
  weakTopics: string[][];
  /** Ещё не виденные вопросы остальных предметов ученика. */
  fresh: string[];
}

export interface DailyPick {
  questionId: string;
  reason: DailyPracticeReason;
}

/** Берёт по одному вопросу из каждой группы по кругу: подборка не состоит из одной темы. */
function roundRobin(groups: string[][]): string[] {
  const longest = Math.max(0, ...groups.map((group) => group.length));
  return Array.from({ length: longest }, (_, i) => groups.flatMap((group) => group.slice(i, i + 1))).flat();
}

export function pickDailySet(candidates: DailyCandidates, size: number): DailyPick[] {
  const picks = new Map<string, DailyPick>();
  const take = (ids: string[], reason: DailyPracticeReason, upTo: number) => {
    for (const questionId of ids) {
      if (picks.size >= upTo) return;
      if (!picks.has(questionId)) picks.set(questionId, { questionId, reason });
    }
  };
  take(candidates.due, 'review', Math.min(size, Math.ceil(size * REVIEW_SHARE)));
  take(roundRobin(candidates.weakTopics), 'weak_topic', size);
  take(candidates.fresh, 'new', size);
  take(candidates.due, 'review', size);
  return [...picks.values()];
}
