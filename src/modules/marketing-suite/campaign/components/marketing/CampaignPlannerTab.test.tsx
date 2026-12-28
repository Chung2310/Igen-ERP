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
const historyApi = vi.hoisted(() => ({
  getPlannerDraft: vi.fn<() => Promise<{ revision: number; snapshot: string | null }>>(),
  savePlannerDraft: vi.fn<(revision: number, snapshot: string | null) => Promise<{ revision: number }>>(),
  list: vi.fn<() => Promise<unknown>>().mockResolvedValue({ campaigns: [], pagination: { totalPages: 1, total: 0, page: 1 } }),
  remove: vi.fn(),
}));
vi.mock('../../services/marketingCampaignService', () => ({
  marketingCampaignService: {
    estimateAi, uploadStudioReference: vi.fn(async () => ({ id: 'ref1' })), create: vi.fn(async () => ({
      campaign: {
        _id: 'example', title: 'Mùa hè xanh', campaignType: 'campaign', platforms: ['Facebook', 'TikTok'],
        startDate: '2026-06-01', endDate: '2026-06-07', statistics: { totalSlots: 7 }, status: 'draft'
      },
      preparation: { enqueued: 0, deferred: 0 },
    })), detail: async () => ({ campaign: {}, slots: [] }), ...historyApi
  },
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

it('accepts a 20 MB Zalo image for posting without attaching it as an AI reference', async () => {
  const { CampaignPostSource, sourceForPosting } = await import('./CampaignPostSource');
  const change = vi.fn();
  render(<ul><CampaignPostSource post={1} platform="Zalo" busy={false} change={change} className="" picker={() => null}>
    Bài Zalo
  </CampaignPostSource></ul>);
  const input = screen.getByLabelText('Tệp gốc bài 1');
  const file = new File(['image'], 'cover.png', { type: 'image/png' });
  Object.defineProperty(file, 'size', { value: 20 * 1024 * 1024, configurable: true });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByText('Lưu tệp'));
  await waitFor(() => expect(change).toHaveBeenCalledOnce());
  const source = change.mock.calls[0][0];
  expect(source.reference).toBeUndefined();
  expect(sourceForPosting(source, 'Zalo')).toEqual([source]);
  Object.defineProperty(file, 'size', { value: 20 * 1024 * 1024 + 1 });
  fireEvent.change(input, { target: { files: [file] } });
  expect(screen.getByRole('alert').textContent).toMatch(/20 ?MB/);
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
  fireEvent.click(screen.getByText('Tạo nội dung AI hàng loạt'));
  expect(screen.queryByText('Tạo video')).toBeNull();
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  fireEvent.click(await screen.findByText('Lưu cấu hình'));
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
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 1'));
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
  const bulk = screen.getByRole('button', { name: 'Tạo nội dung AI hàng loạt' });
  expect(bulk.closest('footer')).toBeTruthy();
  expect(bulk.previousElementSibling).toBe(screen.getByRole('button', { name: 'Quay lại' }));
  expect(overview.textContent).toContain('Đã chọn 3/7 bài');
  expect(screen.queryByText('Mở AI Studio')).toBeNull();
  expect(screen.getByLabelText('Nhờ AI tạo cho bài 4')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Thay đổi bài 2'));
  fireEvent.click(screen.getByLabelText('Sửa AI cho bài 2'));
  expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 2');
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  expect(image).not.toHaveBeenCalled();
  expect(videoApi.submitStudioVideo).not.toHaveBeenCalled();
  expect(marketingCampaignService.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Dựng video cho bài 4'));
  expect(screen.getByLabelText('Gắn vào bài đăng').textContent).toContain('Bài 4');
  fireEvent.click(screen.getByText('Hủy'));
  fireEvent.click(await screen.findByRole('button', { name: 'Tạo chiến dịch' }));
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledWith(
    expect.objectContaining({ studioPlans: expected, imageMode: 'ai', publishOnLaunch: false }), expect.any(Function)));
});

it('offers single-post image and video tools directly, then applies the chosen medium', async () => {
  mockStudioVideo();
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 1'));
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
    campaignType: 'single', publishMode: 'auto', publishOnLaunch: true, aiMediaTypes: ['video'], imageMode: 'ai', studioPlans: [expect.objectContaining({ post: 1, tool: 'video' })],
  })));
});

it.each([
  ['TikTok', 'video', 'Tạo video', 'Tạo hình ảnh'],
  ['Zalo', 'image', 'Tạo hình ảnh', 'Tạo video'],
] as const)('shows only compatible single-post tools on %s', (platform, medium, offered, excluded) => {
  const apply = vi.fn();
  render(<CampaignStudioDialog singlePost posts={[platform]} platforms={[platform]} types={[medium]}
    ratio="1:1" files={{}} canUseMarketingTools close={vi.fn()} apply={apply} />);
  expect(screen.getByText(offered)).toBeTruthy();
  expect(screen.queryByText(excluded)).toBeNull();
  if (platform === 'TikTok') expect(screen.getByRole('link', { name: /Tạo video người dẫn AI/ })).toBeTruthy();
  expect(apply).not.toHaveBeenCalled();
});

