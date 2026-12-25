import { ServiceUnavailableException } from '@nestjs/common';
import { AiCoachService } from '../src/modules/ai/ai-coach.service';
import { AiQuotaService } from '../src/modules/ai/ai-quota.service';
import { parseModelJson } from '../src/modules/ai/domain/model-json';

describe('model JSON', () => {
  it('keeps LaTeX commands whose first letter is a JSON escape', () => {
    // Модель забыла удвоить слэш: JSON валиден, но \f, \t, \b стали бы управляющими символами.
    const raw = String.raw`{"a":"$\frac{1}{2} \times \beta \neq \rho$","b":"\\frac{1}{2}","c":"строка\nстрока"}`;
    expect(parseModelJson(raw)).toEqual({
      a: String.raw`$\frac{1}{2} \times \beta \neq \rho$`,
      b: String.raw`\frac{1}{2}`,
      c: 'строка\nстрока',
    });
  });

  it('repairs invalid escapes and trailing commas, unwraps code fences', () => {
    expect(parseModelJson('```json\n{"a":"\\sqrt{2}",}\n```')).toEqual({ a: '\\sqrt{2}' });
    expect(parseModelJson('совсем не JSON')).toBeUndefined();
  });
});

function fakeRedis() {
  const data = new Map<string, string | number>();
  const add = (key: string, by: number) => {
    const next = Number(data.get(key) ?? 0) + by;
    data.set(key, next);
    return Promise.resolve(next);
  };
  return {
    data,
    get: (key: string) => Promise.resolve((data.get(key) as string) ?? null),
    set: (key: string, value: string) => Promise.resolve(data.set(key, value)),
    incrby: add,
    decrby: (key: string, by: number) => add(key, -by),
    expire: () => Promise.resolve(1),
  };
}

describe('AI explanation of a mistake', () => {
  const longText = `Условие ${'очень длинное '.repeat(60)}вопрос в самом конце?`;
  const question = {
    id: 'q1',
    updatedAt: new Date('2026-12-01'),
    content: { ru: { text: longText, passage: `Текст ${'абзац '.repeat(300)}конец текста` } },
    explanation: { ru: 'Эталонный разбор' },
    imageUrls: ['/uploads/a.png'],
    answerOptions: [
      { id: 'a', content: { ru: 'да' }, isCorrect: true, sortOrder: 0 },
      { id: 'b', content: { ru: 'нет' }, isCorrect: false, sortOrder: 1 },
    ],
    subject: { name: { ru: 'Физика' }, slug: 'physics' },
    topic: { name: { ru: 'Волны' } },
  };

  function setup() {
    const redis = fakeRedis();
    const chatJson = jest.fn().mockResolvedValue({ diagnosis: 'd', correctApproach: 'c', keyConcept: 'k', tip: 't' });
    const prisma = { question: { findUnique: jest.fn().mockImplementation(() => Promise.resolve({ ...question })) } };
    const mistakes = { getLatestAnswersForQuestions: jest.fn().mockResolvedValue([{ selectedIds: ['b'] }]) };
    const config = { get: () => undefined };
    const quota = new AiQuotaService(redis as any, config as any);
    const service = new AiCoachService(
      prisma as any,
      mistakes as any,
      { isEnabled: () => true, chatJson, getModel: () => 'm' } as any,
      quota,
      redis as any,
    );
    const spent = () => [...redis.data].filter(([key]) => key.startsWith('ai:budget:u:')).map(([, v]) => v);
    return { service, chatJson, spent };
  }
  const explain = (service: AiCoachService) => service.explainMistake('u1', { questionId: 'q1', language: 'ru' });

  it('sends the whole question, the passage and the reference explanation', async () => {
    const { service, chatJson } = setup();
    await explain(service);
    const prompt = chatJson.mock.calls[0][0].user as string;
    expect(prompt).toContain('вопрос в самом конце?');
    expect(prompt).toContain('конец текста');
    expect(prompt).toContain('Эталонный разбор');
    expect(prompt).toContain('"hasImage": true');
  });

  it('is cached until the question is edited', async () => {
    const { service, chatJson } = setup();
    await explain(service);
    await explain(service);
    expect(chatJson).toHaveBeenCalledTimes(1);
    question.updatedAt = new Date('2026-12-02');
    await explain(service);
    expect(chatJson).toHaveBeenCalledTimes(2);
  });

  it('returns the daily credits when the model fails', async () => {
    const { service, chatJson, spent } = setup();
    chatJson.mockRejectedValueOnce(new ServiceUnavailableException('AI_UPSTREAM_ERROR'));
    await expect(explain(service)).rejects.toThrow('AI_UPSTREAM_ERROR');
    expect(spent()).toEqual([0]);
  });
});
