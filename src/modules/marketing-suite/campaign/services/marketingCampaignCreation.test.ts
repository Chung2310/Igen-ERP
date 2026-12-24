// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { marketingCampaignService } from './marketingCampaignService';

vi.mock('../../shared/services/authService', () => ({ getAccessToken: () => 'test' }));
const fetcher = vi.fn();
const input = { campaignType: 'campaign', sourceBrief: 'Quảng bá sản phẩm' } as Parameters<typeof marketingCampaignService.create>[0];
beforeEach(() => {
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('crypto', webcrypto);
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetcher.mockReset();
});

it('reuses the request id after a lost acknowledgement and polls through completion', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const progress = vi.fn();
  fetcher.mockRejectedValueOnce(new TypeError('offline'))
    .mockImplementationOnce((_url, options) => Response.json({ data: { jobId: options.headers['Idempotency-Key'] } }))
    .mockResolvedValueOnce(Response.json({ data: { state: 'running', message: 'Đang lưu' } }))
    .mockResolvedValueOnce(Response.json({ data: { state: 'completed', campaign: { _id: 'c1' } } }));
  const done = marketingCampaignService.create(input, progress);
  await vi.waitFor(() => expect(progress).toHaveBeenCalled());
  await vi.runAllTimersAsync();
  expect((await done).campaign._id).toBe('c1');
  const id = fetcher.mock.calls[0][1].headers['Idempotency-Key'];
  expect(fetcher.mock.calls[1][1].headers['Idempotency-Key']).toBe(id);
  expect(fetcher.mock.calls[3][0]).toContain('/creation-jobs/' + id);
  expect(progress).toHaveBeenCalledWith('Đang lưu');
  expect(sessionStorage.length).toBe(0);
});

it('creates a quick single post through the background job endpoint', async () => {
  fetcher.mockImplementationOnce((_url, options) => Response.json({ data: { jobId: options.headers['Idempotency-Key'] } }))
    .mockResolvedValueOnce(Response.json({ data: { state: 'completed', campaign: { _id: 'single-post' }, preparation: { enqueued: 0, deferred: 0 } } }));
  const done = await marketingCampaignService.create({ ...input, campaignType: 'single' });
  expect(fetcher.mock.calls[0][0]).toContain('/creation-jobs');
  expect(fetcher.mock.calls[1][0]).toContain('/creation-jobs/' + fetcher.mock.calls[0][1].headers['Idempotency-Key']);
  expect(done.campaign._id).toBe('single-post');
});

it('surfaces field details, nested errors, gateway limits and timeouts', async () => {
  fetcher.mockResolvedValueOnce(Response.json({ message: 'Sai', errors: { body: ['sourceBrief quá dài'] } }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ error: { message: 'Thiếu quyền', requestId: 'req1' } }, { status: 403 }))
    .mockResolvedValueOnce(new Response('<html/>', { status: 504 }))
    .mockResolvedValueOnce(new Response('<html/>', { status: 413 }))
    .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'));
  for (const message of ['tài liệu đính kèm quá dài', 'Thiếu quyền. Mã tra cứu req1', 'phản hồi quá lâu', 'dung lượng', 'quá chậm']) {
    await expect(marketingCampaignService.estimateAi(input)).rejects.toThrow(message);
  }
});
