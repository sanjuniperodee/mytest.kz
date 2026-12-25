import type { AnswerOption, Question } from '../api/questions';
import {
  buildQuestionContentJson,
  getQuestionContentLocale,
  parseQuestionFormSlots,
  pickContentLang,
  splitLocalizedSlot,
  type AdminContentSlot,
} from './questionContent';

export type AnswerFormValue = {
  /** Есть у сохранённых вариантов: на него ссылаются ответы учеников. */
  id?: string;
  ru?: string;
  kk?: string;
  en?: string;
  isCorrect?: boolean;
};

export type QuestionFormValues = ReturnType<typeof parseQuestionFormSlots> & {
  examTypeId?: string;
  subjectId?: string;
  topicId?: string;
  contentLocale: 'ru' | 'kk';
  difficulty: number;
  scoreWeight?: number | null;
  type: string;
  explanation_ru: string;
  explanation_kk: string;
  explanation_en: string;
  answers: AnswerFormValue[];
  imageUrls: string[];
};

export function normalizeImageUrls(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((url): url is string => typeof url === 'string' && url.trim().length > 0)
    : [];
}

export function emptyQuestionForm(preset: Partial<QuestionFormValues> = {}): QuestionFormValues {
  return {
    contentLocale: 'ru',
    difficulty: 3,
    type: 'single_choice',
    ...parseQuestionFormSlots(null),
    explanation_ru: '',
    explanation_kk: '',
    explanation_en: '',
    answers: [{}, {}, {}, {}],
    imageUrls: [],
    ...preset,
  };
}

function answerToForm(option: AnswerOption): AnswerFormValue {
  return {
    id: option.id,
    ru: pickContentLang(option.content, 'ru'),
    kk: pickContentLang(option.content, 'kk'),
    en: pickContentLang(option.content, 'en'),
    isCorrect: option.isCorrect,
  };
}

export function questionToForm(question: Question): QuestionFormValues {
  const explanation = splitLocalizedSlot(question.explanation);
  const locale = getQuestionContentLocale(question.metadata);
  return {
    examTypeId: question.examTypeId,
    subjectId: question.subjectId,
    topicId: question.topicId,
    contentLocale: locale ?? 'ru',
    difficulty: question.difficulty,
    scoreWeight: question.scoreWeight ?? undefined,
    type: question.type,
    ...parseQuestionFormSlots(question.content, locale),
    explanation_ru: explanation.ru,
    explanation_kk: explanation.kk,
    explanation_en: explanation.en,
    answers: question.answerOptions.map(answerToForm),
    imageUrls: normalizeImageUrls(question.imageUrls),
  };
}

function explanationPayload(values: QuestionFormValues) {
  const [ru, kk, en] = [values.explanation_ru, values.explanation_kk, values.explanation_en].map((text) =>
    (text || '').trim(),
  );
  return ru || kk || en ? { ru, kk, en } : null;
}

function formToPayload(values: QuestionFormValues) {
  return {
    topicId: values.topicId,
    subjectId: values.subjectId,
    examTypeId: values.examTypeId,
    difficulty: values.difficulty,
    scoreWeight: values.scoreWeight ?? null,
    type: values.type,
    contentLocale: values.contentLocale,
    content: buildQuestionContentJson(values),
    explanation: explanationPayload(values),
    answerOptions: values.answers.map((answer, sortOrder) => ({
      ...(answer?.id ? { id: answer.id } : {}),
      content: { kk: answer?.kk || '', ru: answer?.ru || '', en: answer?.en || '' } as unknown,
      isCorrect: answer?.isCorrect === true,
      sortOrder,
    })),
    imageUrls: normalizeImageUrls(values.imageUrls),
  };
}

type QuestionPayload = ReturnType<typeof formToPayload>;

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function createPayload(values: QuestionFormValues) {
  const { explanation, ...payload } = formToPayload(values);
  return explanation ? { ...payload, explanation } : payload;
}

/** Подсказки формы нет, но в содержимом она бывает: правка текста не должна её стирать. */
function keepHints(content: Record<string, AdminContentSlot>, original: unknown) {
  const slots = (original ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(content).map(([lang, slot]) => {
      const hint = (slots[lang] as AdminContentSlot | null | undefined)?.hint;
      return [lang, typeof hint === 'string' && hint && slot.text ? { ...slot, hint } : slot];
    }),
  );
}

/** Только изменённые поля: нетронутое форма могла прочитать упрощённо, и сохранять это нельзя. */
export function changedPayload(question: Question, values: QuestionFormValues): Partial<QuestionPayload> {
  const before = formToPayload(questionToForm(question));
  const after = formToPayload(values);
  const changed = Object.fromEntries(
    (Object.keys(after) as Array<keyof QuestionPayload>)
      .filter((field) => !sameJson(before[field], after[field]))
      .map((field) => [field, after[field]]),
  ) as Partial<QuestionPayload>;

  if (changed.content) {
    changed.content = keepHints(changed.content, question.content) as QuestionPayload['content'];
  }
  if (changed.answerOptions) {
    const shown = new Map(before.answerOptions.map((option) => [option.id, option.content]));
    const stored = new Map(question.answerOptions.map((option) => [option.id, option.content]));
    changed.answerOptions = changed.answerOptions.map((option) =>
      option.id && sameJson(shown.get(option.id), option.content)
        ? { ...option, content: stored.get(option.id) }
        : option,
    );
  }
  return changed;
}

/** Поменялось ли, какие варианты верны, — тогда прошлые тесты посчитаны по старому ключу. */
export function keyChanged(question: Question, values: QuestionFormValues): boolean {
  const kept = new Set(values.answers.map((answer) => answer?.id));
  const correct = (options: Array<{ id?: string; isCorrect?: boolean }>) =>
    options
      .filter((option) => option?.isCorrect)
      .map((option) => option.id ?? 'new')
      .sort();
  return (
    !sameJson(correct(question.answerOptions), correct(values.answers)) ||
    question.answerOptions.some((option) => option.isCorrect && !kept.has(option.id))
  );
}
