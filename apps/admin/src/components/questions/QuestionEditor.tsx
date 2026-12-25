import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Divider, Drawer, Form, InputNumber, Modal, Select, Skeleton, Space, Tag, message } from 'antd';
import { HistoryOutlined } from '@ant-design/icons';
import { api } from '../../api/client';
import {
  QUESTION_QUERY_KEYS,
  fetchExamCatalog,
  fetchQuestion,
  type CatalogExam,
  type Question,
} from '../../api/questions';
import { getLocalizedText, getQuestionContentLocale } from '../../lib/questionContent';
import {
  changedPayload,
  createPayload,
  emptyQuestionForm,
  keyChanged,
  questionToForm,
  type QuestionFormValues,
} from '../../lib/questionForm';
import { FieldNote, MarkdownTextArea, QuestionImageUrlsField } from './MediaFields';
import { QuestionHistoryDrawer } from './QuestionHistoryDrawer';
import { AnswerOptionsFields, QuestionTextFields } from './QuestionFields';
import { QuestionPreview } from './QuestionPreview';
import { SimilarQuestions } from './SimilarQuestions';
import { offerRescore } from './offerRescore';

export type EditorTarget =
  | { mode: 'edit'; id: string }
  | { mode: 'create'; preset: Partial<QuestionFormValues> };

const SERVER_ERRORS: Record<string, string> = {
  QUESTION_REQUIRES_AT_LEAST_TWO_ANSWERS: 'Нужно хотя бы два варианта ответа',
  QUESTION_REQUIRES_CORRECT_ANSWER: 'Отметьте верный ответ',
  SINGLE_CHOICE_REQUIRES_EXACTLY_ONE_CORRECT_ANSWER: 'Для типа «Один ответ» верным должен быть ровно один вариант',
  QUESTION_TOPIC_SUBJECT_MISMATCH: 'Тема не относится к выбранному предмету',
  QUESTION_TOPIC_EXAM_MISMATCH: 'Предмет не относится к выбранному экзамену',
};

