// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CampaignPlannerTab from './CampaignPlannerTab';

vi.mock('./CampaignDetailModal', () => ({ default: ({ isOpen }: { isOpen: boolean }) => isOpen ? <div role="dialog">Chi tiết đã mở</div> : null }));
vi.mock('./CampaignItem', () => ({ default: () => null }));
vi.mock('../../../shared/components/common/MarketingDialog', () => ({
  MarketingDialog: ({ children }: React.PropsWithChildren) => <div role="dialog">{children}</div>,
}));
vi.mock('../../../shared/services/socialIntegrationService', () => ({
  socialIntegrationService: { getAccounts: async () => [] },
}));
const estimateAi = vi.hoisted(() => vi.fn(async () => ({
  totalSlots: 7, planningCalls: 3, researchCalls: 7, verificationCalls: 7, candidateCalls: 42,
  imageCalls: 0, captionCalls: 0, estimatedCalls: 59, maximumCalls: 101, remaining: 80,
})));
vi.mock('../../services/marketingCampaignService', () => ({
  marketingCampaignService: { estimateAi, create: async () => ({
    campaign: { _id: 'example', title: 'Mùa hè xanh', campaignType: 'campaign', platforms: ['Facebook', 'TikTok'],
      startDate: '2026-06-01', endDate: '2026-06-07', statistics: { totalSlots: 7 }, status: 'draft' },
    preparation: { enqueued: 0, deferred: 0 },
  }), detail: async () => ({ campaign: {}, slots: [] }), list: async () => ({ campaigns: [], pagination: { totalPages: 1, total: 0, page: 1 } }) },
}));

afterEach(cleanup);

function openSetup(pageId?: string) {
  render(<CampaignPlannerTab userProfile={pageId ? { facebookIntegration: { isConnected: true, pageId, pageName: 'Page cá nhân' } } : null} />);
  fireEvent.change(screen.getByPlaceholderText('Mô tả chiến dịch bạn muốn tạo...'), { target: { value: 'Quảng bá sản phẩm' } });
  fireEvent.click(screen.getByLabelText('Gửi tin nhắn'));
}

it.each([undefined, 'personal-page'])('distinguishes the localhost mock from a connected Page (%s)', async pageId => {
  openSetup(pageId);
  expect(await screen.findByText(pageId ? 'Page cá nhân' : 'Fanpage giả lập (local)')).toBeTruthy();
  fireEvent.click(screen.getByText('Chiến dịch nhiều bài'));
  fireEvent.click(screen.getByText('Chọn lịch đăng'));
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
  fireEvent.click(screen.getByText('Chiến dịch nhiều bài'));
  fireEvent.click(screen.getByText('Chọn lịch đăng'));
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
  fireEvent.click(screen.getByText('Chiến dịch nhiều bài'));
  fireEvent.click(screen.getByText('Chọn lịch đăng'));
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
  openSetup();
  fireEvent.click(screen.getByText('TikTok'));
  fireEvent.click(screen.getByText('Chiến dịch nhiều bài'));
  fireEvent.click(screen.getByText('Chọn lịch đăng'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  fireEvent.click(screen.getByText('AI tạo media'));
  expect(screen.getByText('4 ảnh · 3 video')).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Loại media bài 2' })).toBeNull();
  const first = () => within(screen.getByRole('group', { name: 'Loại media bài 1' }));
  fireEvent.click(first().getByText('Video'));
  fireEvent.click(screen.getByText('Sửa lịch'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect(first().getByText('Video').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByText('Tạo kế hoạch'));
  await screen.findByText('Xác nhận lượt AI dự kiến');
  expect(estimateAi).toHaveBeenLastCalledWith(expect.objectContaining({
    imageMode: 'ai', aiMediaTypes: ['video', 'video', 'image', 'video', 'image', 'video', 'image'],
  }));
});

it('skips scheduling for an immediate single post', () => {
  openSetup();
  fireEvent.click(screen.getByText('Một bài đăng'));
  fireEvent.click(screen.getByText('Chọn ảnh và video'));
  expect(screen.getByText('Tạo và đăng ngay')).toBeTruthy();
  expect(screen.queryByText('Lịch đăng')).toBeNull();
});
