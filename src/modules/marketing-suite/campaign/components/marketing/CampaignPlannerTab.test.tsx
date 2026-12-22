// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ToastContainer } from '../../../../../pages/Toast';
import CampaignPlannerTab from './CampaignPlannerTab';
// Load the editor module before timing the interactions with its lazy boundary.
import '../../../../../components/common/AssistantStudio';
import * as imageApi from '../../../../../components/common/assistantStudioImageApi';
import * as videoApi from '../../../../../components/common/assistantStudioVideoApi';
import { CampaignStudioDialog } from './CampaignStudioDialog';

vi.mock('./CampaignDetailModal', () => ({ default: ({ isOpen }: { isOpen: boolean }) => isOpen ? <div role="dialog">Chi tiết đã mở</div> : null }));
vi.mock('./CampaignItem', () => ({ default: () => null }));
vi.mock('../../../shared/components/common/MarketingDialog', () => ({
  MarketingDialog: ({ children }: React.PropsWithChildren) => <div role="dialog">{children}</div>,
}));
const getAccounts = vi.hoisted(() => vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]));
vi.mock('../../../shared/services/socialIntegrationService', () => ({
  socialIntegrationService: { getAccounts },
}));
const estimateAi = vi.hoisted(() => vi.fn(async (_input: import('../../services/marketingCampaignService').CreateMarketingCampaignInput) => ({
  totalSlots: 7, planningCalls: 3, researchCalls: 7, verificationCalls: 7, candidateCalls: 42,
  imageCalls: 0, captionCalls: 0, estimatedCalls: 59, estimatedCredits: 59, usesCredits: false, maximumCalls: 101, remaining: 80,
})));
vi.mock('../../services/marketingCampaignService', () => ({
  marketingCampaignService: { estimateAi, create: vi.fn(async () => ({
    campaign: { _id: 'example', title: 'Mùa hè xanh', campaignType: 'campaign', platforms: ['Facebook', 'TikTok'],
      startDate: '2026-06-01', endDate: '2026-06-07', statistics: { totalSlots: 7 }, status: 'draft' },
    preparation: { enqueued: 0, deferred: 0 },
  })), detail: async () => ({ campaign: {}, slots: [] }), list: async () => ({ campaigns: [], pagination: { totalPages: 1, total: 0, page: 1 } }) },
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each(['Một bài', 'Nhiều bài'])('warns only on submission of a short campaign idea in %s mode', async mode => {
  render(<><ToastContainer /><CampaignPlannerTab userProfile={null} /></>);
  const input = screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...');
  const send = screen.getByRole('button', { name: 'Gửi tin nhắn' });
  const warning = 'Ý tưởng chiến dịch cần ít nhất 3 ký tự.';
  expect(screen.queryByText(warning)).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: mode }));
  for (const value of ['a', ' AI ', '   ', '']) {
    fireEvent.change(input, { target: { value } });
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(send.hasAttribute('disabled')).toBe(false);
    fireEvent.click(send);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain(warning);
    expect(screen.queryByRole('dialog')).toBeNull();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Đóng thông báo' }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByRole('alert').textContent).toContain(warning);
  fireEvent.change(input, { target: { value: ' Hoa ' } });
  expect(screen.queryByText(warning)).toBeNull();
  expect(send.hasAttribute('disabled')).toBe(false);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByText(mode === 'Một bài' ? 'Tạo bài đăng' : 'Chọn ngày và giờ đăng')).toBeTruthy();
});

it('keeps the channel picker, mode switch and Send in the prompt box while typing', async () => {
  render(<CampaignPlannerTab userProfile={null} />);
  const input = screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...');
  const box = input.parentElement!;
  const send = within(box).getByRole('button', { name: 'Gửi tin nhắn' });
  expect(box.querySelector('input[type=file]')).toBeNull();
  expect(send.hasAttribute('disabled')).toBe(false);
  fireEvent.change(input, { target: { value: 'Giới thiệu sản phẩm' } });
  expect(within(box).getByRole('button', { name: /Chọn nền tảng và Page/ })).toBeTruthy();
  expect(within(box).getByRole('radio', { name: 'Nhiều bài', checked: true })).toBeTruthy();
  expect(within(box).queryByLabelText('Xóa nội dung đã nhập')).toBeNull();
  expect(send.hasAttribute('disabled')).toBe(false);
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(screen.queryByText('Chọn ngày và giờ đăng')).toBeNull();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByText('Chọn ngày và giờ đăng')).toBeTruthy();
});

