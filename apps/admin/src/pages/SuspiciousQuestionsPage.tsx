import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Empty, Select, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { AlertOutlined, EditOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import {
  fetchExamCatalog,
  type SuspicionReason,
  type SuspiciousQuestion,
  type SuspiciousQuestions,
} from '../api/questions';
import { AdminPageShell } from '../components/AdminPageShell';
import { HigTableCard } from '../components/HigBlocks';
import { LoadError } from '../components/LoadError';
import { PageHero } from '../components/PageHero';
import { QuestionEditor, type EditorTarget } from '../components/questions/QuestionEditor';
import { RichText } from '../components/questions/RichText';
import { getLocalizedText, getQuestionPreviewText, pickContentLang } from '../lib/questionContent';

const PAGE_SIZE = 20;

const REASONS: Record<SuspicionReason, { label: string; hint: string; color: string }> = {
  wrong_option_preferred: {
    label: 'Неверный популярнее ключа',
    hint: 'Один неверный вариант выбирают хотя бы в 1,5 раза чаще верного. Чаще всего это ошибка в ключе.',
    color: 'red',
  },
  below_guess: {
    label: 'Хуже угадывания',
    hint: 'Верных ответов меньше, чем было бы при выборе наугад.',
    color: 'orange',
  },
  appeals: { label: 'Жалобы', hint: 'Две и более жалобы после последней правки вопроса.', color: 'purple' },
  ai_unhelpful: {
    label: 'AI-разбор не помог',
    hint: 'Так ответили двое и больше учеников. Проверьте условие и добавьте своё объяснение: AI на него опирается.',
    color: 'blue',
  },
};

const percent = (share: number) => `${Math.round(share * 100)}%`;

function optionText(question: SuspiciousQuestion, content: unknown): string {
  const lang = question.metadata?.contentLocale === 'kk' ? 'kk' : 'ru';
  return pickContentLang(content, lang) || getLocalizedText(content);
}

function OptionBars({ question }: { question: SuspiciousQuestion }) {
  return (
    <ul className="ops-bars">
      {question.options.map((option, i) => (
        <li key={option.id} className={option.isCorrect ? 'is-correct' : undefined}>
          <span className="ops-bars__letter">{String.fromCharCode(65 + i)}</span>
          <span className="ops-bars__text">
            <RichText text={optionText(question, option.content)} />
            {option.isCorrect ? <em> — ключ</em> : null}
          </span>
          <span className="ops-bars__track" aria-hidden>
            <span style={{ width: percent(option.share) }} />
          </span>
          <span className="ops-bars__value">
            {percent(option.share)} · {option.count}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SuspiciousQuestionsPage() {
  const [page, setPage] = useState(1);
  const [subjectId, setSubjectId] = useState<string | undefined>();
  const [editor, setEditor] = useState<EditorTarget | null>(null);

  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin-suspicious-questions', subjectId, page],
    queryFn: async () =>
      (
        await api.get<SuspiciousQuestions>('/admin/questions/suspicious', {
          params: { subjectId, page, limit: PAGE_SIZE },
        })
      ).data,
    placeholderData: keepPreviousData,
  });
  const { data: catalog } = useQuery({
    queryKey: ['admin-exams-catalog'],
    queryFn: fetchExamCatalog,
    staleTime: 60_000,
  });

  const columns: ColumnsType<SuspiciousQuestion> = [
    {
      title: 'Вопрос',
      width: 340,
      render: (_, question) => (
        <div className="ops-suspicious__question">
          <RichText text={getQuestionPreviewText(question, 'ru') || '—'} />
          <small>
            {getLocalizedText(question.subject.name)} · {getLocalizedText(question.topic.name)}
          </small>
          <Space size={4} wrap>
            {question.reasons.map((reason) => (
              <Tooltip key={reason} title={REASONS[reason].hint}>
                <Tag color={REASONS[reason].color}>{REASONS[reason].label}</Tag>
              </Tooltip>
            ))}
          </Space>
        </div>
      ),
    },
    {
      title: 'Что выбирают ученики',
      render: (_, question) => <OptionBars question={question} />,
    },
    {
      title: 'Верно',
      width: 120,
      render: (_, question) => (
        <div className="ops-suspicious__stat">
          <strong>{question.accuracy === null ? '—' : percent(question.accuracy)}</strong>
          <small>наугад {percent(question.guessChance)}</small>
        </div>
      ),
    },
    {
      title: 'Ответов / жалоб',
      width: 130,
      render: (_, question) => (
        <div className="ops-suspicious__stat">
          <strong>{question.answered.toLocaleString('ru-RU')}</strong>
          <small>жалоб: {question.appeals}</small>
          {question.aiUnhelpful > 0 ? <small>AI не помог: {question.aiUnhelpful}</small> : null}
        </div>
      ),
    },
    {
      title: '',
      width: 130,
      render: (_, question) => (
        <Button icon={<EditOutlined />} onClick={() => setEditor({ mode: 'edit', id: question.id })}>
          Открыть
        </Button>
      ),
    },
  ];

  return (
    <AdminPageShell>
      <PageHero
        eyebrow="Банк вопросов"
        eyebrowIcon={<AlertOutlined />}
        title="Подозрительные вопросы"
        lede={`Ответы учеников намекают на ошибку в ключе или условии. Сначала самые вероятные. По долям судим от ${
          data?.minAnswers ?? 20
        } ответов, пропуски не считаем.`}
      />
      <Space style={{ marginBottom: 16 }} wrap>
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Все предметы"
          aria-label="Предмет"
          style={{ width: 260 }}
          value={subjectId}
          onChange={(value) => {
            setSubjectId(value);
            setPage(1);
          }}
          options={(catalog ?? []).map((exam) => ({
            label: getLocalizedText(exam.name),
            options: exam.subjects.map((subject) => ({ value: subject.id, label: getLocalizedText(subject.name) })),
          }))}
        />
      </Space>
      {isError ? (
        <LoadError message="Не удалось загрузить список" onRetry={() => void refetch()} retrying={isFetching} />
      ) : (
        <HigTableCard>
          <Table<SuspiciousQuestion>
            rowKey="id"
            columns={columns}
            dataSource={data?.items}
            loading={isFetching}
            scroll={{ x: 1040 }}
            locale={{ emptyText: <Empty description="Подозрительных вопросов нет" /> }}
            pagination={{
              current: page,
              pageSize: PAGE_SIZE,
              total: data?.total ?? 0,
              onChange: setPage,
              showSizeChanger: false,
              showTotal: (total) => `Всего: ${total.toLocaleString('ru-RU')}`,
            }}
          />
        </HigTableCard>
      )}
      <QuestionEditor target={editor} onClose={() => setEditor(null)} />
    </AdminPageShell>
  );
}
