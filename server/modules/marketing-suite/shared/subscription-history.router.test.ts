import { beforeEach, expect, test, vi } from 'vitest';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../../../middleware/auth';
const history = vi.hoisted(() => ({ packages: vi.fn(), usage: vi.fn() }));
vi.mock('./service/ai-subscription-history.service', () => ({ getSubscriptionHistory: history.packages }));
vi.mock('./service/ai-usage-history.service', () => ({ getAiUsageHistory: history.usage }));
vi.mock('./service/ai-subscription.service', () => ({ aiSubscriptionService: {} }));
vi.mock('./model/ai-subscription.model', () => ({ AiSubscriptionPlanModel: {}, AiUsageModel: {} }));
import { subscriptionRouter } from './subscription.router';

beforeEach(() => { vi.resetAllMocks(); history.packages.mockResolvedValue({ items: [], page: 1, totalPages: 1 }); history.usage.mockResolvedValue({ items: [], page: 1, totalPages: 1, total: 0 }); });
async function request(path: '/history' | '/usage', query: Record<string, unknown>, companyCode?: string, userId?: string) {
  const response = { status: vi.fn(), json: vi.fn() };
  response.status.mockReturnValue(response);
  const handler = subscriptionRouter.stack.find(layer => layer.route?.path === path)?.route?.stack[0]?.handle;
  if (!handler) throw new Error('Missing history route');
  await handler({ query, user: companyCode ? { companyCode, id: userId } : undefined } as AuthenticatedRequest, response as unknown as Response, vi.fn());
  return response;
}
test('ignores caller-supplied tenant scope and uses the authenticated company', async () => {
  await request('/history', { page: '2', companyCode: 'OTHER' }, ' qa ');
  expect(history.packages).toHaveBeenCalledWith('QA', 2);
});
test.each(['/history', '/usage'] as const)('%s rejects invalid page values', async path => {
  const response = await request(path, { page: '1.5' }, 'QA');
  expect(response.status).toHaveBeenCalledWith(400);
});
test.each(['0', '-1', '1.5', '1000000', ['1', '2']])('rejects invalid package history page: %j', async page => {
  const response = await request('/history', { page }, 'QA');
  expect(response.status).toHaveBeenCalledWith(400); expect(history.packages).not.toHaveBeenCalled();
});
test('requires a company scope even when the router is invoked without its parent guard', async () => {
  const response = await request('/history', {});
  expect(response.status).toHaveBeenCalledWith(403); expect(history.packages).not.toHaveBeenCalled();
});
test('usage history uses the authenticated company and user scope', async () => {
  await request('/usage', { page: '3', companyCode: 'OTHER' }, ' qa ', 'user-7');
  expect(history.usage).toHaveBeenCalledWith('QA', 'user-7', 3);
});
test('usage history requires a company scope', async () => {
  const response = await request('/usage', {});
  expect(response.status).toHaveBeenCalledWith(403); expect(history.usage).not.toHaveBeenCalled();
});