it('links the three advanced video tools to their own Studio pages without leaving the campaign', () => {
  const apply = vi.fn();
  const close = vi.fn();
  render(<CampaignStudioDialog singlePost={false} posts={['A', 'B']} platforms={['Facebook']} types={['image', 'image']}
    ratio="1:1" files={{}} canUseMarketingTools close={close} apply={apply} />);
  for (const [title, tool] of [
    ['Tạo video người dẫn AI', 'ai-presenter'],
    ['Tạo chuyển động từ hình ảnh', 'image-motion'],
    ['Cắt video dài thành video ngắn', 'long-to-short'],
  ]) {
    const link = screen.getByRole('link', { name: new RegExp(title) });
    expect(link.getAttribute('href')).toBe('/chien-dich-noi-dung?sub=ai-studio&tool=' + tool);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.textContent).toContain('Mở trong tab mới');
    fireEvent.click(link);
  }
  expect(screen.getByRole('button', { name: /^Tạo video / }).getAttribute('aria-haspopup')).toBe('dialog');
  expect(screen.queryByLabelText('Đóng công cụ')).toBeNull();
  expect(close).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
});

it('leaves the image description for the AI planner when saving an empty description', async () => {
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 1'));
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
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 1'));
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
    campaignType: 'single', publishMode: 'auto', publishOnLaunch: true, aiMediaTypes: ['image'], imageMode: 'ai',
    studioPlans: [expect.objectContaining({ post: 1, tool: 'image', ratio: '16:9', prompt: 'Ảnh sản phẩm mới' })],
  };
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining(expected)));
  expect(marketingCampaignService.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Sửa AI cho bài 1'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  expect((await screen.findByLabelText('Mô tả hình ảnh') as HTMLTextAreaElement).value).toBe('Ảnh sản phẩm mới');
  fireEvent.click(screen.getByLabelText('Đóng công cụ'));
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  expect(imageApi.requestStudioImages).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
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
  expect(screen.queryByText('8 bài · 7 ngày')).toBeNull();
  expect(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 2').closest('li')?.textContent).toContain('11:00');
  expect(screen.queryByText('Sửa lịch')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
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
  fireEvent.click(screen.getByText('Tạo nội dung AI hàng loạt'));
  expect(screen.queryByText(/Tự tạo cho/)).toBeNull();
  expect(screen.queryByText('Gắn tệp')).toBeNull();
  for (const title of ['Tạo hình ảnh', 'Tạo video']) {
    const preview = screen.getByText(title).closest('button')!.querySelector('img')!;
    expect(preview.getAttribute('src')).toMatch(/^\/ai-studio-.*\.webp$/);
    expect(preview.alt).toBe('');
  }
  expect(screen.queryByRole('button', { name: 'Thiết lập tự động' })).toBeNull();
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  fireEvent.click(await screen.findByText('Lưu cấu hình'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  expect(screen.queryByText('59 Credit')).toBeNull();
  expect(create.hasAttribute('disabled')).toBe(true);
  await screen.findByText('73 Credit');
  expect(screen.getByText('Không đủ Credit để tạo.')).toBeTruthy();
  expect(create.hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('73 Credit')).toBeTruthy();
  fireEvent.click(screen.getByText('Tạo nội dung AI hàng loạt'));
  fireEvent.click(screen.getByText('Tạo video'));
  fireEvent.click(await screen.findByText('Lưu cấu hình'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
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
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 1'));
  expect(screen.getByText('Tạo hình ảnh')).toBeTruthy();
  expect(screen.getByText('Tạo video')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Bài sau'));
  expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 2');
  expect(screen.queryByText('Tạo hình ảnh')).toBeNull();
  fireEvent.click(screen.getByLabelText('Bài trước'));
  fireEvent.click(screen.getByText('Tạo video'));
  fireEvent.click(await screen.findByText('Lưu cấu hình'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  await screen.findByText('59 Credit');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    imageMode: 'ai', aiMediaTypes: ['video', 'video', 'image', 'video', 'image', 'video', 'image'],
  }));
});

it.each(['single', 'campaign'] as const)('posts the dropped file directly in %s mode', async mode => {
  const media = await import('./campaignMediaFiles');
  const copy = vi.spyOn(media, 'copyDriveMedia').mockResolvedValue(['photo-url']);
  const { marketingCampaignService: service } = await import('../../services/marketingCampaignService');
  vi.mocked(service.create).mockClear();
  openSetup(undefined, mode);
  if (mode === 'campaign') fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const photo = new File(['image'], 'photo.png', { type: 'image/png' });
  fireEvent.drop(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 1'), { dataTransfer: { files: [photo] } });
  await screen.findByLabelText('Đổi tệp gốc bài 1');
  expect(screen.queryByText('Dùng tệp này')).toBeNull();
  expect(copy).not.toHaveBeenCalled();
  const submit = screen.getByRole('button', { name: mode === 'single' ? 'Tạo bản nháp' : 'Tạo chiến dịch' });
  await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false));
  fireEvent.click(submit);
  await waitFor(() => expect(service.create).toHaveBeenCalledWith(expect.objectContaining({
    postMedia: [{ post: 1, urls: ['photo-url'] }],
  }), expect.any(Function)));
  expect(copy).toHaveBeenCalledWith([expect.objectContaining({ localFile: photo })], false);
});

it('uses a dropped photo as a single-post AI reference and keeps it visible after saving', async () => {
  openSetup(undefined, 'single');
  const photo = new File(['image'], 'coffee.png', { type: 'image/png' });
  fireEvent.drop(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 1'), { dataTransfer: { files: [photo] } });
  await screen.findByLabelText('Đổi tệp gốc bài 1');
  fireEvent.click(screen.getByLabelText('Dựng video cho bài 1'));
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Tạo video theo mẫu' }).checked).toBe(true);
  expect(screen.queryByRole('group', { name: 'Chọn nguồn video cho video 1' })).toBeNull();
  expect(screen.getAllByText('coffee.png').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByText('Hủy'));
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 1'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  const src = (await screen.findByAltText('Ảnh tham chiếu đã chọn')).getAttribute('src');
  expect(src).toMatch(/^data:image/);
  fireEvent.click(screen.getByText('Lưu cấu hình'));
  expect((await screen.findByAltText('Ảnh tham chiếu 1 của bài 1')).getAttribute('src')).toBe(src);
  fireEvent.click(screen.getByLabelText('Gỡ ảnh tham chiếu bài 1'));
  expect(screen.queryByAltText('Ảnh tham chiếu 1 của bài 1')).toBeNull();
});

it('accepts a video after single-post editing setup and blocks posting until it is supplied', async () => {
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByLabelText('Dựng video cho bài 1'));
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  const submit = screen.getByRole('button', { name: 'Tạo bản nháp' });
  expect(submit.hasAttribute('disabled')).toBe(true);
  const source = screen.getByLabelText('Thêm video nguồn bài 1');
  fireEvent.drop(source, { dataTransfer: { files: [new File(['clip'], 'single.mp4', { type: 'video/mp4' })] } });
  expect(screen.getByTitle('single.mp4')).toBeTruthy();
  await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false));
  fireEvent.click(screen.getByLabelText('Thay đổi bài 1'));
  fireEvent.click(screen.getByLabelText('Sửa video cho bài 1'));
  expect(within(screen.getByRole('group', { name: 'Chọn nguồn video cho video 1' })).getByText('single.mp4')).toBeTruthy();
});

it('skips scheduling for a single draft awaiting launch', () => {
  openSetup(undefined, 'single');
  expect(screen.getByText('Tạo bản nháp')).toBeTruthy();
  expect(screen.queryByText('Lịch đăng')).toBeNull();
});

it('keeps setup prompts hidden and uses automatic media instructions', async () => {
  openSetup(undefined, 'both');
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect(screen.queryByText(/prompt/i)).toBeNull();
  await screen.findByText('59 Credit');
  expect(estimateAi.mock.calls.at(-1)?.[0].studioPrompts).toBeUndefined();
});

it('applies the same AI settings across weeks while keeping each post’s reference', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2030-04-01T07:00:00+07:00'));
    openSetup();
    fireEvent.click(screen.getByLabelText('Ngày kết thúc'));
    fireEvent.click(screen.getByLabelText('Chọn ngày ' + new Intl.DateTimeFormat('vi-VN').format(new Date(2030, 3, 9))));
    fireEvent.click(screen.getByText('Chọn ảnh và video'));
    const file = new File(['coffee'], 'coffee.png', { type: 'image/png' });
    fireEvent.drop(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 2'), { dataTransfer: { files: [file] } });
    await screen.findByLabelText('Đổi tệp gốc bài 2');
    fireEvent.click(screen.getByText('Tạo nội dung AI hàng loạt'));
    fireEvent.click(screen.getByText('Tạo hình ảnh'));
    fireEvent.change(await screen.findByLabelText('Mô tả hình ảnh'), { target: { value: 'Ảnh sản phẩm' } });
    fireEvent.click(screen.getByText('Lưu cấu hình'));
    expect(screen.getByText('Áp dụng cho 9/9 bài')).toBeTruthy();
    fireEvent.click(screen.getByText('Áp dụng thiết lập'));
    expect(screen.getByText('Đã chọn 9/9 bài')).toBeTruthy();
    const row = screen.getByLabelText('Thêm ảnh tham chiếu bài 3').closest('li')!;
    fireEvent.drop(row.querySelector('time')!, { dataTransfer: { files: [new File(['tea'], 'tea.png', { type: 'image/png' })] } });
    await within(row).findByAltText('Ảnh tham chiếu 1 của bài 3');
    expect(screen.queryByText('Lưu tệp')).toBeNull();
    await waitFor(() => expect(estimateAi.mock.lastCall?.[0].studioPlans).toEqual(
      Array.from({ length: 9 }, (_, i) => expect.objectContaining({
        post: i + 1, tool: 'image', prompt: 'Ảnh sản phẩm',
        ...(i === 1 || i === 2 ? { refs: [expect.objectContaining({ name: i === 1 ? file.name : 'tea.png' })] } : {}),
      }))));
    expect(estimateAi.mock.lastCall?.[0].studioPlans?.filter(plan => plan.refs?.length).map(plan => plan.post)).toEqual([2, 3]);
  } finally {
    vi.useRealTimers();
  }
});

it('groups posts by seven calendar days and navigates across weeks in Studio', () => {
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
    fireEvent.click(screen.getByRole('button', { name: /Tuần 2 .*08\/04 – 09\/04/ }));
    expect(screen.queryByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 8')).toBeNull();
    expect(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 9')).toBeTruthy();
    fireEvent.click(screen.getByText('Tạo nội dung AI hàng loạt'));
    for (let i = 1; i < 9; i++) fireEvent.click(screen.getByLabelText('Bài sau'));
    expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 9');
    fireEvent.click(screen.getByLabelText('Bài trước'));
    expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 8');
  } finally {
    vi.useRealTimers();
  }
});

it('keeps uploaded media, automatic AI and video jobs on separate posts across tabs', async () => {
  const { resourceService } = await import('../../../../../services/resourceService');
  vi.spyOn(resourceService, 'list').mockResolvedValue(['upload.jpg', 'studio.jpg'].map(name => ({
    _id: name, type: 'file', name, mimeType: 'image/jpeg', section: 'local', driveType: 'file',
  } as import('../../../../../types/resource').ResourceItem)));
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 1'));
  fireEvent.click(await screen.findByText('upload.jpg'));
  fireEvent.click(screen.getByText('Xác nhận'));
  await screen.findByLabelText('Sửa tệp cho bài 1');
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 2'));
  expect(screen.queryByLabelText('Tùy chỉnh media bài 1')).toBeNull();
  expect(screen.getByLabelText('Chọn bài đăng').textContent).toContain('Bài 2');
  fireEvent.click(screen.getByLabelText('Bài trước'));
  expect(screen.getByText(/Bài 1 · Media của bạn.*Gỡ trong mục/)).toBeTruthy();
  expect(screen.queryByText('Tạo hình ảnh')).toBeNull();
  fireEvent.click(screen.getByLabelText('Bài sau'));
  expect(screen.queryByLabelText('Gắn tệp cho bài 2')).toBeNull();
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  fireEvent.click(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 2'));
  fireEvent.click(await screen.findByText('studio.jpg'));
  fireEvent.click(screen.getByText('Xác nhận'));
  await screen.findByLabelText('Sửa tệp cho bài 2');
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 3'));
  expect(screen.getByText('Tạo hình ảnh')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Bài sau'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  fireEvent.click(await screen.findByText('Lưu cấu hình'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Dùng AI cho 4 bài chưa gán' }));
  fireEvent.click(screen.getByLabelText('Thay đổi bài 3'));
  fireEvent.click(screen.getByLabelText('Dựng video cho bài 3'));
  const posts = screen.getByLabelText('Gắn vào bài đăng');
  expect(posts.textContent).toContain('Bài 3');
  fireEvent.click(posts);
  const options = within(screen.getByRole('listbox', { name: 'Danh sách bài nhận video theo thứ tự ngày' }));
  for (const n of [1, 2]) expect(options.getByRole('button', { name: new RegExp('Bài ' + n) }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(posts);
  const modes = within(screen.getByRole('group', { name: 'Cách tạo video 1' }));
  expect(modes.getAllByRole('radio').map(input => (input as HTMLInputElement).value)).toEqual(['video', 'slide']);
  expect(screen.queryByText('0 hoàn chỉnh')).toBeNull();
  fireEvent.click(modes.getByText('Tạo video theo mẫu'));
  expect(screen.getByText(/Để trống nếu bạn muốn AI soạn kịch bản/)).toBeTruthy();
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  expect(screen.getByLabelText('Sửa tệp cho bài 1')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Thay đổi bài 6'));
  fireEvent.click(screen.getByLabelText('Dựng video cho bài 6'));
  expect(screen.getByLabelText('Gắn vào bài đăng').textContent).toContain('Bài 6');
  fireEvent.click(screen.getByText('Hủy'));
  expect(screen.getByLabelText('Sửa video cho bài 3')).toBeTruthy();
  fireEvent.click(screen.getByText('Tạo nội dung AI hàng loạt'));
  expect(screen.queryByRole('button', { name: 'Thiết lập tự động' })).toBeNull();
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    imageMode: 'ai', studioFilePosts: [1, 2, 3], aiMediaTypes: ['image', 'image', 'video', 'image', 'image', 'image', 'image'],
  })));
});

