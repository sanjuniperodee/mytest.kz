import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Drawer,
  Input,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  ContactsOutlined,
  PhoneOutlined,
  SearchOutlined,
  StarOutlined,
  WhatsAppOutlined,
} from '@ant-design/icons';
import { api } from '../api/client';
import { HEALTH_SUMMARY_KEY } from '../api/health';
import { AdminPageShell } from '../components/AdminPageShell';
import { PageHero } from '../components/PageHero';
import { pluralRu } from '../lib/format';
import { telUrl, whatsappUrl } from '../lib/phone';

type LeadStatus = 'new' | 'contacted' | 'qualified' | 'converted' | 'closed';

type Lead = {
  id: string;
  name: string;
  phone: string;
  message: string | null;
  source: string;
  status: LeadStatus;
  adminNote: string | null;
  contactedAt: string | null;
  notificationStatus: 'pending' | 'sent' | 'failed';
  createdAt: string;
};

type LeadList = {
  items: Lead[];
  total: number;
  page: number;
  limit: number;
  counts: Record<LeadStatus, number>;
};

const STATUS_META: Record<LeadStatus, { label: string; color: string }> = {
  new: { label: 'Новая', color: 'blue' },
  contacted: { label: 'Связались', color: 'gold' },
  qualified: { label: 'Целевая', color: 'purple' },
  converted: { label: 'Конверсия', color: 'green' },
  closed: { label: 'Закрыта', color: 'default' },
};

const statusOptions = Object.entries(STATUS_META).map(([value, meta]) => ({
  value,
  label: meta.label,
}));

const HOUR_MS = 60 * 60 * 1000;

/** Сколько часов новая заявка ждёт первого контакта; null — моложе суток или уже в работе. */
function overdueHours(lead: Lead): number | null {
  if (lead.status !== 'new') return null;
  const hours = Math.floor((Date.now() - new Date(lead.createdAt).getTime()) / HOUR_MS);
  return hours >= 24 ? hours : null;
}

function OverdueTag({ lead }: { lead: Lead }) {
  const hours = overdueHours(lead);
  if (hours === null) return null;
  const days = Math.floor(hours / 24);
  return (
    <Tag color="red">
      ждёт {days} {pluralRu(days, 'день', 'дня', 'дней')}
    </Tag>
  );
}

function ContactButtons({ lead, size }: { lead: Lead; size?: 'small' }) {
  return (
    <Space>
      <Button size={size} icon={<WhatsAppOutlined />} href={whatsappUrl(lead.phone)} target="_blank" rel="noreferrer">
        WhatsApp
      </Button>
      <Button size={size} icon={<PhoneOutlined />} href={telUrl(lead.phone)}>
        Позвонить
      </Button>
    </Space>
  );
}

