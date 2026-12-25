import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient, useQueries, keepPreviousData } from '@tanstack/react-query';
import {
  Table,
  Button,
  Input,
  Select,
  Space,
  Tag,
  message,
  Empty,
  Card,
  Segmented,
  Tabs,
  Typography,
  Tooltip,
  Alert,
  Divider,
  Modal,
  Spin,
} from 'antd';
import {
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  GlobalOutlined,
  InfoCircleOutlined,
  QuestionCircleOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
  TableOutlined,
  FilterOutlined,
  FormOutlined,
  DownloadOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import { AdminPageShell } from '../components/AdminPageShell';
import { HigTableCard } from '../components/HigBlocks';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import {
  getLocalizedText,
  getQuestionContentLocale,
  getQuestionPreviewText,
  localeFilterParam,
  localeFilterToTabKey,
  tabKeyToLocaleFilter,
  LOCALE_TAB_KEYS,
  type AdminLocaleFilter,
} from '../lib/questionContent';
import type { QuestionFormValues } from '../lib/questionForm';
import { QuestionEditor, type EditorTarget } from '../components/questions/QuestionEditor';
import { QUESTION_QUERY_KEYS, fetchQuestion, setQuestionActive, type Question } from '../api/questions';

const LIST_PAGE_SIZE = 20;

function formatNowRu() {
  return new Date().toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function filterLabel(f: AdminLocaleFilter) {
  if (f === '') return 'Все';
  if (f === 'kk') return 'KK';
  if (f === 'ru') return 'RU';
  return 'Без метки';
}

type CatalogSearchRow = {
  id: string;
  score: number;
  preview: string;
  subjectSlug?: string | null;
  subjectName?: unknown;
  topicName?: unknown;
};

function localeTag(locale: ReturnType<typeof getQuestionContentLocale>) {
  if (locale === 'kk') return <Tag color="gold">Қазақша</Tag>;
  if (locale === 'ru') return <Tag color="cyan">Русский</Tag>;
  return <Tag color="default">Нет метки</Tag>;
}

export function QuestionsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightId = searchParams.get('id');
  const [page, setPage] = useState(1);
  const [examTypeId, setExamTypeId] = useState<string | undefined>();
  const [subjectId, setSubjectId] = useState<string | undefined>();
  const [localeFilter, setLocaleFilter] = useState<AdminLocaleFilter>('');
  const [previewLang, setPreviewLang] = useState<'kk' | 'ru'>('ru');
  const [catalogSearchTopic, setCatalogSearchTopic] = useState('');
  const [catalogSearchStem, setCatalogSearchStem] = useState('');
  const [catalogSearchAll, setCatalogSearchAll] = useState('');
  const debouncedCatalogTopic = useDebouncedValue(catalogSearchTopic, 420);
  const debouncedCatalogStem = useDebouncedValue(catalogSearchStem, 420);
  const debouncedCatalogAll = useDebouncedValue(catalogSearchAll, 420);
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [editor, setEditor] = useState<EditorTarget | null>(null);

  const localeParams = useMemo(() => localeFilterParam(localeFilter), [localeFilter]);

  const { data: examTypes } = useQuery({
    queryKey: ['exam-types'],
    queryFn: async () => (await api.get('/exams/types')).data,
  });

  useEffect(() => {
    if (!examTypes || examTypes.length === 0 || examTypeId) return;
    if (searchParams.get('id')) return;
    const ent = examTypes.find((e: { slug: string }) => e.slug === 'ent');
    setExamTypeId((ent || examTypes[0]).id);
  }, [examTypes, examTypeId, searchParams]);

  useEffect(() => {
    if (!highlightId) return;
    setEditor({ mode: 'edit', id: highlightId });
    fetchQuestion(highlightId)
      .then((question) => {
        setExamTypeId(question.examTypeId);
        setSubjectId(question.subjectId);
        setStatus(question.isActive ? 'active' : 'archived');
        setPage(1);
      })
      .catch(() => undefined);
  }, [highlightId]);

  const { data: subjects } = useQuery({
    queryKey: ['subjects', examTypeId],
    queryFn: async () => (await api.get(`/exams/types/${examTypeId}/subjects`)).data,
    enabled: !!examTypeId,
  });

  const subjectCountQueries = useQueries({
    queries: (subjects || []).map((s: { id: string }) => ({
      queryKey: ['admin-questions-count', examTypeId, s.id, localeFilter, status],
      queryFn: async () => {
        const { data } = await api.get('/admin/questions', {
          params: { examTypeId, subjectId: s.id, status, page: 1, limit: 1, ...localeParams },
        });
        return { subjectId: s.id, total: data.total as number };
      },
      enabled: !!examTypeId,
      staleTime: 30_000,
    })),
  });

  const subjectTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of subjectCountQueries) {
      const payload = q.data as { subjectId: string; total: number } | undefined;
      if (payload) map.set(payload.subjectId, payload.total);
    }
    return map;
  }, [subjectCountQueries]);

  const examTypeNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const exam of examTypes || []) {
      map.set(exam.id, getLocalizedText((exam as { name: unknown }).name));
    }
    return map;
  }, [examTypes]);

  const subjectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const subj of subjects || []) {
      map.set(subj.id, getLocalizedText((subj as { name: unknown }).name));
    }
    return map;
  }, [subjects]);

  const { data, isFetching } = useQuery({
    queryKey: ['admin-questions', examTypeId, subjectId, page, localeFilter, status],
    queryFn: async () => {
      const { data: res } = await api.get('/admin/questions', {
        params: {
          examTypeId,
          subjectId,
          status,
          page,
          limit: LIST_PAGE_SIZE,
          ...localeParams,
        },
      });
      return res;
    },
    enabled: !!examTypeId,
    placeholderData: keepPreviousData,
  });

  const catalogTopicEnabled = !!examTypeId && debouncedCatalogTopic.trim().length >= 2;
  const catalogStemEnabled = !!examTypeId && debouncedCatalogStem.trim().length >= 4;
  const catalogAllEnabled = !!examTypeId && debouncedCatalogAll.trim().length >= 4;

  const { data: catalogTopicData, isFetching: catalogTopicFetching } = useQuery({
    queryKey: [
      'admin-questions-catalog-search',
      'topic',
      examTypeId,
      subjectId,
      debouncedCatalogTopic,
      previewLang,
    ],
    queryFn: async () => {
      const { data } = await api.get<{ items: CatalogSearchRow[] }>('/admin/questions/similar', {
        params: {
          examTypeId,
          ...(subjectId ? { subjectId } : {}),
          locale: previewLang === 'kk' ? 'kk' : 'ru',
          limit: 40,
          text: debouncedCatalogTopic.trim(),
          searchIn: 'topic',
          threshold: 0.32,
        },
      });
      return data;
    },
    enabled: catalogTopicEnabled,
  });

  const { data: catalogStemData, isFetching: catalogStemFetching } = useQuery({
    queryKey: [
      'admin-questions-catalog-search',
      'stem',
      examTypeId,
      subjectId,
      debouncedCatalogStem,
      previewLang,
    ],
    queryFn: async () => {
      const { data } = await api.get<{ items: CatalogSearchRow[] }>('/admin/questions/similar', {
        params: {
          examTypeId,
          ...(subjectId ? { subjectId } : {}),
          locale: previewLang === 'kk' ? 'kk' : 'ru',
          limit: 40,
          text: debouncedCatalogStem.trim(),
          searchIn: 'stem',
          threshold: 0.4,
        },
      });
      return data;
    },
    enabled: catalogStemEnabled,
  });

  const { data: catalogAllData, isFetching: catalogAllFetching } = useQuery({
    queryKey: [
      'admin-questions-catalog-search',
      'all',
      examTypeId,
      subjectId,
      debouncedCatalogAll,
      previewLang,
    ],
    queryFn: async () => {
      const { data } = await api.get<{ items: CatalogSearchRow[] }>('/admin/questions/similar', {
        params: {
          examTypeId,
          ...(subjectId ? { subjectId } : {}),
          locale: previewLang === 'kk' ? 'kk' : 'ru',
          limit: 40,
          text: debouncedCatalogAll.trim(),
          searchIn: 'all',
          threshold: 0.4,
        },
      });
      return data;
    },
    enabled: catalogAllEnabled,
  });

  const showCatalogTopicHint =
    catalogTopicEnabled && !catalogTopicFetching && !!catalogTopicData && catalogTopicData.items.length === 0;
  const showCatalogStemHint =
    catalogStemEnabled && !catalogStemFetching && !!catalogStemData && catalogStemData.items.length === 0;
  const showCatalogAllHint =
    catalogAllEnabled && !catalogAllFetching && !!catalogAllData && catalogAllData.items.length === 0;

  const openCreate = (text: Partial<QuestionFormValues> = {}) =>
    setEditor({
      mode: 'create',
      preset: { examTypeId, subjectId, contentLocale: previewLang, ...text },
    });

  const openEdit = (record: Pick<Question, 'id'>) => setEditor({ mode: 'edit', id: record.id });

  const closeEditor = () => {
    setEditor(null);
    if (highlightId) setSearchParams({}, { replace: true });
  };

  const catalogSearchColumns: ColumnsType<CatalogSearchRow> = [
    {
      title: 'Сходство',
      width: 88,
      dataIndex: 'score',
      render: (s: number) => <Typography.Text strong>{Math.round(s * 100)}%</Typography.Text>,
    },
    {
      title: 'Предмет',
      width: 110,
      ellipsis: true,
      render: (_: unknown, r: CatalogSearchRow) => r.subjectSlug || '—',
    },
    {
      title: 'Тема (банк)',
      width: 140,
      ellipsis: true,
      render: (_: unknown, r: CatalogSearchRow) => getLocalizedText(r.topicName) || '—',
    },
    {
      title: 'Фрагмент',
      ellipsis: true,
      dataIndex: 'preview',
      render: (text: string) => (
        <Tooltip title={text && text.length > 120 ? text : undefined}>
          <span>{text || '—'}</span>
        </Tooltip>
      ),
    },
    {
      title: '',
      width: 100,
      fixed: 'right',
      render: (_: unknown, r: CatalogSearchRow) => (
        <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit({ id: r.id })}>
          Изменить
        </Button>
      ),
    },
  ];

  const changeStatus = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => setQuestionActive(id, isActive),
    onSuccess: (_, { isActive }) => {
      QUESTION_QUERY_KEYS.forEach((queryKey) => void queryClient.invalidateQueries({ queryKey }));
      message.success(isActive ? 'Вопрос снова в тестах' : 'Вопрос убран в архив');
    },
    onError: () => message.error('Не удалось изменить статус вопроса'),
  });

  const columns: ColumnsType<Question> = useMemo(
    () => [
      {
        title: (
          <Space size={8}>
            <span>Текст вопроса</span>
            <Tooltip title="Превью: заголовок + условие (если заданы отдельно)">
              <Segmented
                size="small"
                value={previewLang}
                onChange={(v) => setPreviewLang(v as 'kk' | 'ru')}
                options={[
                  { label: 'KK', value: 'kk' },
                  { label: 'RU', value: 'ru' },
                ]}
              />
            </Tooltip>
          </Space>
        ),
        render: (_: unknown, record: Question) => {
          const text = getQuestionPreviewText(record, previewLang) || '—';
          const s = String(text);
          const short = s.length > 88 ? `${s.slice(0, 88)}…` : s;
          return (
            <Tooltip title={s.length > 88 ? s : undefined}>
              <span>{short}</span>
            </Tooltip>
          );
        },
      },
      {
        title: (
          <Space size={4}>
            <GlobalOutlined />
            Язык контента
          </Space>
        ),
        width: 130,
        render: (_: unknown, record: Question) => localeTag(getQuestionContentLocale(record.metadata)),
      },
      {
        title: 'Группа',
        width: 220,
        render: (_: unknown, record: Question) => {
          const examLabel =
            getLocalizedText(record.examType?.name) || examTypeNameMap.get(record.examTypeId) || '';
          const subjectLabel =
            getLocalizedText(record.subject?.name) || subjectNameMap.get(record.subjectId) || '';

          if (!examLabel && !subjectLabel) return '—';

          return (
            <Space size={4} wrap>
              {examLabel && <Tag color="blue">{examLabel}</Tag>}
              {subjectLabel && <Tag color="purple">{subjectLabel}</Tag>}
            </Space>
          );
        },
      },
      {
        title: 'Тип',
        dataIndex: 'type',
        width: 120,
        render: (v: string) => <Tag>{v}</Tag>,
      },
      {
        title: 'Сложность',
        dataIndex: 'difficulty',
        width: 100,
        render: (v: number) => '⭐'.repeat(v),
      },
      {
        title: 'Балл',
        width: 72,
        render: (_: unknown, r: Question) =>
          r.scoreWeight != null ? <Tag>{r.scoreWeight}</Tag> : <Tag color="default">авто</Tag>,
      },
      {
        title: 'Вариантов',
        render: (_: unknown, record: Question) => record.answerOptions?.length || 0,
        width: 90,
      },
      {
        title: 'Активен',
        dataIndex: 'isActive',
        width: 80,
        render: (v: boolean) =>
          v ? <Tag color="green">Да</Tag> : <Tag color="red">Нет</Tag>,
      },
      {
        title: 'Действия',
        width: 150,
        fixed: 'right',
        render: (_: unknown, record: Question) => (
          <Space size={0}>
            <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(record)} aria-label="Изменить" />
            {record.isActive ? (
              <Button
                type="text"
                icon={<DeleteOutlined />}
                danger
                aria-label="Убрать в архив"
                onClick={() => {
                  Modal.confirm({
                    title: 'Убрать вопрос в архив?',
                    content: 'Он перестанет попадать в новые тесты. Прошлые результаты сохранятся, вопрос можно вернуть.',
                    okText: 'В архив',
                    okButtonProps: { danger: true },
                    cancelText: 'Отмена',
                    onOk: () => changeStatus.mutate({ id: record.id, isActive: false }),
                  });
                }}
              />
            ) : (
              <Button
                type="link"
                size="small"
                icon={<UndoOutlined />}
                onClick={() => changeStatus.mutate({ id: record.id, isActive: true })}
              >
                Вернуть
              </Button>
            )}
          </Space>
        ),
      },
    ],
    [previewLang, examTypeNameMap, subjectNameMap, changeStatus.mutate],
  );

  const listItems = data?.items ?? [];
  const listPageCount = useMemo(() => {
    if (!examTypeId || data == null) return 1;
    return Math.max(1, Math.ceil((data.total ?? 0) / LIST_PAGE_SIZE));
  }, [examTypeId, data]);

  return (
    <AdminPageShell>
      <div className="pg-questions">
        <div className="pg-questions__hero pg-dash__hero">
          <div>
            <p className="pg-dash__eyebrow">
              <FormOutlined /> Банк вопросов
            </p>
            <h1 className="pg-dash__headline">Вопросы</h1>
            <p className="pg-dash__lede">
              Языковые вкладки, тип экзамена и предмет, поиск по каталогу и редактор с предпросмотром. Сначала выберите
              тип экзамена, чтобы увидеть таблицу.
            </p>
          </div>
          <div className="pg-dash__hero-aside">
            <Button
              icon={<DownloadOutlined />}
              onClick={() => {
                const params = new URLSearchParams();
                if (examTypeId) params.set('examTypeId', examTypeId);
                if (subjectId) params.set('subjectId', subjectId);
                if (localeFilter === 'kk' || localeFilter === 'ru') {
                  params.set('contentLocale', localeFilter);
                }
                const query = params.toString() ? `?${params.toString()}` : '';
                window.open(`/admin/questions/export${query}`, '_blank');
              }}
            >
              Экспорт
            </Button>
            <span className="pg-dash__date">{formatNowRu()}</span>
            <span
              className={examTypeId && isFetching ? 'pg-dash__pill pg-dash__pill--sync' : 'pg-dash__pill'}
            >
              {examTypeId && isFetching ? (
                <>
                  <ThunderboltOutlined /> Обновление…
                </>
              ) : (
                'Данные на момент загрузки'
              )}
            </span>
          </div>
        </div>

        <div className="pg-questions__stat-strip">
          <div className="pg-questions__stat pg-questions__stat--blue">
            <span className="pg-questions__stat-icon">
              <QuestionCircleOutlined />
            </span>
            <div className="pg-questions__stat-body">
              <span className="pg-questions__stat-k">Всего (по фильтру)</span>
              <span className="pg-questions__stat-v">
                {examTypeId ? (data?.total ?? 0).toLocaleString('ru-RU') : '—'}
              </span>
            </div>
          </div>
          <div className="pg-questions__stat pg-questions__stat--violet">
            <span className="pg-questions__stat-icon">
              <UnorderedListOutlined />
            </span>
            <div className="pg-questions__stat-body">
              <span className="pg-questions__stat-k">На странице</span>
              <span className="pg-questions__stat-v">{examTypeId ? listItems.length : '—'}</span>
            </div>
          </div>
          <div className="pg-questions__stat pg-questions__stat--teal">
            <span className="pg-questions__stat-icon">
              <TableOutlined />
            </span>
            <div className="pg-questions__stat-body">
              <span className="pg-questions__stat-k">Номер страницы</span>
              <span className="pg-questions__stat-v">
                {examTypeId ? (
                  <>
                    {page} / {listPageCount}
                  </>
                ) : (
                  '—'
                )}
              </span>
            </div>
          </div>
          <div className="pg-questions__stat pg-questions__stat--amber">
            <span className="pg-questions__stat-icon">
              <FilterOutlined />
            </span>
            <div className="pg-questions__stat-body">
              <span className="pg-questions__stat-k">Язык контента</span>
              <span className="pg-questions__stat-v pg-questions__stat-v--sm">{filterLabel(localeFilter)}</span>
            </div>
          </div>
        </div>

        <div className="pg-questions__header-row">
          <div />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Tooltip
              title={
                <>
                  Условие: JSON <Typography.Text code>topicLine</Typography.Text> +{' '}
                  <Typography.Text code>text</Typography.Text>. Похожие вопросы — по словам и биграммам (≥0,85 — возможный
                  дубликат).
                </>
              }
            >
              <Button type="text" icon={<InfoCircleOutlined />} size="small" style={{ color: 'var(--admin-muted)' }} />
            </Tooltip>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate()}>
              Добавить
            </Button>
          </div>
        </div>

        <div className="pg-questions__locale pg-questions__locale--accent">
          <p className="pg-questions__tool-label">Метка языка в контенте</p>
          <Tabs
            className="hig-page-tabs"
            activeKey={localeFilterToTabKey(localeFilter)}
            onChange={(key) => {
              setLocaleFilter(tabKeyToLocaleFilter(key));
              setPage(1);
              if (key === LOCALE_TAB_KEYS.kk) setPreviewLang('kk');
              if (key === LOCALE_TAB_KEYS.ru) setPreviewLang('ru');
            }}
            type="line"
            size="large"
            items={[
              {
                key: LOCALE_TAB_KEYS.all,
                label: (
                  <span>
                    <strong>Барлығы</strong>
                    <Typography.Text type="secondary" style={{ marginLeft: 8, fontWeight: 400 }}>
                      / Все
                    </Typography.Text>
                  </span>
                ),
              },
              {
                key: LOCALE_TAB_KEYS.kk,
                label: (
                  <span>
                    <Tag color="gold" style={{ marginRight: 8 }}>
                      KK
                    </Tag>
                    Қазақша
                  </span>
                ),
              },
              {
                key: LOCALE_TAB_KEYS.ru,
                label: (
                  <span>
                    <Tag color="cyan" style={{ marginRight: 8 }}>
                      RU
                    </Tag>
                    Русский
                  </span>
                ),
              },
              {
                key: LOCALE_TAB_KEYS.unset,
                label: 'Без метки',
              },
            ]}
          />
        </div>

        <div className="pg-questions__section">
          <div className="pg-questions__section-head">
            <h2 className="pg-questions__section-title">Тип и предмет</h2>
            <p className="pg-questions__section-desc">
              Список вопросов и поиск в каталоге привязаны к выбранному экзамену.
            </p>
          </div>
      <Card className="hig-filter-card" size="small" styles={{ body: { padding: '16px 20px' } }} style={{ marginBottom: 0 }}>
        <Space wrap size={[12, 12]} align="center">
          <Select
            placeholder="Тип экзамена"
            allowClear
            style={{ width: 220 }}
            value={examTypeId}
            onChange={(value) => {
              setExamTypeId(value);
              setSubjectId(undefined);
              setPage(1);
            }}
            options={(examTypes || []).map((e: { id: string; name: unknown }) => ({
              value: e.id,
              label: getLocalizedText(e.name),
            }))}
          />
          {examTypeId && (
            <Select
              placeholder="Предмет"
              allowClear
              style={{ width: 220 }}
              value={subjectId}
              onChange={(value) => {
                setSubjectId(value);
                setPage(1);
              }}
              options={(subjects || []).map((s: { id: string; name: unknown }) => ({
                value: s.id,
                label: getLocalizedText(s.name),
              }))}
            />
          )}
          <Segmented<'active' | 'archived'>
            aria-label="Статус вопросов"
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { label: 'В тестах', value: 'active' },
              { label: 'Архив', value: 'archived' },
            ]}
          />
        </Space>
      </Card>
        </div>

      {!!examTypeId && (
        <div className="pg-questions__section">
          <div className="pg-questions__section-head">
            <h2 className="pg-questions__section-title">Поиск в каталоге</h2>
            <p className="pg-questions__section-desc">
              Независимые поиски по topicLine, тексту и общий — в пределах выбранного экзамена (и предмета, если задан).
            </p>
          </div>
        <Card className="hig-questions-search-card" size="small" title="Поиск по каталогу вопросов" style={{ marginBottom: 0 }}>
          <Space direction="vertical" style={{ width: '100%' }} size={16}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Три независимых запроса: по подписи блока (topicLine), по тексту вопроса (материал + условие + подсказка) и
              общий по всем полям. Сравнение идёт по RU и KK одновременно. Переключатель KK/RU над таблицей влияет на
              приоритет превью в результатах. Без выбора предмета поиск охватывает все предметы типа экзамена.
            </Typography.Text>

            <div>
              <Typography.Text strong>По названию блока (topicLine)</Typography.Text>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 8, fontSize: 12 }}>
                Не менее 2 символов.
              </Typography.Paragraph>
              <Input
                allowClear
                placeholder="Например: Тапсырма 3, §12…"
                value={catalogSearchTopic}
                onChange={(e) => setCatalogSearchTopic(e.target.value)}
                suffix={catalogTopicFetching ? <Spin size="small" /> : null}
              />
              <Table<CatalogSearchRow>
                style={{ marginTop: 10 }}
                size="small"
                rowKey="id"
                columns={catalogSearchColumns}
                dataSource={catalogTopicData?.items ?? []}
                pagination={{ pageSize: 8, hideOnSinglePage: true, size: 'small' }}
                locale={{ emptyText: catalogTopicEnabled && !catalogTopicFetching ? 'Нет совпадений' : ' ' }}
                scroll={{ x: 620 }}
              />
              {showCatalogTopicHint && (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginTop: 8 }}
                  message="Похожих по названию блока не найдено"
                  description={
                    <Button type="primary" size="small" onClick={() => openCreate({ [`topic_${previewLang}`]: debouncedCatalogTopic.trim() })}>
                      Создать вопрос с этой подписью блока
                    </Button>
                  }
                />
              )}
            </div>

            <Divider style={{ margin: '4px 0' }} />

            <div>
              <Typography.Text strong>По тексту вопроса (материал и условие)</Typography.Text>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 8, fontSize: 12 }}>
                Не менее 4 символов. Без учёта topicLine.
              </Typography.Paragraph>
              <Input
                allowClear
                placeholder="Фрагмент условия или текста для чтения…"
                value={catalogSearchStem}
                onChange={(e) => setCatalogSearchStem(e.target.value)}
                suffix={catalogStemFetching ? <Spin size="small" /> : null}
              />
              <Table<CatalogSearchRow>
                style={{ marginTop: 10 }}
                size="small"
                rowKey="id"
                columns={catalogSearchColumns}
                dataSource={catalogStemData?.items ?? []}
                pagination={{ pageSize: 8, hideOnSinglePage: true, size: 'small' }}
                locale={{ emptyText: catalogStemEnabled && !catalogStemFetching ? 'Нет совпадений' : ' ' }}
                scroll={{ x: 620 }}
              />
              {showCatalogStemHint && (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginTop: 8 }}
                  message="Похожих по тексту не найдено"
                  description={
                    <Button type="primary" size="small" onClick={() => openCreate({ [`stem_${previewLang}`]: debouncedCatalogStem.trim() })}>
                      Создать вопрос с этим текстом в условии
                    </Button>
                  }
                />
              )}
            </div>

            <Divider style={{ margin: '4px 0' }} />

            <div>
              <Typography.Text strong>Общий поиск</Typography.Text>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 8, fontSize: 12 }}>
                Не менее 4 символов. Учитываются материал, подпись блока и условие.
              </Typography.Paragraph>
              <Input
                allowClear
                placeholder="Любой фрагмент из вопроса…"
                value={catalogSearchAll}
                onChange={(e) => setCatalogSearchAll(e.target.value)}
                suffix={catalogAllFetching ? <Spin size="small" /> : null}
              />
              <Table<CatalogSearchRow>
                style={{ marginTop: 10 }}
                size="small"
                rowKey="id"
                columns={catalogSearchColumns}
                dataSource={catalogAllData?.items ?? []}
                pagination={{ pageSize: 8, hideOnSinglePage: true, size: 'small' }}
                locale={{ emptyText: catalogAllEnabled && !catalogAllFetching ? 'Нет совпадений' : ' ' }}
                scroll={{ x: 620 }}
              />
              {showCatalogAllHint && (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginTop: 8 }}
                  message="Совпадений не найдено"
                  description={
                    <Button type="primary" size="small" onClick={() => openCreate({ [`stem_${previewLang}`]: debouncedCatalogAll.trim() })}>
                      Создать вопрос с этим текстом
                    </Button>
                  }
                />
              )}
            </div>
          </Space>
        </Card>
        </div>
      )}

      {!!examTypeId && (subjects?.length || 0) > 0 && (
        <div className="pg-questions__section">
          <div className="pg-questions__section-head">
            <h2 className="pg-questions__section-title">Быстрый выбор предмета</h2>
            <p className="pg-questions__section-desc">Фильтр списка ниже; «Все» — по всем предметам типа.</p>
          </div>
        <div className="hig-questions-subject-chips" style={{ marginBottom: 0 }}>
            <Button
              type={!subjectId ? 'primary' : 'default'}
              size="small"
              onClick={() => {
                setSubjectId(undefined);
                setPage(1);
              }}
            >
              Все ({data?.total ?? 0})
            </Button>
            {(subjects || []).map((s: { id: string; name: unknown }) => (
              <Button
                key={s.id}
                type={subjectId === s.id ? 'primary' : 'default'}
                size="small"
                onClick={() => {
                  setSubjectId(s.id);
                  setPage(1);
                }}
              >
                {getLocalizedText(s.name)} ({subjectTotals.get(s.id) ?? 0})
              </Button>
            ))}
        </div>
        </div>
      )}

      <div className="pg-questions__section">
        <div className="pg-questions__section-head">
          <h2 className="pg-questions__section-title">Список вопросов</h2>
          <p className="pg-questions__section-desc">
            Редактирование и дубликаты — в строке. Выберите тип экзамена, чтобы подгрузить данные.
          </p>
        </div>
        <HigTableCard className="pg-questions__table-card">
          <Table<Question>
            columns={columns}
            dataSource={examTypeId ? data?.items || [] : []}
            rowKey="id"
            rowClassName={(record) => (highlightId && record.id === highlightId ? 'admin-row-highlight' : '')}
            loading={!!examTypeId && isFetching}
            pagination={{
              current: page,
              total: data?.total || 0,
              pageSize: LIST_PAGE_SIZE,
              onChange: setPage,
              showTotal: (total) => `Всего: ${total.toLocaleString('ru-RU')}`,
              showSizeChanger: false,
            }}
            size="middle"
            scroll={{ x: 1100 }}
            locale={{
              emptyText: examTypeId ? (
                <Empty description="По выбранным фильтрам вопросов нет" />
              ) : (
                <Empty description="Сначала выберите тип экзамена" />
              ),
            }}
          />
        </HigTableCard>
      </div>
      </div>

      <QuestionEditor target={editor} onClose={closeEditor} />
    </AdminPageShell>
  );
}