it('allows an immediate text-only Facebook post from detailed setup', async () => {
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chỉ đăng văn bản trên Facebook' }));
  await waitFor(() => expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    campaignType: 'single', publishOnLaunch: true, mediaPolicy: 'text', imageMode: 'order',
  })));
});

it('quotes and submits a Facebook campaign without media when text only is selected', async () => {
  const { marketingCampaignService } = await import('../../services/marketingCampaignService');
  vi.mocked(marketingCampaignService.create).mockClear();
  render(<CampaignPlannerTab userProfile={null} />);
  fireEvent.change(screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...'), { target: { value: 'Thông báo nghỉ lễ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thiết lập nhanh' }));
  const textOnly = screen.getByRole('checkbox', { name: /Chỉ đăng văn bản.*Bài Facebook chưa có ảnh/ });
  fireEvent.click(textOnly);
  expect(screen.queryByRole('button', { name: 'Định dạng ảnh/video AI' })).toBeNull();
  const run = screen.getByRole('button', { name: 'Tạo chiến dịch' }) as HTMLButtonElement;
  await waitFor(() => expect(run.disabled).toBe(false));
  const expected = { mediaPolicy: 'text', imageMode: 'order' };
  const quote = estimateAi.mock.calls.at(-1)?.[0];
  expect(quote).toMatchObject(expected);
  expect(quote?.aiMediaTypes).toBeUndefined();
  expect(quote?.studioPlans).toBeUndefined();
  fireEvent.click(run);
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledTimes(1));
  expect(vi.mocked(marketingCampaignService.create).mock.calls[0][0]).toMatchObject({ ...expected, postMedia: [] });
});