export function LeadsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<LeadStatus | undefined>();
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selected, setSelected] = useState<Lead | null>(null);
  const [draftStatus, setDraftStatus] = useState<LeadStatus>('new');
  const [adminNote, setAdminNote] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-leads', { page, status, search: appliedSearch }],
    queryFn: async () => {
      const response = await api.get<LeadList>('/leads/admin/list', {
        params: { page, limit: 25, status, search: appliedSearch || undefined },
      });
      return response.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error('Lead is not selected');
      const response = await api.patch<Lead>(`/leads/admin/${selected.id}`, {
        status: draftStatus,
        adminNote,
      });
      return response.data;
    },
    onSuccess: () => {
      message.success('Заявка обновлена');
      setSelected(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-leads'] });
      void queryClient.invalidateQueries({ queryKey: HEALTH_SUMMARY_KEY });
    },
    onError: () => message.error('Не удалось обновить заявку'),
  });

  const openLead = (lead: Lead) => {
    setSelected(lead);
    setDraftStatus(lead.status);
    setAdminNote(lead.adminNote || '');
  };

  const columns = [
      {
        title: 'Контакт',
        key: 'contact',
        render: (_: unknown, lead: Lead) => (
          <Space direction="vertical" size={1}>
            <Typography.Text strong>{lead.name}</Typography.Text>
            <Typography.Text>{lead.phone}</Typography.Text>
          </Space>
        ),
      },
      {
        title: 'Источник',
        dataIndex: 'source',
        key: 'source',
        render: (value: string) => <Tag>{value}</Tag>,
      },
      {
        title: 'Создана',
        dataIndex: 'createdAt',
        key: 'createdAt',
        render: (value: string) =>
          new Date(value).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }),
      },
      {
        title: 'Статус',
        dataIndex: 'status',
        key: 'status',
        render: (value: LeadStatus, lead: Lead) => (
          <>
            <Tag color={STATUS_META[value].color}>{STATUS_META[value].label}</Tag>
            <OverdueTag lead={lead} />
          </>
        ),
      },
      {
        title: 'Telegram',
        dataIndex: 'notificationStatus',
        key: 'notificationStatus',
        render: (value: Lead['notificationStatus']) => (
          <Tag color={value === 'sent' ? 'green' : value === 'failed' ? 'red' : 'default'}>
            {value === 'sent' ? 'Доставлено' : value === 'failed' ? 'Ошибка' : 'Ожидает'}
          </Tag>
        ),
      },
      {
        title: '',
        key: 'actions',
        align: 'right' as const,
        render: (_: unknown, lead: Lead) => (
          <Space>
            <ContactButtons lead={lead} size="small" />
            <Button size="small" onClick={() => openLead(lead)}>Открыть</Button>
          </Space>
        ),
      },
  ];

  const counts = data?.counts;

  return (
    <AdminPageShell>
      <PageHero
        eyebrow="Продажи"
        eyebrowIcon={<ContactsOutlined />}
        title="Заявки с лендинга"
        lede="Единая очередь обращений: от первого контакта до конверсии. Изменения статуса и заметок фиксируются в аудите администратора."
      />

      <div className="pg-a__bento" style={{ marginBottom: 20 }}>
        <div className="pg-a__tile">
          <Card bordered={false} style={{ background: 'transparent' }}>
            <Statistic title="Новые" value={counts?.new ?? 0} prefix={<ContactsOutlined />} />
          </Card>
        </div>
        <div className="pg-a__tile">
          <Card bordered={false} style={{ background: 'transparent' }}>
            <Statistic title="Связались" value={counts?.contacted ?? 0} prefix={<PhoneOutlined />} />
          </Card>
        </div>
        <div className="pg-a__tile">
          <Card bordered={false} style={{ background: 'transparent' }}>
            <Statistic title="Целевые" value={counts?.qualified ?? 0} prefix={<StarOutlined />} />
          </Card>
        </div>
        <div className="pg-a__tile">
          <Card bordered={false} style={{ background: 'transparent' }}>
            <Statistic
              title="Конверсии"
              value={counts?.converted ?? 0}
              prefix={<CheckCircleOutlined />}
              valueStyle={{ color: '#248a3d' }}
            />
          </Card>
        </div>
      </div>

      <Card className="hig-surface-card">
        <Space wrap style={{ marginBottom: 16 }}>
          <Input
            allowClear
            value={search}
            prefix={<SearchOutlined />}
            placeholder="Имя, телефон или источник"
            style={{ width: 280 }}
            onChange={(event) => setSearch(event.target.value)}
            onPressEnter={() => {
              setAppliedSearch(search.trim());
              setPage(1);
            }}
          />
          <Button
            type="primary"
            onClick={() => {
              setAppliedSearch(search.trim());
              setPage(1);
            }}
          >
            Найти
          </Button>
          <Select
            allowClear
            placeholder="Все статусы"
            value={status}
            options={statusOptions}
            style={{ width: 170 }}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          />
        </Space>

        <Table<Lead>
          rowKey="id"
          loading={isLoading}
          dataSource={data?.items}
          columns={columns}
          rowClassName={(lead) => (overdueHours(lead) === null ? '' : 'ops-row-overdue')}
          scroll={{ x: 1040 }}
          pagination={{
            current: page,
            pageSize: 25,
            total: data?.total,
            showSizeChanger: false,
            onChange: setPage,
          }}
        />
      </Card>

      <Drawer
        title={selected ? `${selected.name} · ${selected.phone}` : 'Заявка'}
        width={460}
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        extra={
          <Button
            type="primary"
            loading={updateMutation.isPending}
            onClick={() => updateMutation.mutate()}
          >
            Сохранить
          </Button>
        }
      >
        {selected && (
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            <ContactButtons lead={selected} />
            <div>
              <Typography.Text type="secondary">Сообщение клиента</Typography.Text>
              <Typography.Paragraph style={{ marginTop: 6 }}>
                {selected.message || 'Без комментария'}
              </Typography.Paragraph>
            </div>
            <label>
              <Typography.Text strong>Статус</Typography.Text>
              <Select
                value={draftStatus}
                options={statusOptions}
                style={{ width: '100%', marginTop: 8 }}
                onChange={setDraftStatus}
              />
            </label>
            <label>
              <Typography.Text strong>Заметка команды</Typography.Text>
              <Input.TextArea
                rows={7}
                maxLength={2000}
                showCount
                value={adminNote}
                style={{ marginTop: 8 }}
                placeholder="Что обсудили, следующий шаг, причина закрытия…"
                onChange={(event) => setAdminNote(event.target.value)}
              />
            </label>
          </Space>
        )}
      </Drawer>
    </AdminPageShell>
  );
}
