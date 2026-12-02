import { beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  count: vi.fn(), find: vi.fn(),
  query: { select: vi.fn(), sort: vi.fn(), skip: vi.fn(), limit: vi.fn(), lean: vi.fn() },
}));
vi.mock('../model/ai-subscription.model', () => ({ AiUsageModel: { countDocuments: mocks.count, find: mocks.find } }));
import { buildAiUsageHistoryFilter, getAiUsageHistory } from './ai-usage-history.service';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.count.mockResolvedValue(1);
  mocks.find.mockReturnValue(mocks.query);
  for (const method of [mocks.query.select, mocks.query.sort, mocks.query.skip, mocks.query.limit]) method.mockReturnValue(mocks.query);
  mocks.query.lean.mockResolvedValue([]);
});

test('includes company usage and only the requesting user personal-plan usage', () => {
  expect(buildAiUsageHistoryFilter(' qa ', 'user-7')).toEqual({
    companyCode: 'QA',
    $or: [{ billingScope: { $ne: 'user' } }, { billingScope: 'user', userId: 'user-7' }],
  });
  expect(buildAiUsageHistoryFilter('QA')).toEqual({ companyCode: 'QA', $or: [{ billingScope: { $ne: 'user' } }] });
});

test('returns safe usage details with credit cost and paginates newest first', async () => {
  mocks.count.mockResolvedValue(21);
  mocks.query.lean.mockResolvedValue([{
    _id: { toString: () => 'usage-1' }, kind: 'text', model: 'openai/gpt-6-sol', units: 1,
    creditCost: 3.7, billingScope: 'credit', status: 'succeeded',
    createdAt: new Date('2026-11-01T03:00:00.000Z'), completedAt: new Date('2026-11-01T03:00:02.000Z'),
    requestKey: 'must-not-be-returned',
  }]);

  const result = await getAiUsageHistory(' qa ', 'user-7', 2);

  expect(mocks.count).toHaveBeenCalledWith(buildAiUsageHistoryFilter('QA', 'user-7'));
  expect(mocks.find).toHaveBeenCalledWith(buildAiUsageHistoryFilter('QA', 'user-7'));
  expect(mocks.query.select).toHaveBeenCalledWith('_id kind model units creditCost billingScope status createdAt completedAt');
  expect(mocks.query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
  expect(mocks.query.skip).toHaveBeenCalledWith(20);
  expect(mocks.query.limit).toHaveBeenCalledWith(20);
  expect(result).toEqual({
    page: 2, totalPages: 2, total: 21,
    items: [{
      id: 'usage-1', kind: 'text', model: 'openai/gpt-6-sol', units: 1, creditCost: 3.7,
      billingScope: 'credit', status: 'succeeded', createdAt: '2026-11-01T03:00:00.000Z', completedAt: '2026-11-01T03:00:02.000Z',
    }],
  });
  expect(JSON.stringify(result)).not.toContain('must-not-be-returned');
});
