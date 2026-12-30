// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const events = vi.hoisted(() => ({ on: vi.fn<(event: string, handler: (data: { companyCode: string }) => void) => () => void>(() => vi.fn()) }));
vi.mock('../../../../services/socketService', () => ({ socketService: events }));
const creditMocks = vi.hoisted(() => ({ packages: vi.fn(), balance: vi.fn(), createOrder: vi.fn(), getOrder: vi.fn() }));
vi.mock('../../../../context/AuthContext', () => ({ useAuth: () => ({ userProfile: { uid: 'staff', companyCode: 'QA', companyName: 'Công ty Minh Anh' } }) }));
vi.mock('../../../../services/aiCreditService', () => ({ aiCreditService: { getPackages: creditMocks.packages, getBalance: creditMocks.balance, createOrder: creditMocks.createOrder, getOrder: creditMocks.getOrder } }));
import AiSubscriptionPage from './AiSubscriptionPage';

beforeEach(() => {
  events.on.mockReturnValue(vi.fn());
  window.history.replaceState(null, '', '/goi-ai');
  creditMocks.packages.mockResolvedValue(Array.from({ length: 50 }, (_, index) => {
    const monthlyCredits = (index + 1) * 500;
    return { monthlyCredits, monthCredits: monthlyCredits, yearCredits: monthlyCredits * 12, monthPriceVnd: monthlyCredits * 1000, yearPriceVnd: monthlyCredits * 12 * 1000 };
  }));
  creditMocks.balance.mockResolvedValue({ credits: 0, nextExpiryAt: null });
  creditMocks.createOrder.mockImplementation(async (monthlyCredits: number, billingPeriod: 'month' | 'year') => ({
    id: 'credit-order-1', monthlyCredits, credits: monthlyCredits * (billingPeriod === 'year' ? 12 : 1), billingPeriod,
    amountVnd: monthlyCredits * 1000 * (billingPeriod === 'year' ? 12 : 1), paymentCode: 'DHABCDEF123456', status: 'pending',
    paidAt: null, expiresAt: null, createdAt: new Date().toISOString(), qrUrl: 'https://example.test/qr.png',
    accountNumber: '123456', accountName: 'Igen', bankId: 'VCB',
  }));
  creditMocks.getOrder.mockResolvedValue({ id: 'credit-order-1', status: 'pending' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test('hides quota and upgrade tabs and defaults to credit top-up even for legacy URLs', async () => {
  window.history.replaceState(null, '', '/goi-ai?sub=goi-nang-cap');
  render(<AiSubscriptionPage />);

  expect(screen.queryByRole('button', { name: 'Hạn mức' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Gói nâng cấp' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Nạp Credit' }).getAttribute('aria-pressed')).toBe('true');
  expect(await screen.findByRole('heading', { name: '0.5K Credit' })).toBeTruthy();
});

test('opens the credit price list directly and switches between monthly and yearly packages', async () => {
  window.history.replaceState(null, '', '/goi-ai?sub=nap-credit');
  const user = userEvent.setup();
  render(<AiSubscriptionPage />);

  expect(screen.getByRole('button', { name: 'Nạp Credit' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('heading', { name: 'Gói AI' })).toBeTruthy();
  expect(screen.queryByText(/Chọn gói Credit phù hợp/)).toBeNull();
  expect(screen.queryByText(/Credit chưa sử dụng hết/)).toBeNull();
  expect(screen.queryByText(/MISA OneAI/)).toBeNull();
  expect(await screen.findByRole('heading', { name: '0.5K Credit' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: '1.5K Credit' }).closest('article')?.textContent).toContain('Khuyên dùng');
  expect(screen.getByText('500.000', { exact: true })).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Theo năm' }));
  expect(screen.getByRole('button', { name: 'Theo năm' }).getAttribute('aria-pressed')).toBe('true');
  const annualStarter = screen.getByRole('heading', { name: '6K Credit' }).closest('article');
  expect(annualStarter?.textContent).toContain('6.000.000');

  await user.click(screen.getByRole('button', { name: 'Nạp gói 6K Credit theo năm' }));
  expect(creditMocks.createOrder).toHaveBeenCalledWith(500, 'year');
  const paymentDialog = await screen.findByRole('dialog', { name: 'Quét QR để nạp Credit' });
  expect(await within(paymentDialog).findByText('DHABCDEF123456')).toBeTruthy();
  await user.click(within(paymentDialog).getByRole('button', { name: 'Đóng' }));
  expect(screen.queryByRole('dialog')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Xem các gói Credit tiếp theo' }));
  expect(screen.getByRole('heading', { name: '54K Credit' })).toBeTruthy();
});

test('refreshes only the current company after a grant, without changing wallet credits', async () => {
  render(<AiSubscriptionPage />);
  await screen.findByText('0', { exact: true });
  const refresh = events.on.mock.calls.find(([name]) => name === 'ai-subscription:updated')![1];
  creditMocks.balance.mockResolvedValue({ credits: 0, companyPlan: { planName: 'AI Team', aiLimit: 1000, remaining: 900, expiresAt: '2031-07-20T10:00:00Z' } });
  refresh({ companyCode: 'OTHER' });
  expect(creditMocks.balance).toHaveBeenCalledTimes(1);
  refresh({ companyCode: 'QA' });
  expect(await screen.findByText('Gói AI riêng · AI Team')).toBeTruthy();
  expect(screen.getByText(/Còn 900 trên 1.000 lượt AI/)).toBeTruthy();
  expect(screen.getByText('0', { exact: true })).toBeTruthy();
});
