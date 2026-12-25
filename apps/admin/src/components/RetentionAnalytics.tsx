import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Select, Table, Typography } from 'antd';
import { api } from '../api/client';

type Cohort = {
  week: string;
  signups: number;
  started: number;
  finished: number;
  finishedTwice: number;
  dailyPractice: number;
  activeDay1: number | null;
  activeDay7Plus: number | null;
  paid: number;
};
type Paywall = { feature: 'result_upsell' | 'attempt_limit'; shown: number; clicked: number };
type Report = { cohorts: Cohort[]; paywall: Paywall[] };

const features: Record<Paywall['feature'], string> = {
  result_upsell: 'Блок «до гранта» на результате',
  attempt_limit: 'Окно «попытки закончились»',
};
const metrics: { key: Exclude<keyof Cohort, 'week' | 'signups'>; title: string }[] = [
  { key: 'started', title: 'Начали тест' },
  { key: 'finished', title: 'Завершили тест' },
  { key: 'finishedTwice', title: 'Завершили 2+' },
  { key: 'dailyPractice', title: 'Тренировка дня' },
  { key: 'activeDay1', title: 'Вернулись на 1-й день' },
  { key: 'activeDay7Plus', title: 'Активны с 7-го дня' },
  { key: 'paid', title: 'Оплатили' },
];
const share = (value: number | null, total: number) => {
  if (value === null) return <Typography.Text type="secondary">рано</Typography.Text>;
  if (!total) return '—';
  return <>{Math.round((100 * value) / total)}% <Typography.Text type="secondary">({value})</Typography.Text></>;
};

export function RetentionAnalytics() {
  const [weeks, setWeeks] = useState(8);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['retention-analytics', weeks],
    queryFn: async () => (await api.get<Report>('/admin/analytics/retention', { params: { weeks } })).data,
  });
  if (error) return <Alert type="error" message="Не удалось загрузить отчёт по возвратам" action={<Button onClick={() => void refetch()}>Повторить</Button>} />;
  if (!data) return <Card loading={isLoading} />;
  return <>
    <Card
      title="Возвраты по неделям регистрации"
      extra={<Select aria-label="Число недель" value={weeks} onChange={setWeeks} options={[4, 8, 12, 26].map((value) => ({ value, label: `${value} нед.` }))} />}
    >
      <Typography.Paragraph type="secondary">
        Неделя — с понедельника по Алматы, без администраторов; выбранный выше период на эту таблицу не влияет.
        Тренировка дня — не тест. «Вернулись» и «активны» — начали тест или ответили на вопрос тренировки на
        следующий календарный день после регистрации или на 7-й и позже. «Рано» — этот день ещё не прошёл у всей когорты.
      </Typography.Paragraph>
      <Table
        size="small"
        pagination={false}
        scroll={{ x: 900 }}
        rowKey="week"
        dataSource={[...data.cohorts].reverse()}
        columns={[
          { title: 'Неделя с', dataIndex: 'week', render: (week: string) => week.split('-').reverse().join('.') },
          { title: 'Регистрации', dataIndex: 'signups' },
          ...metrics.map(({ key, title }) => ({ title, key, render: (_: unknown, row: Cohort) => share(row[key], row.signups) })),
        ]}
      />
    </Card>
    <Card title="Платные окна за 30 дней">
      <Typography.Paragraph type="secondary">
        Уникальные ученики. «Нажали» — только те из увидевших, кто после показа нажал на тариф.
      </Typography.Paragraph>
      <Table
        size="small"
        pagination={false}
        rowKey="feature"
        dataSource={data.paywall}
        columns={[
          { title: 'Окно', dataIndex: 'feature', render: (feature: Paywall['feature']) => features[feature] },
          { title: 'Увидели', dataIndex: 'shown' },
          { title: 'Нажали', key: 'clicked', render: (_: unknown, row: Paywall) => share(row.clicked, row.shown) },
        ]}
      />
    </Card>
  </>;
}