it('creates a quick campaign draft using the quoted settings without opening the media step', async () => {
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
  const run = screen.getByRole('button', { name: 'Tạo chiến dịch' }) as HTMLButtonElement;
  expect(run.disabled).toBe(true);
  expect(screen.queryByText('Chọn ảnh và video')).toBeNull();
  expect(screen.queryByLabelText('Mục tiêu chiến dịch')).toBeNull();
  expect(screen.queryByText(/Kênh đăng ·/)).toBeNull();
  await waitFor(() => expect(run.disabled).toBe(false));
  expect(estimateAi.mock.calls.at(-1)?.[0].studioPlans).toHaveLength(7);
  fireEvent.click(screen.getByRole('button', { name: 'Định dạng ảnh/video AI' }));
  fireEvent.click(screen.getByRole('option', { name: /Video dọc/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Tự động đăng/ }));
  expect(run.disabled).toBe(true);
  await waitFor(() => expect(run.disabled).toBe(false));
  const quote = estimateAi.mock.calls.at(-1)?.[0];
  expect(quote).toMatchObject({
    campaignType: 'campaign', sourceBrief: 'Bộ sưu tập mới', publishMode: 'manual',
    publishOnLaunch: false, postingTimes: ['09:00'], imageMode: 'ai', aiMediaTypes: Array(7).fill('video')
  });
  expect(marketingCampaignService.create).not.toHaveBeenCalled();
  fireEvent.click(run);
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledTimes(1));
  expect(vi.mocked(marketingCampaignService.create).mock.calls[0][0].studioPlans).toEqual(quote?.studioPlans);
  expect(await screen.findByText('Bộ sưu tập mới')).toBeTruthy();
});

