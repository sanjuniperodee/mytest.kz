import { useQuery } from '@tanstack/react-query';
import { api } from './client';

export type HealthPeriod = {
  from: string;
  to: string;
  signups: number;
  started: number;
  finished: number;
  returned: number;
  paidOrders: number;
  revenueKzt: number;
};

export type HealthSummary = {
  current: HealthPeriod;
  previous: HealthPeriod;
  queues: {
    appealsPending: number;
    appealsUnderReview: number;
    leadsNew: number;
    leadsOverdue: number;
    reportsPosts: number;
    reportsMessages: number;
  };
  /** null — статус не удалось узнать. */
  kaspi: { configured: boolean; sessionActive: boolean } | null;
};

export const HEALTH_SUMMARY_KEY = ['admin-health-summary'];

/** Очереди, неделя и статус Kaspi: один запрос на главный экран и на счётчики в меню. */
export function useHealthSummary() {
  return useQuery({
    queryKey: HEALTH_SUMMARY_KEY,
    queryFn: async () => (await api.get<HealthSummary>('/admin/health-summary')).data,
    refetchInterval: 2 * 60_000,
  });
}