it('shows account names only in the picker and updates the count after deselection', () => {
  render(<CampaignPlannerTab userProfile={null} />);
  const trigger = screen.getByRole('button', { name: /1 Page Facebook/ });
  expect(trigger.textContent).toBe('1');
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Fanpage giả lập (local)' }));
  expect(trigger.textContent).toBe('0');
  expect(screen.getByText('Xong').hasAttribute('disabled')).toBe(true);
});

it('starts a new campaign from beside History and focuses the empty prompt', async () => {
  render(<CampaignPlannerTab userProfile={null} />);
  const create = screen.getByRole('button', { name: 'Tạo chiến dịch mới' });
  const history = screen.getByRole('button', { name: 'Lịch sử chiến dịch' });
  expect(create.nextElementSibling).toBe(history);
  const input = screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...');
  fireEvent.change(input, { target: { value: 'Bản nháp' } });
  fireEvent.click(create);
  await waitFor(() => expect(document.activeElement).toBe(input));
  expect((input as HTMLTextAreaElement).value).toBe('');
  fireEvent.click(history);
  expect(history.getAttribute('aria-expanded')).toBe('true');
  expect(screen.queryByText('Chiến dịch mới')).toBeNull();
});

it('offers only connected Zalo OAs and sends the selected OA with image posts', async () => {
  getAccounts.mockResolvedValueOnce([
    { _id: 'oa1', platform: 'Zalo', isConnected: true, displayName: 'OA test' },
    { _id: 'oa2', platform: 'Zalo', isConnected: false, displayName: 'OA cũ' },
  ]);
  render(<CampaignPlannerTab userProfile={null} />);
  fireEvent.change(screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...'), { target: { value: 'Giới thiệu sản phẩm' } });
  fireEvent.click(screen.getByRole('button', { name: /Chọn nền tảng và Page/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Zalo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Facebook' }));
  expect(screen.queryByText('OA cũ')).toBeNull();
  expect(screen.getByText('OA test')).toBeTruthy();
  fireEvent.click(screen.getByText('Xong'));
  fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect(screen.getByText(/Zalo OA dùng ảnh/)).toBeTruthy();
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(screen.queryByText('Tạo video')).toBeNull();
  fireEvent.click(screen.getByText('Thiết lập tự động'));
  expect(screen.getAllByText('Chỉ ảnh')).toHaveLength(7);
  fireEvent.click(screen.getByLabelText('Tự tạo cho 7 bài còn trống'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  await screen.findByText('59 Credit');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    platforms: ['Zalo'], integrationIds: { Zalo: ['oa1'] }, aiMediaTypes: Array(7).fill('image'),
  }));
});

function mockStudioVideo() {
  vi.spyOn(videoApi, 'submitStudioVideo').mockResolvedValue({
    jobId: 'clip', status: 'pending', model: 'iGenAI', modelId: videoApi.studioVideoModelId,
    aspectRatio: '9:16', resolution: '720p', duration: 8,
  });
  vi.spyOn(videoApi, 'pollStudioVideoStatus').mockResolvedValue({ jobId: 'clip', status: 'completed', contentPath: '/clip' });
  vi.spyOn(videoApi, 'fetchStudioVideoBlobUrl').mockResolvedValue('data:video/mp4;base64,YQ==');
}

it('saves batch Studio plans, estimates before confirmation and submits only configured posts', async () => {
  const { marketingCampaignService } = await import('../../services/marketingCampaignService');
  vi.mocked(marketingCampaignService.create).mockClear();
  mockStudioVideo();
  const image = vi.spyOn(imageApi, 'requestStudioImages');
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('AI tạo media'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  fireEvent.change(await screen.findByLabelText('Mô tả hình ảnh'), { target: { value: 'Ảnh sản phẩm' } });
  fireEvent.click(screen.getByRole('button', { name: 'Chất lượng hình ảnh' }));
  fireEvent.click(screen.getByRole('option', { name: /5 Credit/ }));
  fireEvent.click(screen.getByText('Lưu cấu hình'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  expect((await screen.findByLabelText('Mô tả hình ảnh') as HTMLTextAreaElement).value).toBe('Ảnh sản phẩm');
  fireEvent.click(screen.getByLabelText('Đóng công cụ'));
  fireEvent.click(screen.getByLabelText('Bài sau'));
  fireEvent.click(screen.getByText('Tạo video'));
  await screen.findByText(/Thời lượng theo kịch bản AI/);
  expect(screen.queryByLabelText('Thời lượng video')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Độ phân giải' }));
  fireEvent.click(screen.getByRole('option', { name: /1080p/ }));
  fireEvent.click(screen.getByText('Lưu cấu hình'));
  fireEvent.click(screen.getByLabelText('Bài sau'));
  fireEvent.click(screen.getByText('Tạo infographic'));
  fireEvent.change(await screen.findByLabelText(/Nội dung cần thể hiện/), { target: { value: 'Các nhóm sản phẩm' } });
  fireEvent.click(screen.getByText('Lưu cấu hình'));
  fireEvent.click(screen.getByLabelText('Bài trước'));
  expect(screen.getByText(/Tạo video · Đã lưu/)).toBeTruthy();
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  const expected = [
    expect.objectContaining({ post: 1, tool: 'image', tier: 'nano-banana-pro-2k', prompt: 'Ảnh sản phẩm' }),
    expect.objectContaining({ post: 2, tool: 'video', resolution: '1080p' }),
    expect.objectContaining({ post: 3, tool: 'infographic' }),
  ];
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({ studioPlans: expected })));
  expect(estimateAi.mock.lastCall?.[0].studioPlans?.[1]).not.toHaveProperty('prompt');
  const tools = screen.getByRole('region', { name: 'Chọn chức năng media' });
  const overview = screen.getByRole('region', { name: 'Media theo bài đăng' });
  expect(tools.contains(overview)).toBe(false);
  expect(overview.querySelector('ol')?.firstElementChild?.textContent).toContain('Bài 1');
  expect(overview.querySelector('ol')?.lastElementChild?.textContent).toContain('Bài 7');
  expect(tools.contains(screen.getByText('AI tạo media'))).toBe(true);
  expect(overview.contains(screen.getByText('AI sẽ tạo'))).toBe(true);
  expect(screen.queryByText('Mở AI Studio')).toBeNull();
  fireEvent.click(screen.getByText('Còn trống'));
  expect(screen.queryByLabelText('Sửa AI cho bài 2')).toBeNull();
  expect(screen.getByLabelText('Chọn AI cho bài 4')).toBeTruthy();
  fireEvent.click(screen.getByText('AI sẽ tạo'));
  fireEvent.click(screen.getByLabelText('Sửa AI cho bài 2'));
  expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 2');
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  expect(image).not.toHaveBeenCalled();
  expect(videoApi.submitStudioVideo).not.toHaveBeenCalled();
  expect(marketingCampaignService.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Dựng video'));
  expect(screen.getByLabelText('Bài nhận video (chọn theo STT ngày đăng)').textContent).toContain('Bài 4');
  fireEvent.click(screen.getByText('Hủy'));
  fireEvent.click(await screen.findByRole('button', { name: 'Tạo chiến dịch' }));
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledWith(
    expect.objectContaining({ studioPlans: expected, imageMode: 'ai', publishNow: false }), expect.any(Function)));
});

it('offers single-post image and video tools directly, then applies the chosen medium', async () => {
  mockStudioVideo();
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByText('AI tạo media'));
  const photo = screen.getByText('Tạo hình ảnh');
  expect(photo.closest('button')?.getAttribute('aria-haspopup')).toBe('dialog');
  expect(screen.getByText('Chỉnh sửa hình ảnh')).toBeTruthy();
  expect(screen.getByText('Tạo video người dẫn AI').closest('button')?.disabled).toBe(true);
  expect(screen.queryByLabelText('Chọn công cụ tạo ảnh cho bài 1')).toBeNull();
  fireEvent.click(screen.getByText('Tạo infographic'));
  expect(await screen.findByRole('form', { name: 'Thiết lập tạo infographic' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'AI Studio' }));
  expect(screen.queryByLabelText('Đóng công cụ')).toBeNull();
  fireEvent.click(screen.getByText('Tạo video'));
  const form = await screen.findByRole('form', { name: 'Thiết lập tạo video' });
  expect(screen.queryByLabelText('Thời lượng video')).toBeNull();
  expect((screen.getByLabelText('Mô tả video') as HTMLTextAreaElement).value).toBe('');
  fireEvent.submit(form);
  expect(screen.queryByLabelText('Đóng AI Studio')).toBeNull();
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    campaignType: 'single', publishMode: 'auto', publishNow: true, aiMediaTypes: ['video'], imageMode: 'ai', studioPlans: [expect.objectContaining({ post: 1, tool: 'video' })],
  })));
});