it('keeps creation running and shows its progress after the setup dialog is hidden', async () => {
  const { marketingCampaignService } = await import('../../services/marketingCampaignService');
  let finish!: (value: Awaited<ReturnType<typeof marketingCampaignService.create>>) => void;
  vi.mocked(marketingCampaignService.create).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<CampaignPlannerTab userProfile={null} />);
  fireEvent.change(screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...'), { target: { value: 'Bài viết nổi bật' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thiết lập nhanh' }));
  const run = await screen.findByRole('button', { name: 'Tạo chiến dịch' }) as HTMLButtonElement;
  await waitFor(() => expect(run.disabled).toBe(false));
  fireEvent.click(run);
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByLabelText('Đóng thiết lập'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/Đang gửi yêu cầu tạo/)).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Xem tiến độ' })));

  finish({
    campaign: {
      _id: 'background', title: 'Bài viết nổi bật', campaignType: 'campaign', platforms: ['Facebook'],
      startDate: '2030-01-01', endDate: '2030-01-01', statistics: { totalSlots: 1 }, status: 'draft'
    } as Awaited<ReturnType<typeof marketingCampaignService.create>>['campaign'],
    preparation: { enqueued: 0, deferred: 0 },
  });
  expect(await screen.findByText(/Bài viết nổi bật/)).toBeTruthy();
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
    campaignType: 'single', sourceBrief: 'Mùa hè xanh', platforms: ['Facebook'], imageMode: 'ai', aiMediaTypes: ['image'], studioImageRatio: '1:1', publishOnLaunch: true,
  })));
  fireEvent.click(screen.getByRole('button', { name: 'Định dạng ảnh/video AI' }));
  fireEvent.click(screen.getByRole('option', { name: /Video dọc/ }));
  const submit = screen.getByRole('button', { name: 'Tạo bản nháp' }) as HTMLButtonElement;
  await waitFor(() => expect(submit.disabled).toBe(false));
  fireEvent.click(submit);
  await waitFor(() => expect(marketingCampaignService.create).toHaveBeenCalledWith(expect.objectContaining({
    campaignType: 'single', imageMode: 'ai', aiMediaTypes: ['video'], publishOnLaunch: true, publishMode: 'auto', studioPlans: [expect.objectContaining({ post: 1, tool: 'video' })],
  }), expect.any(Function)));
});

