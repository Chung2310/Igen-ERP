// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CampaignPlannerTab from './CampaignPlannerTab';

vi.mock('./CampaignDetailModal', () => ({ default: ({ isOpen }: { isOpen: boolean }) => isOpen ? <div role="dialog">Chi tiết đã mở</div> : null }));
vi.mock('./CampaignItem', () => ({ default: () => null }));
vi.mock('../../../shared/components/common/MarketingDialog', () => ({
  MarketingDialog: ({ children }: React.PropsWithChildren) => <div role="dialog">{children}</div>,
}));
const getAccounts = vi.hoisted(() => vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]));
vi.mock('../../../shared/services/socialIntegrationService', () => ({
  socialIntegrationService: { getAccounts },
}));
const optimizeStudioPrompt = vi.hoisted(() => vi.fn());
const estimateAi = vi.hoisted(() => vi.fn(async () => ({
  totalSlots: 7, planningCalls: 3, researchCalls: 7, verificationCalls: 7, candidateCalls: 42,
  imageCalls: 0, captionCalls: 0, estimatedCalls: 59, maximumCalls: 101, remaining: 80,
})));
vi.mock('../../services/marketingCampaignService', () => ({
  marketingCampaignService: { optimizeStudioPrompt, estimateAi, create: async () => ({
    campaign: { _id: 'example', title: 'Mùa hè xanh', campaignType: 'campaign', platforms: ['Facebook', 'TikTok'],
      startDate: '2026-06-01', endDate: '2026-06-07', statistics: { totalSlots: 7 }, status: 'draft' },
    preparation: { enqueued: 0, deferred: 0 },
  }), detail: async () => ({ campaign: {}, slots: [] }), list: async () => ({ campaigns: [], pagination: { totalPages: 1, total: 0, page: 1 } }) },
}));

afterEach(cleanup);

it('keeps the channel picker, mode switch and Send in the prompt box while typing', async () => {
  render(<CampaignPlannerTab userProfile={null} />);
  const input = screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...');
  const box = input.parentElement!;
  const send = within(box).getByRole('button', { name: 'Gửi tin nhắn' });
  expect(box.querySelector('input[type=file]')).toBeNull();
  expect(send.hasAttribute('disabled')).toBe(true);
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
  expect(screen.getAllByText('Chỉ ảnh')).toHaveLength(7);
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  fireEvent.click(screen.getByText('Tạo kế hoạch'));
  await screen.findByText('Xác nhận lượt AI dự kiến');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    platforms: ['Zalo'], integrationIds: { Zalo: ['oa1'] }, aiMediaTypes: Array(7).fill('image'),
  }));
});

it('configures a single Studio image before confirming quota', async () => {
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(screen.queryByRole('group', { name: 'Tuần chiến dịch' })).toBeNull();
  const ratios = screen.getByRole('group', { name: 'Tỷ lệ ảnh' });
  fireEvent.click(within(ratios).getByRole('button', { name: /16:9/ }));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  fireEvent.click(screen.getByText('Tạo và đăng ngay'));
  await screen.findByText('Xác nhận lượt AI dự kiến');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    campaignType: 'single', studioImageRatio: '16:9', aiMediaTypes: ['image'], imageMode: 'ai',
  }));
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
  fireEvent.click(screen.getByText('Tạo kế hoạch'));
  await screen.findByText('Xác nhận lượt AI dự kiến');
  expect(screen.getByText('59')).toBeTruthy();
  expect(screen.getByText('21 lượt')).toBeTruthy();
  expect(screen.getByText('101 lượt')).toBeTruthy();
  expect(screen.getByText(/bạn sẽ thiếu 21 lượt/)).toBeTruthy();
  expect(screen.getByText('Tạo và chấm phương án')).toBeTruthy();
  fireEvent.click(screen.getByText('Điều kiện chạy theo lịch'));
  expect(screen.getByText(/Ước tính chưa bao gồm/)).toBeTruthy();
  fireEvent.click(screen.getByRole('dialog', { name: 'Xác nhận lượt AI dự kiến' }).querySelector('footer button')!);
  expect(screen.queryByText('Xác nhận lượt AI dự kiến')).toBeNull();
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    integrationIds: pageId ? { Facebook: [''] } : {},
  }));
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
  expect(screen.queryByText('Tạo kế hoạch')).toBeNull();
});