it.each([
  ['TikTok', 'video', 'Tạo video', 'Tạo hình ảnh'],
  ['Zalo', 'image', 'Tạo hình ảnh', 'Tạo video'],
] as const)('shows only compatible single-post tools on %s', (platform, medium, offered, excluded) => {
  const apply = vi.fn();
  render(<CampaignStudioDialog singlePost weeks={[]} posts={[platform]} platforms={[platform]} types={[medium]}
    ratio="1:1" files={{}} canUseMarketingTools close={vi.fn()} apply={apply} />);
  expect(screen.getByText(offered)).toBeTruthy();
  expect(screen.queryByText(excluded)).toBeNull();
  if (platform === 'TikTok') expect(screen.getByText('Tạo video người dẫn AI').closest('button')?.disabled).toBe(false);
  expect(apply).not.toHaveBeenCalled();
});

it('leaves the image description for the AI planner when saving an empty description', async () => {
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByText('AI tạo media'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  const field = await screen.findByLabelText('Mô tả hình ảnh') as HTMLTextAreaElement;
  expect(field.value).toBe('');
  expect(field.required).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    studioPlans: [expect.objectContaining({ tool: 'image' })],
  })));
  expect(estimateAi.mock.lastCall?.[0].studioPlans?.[0]).not.toHaveProperty('prompt');
});

