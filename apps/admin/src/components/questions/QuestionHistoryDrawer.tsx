import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Drawer, Empty, Skeleton, Timeline } from 'antd';
import { api } from '../../api/client';
import type { AnswerOption, QuestionHistoryEntry } from '../../api/questions';
import { getLocalizedText } from '../../lib/questionContent';
import { offerRescore } from './offerRescore';

const ACTION_LABEL: Record<string, string> = {
  'question.created': 'Создан',
  'question.updated': 'Изменён',
  'question.archived': 'Убран в архив',
  'question.restored': 'Возвращён из архива',
  'question.rescored': 'Пересчитаны прошлые тесты',
};

const FIELD_LABEL: Record<string, string> = {
  topicId: 'Тема',
  subjectId: 'Предмет',
  examTypeId: 'Экзамен',
  difficulty: 'Сложность',
  type: 'Тип вопроса',
  scoreWeight: 'Балл',
  content: 'Условие',
  explanation: 'Объяснение',
  imageUrls: 'Изображения',
  metadata: 'Язык контента',
  isActive: 'Активен',
  answerOptions: 'Варианты ответа',
};

const TYPE_LABEL: Record<string, string> = {
  single_choice: 'один ответ',
  multiple_choice: 'несколько ответов',
};

const SLOT_FIELDS = ['passage', 'topicLine', 'text', 'hint'] as const;

function localizedLines(value: unknown): string {
  if (!value || typeof value !== 'object') return String(value ?? '—');
  return Object.entries(value)
    .map(([lang, slot]) => {
      const text =
        slot && typeof slot === 'object'
          ? SLOT_FIELDS.map((field) => (slot as Partial<Record<string, string>>)[field]).filter(Boolean).join('\n')
          : slot;
      return text ? `${lang.toUpperCase()}: ${text}` : '';
    })
    .filter(Boolean)
    .join('\n');
}

function fieldText(field: string, value: unknown): string {
  if (value === null || value === undefined) return '—';
  switch (field) {
    case 'answerOptions':
      return (value as AnswerOption[])
        .map((option, i) => {
          const mark = option.isCorrect ? '✓' : ' ';
          return `${mark} ${String.fromCharCode(65 + i)}. ${getLocalizedText(option.content)}`;
        })
        .join('\n');
    case 'content':
    case 'explanation':
      return localizedLines(value) || '—';
    case 'metadata':
      return (value as { contentLocale?: string }).contentLocale?.toUpperCase() ?? '—';
    case 'type':
      return TYPE_LABEL[String(value)] ?? String(value);
    case 'isActive':
      return value ? 'да' : 'нет';
    case 'imageUrls':
      return (value as string[]).join('\n') || '—';
    default:
      return String(value);
  }
}

function RescoreSummary({ after }: { after: Record<string, unknown> | null }) {
  if (!after) return null;
  return (
    <p className="ops-history__meta">
      Проверено {String(after.checked)}, изменилось {String(after.updated)}, пропущено {String(after.skipped)}
    </p>
  );
}

function Changes({ entry }: { entry: QuestionHistoryEntry }) {
  if (entry.action === 'question.rescored') return <RescoreSummary after={entry.after} />;
  if (entry.action !== 'question.updated') return null;
  return (
    <dl className="ops-history__changes">
      {Object.keys(entry.after ?? {}).map((field) => (
        <div key={field}>
          <dt>{FIELD_LABEL[field] ?? field}</dt>
          <dd>
            <pre className="ops-history__before">{fieldText(field, entry.before?.[field])}</pre>
            <pre className="ops-history__after">{fieldText(field, entry.after?.[field])}</pre>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function QuestionHistoryDrawer({ questionId, onClose }: { questionId: string | null; onClose: () => void }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['admin-question-history', questionId],
    queryFn: async () => (await api.get<QuestionHistoryEntry[]>(`/admin/questions/${questionId}/history`)).data,
    enabled: questionId !== null,
  });

  return (
    <Drawer
      title="История вопроса"
      width={640}
      open={questionId !== null}
      onClose={onClose}
      extra={
        <Button onClick={() => questionId && void offerRescore(questionId, () => void refetch())}>
          Пересчитать прошлые тесты
        </Button>
      }
    >
      {isError ? (
        <Alert
          type="error"
          showIcon
          message="Не удалось загрузить историю"
          action={<Button onClick={() => void refetch()}>Повторить</Button>}
        />
      ) : isPending ? (
        <Skeleton active />
      ) : data.length === 0 ? (
        <Empty description="Правок пока нет: история ведётся с этого обновления" />
      ) : (
        <Timeline
          items={data.map((entry) => ({
            key: entry.id,
            color: entry.action === 'question.archived' ? 'red' : 'blue',
            children: (
              <>
                <strong>{ACTION_LABEL[entry.action] ?? entry.action}</strong>
                <p className="ops-history__meta">
                  {entry.actor.name ?? 'Администратор'} ·{' '}
                  {new Date(entry.createdAt).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
                <Changes entry={entry} />
              </>
            ),
          }))}
        />
      )}
    </Drawer>
  );
}