function saveErrorText(error: unknown): string {
  const details = (error as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  const code = Array.isArray(details) ? details.join('; ') : details;
  return code ? (SERVER_ERRORS[code] ?? `Не сохранено: ${code}`) : 'Не сохранено: нет связи с сервером';
}

/** Каталог показывает активное; у старого вопроса раздел мог быть уже скрыт. */
function options(rows: Array<{ id: string; name: unknown }>, current?: { id: string; name: unknown }) {
  const all = current && !rows.some((row) => row.id === current.id) ? [current, ...rows] : rows;
  return all.map((row) => ({ value: row.id, label: getLocalizedText(row.name) }));
}

function PlacementFields({ catalog, question }: { catalog: CatalogExam[]; question: Question | null }) {
  const form = Form.useFormInstance<QuestionFormValues>();
  const examTypeId = Form.useWatch('examTypeId', { form, preserve: true });
  const subjectId = Form.useWatch('subjectId', { form, preserve: true });
  const subjects = catalog.find((exam) => exam.id === examTypeId)?.subjects ?? [];
  const topics = subjects.find((subject) => subject.id === subjectId)?.topics ?? [];
  return (
    <div className="ops-form-grid">
      <Form.Item name="examTypeId" label="Тип экзамена" rules={[{ required: true }]}>
        <Select
          options={options(catalog, question?.examType)}
          onChange={() => form.setFieldsValue({ subjectId: undefined, topicId: undefined })}
        />
      </Form.Item>
      <Form.Item name="subjectId" label="Предмет" rules={[{ required: true, message: 'Выберите предмет' }]}>
        <Select
          options={options(subjects, question?.examTypeId === examTypeId ? question?.subject : undefined)}
          onChange={() => form.setFieldsValue({ topicId: undefined })}
        />
      </Form.Item>
      <Form.Item name="topicId" label="Тема" rules={[{ required: true, message: 'Выберите тему' }]}>
        <Select
          showSearch
          optionFilterProp="label"
          options={options(topics, question?.subjectId === subjectId ? question?.topic : undefined)}
          placeholder={subjectId ? 'Тема' : 'Сначала предмет'}
        />
      </Form.Item>
      <Form.Item name="contentLocale" label="Язык в тестах" rules={[{ required: true }]}>
        <Select
          options={[
            { value: 'ru', label: 'Русский (RU)' },
            { value: 'kk', label: 'Қазақша (KK)' },
          ]}
        />
      </Form.Item>
      <Form.Item name="type" label="Тип вопроса" rules={[{ required: true }]}>
        <Select
          options={[
            { value: 'single_choice', label: 'Один ответ' },
            { value: 'multiple_choice', label: 'Несколько ответов' },
          ]}
        />
      </Form.Item>
      <Form.Item name="difficulty" label="Сложность" rules={[{ required: true }]}>
        <InputNumber min={1} max={5} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item
        name="scoreWeight"
        label="Балл (ЕНТ)"
        tooltip="Пусто — считается по шаблону теста (вопросы 31–40 профиля по 2)."
      >
        <InputNumber min={1} max={5} placeholder="Авто" style={{ width: '100%' }} />
      </Form.Item>
    </div>
  );
}

function EditorForm({
  question,
  preset,
  onClose,
}: {
  question: Question | null;
  preset: Partial<QuestionFormValues>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form] = Form.useForm<QuestionFormValues>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const initial = useMemo(
    () => (question ? questionToForm(question) : emptyQuestionForm(preset)),
    [question, preset],
  );
  const locale = Form.useWatch('contentLocale', { form, preserve: true }) ?? initial.contentLocale;
  const catalog = useQuery({ queryKey: ['admin-exams-catalog'], queryFn: fetchExamCatalog, staleTime: 60_000 });

  /** Вместе с полями под катом: свёрнутый раздел не должен считаться пустым. */
  const currentValues = () => form.getFieldsValue(true) as QuestionFormValues;
  const isDirty = () =>
    question
      ? Object.keys(changedPayload(question, currentValues())).length > 0
      : JSON.stringify(createPayload(currentValues())) !== JSON.stringify(createPayload(initial));
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (isDirtyRef.current()) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const save = useMutation({
    mutationFn: async () => {
      const values = currentValues();
      if (!question) {
        await api.post('/admin/questions', createPayload(values));
        return { rescoreId: null };
      }
      const changes = changedPayload(question, values);
      // Вопрос без метки языка не попадает ни в русский, ни в казахский тест.
      if (!getQuestionContentLocale(question.metadata)) changes.contentLocale = values.contentLocale;
      if (Object.keys(changes).length > 0) await api.patch(`/admin/questions/${question.id}`, changes);
      return { rescoreId: keyChanged(question, values) ? question.id : null };
    },
    onSuccess: ({ rescoreId }) => {
      const refresh = () =>
        QUESTION_QUERY_KEYS.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));
      onClose();
      refresh();
      message.success(question ? 'Вопрос сохранён' : 'Вопрос создан');
      if (rescoreId) void offerRescore(rescoreId, refresh);
    },
    onError: (error) => message.error(saveErrorText(error)),
  });

  const requestClose = () => {
    if (save.isPending) return;
    if (!isDirty()) {
      onClose();
      return;
    }
    Modal.confirm({
      title: 'Закрыть без сохранения?',
      content: 'Правки этого вопроса пропадут.',
      okText: 'Закрыть',
      okButtonProps: { danger: true },
      cancelText: 'Продолжить правку',
      onOk: onClose,
    });
  };

  return (
    <Drawer
      open
      width="min(1320px, 100vw)"
      onClose={requestClose}
      title={
        <Space>
          {question ? 'Редактирование вопроса' : 'Новый вопрос'}
          {question && !question.isActive ? <Tag color="red">В архиве</Tag> : null}
        </Space>
      }
      extra={
        <Space>
          {question ? (
            <Button icon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>
              История
            </Button>
          ) : null}
          <Button onClick={requestClose}>Отмена</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
            Сохранить
          </Button>
        </Space>
      }
    >
      <div className="ops-editor">
        <Form<QuestionFormValues>
          form={form}
          layout="vertical"
          initialValues={initial}
          onFinish={() => save.mutate()}
          onFinishFailed={({ errorFields }) => {
            message.error(errorFields[0]?.errors[0] ?? 'Проверьте поля формы');
            form.scrollToField(errorFields[0]?.name, { block: 'center' });
          }}
        >
          {catalog.isError ? (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: 12 }}
              message="Не загрузился список предметов и тем"
              action={<Button onClick={() => void catalog.refetch()}>Повторить</Button>}
            />
          ) : null}
          <PlacementFields catalog={catalog.data ?? []} question={question} />
          <QuestionTextFields locale={locale} />
          <SimilarQuestions excludeId={question?.id ?? null} />

          <Divider orientation="left">Варианты ответов</Divider>
          <AnswerOptionsFields locale={locale} />

          <Divider orientation="left">Иллюстрации к условию</Divider>
          <Form.Item name="imageUrls">
            <QuestionImageUrlsField />
          </Form.Item>

          <Divider orientation="left">Объяснение</Divider>
          <FieldNote>Ученик видит его в разборе по подписке.</FieldNote>
          {(['ru', 'kk', 'en'] as const).map((lang) => (
            <Form.Item key={lang} name={`explanation_${lang}`} label={`Объяснение (${lang.toUpperCase()})`}>
              <MarkdownTextArea autoSize={{ minRows: 2, maxRows: 16 }} useQuestionImagePool={false} />
            </Form.Item>
          ))}
        </Form>
        <aside className="ops-editor__preview">
          <QuestionPreview form={form} />
        </aside>
      </div>
      <QuestionHistoryDrawer
        questionId={historyOpen && question ? question.id : null}
        onClose={() => setHistoryOpen(false)}
      />
    </Drawer>
  );
}

const NO_PRESET: Partial<QuestionFormValues> = {};

/** Редактор вопроса поверх любой страницы; `target` = null — закрыт. */
export function QuestionEditor({ target, onClose }: { target: EditorTarget | null; onClose: () => void }) {
  const editingId = target?.mode === 'edit' ? target.id : null;
  const { data, isError, refetch } = useQuery({
    queryKey: ['admin-question-one', editingId],
    queryFn: () => fetchQuestion(editingId!),
    enabled: editingId !== null,
    // Форма берёт данные один раз при открытии: устаревшая копия затёрла бы чужую правку.
    staleTime: 0,
    gcTime: 0,
  });

  if (!target) return null;
  if (target.mode === 'create') {
    return <EditorForm question={null} preset={target.preset} onClose={onClose} />;
  }
  if (data) return <EditorForm key={data.id} question={data} preset={NO_PRESET} onClose={onClose} />;
  return (
    <Drawer open width="min(1320px, 100vw)" title="Редактирование вопроса" onClose={onClose}>
      {isError ? (
        <Alert
          type="error"
          showIcon
          message="Не удалось открыть вопрос"
          action={<Button onClick={() => void refetch()}>Повторить</Button>}
        />
      ) : (
        <Skeleton active paragraph={{ rows: 10 }} />
      )}
    </Drawer>
  );
}