it('saves a manual single-post image plan and queues it only on final submission', async () => {
  vi.spyOn(imageApi, 'requestStudioImages').mockResolvedValue({
    images: [{ url: 'data:image/png;base64,YQ==' }], model: 'iGenAI', aspectRatio: '16:9',
  });
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(screen.queryByRole('group', { name: 'Tỷ lệ ảnh' })).toBeNull();
  expect(screen.queryByLabelText('Loại media bài 1')).toBeNull();
  expect(screen.queryByText('Gắn tệp')).toBeNull();
  expect(screen.queryByText('Áp dụng thiết lập')).toBeNull();
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  await screen.findByRole('form', { name: 'Thiết lập tạo hình ảnh' });
  fireEvent.click(screen.getByRole('button', { name: 'Tỷ lệ khung hình' }));
  fireEvent.click(screen.getByRole('option', { name: '16:9 · Ngang rộng' }));
  const { marketingCampaignService } = await import('../../services/marketingCampaignService');
  vi.mocked(marketingCampaignService.create).mockClear();
  fireEvent.change(screen.getByLabelText('Mô tả hình ảnh'), { target: { value: 'Ảnh sản phẩm mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
  expect(screen.queryByLabelText('Đóng AI Studio')).toBeNull();
  const expected = {
    campaignType: 'single', publishMode: 'auto', publishNow: true, aiMediaTypes: ['image'], imageMode: 'ai',
    studioPlans: [expect.objectContaining({ post: 1, tool: 'image', ratio: '16:9', prompt: 'Ảnh sản phẩm mới' })],
  };
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining(expected)));
  expect(marketingCampaignService.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('AI tạo media'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  expect((await screen.findByLabelText('Mô tả hình ảnh') as HTMLTextAreaElement).value).toBe('Ảnh sản phẩm mới');
  fireEvent.click(screen.getByLabelText('Đóng công cụ'));
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  expect(imageApi.requestStudioImages).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo và đăng ngay' }));
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledWith(expect.objectContaining(expected), expect.any(Function)));
  expect(imageApi.requestStudioImages).not.toHaveBeenCalled();
});

function openSetup(pageId?: string, mode: 'single' | 'both' | 'campaign' = 'campaign') {
  render(<CampaignPlannerTab userProfile={pageId ? { facebookIntegration: { isConnected: true, pageId, pageName: 'Page cá nhân' } } : null} />);
  fireEvent.change(screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...'), { target: { value: 'Quảng bá sản phẩm' } });
  if (mode === 'single') fireEvent.click(screen.getByRole('radio', { name: 'Một bài' }));
  if (mode === 'both') {
    fireEvent.click(screen.getByRole('button', { name: /Chọn nền tảng và Page/ }));
    expect(screen.getByRole('button', { name: /Chọn nền tảng và Page/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Zalo' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'TikTok' }));
    fireEvent.click(screen.getByText('Xong'));
    expect(screen.getByRole('button', { name: /1 Page Facebook, 1 tài khoản TikTok/ }).querySelectorAll('img')).toHaveLength(2);
  }
  fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
}

it.each([undefined, 'personal-page'])('distinguishes the localhost mock from a connected Page (%s)', async pageId => {
  openSetup(pageId);
  expect(screen.getByRole('button', { name: /Chọn nền tảng và Page, 1 Page Facebook/ }).textContent).toBe('1');
  expect(screen.getByText('Chọn ngày và giờ đăng')).toBeTruthy();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  await screen.findByText('59 Credit');
  expect(screen.getByRole('button', { name: 'Tạo chiến dịch', description: /59 Credit/ })).toBeTruthy();
  expect(screen.queryByText('Xác nhận lượt AI dự kiến')).toBeNull();
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    publishMode: 'auto',
    integrationIds: pageId ? { Facebook: [''] } : {},
  }));
});

it('defaults to scheduled auto publishing and lets users opt into manual approval', async () => {
  openSetup();
  const auto = screen.getByRole('checkbox', { name: /Tự động đăng/ }) as HTMLInputElement;
  expect(auto.checked).toBe(true);
  fireEvent.click(auto);
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  await screen.findByText('59 Credit');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({ publishMode: 'manual' }));
});

it('sets the schedule before media and keeps daily overrides when returning', async () => {
  openSetup();
  expect(screen.queryByText('Media của bạn')).toBeNull();
  fireEvent.click(screen.getByText('Tùy chỉnh lịch từng ngày'));
  fireEvent.click(screen.getAllByText('Tùy chỉnh')[0]);
  fireEvent.click(screen.getByText('Thêm giờ'));
  expect(screen.getByText('8 bài · 1/7 ngày đã tùy chỉnh')).toBeTruthy();
  fireEvent.click(screen.getByText('Hủy'));
  expect(screen.getByText('7 bài đăng')).toBeTruthy();
  fireEvent.click(screen.getByText('Tùy chỉnh lịch từng ngày'));
  fireEvent.click(screen.getAllByText('Tùy chỉnh')[0]);
  fireEvent.click(screen.getByText('Thêm giờ'));
  fireEvent.click(screen.getByText('Áp dụng'));
  expect(screen.getByText('8 bài đăng')).toBeTruthy();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect(screen.getByText('8 bài · 7 ngày')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Chọn bài để gắn tệp'));
  expect(await screen.findByRole('option', { name: /Bài 2 .*11:00/ })).toBeTruthy();
  fireEvent.click(screen.getByText('Sửa lịch'));
  expect(screen.getByText('8 bài đăng')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tạo chiến dịch' })).toBeNull();
});

it('defaults to the next available 9am in Vietnam when today is too late', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2030-04-01T08:50:00+07:00'));
    openSetup();
    expect(screen.getByText('7 bài đăng')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Ngày bắt đầu'));
    fireEvent.click(screen.getByLabelText('Chọn ngày ' + new Intl.DateTimeFormat('vi-VN').format(new Date(2030, 3, 1))));
    expect(screen.getByText(/còn dưới 15 phút/)).toBeTruthy();
    expect(screen.getByText('Chọn ảnh và video').closest('button')?.disabled).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it('replaces the estimate after applying AI media and checks Credit separately from calls', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  await screen.findByText('59 Credit');
  const create = screen.getByRole('button', { name: 'Tạo chiến dịch' });
  const base = await estimateAi.mock.results.at(-1)!.value;
  estimateAi.mockResolvedValueOnce({ ...base, estimatedCalls: 66, estimatedCredits: 73, remaining: 70, usesCredits: true });
  fireEvent.click(screen.getByText('AI tạo media'));
  fireEvent.click(screen.getByLabelText('Tự tạo cho 7 bài còn trống'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  expect(screen.queryByText('59 Credit')).toBeNull();
  expect(create.hasAttribute('disabled')).toBe(true);
  await screen.findByText('73 Credit');
  expect(screen.getByText('Không đủ Credit để tạo.')).toBeTruthy();
  expect(create.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('Media của bạn'));
  expect(screen.getByText('73 Credit')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', {name:'Dùng AI cho 7 bài chưa gán'}));
  await screen.findByText('59 Credit');
  expect(create.hasAttribute('disabled')).toBe(false);
});

it('keeps the setup and brief available after a failed estimate', async () => {
  estimateAi.mockRejectedValueOnce(new Error('Cần 60 lượt AI, hiện còn 10 lượt.'));
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect((await screen.findByRole('alert')).textContent).toContain('60 lượt AI');
  expect(screen.getByText('Quảng bá sản phẩm')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tạo chiến dịch' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('Thử lại'));
  await screen.findByText('59 Credit');
  expect(screen.queryByText('Cần 60 lượt AI, hiện còn 10 lượt.')).toBeNull();
});

it('shows the campaign as a chat reply and only opens details on request', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const create = screen.getByRole('button', { name: 'Tạo chiến dịch' });
  expect(create.hasAttribute('disabled')).toBe(true);
  await screen.findByText('59 Credit');
  fireEvent.click(create);
  expect(screen.queryByText('Xác nhận tạo chiến dịch')).toBeNull();
  const chat = within(screen.getByRole('log'));
  const reply = await chat.findByRole('article');
  expect(chat.getByText('Quảng bá sản phẩm')).toBeTruthy();
  expect(reply.textContent).toContain('Mùa hè xanh');
  expect(reply.textContent).toContain('7 bài trên Facebook và TikTok');
  expect(reply.textContent).toContain('01/06/2026 đến 07/06/2026');
  expect(screen.queryByText('Tóm tắt chiến dịch')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(chat.getByRole('button', { name: 'Xem chi tiết chiến dịch' }));
  expect(await screen.findByText('Chi tiết đã mở')).toBeTruthy();
});

it('keeps AI video choices by scheduled post and locks TikTok to video', async () => {
  openSetup(undefined, 'both');
  expect(screen.getByRole('checkbox', { name: /Tự động đăng các bài ngoài TikTok/, checked: true })).toBeTruthy();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(screen.getByText('Tạo hình ảnh')).toBeTruthy();
  expect(screen.getByText('Tạo video')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Bài sau'));
  expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 2');
  expect(screen.queryByText('Tạo hình ảnh')).toBeNull();
  fireEvent.click(screen.getByLabelText('Bài trước'));
  fireEvent.click(screen.getByText('Thiết lập tự động'));
  expect(screen.getByText('4 ảnh · 3 video')).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Loại media bài 2' })).toBeNull();
  const first = () => within(screen.getByRole('group', { name: 'Loại media bài 1' }));
  fireEvent.click(first().getByText('Video'));
  fireEvent.click(screen.getByLabelText('Tùy chỉnh media bài 2'));
  expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 2');
  expect(screen.queryByText('Tạo hình ảnh')).toBeNull();
  expect(screen.getByText('Tạo video')).toBeTruthy();
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  fireEvent.click(screen.getByText('Sửa lịch'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('AI tạo media'));
  fireEvent.click(screen.getByText('Thiết lập tự động'));
  expect(first().getByText('Video').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(first().getByText('Ảnh'));
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  await screen.findByText('59 Credit');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    imageMode: 'ai', aiMediaTypes: ['video', 'video', 'image', 'video', 'image', 'video', 'image'],
  }));
});

it('skips scheduling for an immediate single post', () => {
  openSetup(undefined, 'single');
  expect(screen.getByText('Tạo và đăng ngay')).toBeTruthy();
  expect(screen.queryByText('Lịch đăng')).toBeNull();
});

it('keeps setup prompts hidden and uses automatic media instructions', async () => {
  openSetup(undefined, 'both');
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect(screen.queryByText(/prompt/i)).toBeNull();
  await screen.findByText('59 Credit');
  expect(estimateAi.mock.calls.at(-1)?.[0].studioPrompts).toBeUndefined();
});

it('groups Studio posts by seven calendar days and retains edits across weeks', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2030-04-01T07:00:00+07:00'));
    openSetup();
    fireEvent.click(screen.getByLabelText('Ngày kết thúc'));
    fireEvent.click(screen.getByLabelText('Chọn ngày ' + new Intl.DateTimeFormat('vi-VN').format(new Date(2030, 3, 9))));
    fireEvent.click(screen.getByText('Tùy chỉnh lịch từng ngày'));
    fireEvent.click(screen.getAllByText('Tùy chỉnh')[0]);
    fireEvent.click(screen.getByText('Thêm giờ'));
    fireEvent.click(screen.getByText('Áp dụng'));
    fireEvent.click(screen.getByText('Chọn ảnh và video'));
    fireEvent.click(screen.getByText('AI tạo media'));
    fireEvent.click(screen.getByText('Thiết lập tự động'));
    const first = screen.getByRole('button', { name: /Tuần 1 .*01\/04 – 07\/04/ });
    const second = screen.getByRole('button', { name: /Tuần 2 .*08\/04 – 09\/04/ });
    expect(screen.getByText('Bài 8 · Facebook')).toBeTruthy();
    expect(screen.queryByText('Bài 9 · Facebook')).toBeNull();
    fireEvent.click(second);
    expect(screen.queryByText('Bài 8 · Facebook')).toBeNull();
    expect(screen.getByText('Bài 10 · Facebook')).toBeTruthy();
    const video = () => within(screen.getByRole('group', { name: 'Loại media bài 9' })).getByText('Video');
    fireEvent.click(video());
    fireEvent.click(first);
    fireEvent.click(second);
    expect(video().getAttribute('aria-pressed')).toBe('true');
  } finally {
    vi.useRealTimers();
  }
});

it('keeps uploaded media, Studio results and video jobs on separate posts across tabs', async () => {
  const { resourceService } = await import('../../../../../services/resourceService');
  vi.spyOn(resourceService,'list').mockResolvedValue(['upload.jpg','studio.jpg'].map(name => ({
    _id:name, type:'file', name, mimeType:'image/jpeg', section:'local', driveType:'file',
  } as import('../../../../../types/resource').ResourceItem)));
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('Chọn tệp hoặc tải lên'));
  fireEvent.click(await screen.findByText('upload.jpg'));
  fireEvent.click(screen.getByText('Xác nhận'));
  await screen.findByText('Sửa tệp đã chọn (1)');
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(screen.queryByLabelText('Tùy chỉnh media bài 1')).toBeNull();
  expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 2');
  fireEvent.click(screen.getByLabelText('Bài trước'));
  expect(screen.getByText(/Bài 1 · Media của bạn.*Gỡ trong mục/)).toBeTruthy();
  expect(screen.queryByText('Tạo hình ảnh')).toBeNull();
  fireEvent.click(screen.getByLabelText('Bài sau'));
  fireEvent.click(screen.getByLabelText('Gắn tệp cho bài 2'));
  fireEvent.click(await screen.findByText('studio.jpg'));
  fireEvent.click(screen.getByText('Xác nhận'));
  await waitFor(() => expect(screen.queryByText('Xác nhận')).toBeNull());
  fireEvent.click(screen.getByLabelText('Bài sau'));
  expect(screen.getByText('Tạo hình ảnh')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Bài trước'));
  expect(screen.getByText('Bài 2 · Đã gắn 1 tệp')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Tự tạo cho 5 bài còn trống'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  fireEvent.click(screen.getByText('Dựng video'));
  const posts = screen.getByLabelText('Bài nhận video (chọn theo STT ngày đăng)');
  expect(posts.textContent).toContain('Bài 3');
  fireEvent.click(posts);
  const options = within(screen.getByRole('listbox', {name:'Danh sách bài nhận video theo thứ tự ngày'}));
  for (const n of [1,2]) expect(options.getByRole('button',{name:new RegExp('Bài '+n)}).hasAttribute('disabled')).toBe(true);
  fireEvent.click(posts);
  const modes = within(screen.getByRole('group', { name: 'Cách tạo video 1' }));
  expect(modes.getAllByRole('radio').map(input => (input as HTMLInputElement).value)).toEqual(['video', 'slide']);
  expect(screen.queryByText('0 hoàn chỉnh')).toBeNull();
  fireEvent.click(modes.getByText('Tạo video slide'));
  fireEvent.click(screen.getByText('Dùng nội dung chiến dịch'));
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  fireEvent.click(screen.getByText('Media của bạn'));
  expect(screen.getByText('Sửa tệp đã chọn (1)')).toBeTruthy();
  fireEvent.click(screen.getByText('AI tạo media'));
  fireEvent.click(screen.getByText('Thiết lập tự động'));
  expect(screen.queryByLabelText('Tùy chỉnh media bài 3')).toBeNull();
  expect(screen.getByLabelText('Tùy chỉnh media bài 2')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    imageMode:'ai', studioFilePosts:[1,2,3], aiMediaTypes:['image','image','video','image','image','image','image'],
  })));
});

it('starts a quick campaign using the quoted settings without opening the media step', async () => {
  const { marketingCampaignService } = await import('../../services/marketingCampaignService');
  vi.mocked(marketingCampaignService.create).mockClear();
  estimateAi.mockClear();
  render(<CampaignPlannerTab userProfile={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Thiết lập nhanh' }));
  const brief = screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...');
  expect(document.activeElement).toBe(brief);
  expect(screen.queryByText('Chạy')).toBeNull();
  expect(estimateAi).not.toHaveBeenCalled();
  fireEvent.change(brief, { target: { value: 'Bộ sưu tập mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thiết lập nhanh' }));
  const run = screen.getByRole('button', { name: 'Chạy' }) as HTMLButtonElement;
  expect(run.disabled).toBe(true);
  expect(screen.queryByText('Chọn ảnh và video')).toBeNull();
  expect(screen.queryByLabelText('Mục tiêu chiến dịch')).toBeNull();
  expect(screen.queryByText(/Kênh đăng ·/)).toBeNull();
  await waitFor(() => expect(run.disabled).toBe(false));
  expect(estimateAi.mock.calls.at(-1)?.[0].studioPlans).toHaveLength(7);
  fireEvent.click(screen.getByRole('button', { name: 'Media AI cho bài chưa gán' }));
  fireEvent.click(screen.getByRole('option', { name: /Video dọc/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Tự động đăng/ }));
  expect(run.disabled).toBe(true);
  await waitFor(() => expect(run.disabled).toBe(false));
  const quote = estimateAi.mock.calls.at(-1)?.[0];
  expect(quote).toMatchObject({ campaignType: 'campaign', sourceBrief: 'Bộ sưu tập mới', publishMode: 'manual',
    publishNow: false, postingTimes: ['09:00'], imageMode: 'ai', aiMediaTypes: Array(7).fill('video') });
  expect(marketingCampaignService.create).not.toHaveBeenCalled();
  fireEvent.click(run);
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledTimes(1));
  expect(vi.mocked(marketingCampaignService.create).mock.calls[0][0].studioPlans).toEqual(quote?.studioPlans);
  expect(await screen.findByText('Bộ sưu tập mới')).toBeTruthy();
});

it('keeps the brief and opens quick setup next to platforms in either mode', async () => {
  render(<CampaignPlannerTab userProfile={null} />);
  const brief = screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...') as HTMLTextAreaElement;
  fireEvent.change(brief, { target: { value: 'Khuyến mãi mùa hè' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thiết lập nhanh' }));
  expect(screen.queryByLabelText('Mục tiêu chiến dịch')).toBeNull();
  fireEvent.click(screen.getByLabelText('Đóng thiết lập'));
  expect(brief.value).toBe('Khuyến mãi mùa hè');
  fireEvent.change(brief, { target: { value: 'Mùa hè xanh' } });
  expect(brief.value).toBe('Mùa hè xanh');
  fireEvent.click(screen.getByRole('radio', { name: 'Một bài' }));
  const quickButton = screen.getByRole('button', { name: 'Thiết lập nhanh' });
  expect(screen.getByRole('button', { name: /Chọn nền tảng và Page/ }).nextElementSibling).toBe(quickButton);
  fireEvent.click(quickButton);
  expect(screen.queryByLabelText('Nội dung bài đăng')).toBeNull();
  expect(screen.queryByText(/Kênh đăng ·/)).toBeNull();
  expect(screen.queryByLabelText('Ngày bắt đầu')).toBeNull();
  expect(screen.queryByText('Số bài mỗi ngày')).toBeNull();
  const { marketingCampaignService } = await import('../../services/marketingCampaignService');
  vi.mocked(marketingCampaignService.create).mockClear();
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    campaignType: 'single', sourceBrief: 'Mùa hè xanh', platforms: ['Facebook'], imageMode: 'ai', aiMediaTypes: ['image'], studioImageRatio: '1:1', publishNow: true,
  })));
  fireEvent.click(screen.getByRole('button', { name: 'Media AI cho bài đăng' }));
  fireEvent.click(screen.getByRole('option', { name: /Video dọc/ }));
  const submit = screen.getByRole('button', { name: 'Tạo và đăng ngay' }) as HTMLButtonElement;
  await waitFor(() => expect(submit.disabled).toBe(false));
  fireEvent.click(submit);
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledWith(expect.objectContaining({
    campaignType: 'single', imageMode: 'ai', aiMediaTypes: ['video'], publishNow: true, publishMode: 'auto', studioPlans: [expect.objectContaining({ post: 1, tool: 'video' })],
  }), expect.any(Function)));
});
