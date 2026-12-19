import { beforeEach, expect, it, vi } from 'vitest';
import { campaignContentSheetService as sheet } from './campaign-content-sheet.service';

const mocks = vi.hoisted(() => ({
  chat: vi.fn(), create: vi.fn(), status: 'planned', locked: false,
  fields: [{ key: 'bodyText', source: 'user', value: 'Đã sửa', locked: false }],
}));
vi.mock('../../shared/service/openrouter.service', () => ({ openrouterChat: mocks.chat }));
vi.mock('../../shared/service/ai-subscription.service', () => ({ withAiUsage: (_scope: unknown, run: () => unknown) => run() }));
vi.mock('../../shared/service/wallet.service', () => ({ walletService: {} }));
vi.mock('../../knowledge/service/ai-knowledge.service', () => ({
  aiKnowledgeService: { searchRelevantContext: async () => ({ contextText: '', items: [], matches: 0 }) },
}));
vi.mock('../model/marketing-campaign.model', () => ({
  MarketingCampaignModel: { findOne: () => ({ lean: () => ({
    startDate: '2099-01-01', endDate: '2099-01-31', timezone: 'Asia/Ho_Chi_Minh', sourceBrief: 'Demo',
  }) }) },
}));
vi.mock('../model/marketing-campaign-slot.model', () => ({
  MarketingCampaignSlotModel: { findOne: () => ({ populate: () => ({ lean: () => ({
    _id: 'slot', status: mocks.status, platform: 'Facebook', scheduledAt: '2099-01-01T10:00:00Z',
  }) }) }) },
}));
vi.mock('../model/campaign-content-sheet.model', () => ({
  CampaignSheetConfigModel: {
    findOneAndUpdate: (_scope: unknown, update: { $setOnInsert: unknown }) => update.$setOnInsert,
    findOne: () => ({ lean: () => ({ revision: 1, columns: [{ key: 'bodyText', fieldPolicy: 'approved_override' }] }) }),
  },
  CampaignSheetRowModel: {
    findOneAndUpdate: () => ({ revision: 1, fields: [{ key: 'scheduledAt', locked: mocks.locked }] }),
    findOne: () => ({ lean: () => ({ revision: 1, fields: mocks.fields }) }),
  },
  CampaignSheetAIJobModel: { findOne: () => ({ lean: () => null }), create: mocks.create },
}));
const campaign = '6789abcd1234567890abcdef';
const preview = () => sheet.createAIPreview('ABC', campaign, 'user', {
  expectedRevision: 1, slotId: 'slot', targetFieldKeys: ['scheduledAt'], overwritePolicy: 'suggest_only',
  postDraft: { title: 'Demo', bodyText: 'Bản mới', scheduledAt: '2099-01-01T17:00' }, idempotencyKey: 'sample-key',
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.locked = false;
  mocks.status = 'planned';
  mocks.create.mockImplementation(data => ({ toObject: () => data }));
});

it('proposes local time only for review, including the current unsaved draft in the prompt', async () => {
  mocks.chat.mockResolvedValue({ text: JSON.stringify({ scheduledAt: { value: '2099-01-05T18:20', confidence: 0.8 } }) });
  await expect(preview()).resolves.toMatchObject({
    status: 'awaiting_review', proposals: [{ fields: [{ key: 'scheduledAt', value: '2099-01-05T18:20' }] }],
  });
  expect(mocks.chat.mock.calls[0][0].messages[1].content).toContain('Bản mới');
  expect(mocks.chat.mock.calls[0][0].messages[1].content).toContain('Asia/Ho_Chi_Minh');
});
it('refuses invalid dates and out-of-campaign suggestions', async () => {
  for (const value of ['2099-02-01T08:00', '2099-01-10T25:00', 'yesterday']) {
    mocks.chat.mockResolvedValue({ text: JSON.stringify({ scheduledAt: { value } }) });
    await expect(preview()).rejects.toThrow();
  }
  expect(mocks.create).not.toHaveBeenCalled();
});
it('respects locked fields and approved schedules before using AI', async () => {
  mocks.locked = true;
  await expect(preview()).rejects.toThrow(/khóa/);
  mocks.locked = false;
  mocks.status = 'ready_to_publish';
  await expect(preview()).rejects.toThrow(/đổi lịch/);
  expect(mocks.chat).not.toHaveBeenCalled();
});
it('preserves user copy when the worker prepares a planned post', async () => {
  await expect(sheet.getWorkerInput('ABC', campaign, 'slot')).resolves.toMatchObject({ bodyOverride: 'Đã sửa' });
});

it('offers both Studio prompts as independently reviewable fields without generating media', async () => {
  mocks.chat.mockResolvedValue({ text: JSON.stringify({
    studioImagePrompt: { value: 'Ánh sáng ban mai' }, studioVideoPrompt: { value: 'Máy quay đi chậm' },
  }) });
  await expect(sheet.createAIPreview('ABC', campaign, 'user', {
    expectedRevision: 1, slotId: 'slot', targetFieldKeys: ['studioImagePrompt', 'studioVideoPrompt'],
    overwritePolicy: 'suggest_only', idempotencyKey: 'studio-preview',
    postDraft: { title: 'Demo', bodyText: 'Nội dung mới', scheduledAt: '2099-01-01T17:00' },
  })).resolves.toMatchObject({ status: 'awaiting_review', proposals: [{ fields: [
    { key: 'studioImagePrompt', value: 'Ánh sáng ban mai' }, { key: 'studioVideoPrompt', value: 'Máy quay đi chậm' },
  ] }] });
  expect(mocks.chat.mock.calls[0][0].messages[1].content).toContain('Nội dung mới');
});