it('keeps the saved image reference visible in Studio and on the correct campaign row', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const image = new File(['image'], 'coffee.png', { type: 'image/png' });
  fireEvent.drop(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 2'), { dataTransfer: { files: [image] } });
  await screen.findByLabelText('Đổi tệp gốc bài 2');
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 2'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  const src = (await screen.findByAltText('Ảnh tham chiếu đã chọn')).getAttribute('src');
  expect(src).toMatch(/^data:image/);
  fireEvent.click(screen.getByText('Lưu cấu hình'));
  const alt = 'Ảnh tham chiếu 1 của bài 2';
  expect(within(screen.getByText('Áp dụng thiết lập').closest('[role="dialog"]')!).getByAltText(alt).getAttribute('src')).toBe(src);
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  const row = screen.getByLabelText('Thay đổi bài 2').closest('li')!;
  expect(within(row).getByAltText(alt).getAttribute('src')).toBe(src);
  expect(screen.getAllByAltText(alt)).toHaveLength(1);
  fireEvent.click(within(row).getByText('Gỡ ảnh'));
  expect(within(row).queryByAltText(alt)).toBeNull();
  fireEvent.drop(row, { dataTransfer: { files: [new File(['clip'], 'clip.mp4', { type: 'video/mp4' })] } });
  expect(within(row).getByRole('alert').textContent).toContain('Hãy chọn ảnh');
  const next = new File(['new'], 'tea.jpg', { type: 'image/jpeg' });
  fireEvent.drop(row, { dataTransfer: { files: [next] } });
  const updated = (await within(row).findByAltText(alt)).getAttribute('src');
  expect(updated).toMatch(/^data:image\/jpeg/);
  fireEvent.click(screen.getByLabelText('Thay đổi bài 2'));
  fireEvent.click(screen.getByLabelText('Sửa AI cho bài 2'));
  fireEvent.click(screen.getByText('Tạo hình ảnh'));
  expect((await screen.findByAltText('Ảnh tham chiếu đã chọn')).getAttribute('src')).toBe(updated);
});