it('shows the campaign as a chat reply and only opens details on request', async () => {
  openSetup();
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('Tạo kế hoạch'));
  fireEvent.click(await screen.findByText('Xác nhận tạo chiến dịch'));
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
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(screen.getByText('4 ảnh · 3 video')).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Loại media bài 2' })).toBeNull();
  const first = () => within(screen.getByRole('group', { name: 'Loại media bài 1' }));
  const toggle = screen.getByRole('button', { name: 'Tùy chỉnh prompt và tệp bài 1' });
  expect(toggle.getAttribute('aria-haspopup')).toBe('dialog');
  expect(screen.queryByRole('button', { name: 'Chọn công cụ tạo ảnh cho bài 1' })).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByRole('button', { name: 'Chọn công cụ tạo ảnh cho bài 1' })).toBeTruthy();
  const popup = screen.getByText('Tùy chỉnh bài 1').closest<HTMLElement>('[role=dialog]')!;
  fireEvent.change(within(popup).getByLabelText('Prompt tạo ảnh · Bài 1'), { target: { value: 'Ảnh đầu tiên' } });
  fireEvent.click(screen.getByLabelText('Đóng tùy chỉnh'));
  fireEvent.click(toggle);
  expect(screen.getByDisplayValue('Ảnh đầu tiên')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Đóng tùy chỉnh'));
  fireEvent.click(first().getByText('Video'));
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Chọn công cụ tạo video cho bài 1')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Đóng tùy chỉnh'));
  fireEvent.click(screen.getByRole('button', { name: 'Tùy chỉnh prompt và tệp bài 2' }));
  expect(screen.queryByText('Tùy chỉnh bài 1')).toBeNull();
  expect(screen.getByRole('button', { name: 'Chọn công cụ tạo video cho bài 2' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Đóng tùy chỉnh'));
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  fireEvent.click(screen.getByText('Sửa lịch'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(first().getByText('Video').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(first().getByText('Ảnh'));
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  fireEvent.click(screen.getByText('Tạo kế hoạch'));
  await screen.findByText('Xác nhận lượt AI dự kiến');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    imageMode: 'ai', aiMediaTypes: ['video', 'video', 'image', 'video', 'image', 'video', 'image'],
  }));
});

it('skips scheduling for an immediate single post', () => {
  openSetup(undefined, 'single');
  expect(screen.getByText('Tạo và đăng ngay')).toBeTruthy();
  expect(screen.queryByText('Lịch đăng')).toBeNull();
});

it('prepares platform-specific prompts during setup and submits only the accepted overrides', async () => {
  openSetup(undefined, 'both');
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('Prompt AI cho từng bài'));
  const first = screen.getByLabelText('Prompt tạo ảnh · Bài 1') as HTMLTextAreaElement;
  expect(first.value).toContain('Quảng bá sản phẩm');
  fireEvent.change(first, { target: { value: 'Ảnh trên nền gỗ' } });
  fireEvent.click(screen.getByLabelText('Chọn bài để sửa prompt'));
  fireEvent.click(await screen.findByRole('option', { name: /Bài 2 .*TikTok/ }));
  expect(screen.queryByLabelText(/Prompt tạo ảnh/)).toBeNull();
  expect((screen.getByLabelText('Prompt tạo video · Bài 2') as HTMLTextAreaElement).value).toContain('9:16');
  optimizeStudioPrompt.mockResolvedValueOnce({ prompt: 'Video quay cận cảnh' });
  fireEvent.click(screen.getByText('AI tối ưu prompt video'));
  fireEvent.click(await screen.findByText('Dùng prompt này'));
  fireEvent.click(screen.getByText('Sửa lịch'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect((screen.getByLabelText('Prompt tạo ảnh · Bài 1') as HTMLTextAreaElement).value).toBe('Ảnh trên nền gỗ');
  fireEvent.click(screen.getByText('Tạo kế hoạch'));
  await screen.findByText('Xác nhận lượt AI dự kiến');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    studioPrompts: [{ post: 1, image: 'Ảnh trên nền gỗ' }, { post: 2, video: 'Video quay cận cảnh' }],
  }));
});

it('commits prompt changes only when the user applies Studio settings', async () => {
  openSetup(undefined, 'single');
  fireEvent.click(screen.getByText('AI tạo media'));
  const dialog = () => within(screen.getByText('Áp dụng thiết lập').closest('[role=dialog]')! as HTMLElement);
  fireEvent.change(dialog().getByLabelText('Prompt tạo ảnh · Bài 1'), { target: { value: 'Hình sản phẩm' } });
  fireEvent.click(screen.getByText('Áp dụng thiết lập'));
  fireEvent.click(screen.getByText('AI tạo media'));
  fireEvent.change(dialog().getByLabelText('Prompt tạo ảnh · Bài 1'), { target: { value: 'Hủy thay đổi' } });
  fireEvent.click(screen.getByLabelText('Đóng AI Studio'));
  fireEvent.click(screen.getByText('Tạo và đăng ngay'));
  await screen.findByText('Xác nhận lượt AI dự kiến');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    studioPrompts: [{ post: 1, image: 'Hình sản phẩm' }],
  }));
});

it('groups Studio posts by seven calendar days and retains edits across weeks', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2030-04-01T04:00:00Z'));
    openSetup();
    fireEvent.click(screen.getByLabelText('Ngày kết thúc'));
    fireEvent.click(screen.getByLabelText('Chọn ngày ' + new Intl.DateTimeFormat('vi-VN').format(new Date(2030, 3, 9))));
    fireEvent.click(screen.getByText('Tùy chỉnh lịch từng ngày'));
    fireEvent.click(screen.getAllByText('Tùy chỉnh')[0]);
    fireEvent.click(screen.getByText('Thêm giờ'));
    fireEvent.click(screen.getByText('Áp dụng'));
    fireEvent.click(screen.getByText('Chọn ảnh và video'));
    fireEvent.click(screen.getByText('AI tạo media'));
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
