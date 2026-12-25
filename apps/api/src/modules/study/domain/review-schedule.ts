import { addDays } from './study-day';

/** Через сколько дней повторить вопрос после ошибки и после каждого верного повторения. */
export const REVIEW_INTERVAL_DAYS = [1, 3, 7] as const;

export interface QuestionOutcome {
  questionId: string;
  isCorrect: boolean;
  day: string;
}

/**
 * Когда повторить вопросы, в которых ученик ошибался. Ошибка возвращает вопрос к началу;
 * верный ответ в срок продвигает на следующий интервал, раньше срока — ничего не меняет
 * (иначе ошибку можно «закрыть», ответив дважды подряд). После последнего интервала вопрос
 * считается усвоенным и из результата выпадает. Ответы — от старых к новым.
 */
export function scheduleReviews(outcomes: Iterable<QuestionOutcome>): Map<string, string> {
  const steps = new Map<string, { step: number; dueOn: string }>();
  for (const { questionId, isCorrect, day } of outcomes) {
    const state = steps.get(questionId);
    if (!isCorrect) {
      steps.set(questionId, { step: 0, dueOn: addDays(day, REVIEW_INTERVAL_DAYS[0]) });
    } else if (state && day >= state.dueOn) {
      const step = state.step + 1;
      if (step >= REVIEW_INTERVAL_DAYS.length) steps.delete(questionId);
      else steps.set(questionId, { step, dueOn: addDays(day, REVIEW_INTERVAL_DAYS[step]) });
    }
  }
  return new Map([...steps].map(([questionId, state]) => [questionId, state.dueOn]));
}