it('uses the dropped image only on the intended post and stages it after confirmation', async () => {
  const { marketingCampaignService: service } = await import('../../services/marketingCampaignService');
  mockStudioVideo();
  vi.mocked(service.create).mockClear();
  vi.mocked(service.uploadStudioReference).mockClear();
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const image = new File(['image'], 'coffee.png', { type: 'image/png' });
  fireEvent.drop(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 2'), { dataTransfer: { files: [image] } });
  expect(screen.queryByText('Lưu tệp')).toBeNull();
  await screen.findByLabelText('Đổi tệp gốc bài 2');
  expect(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 1')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 2'));
  fireEvent.click(screen.getByText('Tạo video'));
  expect((await screen.findByAltText('Ảnh tham chiếu 1')).getAttribute('src')).toMatch(/^data:image/);
  fireEvent.click(screen.getByText('Lưu cấu hình'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  const meta = { kind: 'image', name: image.name, mime: image.type };
  await waitFor(() => expect(estimateAi.mock.lastCall?.[0].studioPlans).toEqual([
    expect.objectContaining({ post: 2, tool: 'video', refs: [meta] }),
  ]));
  expect(service.uploadStudioReference).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Tạo chiến dịch' }));
  await waitFor(() => expect(service.create).toHaveBeenCalledWith(expect.objectContaining({
    studioPlans: [expect.objectContaining({ post: 2, refs: [{ ...meta, id: 'ref1' }] })],
  }), expect.any(Function)));
  expect(service.uploadStudioReference).toHaveBeenCalledTimes(1);
});

it('keeps a saved source after cancelling a replacement and preselects it for editing or posting', async () => {
  const { resourceService } = await import('../../../../../services/resourceService');
  vi.spyOn(resourceService, 'list').mockResolvedValue([]);
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const video = new File(['clip'], 'source.mp4', { type: 'video/mp4' });
  expect(screen.queryByText('Ảnh, video có sẵn')).toBeNull();
  fireEvent.click(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 3'));
  fireEvent.click(screen.getByText('Chọn tệp tham chiếu'));
  const input = screen.getByLabelText('Tệp gốc bài 3');
  fireEvent.change(input, { target: { files: [video, video] } });
  expect(screen.getByText(/Hãy chọn một tệp gốc/)).toBeTruthy();
  fireEvent.change(input, { target: { files: [video] } });
  fireEvent.click(screen.getByText('Lưu tệp'));
  await screen.findByLabelText('Đổi tệp gốc bài 3');
  fireEvent.change(input, { target: { files: [new File(['b'], 'other.jpg', { type: 'image/jpeg' })] } });
  fireEvent.click(screen.getByText('Hủy'));
  expect(screen.queryByText('Dùng tệp này')).toBeNull();
  expect(screen.getByTitle('source.mp4')).toBeTruthy();
  const replacement = new File(['replacement'], 'new.mp4', { type: 'video/mp4' });
  fireEvent.drop(screen.getByLabelText('Đổi tệp gốc bài 3'), { dataTransfer: { files: [replacement] } });
  expect(screen.queryByText('Lưu tệp')).toBeNull();
  await screen.findByText('new.mp4');
  fireEvent.drop(screen.getByLabelText('Đổi tệp gốc bài 3'), { dataTransfer: { files: [video, replacement] } });
  expect(screen.getByText(/Hãy chọn một tệp gốc/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Dựng video cho bài 3'));
  const group = screen.getByRole('group', { name: 'Chọn nguồn video cho video 1' });
  expect(screen.queryByText('Tạo video theo mẫu')).toBeNull();
  expect(within(group).getByText('new.mp4')).toBeTruthy();
  fireEvent.click(screen.getByText('Hủy'));
  fireEvent.click(screen.getByLabelText('Gỡ tệp gốc bài 3'));
  expect(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 3')).toBeTruthy();
});

it('accepts an Explorer file anywhere on the post row, including files without a MIME type', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const row = screen.getByLabelText('Nhờ AI tạo cho bài 2').closest('li')!;
  const time = row.querySelector('time')!;
  const image = new File(['image'], 'anh.PNG');
  const transfer = { types: ['Files'], files: [image], dropEffect: 'none' };
  expect(fireEvent.dragOver(time, { dataTransfer: transfer })).toBe(false);
  expect(transfer.dropEffect).toBe('copy');
  fireEvent.drop(time, { dataTransfer: transfer });
  await within(row).findByTitle(image.name);
  expect(screen.queryByText('Lưu tệp')).toBeNull();
  expect(screen.queryByLabelText('Đổi tệp gốc bài 1')).toBeNull();
  fireEvent.click(within(row).getByText('Dựng video'));
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Tạo video theo mẫu' }).checked).toBe(true);
  expect(screen.getByLabelText('Nội dung', { exact: false })).toBeTruthy();
  fireEvent.click(screen.getByText('Hủy'));
  expect(screen.getByLabelText('Dựng video cho bài 1')).toBeTruthy();
  fireEvent.click(within(row).getByText('Gỡ tệp'));
  expect(within(row).getByText('Dựng video')).toBeTruthy();
  fireEvent.drop(time, { dataTransfer: transfer });
  await within(row).findByTitle(image.name);
  const replacement = new File(['clip'], 'video.MOV', { type: 'application/octet-stream' });
  fireEvent.drop(within(row).getByText('Nhờ AI tạo'), {
    dataTransfer: {
      files: [], items: [{ kind: 'file', getAsFile: () => replacement }],
    }
  });
  await within(row).findByTitle(replacement.name);
  expect(within(row).getByText('Dựng video')).toBeTruthy();
  expect(screen.queryByText('Lưu tệp')).toBeNull();
});

it('limits studio and bulk choices to compatible tools for the post with a video', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const row = screen.getByLabelText('Nhờ AI tạo cho bài 2').closest('li')!;
  const file = new File(['clip'], 'sample.mp4', { type: 'video/mp4' });
  fireEvent.drop(row, { dataTransfer: { files: [file] } });
  await within(row).findByTitle(file.name);
  fireEvent.click(within(row).getByText('Nhờ AI tạo'));
  expect(screen.getByText('Tạo video')).toBeTruthy();
  for (const title of ['Tạo hình ảnh', 'Chỉnh sửa hình ảnh', 'Tạo infographic', 'Cắt video dài thành video ngắn', 'Tạo video người dẫn AI']) {
    expect(screen.queryByText(title)).toBeNull();
  }
  fireEvent.click(screen.getByLabelText('Bài trước'));
  expect(screen.getByText('Tạo hình ảnh')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Bài sau'));
  expect(screen.queryByText('Tạo hình ảnh')).toBeNull();
  expect(screen.getByText('Tạo video')).toBeTruthy();
});

it('keeps editing and direct use available for videos too large for AI', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  const row = screen.getByLabelText('Nhờ AI tạo cho bài 2').closest('li')!;
  const file = new File(['clip'], 'large.mp4', { type: 'video/mp4' });
  Object.defineProperty(file, 'size', { value: 16 * 1024 * 1024 });
  fireEvent.drop(row, { dataTransfer: { files: [file] } });
  await within(row).findByTitle(file.name);
  expect(within(row).queryByText('Nhờ AI tạo')).toBeNull();
  expect(within(row).getByText('Dựng video')).toBeTruthy();
  expect(within(row).queryByText('Dùng tệp này')).toBeNull();
  fireEvent.click(within(row).getByText('Gỡ tệp'));
  expect(within(row).getByText('Nhờ AI tạo')).toBeTruthy();
});

it('saves editing settings first, then adds, changes and removes the source on one post', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByLabelText('Dựng video cho bài 2'));
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  const row = screen.getByLabelText('Thêm video nguồn bài 2').closest('li')!;
  const create = screen.getByRole('button', { name: 'Tạo chiến dịch' });
  expect(create.hasAttribute('disabled')).toBe(true);
  const drop = (file: File) => fireEvent.drop(row.querySelector('time')!, { dataTransfer: { files: [file] } });
  drop(new File(['photo'], 'photo.png', { type: 'image/png' }));
  expect(within(row).getByRole('alert').textContent).toContain('Hãy chọn video');
  drop(new File(['clip'], 'source.mp4', { type: 'video/mp4' }));
  expect(within(row).getByTitle('source.mp4')).toBeTruthy();
  expect(screen.queryByText('Lưu tệp')).toBeNull();
  await waitFor(() => expect(create.hasAttribute('disabled')).toBe(false));
  drop(new File(['new'], 'other.mov', { type: 'video/quicktime' }));
  expect(within(row).getByTitle('other.mov')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Thay đổi bài 2'));
  fireEvent.click(screen.getByLabelText('Sửa video cho bài 2'));
  expect(within(screen.getByRole('group', { name: 'Chọn nguồn video cho video 1' })).getByText('other.mov')).toBeTruthy();
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  fireEvent.click(screen.getByLabelText('Gỡ video nguồn bài 2'));
  expect(screen.getByLabelText('Thêm video nguồn bài 2')).toBeTruthy();
  expect(create.hasAttribute('disabled')).toBe(true);
  expect(screen.getByLabelText('Dựng video cho bài 1')).toBeTruthy();
});

it('filters the history dialog and confirms deletion with retry', async () => {
  render(<CampaignPlannerTab userProfile={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Lịch sử chiến dịch' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Lịch sử chiến dịch' }));
  await dialog.findByText(/Chưa có chiến dịch nào/);
  fireEvent.click(dialog.getByLabelText('Ngày tạo từ'));
  fireEvent.click(dialog.getByText('Hôm nay'));
  await waitFor(() => expect(historyApi.list).toHaveBeenLastCalledWith(1, 20, '', 'all', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), ''));
  fireEvent.click(dialog.getByLabelText('Ngày tạo đến'));
  fireEvent.click(dialog.getByText('Hôm nay'));
  await waitFor(() => expect(historyApi.list).toHaveBeenLastCalledWith(1, 20, '', 'all', expect.any(String), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)));
  fireEvent.click(dialog.getByText('Xóa bộ lọc'));
  fireEvent.click(dialog.getByLabelText('Lọc theo trạng thái'));
  fireEvent.click(await screen.findByRole('option', { name: 'Bản nháp' }));
  await waitFor(() => expect(historyApi.list).toHaveBeenLastCalledWith(1, 20, '', 'draft', '', ''));
  historyApi.list.mockResolvedValueOnce({
    campaigns: [{ _id: 'summer', title: 'Mùa hè', createdAt: '2026-06-01T17:00:00Z', statistics: { totalSlots: 2, publishedSlots: 0 }, status: 'draft' }],
    pagination: { totalPages: 1, total: 1, page: 1 },
  });
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: 'Mùa' } });
  const remove = await dialog.findByRole('button', { name: 'Xóa chiến dịch Mùa hè' });
  expect(historyApi.list).toHaveBeenLastCalledWith(1, 20, 'Mùa', 'draft', '', '');
  expect(remove.closest('.campaign-side-item')?.textContent).toContain('Mùa hè');
  expect(dialog.getByText('Tạo ngày 2/6/2026')).toBeTruthy();
  const card = within(remove.closest('li')!);
  expect(card.getByText('Bản nháp')).toBeTruthy();
  expect(card.getByText('2 bài')).toBeTruthy();
  fireEvent.click(remove);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByText('Hủy'));
  expect(historyApi.remove).not.toHaveBeenCalled();
  fireEvent.click(remove);
  historyApi.remove.mockRejectedValueOnce(new Error('Xóa thất bại')).mockResolvedValueOnce(true);
  const confirm = within(screen.getByRole('alertdialog')).getByText('Xóa chiến dịch');
  fireEvent.click(confirm);
  await screen.findByText('Xóa thất bại');
  fireEvent.click(confirm);
  await dialog.findByText(/Không tìm thấy chiến dịch phù hợp/);
  expect(historyApi.remove).toHaveBeenCalledWith('summer');
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it.each(['image', 'slide'])('resumes unconfirmed %s settings on another device and clears on new campaign', async tool => {
  const user = { uid: 'case1', companyCode: 'TEST' };
  let stored: { revision: number; snapshot: string | null } = { revision: 0, snapshot: null };
  historyApi.getPlannerDraft.mockImplementation(async () => ({ ...stored, scope: 'TEST' }));
  historyApi.savePlannerDraft.mockImplementation(async (revision, snapshot) => {
    if (revision !== stored.revision) throw { status: 409 };
    stored = { revision: revision + 1, snapshot };
    return { revision: stored.revision };
  });
  const first = render(<CampaignPlannerTab userProfile={user} />);
  fireEvent.change(await screen.findByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...'), { target: { value: 'Tạo chiến dịch marketing cho doanh nghiệp' } });
  fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  if (tool === 'image') {
    fireEvent.click(screen.getByLabelText('Nhờ AI tạo cho bài 1'));
    fireEvent.click(screen.getByText('Tạo hình ảnh'));
  } else {
    fireEvent.click(screen.getByLabelText('Dựng video cho bài 1'));
    fireEvent.click(screen.getByText('Tạo video theo mẫu'));
  }
  const input = await screen.findByLabelText(tool === 'image' ? /Mô tả hình ảnh/ : /^Nội dung$/);
  fireEvent.change(input, { target: { value: 'Lời giới thiệu đang soạn dở' } });
  await waitFor(() => expect(stored.snapshot).toContain('Lời giới thiệu đang soạn dở'), { timeout: 4000 });
  first.unmount();
  const second = render(<CampaignPlannerTab userProfile={user} />);
  expect(await screen.findByDisplayValue('Lời giới thiệu đang soạn dở')).toBeTruthy();
  expect(screen.getAllByText('Tạo chiến dịch marketing cho doanh nghiệp').length).toBeGreaterThan(0);
  if (tool === 'image') {
    fireEvent.click(screen.getByLabelText('Đóng công cụ'));
    fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  } else fireEvent.click(screen.getByText('Lưu thiết lập'));
  fireEvent.click(screen.getByLabelText('Đóng thiết lập'));
  fireEvent.click(screen.getByRole('button', { name: 'Tạo chiến dịch mới' }));
  await waitFor(() => expect(stored.snapshot).toBeNull());
  second.unmount();
});
