// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { AiUsageHistoryData } from '../../../../services/aiSubscriptionService';

const usageHistory = vi.hoisted(() => vi.fn());
vi.mock('../../../../services/aiSubscriptionService', async () => ({
  ...await vi.importActual('../../../../../shared/marketing-suite/subscription'),
  getAiUsageHistory: usageHistory,
}));
import AiUsageHistory from './AiUsageHistory';

afterEach(() => { cleanup(); vi.resetAllMocks(); });

const data: AiUsageHistoryData = {
  page: 1, totalPages: 1, total: 2,
  items: [
    { id: 'plan-use', kind: 'text', model: 'openai/gpt-6-sol', units: 1, creditCost: null, billingScope: 'company', status: 'succeeded', createdAt: '2026-11-01T03:00:00.000Z', completedAt: '2026-11-01T03:00:02.000Z' },
    { id: 'credit-use', kind: 'assistant_operation', model: null, units: 1, creditCost: 0.1, billingScope: 'credit', status: 'released', createdAt: '2026-11-02T03:00:00.000Z', completedAt: '2026-11-02T03:00:02.000Z' },
  ],
};

test('shows package usage separately from credit charges and refunds', async () => {
  usageHistory.mockResolvedValue(data);
  render(<AiUsageHistory enabled refreshKey="QA" />);

  expect(await screen.findByText('Lịch sử sử dụng AI')).toBeTruthy();
  expect(screen.getByText('Gói doanh nghiệp')).toBeTruthy();
  expect(screen.getByText('Credit đã nạp')).toBeTruthy();
  expect(screen.getAllByText('Đã hoàn Credit').length).toBeGreaterThan(0);
  expect(screen.getAllByText('+0,1 Credit').length).toBeGreaterThan(0);
});

test('shows retryable errors', async () => {
  usageHistory.mockRejectedValue(new Error('Mất kết nối'));
  render(<AiUsageHistory enabled refreshKey="QA" />);
  expect((await screen.findByRole('alert')).textContent).toContain('Mất kết nối');
  expect(screen.getByRole('button', { name: 'Tải lại lịch sử' })).toBeTruthy();
});
