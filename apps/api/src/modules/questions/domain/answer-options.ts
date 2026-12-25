import type { Prisma } from '@prisma/client';

export interface StoredAnswerOption {
  id: string;
  content: unknown;
  isCorrect: boolean;
  sortOrder: number;
}

export interface AnswerOptionInput {
  id?: string;
  content: Prisma.InputJsonValue;
  isCorrect: boolean;
  sortOrder: number;
}

export interface AnswerOptionChanges {
  update: Array<{ id: string; data: Omit<AnswerOptionInput, 'id'> }>;
  create: Array<Omit<AnswerOptionInput, 'id'>>;
  deleteIds: string[];
}

/** jsonb не хранит порядок ключей, поэтому сравниваем с отсортированными. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

/**
 * Что изменить в вариантах вопроса, сохранив их ID: на эти ID ссылаются ответы учеников,
 * и новый ID превращает верный ответ в неверный. Вариант узнаём по ID, затем по тексту,
 * затем по месту в списке (правка опечатки клиентом, который ID не прислал).
 */
export function planAnswerOptionChanges(
  stored: StoredAnswerOption[],
  incoming: AnswerOptionInput[],
): AnswerOptionChanges {
  const free = new Map(stored.map((option) => [option.id, option]));
  const matched = new Map<AnswerOptionInput, StoredAnswerOption>();
  const matchBy = (find: (input: AnswerOptionInput, option: StoredAnswerOption) => boolean) => {
    for (const input of incoming) {
      if (matched.has(input)) continue;
      const option = [...free.values()].find((candidate) => find(input, candidate));
      if (!option) continue;
      matched.set(input, option);
      free.delete(option.id);
    }
  };
  matchBy((input, option) => input.id === option.id);
  matchBy((input, option) => !input.id && canonical(input.content) === canonical(option.content));
  matchBy((input, option) => !input.id && input.sortOrder === option.sortOrder);

  const changes: AnswerOptionChanges = { update: [], create: [], deleteIds: [...free.keys()] };
  for (const input of incoming) {
    const data = {
      content: input.content,
      isCorrect: input.isCorrect,
      sortOrder: input.sortOrder,
    };
    const option = matched.get(input);
    if (!option) {
      changes.create.push(data);
    } else if (
      option.isCorrect !== data.isCorrect ||
      option.sortOrder !== data.sortOrder ||
      canonical(option.content) !== canonical(data.content)
    ) {
      changes.update.push({ id: option.id, data });
    }
  }
  return changes;
}
