import { Form, Alert } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { buildSimilarityNeedle } from '../../lib/questionContent';
import type { QuestionFormValues } from '../../lib/questionForm';
import { useDebouncedValue } from '../../lib/useDebouncedValue';

type SimilarRow = { id: string; score: number; preview: string };

/** Предупреждает о дублях, пока вопрос ещё пишут. */
export function SimilarQuestions({ excludeId }: { excludeId: string | null }) {
  const form = Form.useFormInstance<QuestionFormValues>();
  const values = Form.useWatch((all: QuestionFormValues) => all, { form, preserve: true });
  const locale = values?.contentLocale === 'kk' ? 'kk' : 'ru';
  const text = useDebouncedValue(values ? buildSimilarityNeedle(values, locale) : '', 480).trim();
  const { examTypeId, subjectId } = values ?? {};

  const { data } = useQuery({
    queryKey: ['admin-questions-similar', examTypeId, subjectId, locale, text, excludeId],
    queryFn: async () =>
      (
        await api.get<{ items: SimilarRow[] }>('/admin/questions/similar', {
          params: {
            examTypeId,
            subjectId,
            locale,
            text,
            excludeId: excludeId ?? undefined,
            threshold: 0.38,
            limit: 14,
          },
        })
      ).data.items,
    enabled: Boolean(examTypeId && subjectId) && text.length >= 6,
  });

  if (!data?.length) return null;
  const strong = data.filter((row) => row.score >= 0.85);
  const medium = data.filter((row) => row.score >= 0.72);
  const [type, title, rows] =
    strong.length > 0
      ? (['error', 'Очень похожие вопросы — проверьте, не дубликат ли это', strong] as const)
      : medium.length > 0
        ? (['warning', 'Похожие вопросы', medium] as const)
        : (['info', 'Возможные совпадения', data.slice(0, 8)] as const);
  return (
    <Alert
      type={type}
      showIcon
      style={{ marginBottom: 12 }}
      message={title}
      description={
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {rows.map((row) => (
            <li key={row.id}>
              {Math.round(row.score * 100)}%{' '}
              <a href={`/questions?id=${row.id}`} target="_blank" rel="noreferrer">
                {row.preview}
              </a>
            </li>
          ))}
        </ul>
      }
    />
  );
}
