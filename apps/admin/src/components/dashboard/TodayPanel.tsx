import type { ReactNode } from 'react';
import { Alert, Skeleton, Tooltip } from 'antd';
import { ArrowRightOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useHealthSummary, type HealthPeriod, type HealthSummary } from '../../api/health';
import { formatKzt, pluralRu } from '../../lib/format';
import { LoadError } from '../LoadError';

const KASPI_SETUP_URL = 'https://my-test.kz/dashboard/kaspi-setup';

type Metric = {
  key: Exclude<keyof HealthPeriod, 'from' | 'to'>;
  label: string;
  hint: string;
  format?: (value: number) => string;
};

const METRICS: Metric[] = [
  { key: 'signups', label: 'Регистрации', hint: 'Новые аккаунты.' },
  { key: 'started', label: 'Начали тест', hint: 'Сколько учеников начали хотя бы один тест. Тренировка дня не считается.' },
  { key: 'finished', label: 'Завершили тест', hint: 'Сколько учеников дошли до результата, включая тесты, остановленные по времени.' },
  {
    key: 'returned',
    label: 'Вернулись через неделю+',
    hint: 'Сколько учеников решали тест или тренировку дня спустя 7 и более суток после регистрации.',
  },
  { key: 'paidOrders', label: 'Оплаты', hint: 'Оплаченные заказы по времени оплаты, до вычета возвратов.' },
  { key: 'revenueKzt', label: 'Выручка', hint: 'Сумма оплаченных заказов, до вычета возвратов.', format: formatKzt },
];

const count = (value: number) => value.toLocaleString('ru-RU');

function Delta({ current, previous, format }: { current: number; previous: number; format: (n: number) => string }) {
  const diff = current - previous;
  if (diff === 0) return <span className="ops-week__delta">как неделей раньше</span>;
  const tone = diff > 0 ? 'up' : 'down';
  const percent = previous > 0 ? ` (${diff > 0 ? '+' : '−'}${Math.round((Math.abs(diff) / previous) * 100)}%)` : '';
  return (
    <span className={`ops-week__delta ops-week__delta--${tone}`}>
      {diff > 0 ? '↑ +' : '↓ −'}
      {format(Math.abs(diff))}
      {percent}
    </span>
  );
}

function WeekRow({ current, previous }: { current: HealthPeriod; previous: HealthPeriod }) {
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Almaty' });
  return (
    <section className="ops-week" aria-label="Семь дней против прошлых семи">
      <header className="ops-week__head">
        <h2 className="pg-dash__panel-title">Последние 7 дней</h2>
        <p className="pg-dash__panel-sub">
          {day(current.from)} – {day(current.to)} по Алматы. Сравнение — с {day(previous.from)} – {day(previous.to)} до
          того же часа.
        </p>
      </header>
      <dl className="ops-week__grid">
        {METRICS.map(({ key, label, hint, format = count }) => (
          <div key={key} className="ops-week__cell">
            <dt>
              {label}{' '}
              <Tooltip title={hint}>
                <InfoCircleOutlined tabIndex={0} aria-label={hint} />
              </Tooltip>
            </dt>
            <dd>
              <strong>{format(current[key])}</strong>
              <Delta current={current[key]} previous={previous[key]} format={format} />
              <small>было {format(previous[key])}</small>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function QueueCard({ to, label, value, hint, urgent }: { to: string; label: string; value: number; hint: ReactNode; urgent: boolean }) {
  const tone = value === 0 ? 'success' : urgent ? 'danger' : 'warning';
  return (
    <Link to={to} className={`pg-dash__attention-card pg-dash__attention-card--${tone} ops-queue`}>
      <span className="pg-dash__attention-top">
        <span className="pg-dash__attention-label">{label}</span>
        <ArrowRightOutlined />
      </span>
      <strong className="pg-dash__attention-value">{count(value)}</strong>
      <small className="pg-dash__attention-hint">{value === 0 ? 'Всё разобрано' : hint}</small>
    </Link>
  );
}

function KaspiBanner({ kaspi }: { kaspi: HealthSummary['kaspi'] }) {
  if (kaspi?.sessionActive) return null;
  const link = (
    <a href={KASPI_SETUP_URL} target="_blank" rel="noreferrer">
      Войти в Kaspi
    </a>
  );
  if (!kaspi) {
    return (
      <Alert
        type="warning"
        showIcon
        message="Не удалось проверить Kaspi"
        description="Сервис оплаты не ответил вовремя. Если это повторяется, проверьте вход."
        action={link}
      />
    );
  }
  return (
    <Alert
      type="error"
      showIcon
      message={kaspi.configured ? 'Kaspi отключился: оплаты не подтверждаются' : 'Kaspi не подключён'}
      description={
        kaspi.configured
          ? 'Ученики могут заплатить и не получить доступ, пока вход не восстановлен.'
          : 'Оплатить через Kaspi нельзя, пока не выполнен вход.'
      }
      action={link}
    />
  );
}

/** Что требует решения сегодня и как идёт неделя. */
export function TodayPanel() {
  const { data, isPending, isError, isFetching, refetch } = useHealthSummary();

  if (isPending) return <Skeleton active paragraph={{ rows: 5 }} className="pg-dash__skeleton-panel" />;
  if (!data) {
    return (
      <LoadError
        message="Не удалось загрузить очереди и показатели недели"
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    );
  }

  const { queues } = data;
  const reports = queues.reportsPosts + queues.reportsMessages;
  return (
    <>
      {isError ? (
        <LoadError
          message="Показаны прошлые данные: обновить не получилось"
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : null}
      <KaspiBanner kaspi={data.kaspi} />
      <section className="ops-queues" aria-label="Очереди">
        <QueueCard
          to="/appeals"
          label="Апелляции"
          value={queues.appealsPending}
          urgent={false}
          hint={
            queues.appealsUnderReview > 0
              ? `Ждут ответа. Ещё в работе: ${queues.appealsUnderReview}`
              : 'Ученики ждут ответа о вопросах'
          }
        />
        <QueueCard
          to="/leads"
          label="Новые заявки"
          value={queues.leadsNew}
          urgent={queues.leadsOverdue > 0}
          hint={
            queues.leadsOverdue > 0
              ? `${queues.leadsOverdue} ${pluralRu(queues.leadsOverdue, 'ждёт', 'ждут', 'ждут')} больше суток`
              : 'Все моложе суток'
          }
        />
        <QueueCard
          to="/social"
          label="Жалобы в сообществе"
          value={reports}
          urgent={false}
          hint={`Публикации: ${queues.reportsPosts}, сообщения в чатах: ${queues.reportsMessages}`}
        />
      </section>
      <WeekRow current={data.current} previous={data.previous} />
    </>
  );
}
