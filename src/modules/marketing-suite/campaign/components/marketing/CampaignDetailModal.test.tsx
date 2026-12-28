// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { marketingCampaignService } from '../../services/marketingCampaignService';
import { afterEach, expect, it, vi } from 'vitest';
import CampaignDetailModal from './CampaignDetailModal';
import { campaignWeeks } from './CampaignWeeks';

vi.mock('../../../shared/components/common/MarketingDialog', () => ({
  MarketingDialog: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('../../../../../services/socketService', () => ({ socketService: { onCampaignSlotUpdate: () => () => {} } }));

const dates = { startDate: '2026-12-26', endDate: '2027-01-04', timezone: 'Asia/Ho_Chi_Minh' };
const slots = ['2027-01-01T12:00:00Z', '2027-01-01T16:59:59Z', '2027-01-01T17:00:00Z'].map((scheduledAt, i) =>
  ({ _id: String(i), topicBrief: 'Post ' + i, platform: ['Facebook', 'TikTok', 'Zalo'][i], content: { _id: String(i), bodyText: 'Caption ' + i }, scheduledAt, status: 'planned', pillar: '' }));
function detail(count = 3, isOpen = true, single = false, auto = false, reconnect = false) {
  const props: React.ComponentProps<typeof CampaignDetailModal> = {
    isOpen, onClose: vi.fn(), loadingDetail: false, slotStatusColors: {}, slotStatusLabel: {}, statusLabel: { draft: '', preparing: '', active: '', paused: '', completed: '', cancelled: '', failed: '' },
    campaignDetail: {
      campaign: {
        ...dates, _id: 'demo', title: 'Demo', sourceBrief: '', status: auto ? 'active' : 'paused', publishMode: auto ? 'auto' : 'manual', platforms: ['Facebook'],
        campaignType: single ? 'single' : 'campaign', postsPerDay: 2, postingTimes: [], candidateCount: 1,
        contentPillars: [], createdAt: dates.startDate, statistics: { totalSlots: count, publishedSlots: 0, failedSlots: 0 },
      },
      slots: slots.slice(0, count).map(slot => reconnect ? { ...slot, status: "needs_attention", lastError: { type: "authentication", message: "Cần kết nối lại Facebook", occurredAt: dates.startDate }, errorMessage: "Cần kết nối lại Facebook" } : auto ? { ...slot, status: 'ready_to_publish' } : slot),
    },
  };
  return <CampaignDetailModal {...props} />;
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('distinguishes post and slide approvals and links to pending posts across weeks', async () => {
  const modal = detail();
  const data = modal.props.campaignDetail!;
  data.campaign.renderCount = 1;
  data.slots = data.slots.map((slot, i) => i === 2 ? { ...slot, status: 'pending_approval' } : slot);
  vi.spyOn(marketingCampaignService, 'renderTasks').mockResolvedValue({ online: 1, busy: 0, tasks: [
    { _id: 'slide', slots: ['1'], posts: [2], status: 'awaiting_approval', progress: 0 },
  ] });
  render(modal);
  const list = within(screen.getByLabelText('Lịch đăng trong ngày'));
  await list.findByText('2 bài chờ duyệt trong chiến dịch');
  expect(list.getByRole('button', { name: /Post 1.*Chờ duyệt kịch bản slide/ }).className).toContain('bg-tertiary-container');
  expect(list.getByRole('button', { name: /Post 0/ }).className).not.toContain('bg-tertiary-container');
  fireEvent.click(list.getByRole('button', { name: /Xem bài chờ duyệt ngày/ }));
  expect(list.getByRole('button', { name: /Post 2.*Chờ duyệt bài viết/, pressed: true }).className).toContain('bg-tertiary-container');
});

it('opens an ERP confirmation and cancels without publishing by Escape or Hủy', () => {
  const publish = vi.spyOn(marketingCampaignService, 'publishNowSlot').mockResolvedValue({});
  render(detail(1, true, false, true));
  const trigger = screen.getByRole('button', { name: 'Đăng ngay' });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole('alertdialog', { name: 'Đăng ngay lên Facebook?' });
  expect(dialog.textContent).toContain('Post 0');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Hủy' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(publish).not.toHaveBeenCalled();
});

it('sends only after confirmation, shows errors inside the popup and closes after success', async () => {
  const publish = vi.spyOn(marketingCampaignService, 'publishNowSlot')
    .mockRejectedValueOnce(new Error('Kênh chưa kết nối')).mockResolvedValue({});
  render(detail(1, true, false, true));
  fireEvent.click(screen.getByRole('button', { name: 'Đăng ngay' }));
  const popup = within(screen.getByRole('alertdialog'));
  const submit = popup.getByRole('button', { name: 'Đăng ngay' });
  expect(publish).not.toHaveBeenCalled();
  fireEvent.click(submit);
  expect(submit.hasAttribute('disabled')).toBe(true);
  expect((await popup.findByRole('alert')).textContent).toBe('Kênh chưa kết nối');
  expect(document.activeElement).toBe(popup.getByRole('alert'));
  expect(publish).toHaveBeenCalledExactlyOnceWith('demo', '0');
  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(publish).toHaveBeenCalledTimes(2);
});

it('shows automatic posting progress instead of a second publish action for a single post', () => {
  render(detail(1, true, true, true));
  expect(screen.getByText('Bài viết đã sẵn sàng và sẽ được đăng tự động.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Đăng ngay' })).toBeNull();
});

it('keeps the manual publish shortcut on a regular campaign', () => {
  render(detail(1, true, false, true));
  expect(screen.getByRole('button', { name: 'Đăng ngay' })).toBeTruthy();
});

it('groups by campaign dates across midnight and year boundaries', () => {
  const weeks = campaignWeeks(dates);
  expect(weeks.ranges).toEqual(['26/12 – 01/01', '02/01 – 04/01']);
  expect(slots.map(slot => weeks.indexOf(slot.scheduledAt))).toEqual([0, 0, 1]);
});

it('switches weeks, closes stale previews and resets on reopen', () => {
  const view = render(detail());
  expect(screen.getByText('Lịch nội dung')).toBeTruthy();
  expect(screen.queryByText('Quản lý bài viết trong ngày')).toBeNull();
  expect(screen.queryByText('Post 2')).toBeNull();
  expect(screen.getByRole('article', { name: 'Xem trước Facebook' }).textContent).toContain('Caption 0');
  fireEvent.click(screen.getByText('Post 1'));
  expect(screen.getByRole('article', { name: 'Xem trước TikTok' }).textContent).toContain('Caption 1');
  fireEvent.click(screen.getByRole('button', { name: /Tuần 2/ }));
  expect(screen.queryByText('Caption 1')).toBeNull();
  expect(screen.getByRole('article', { name: 'Xem trước Zalo OA' }).textContent).toContain('Caption 2');
  expect(screen.getAllByRole('option')).toHaveLength(3);
  expect(screen.getByText('Post 2')).toBeTruthy();
  expect(screen.queryByText('Post 0')).toBeNull();
  view.rerender(detail(3, false));
  view.rerender(detail());
  expect(screen.getByText('Post 0')).toBeTruthy();
});

it('skips week navigation and redundant post list for a single post', () => {
  render(detail(1));
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByLabelText('Lịch đăng trong ngày')).toBeNull();
  expect(screen.getByText('Caption 0')).toBeTruthy();
});

it('skips week navigation for one quick post distributed to multiple channels', () => {
  render(detail(3, true, true));
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByText('Post 2')).toBeTruthy();
});

it('lists every day, including empty dates, and clears the previous preview', () => {
  render(detail());
  const day = screen.getByRole('combobox', { name: 'Ngày đăng' }) as HTMLSelectElement;
  expect(day.value).toBe('2027-01-01');
  expect(screen.getAllByRole('option')).toHaveLength(7);
  fireEvent.change(day, { target: { value: '2026-12-26' } });
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.getByText(/Ngày này chưa có bài viết/)).toBeTruthy();
  fireEvent.change(day, { target: { value: '2027-01-01' } });
  expect(screen.getByText('Caption 0')).toBeTruthy();
});

it('changes between populated dates and orders the timeline by local time', () => {
  const modal = detail();
  const detailData = modal.props.campaignDetail;
  const extra = { ...slots[0], _id: 'extra', topicBrief: 'Earlier day', scheduledAt: '2026-12-27T01:30:00Z' };
  render(React.cloneElement(modal, { campaignDetail: { ...detailData, slots: [slots[1], extra, slots[0]] } }));
  expect(screen.getByText('Earlier day')).toBeTruthy();
  expect(screen.queryByText('Post 1')).toBeNull();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '2027-01-01' } });
  expect(screen.queryByText('Earlier day')).toBeNull();
  expect(screen.getAllByRole('listitem').map(item => item.querySelector('time')?.textContent)).toEqual(['19:00', '23:59']);
  expect(screen.getByText('Caption 0')).toBeTruthy();
});

it('keeps the preview visible without AI logs even when the post has diagnostic data', () => {
  const modal = detail(1);
  const data = modal.props.campaignDetail;
  const slot = { ...data.slots[0], lastError: { type: 'media', message: 'Internal diagnostic', occurredAt: slots[0].scheduledAt } };
  render(React.cloneElement(modal, { campaignDetail: { ...data, slots: [slot] } }));
  expect(screen.getByText('Caption 0')).toBeTruthy();
  expect(screen.queryByText(/Nhật ký AI/)).toBeNull();
  expect(screen.queryByText(/Internal diagnostic/)).toBeNull();
});

it('shows Facebook action bar without misleading engagement counts and leaves short captions intact', () => {
  render(detail());
  const preview = () => screen.getByRole('article').textContent;
  const first = preview();
  expect(first).not.toContain('Tương tác minh họa');
  expect(first).toContain('Thích');
  expect(first).toContain('Bình luận');
  expect(first).toContain('Chia sẻ');
  expect(screen.queryByRole('button', { name: 'Xem thêm' })).toBeNull();
  fireEvent.click(screen.getByText('Post 1'));
  expect(preview()).not.toContain('Thích');
});

it('expands and collapses a Facebook caption that exceeds three lines', () => {
  const height = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(120);
  const style = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ lineHeight: '20px' } as CSSStyleDeclaration);
  try {
    render(detail());
  } finally {
    height.mockRestore();
    style.mockRestore();
  }
  const toggle = screen.getByRole('button', { name: 'Xem thêm' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.textContent).toBe('Thu gọn');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

it('groups the status with the platform in the preview header without editor controls', () => {
  render(detail());
  const header = screen.getByRole('article').querySelector('header')!;
  expect(header.querySelector('[role="status"]')?.textContent).toContain('planned');
  expect(header.querySelector('[role="status"]')?.previousElementSibling?.textContent).toBe('Facebook');
  expect(screen.queryByText('Xem trước bài viết')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Biên tập nội dung' })).toBeNull();
});

it('keeps the header close control without duplicating it in a footer', () => {
  const modal = detail();
  render(modal);
  expect(screen.queryByRole('button', { name: 'Đóng' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Đóng chi tiết chiến dịch' }));
  expect(modal.props.onClose).toHaveBeenCalledTimes(1);
});

it('shares the post preview and editing controls with multi-post drafts and preserves activation', async () => {
  const modal = detail();
  const data = modal.props.campaignDetail;
  const onActivate = vi.fn().mockResolvedValue(undefined);
  render(React.cloneElement(modal, {
    campaignDetail: { ...data, campaign: { ...data.campaign, status: 'draft' },
      slots: data.slots.map((slot: typeof slots[number]) => ({
        ...slot, content: null, draftContent: { bodyText: slot.content.bodyText }, updatedAt: slot.scheduledAt,
      })),
    }, onActivate,
  }));
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/Order ảnh|Bước duyệt cuối/)).toBeNull();
  const controls = screen.getByRole('group', { name: 'Chỉnh sửa bài viết' });
  const preview = screen.getByRole('article', { name: 'Xem trước Facebook' });
  expect(controls.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sửa bài viết' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Chọn tệp cho bài viết' })).toBeTruthy();
  expect(screen.getByRole('article', { name: 'Xem trước Facebook' }).textContent).toContain('Caption 0');
  fireEvent.click(screen.getByRole('button', { name: /Tuần 2/ }));
  expect(screen.getByRole('article', { name: 'Xem trước Zalo OA' }).textContent).toContain('Caption 2');
  fireEvent.click(screen.getByRole('button', { name: 'Khởi chạy' }));
  await waitFor(() => expect(onActivate).toHaveBeenCalledWith('demo'));
});

it('shows prepared copy before launch without exposing the immediate publish action', async () => {
  const modal = detail(1, true, false, true);
  const data = modal.props.campaignDetail;
  const onActivate = vi.fn().mockResolvedValue(undefined);
  render(React.cloneElement(modal, {
    campaignDetail: { ...data, campaign: { ...data.campaign, status: 'draft', prepareInDraft: true } },
    onActivate,
  }));
  expect(screen.getByText(/Đã có nội dung cho 1\/1 bài/)).toBeTruthy();
  expect(screen.getByText('Caption 0')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Đăng ngay' })).toBeNull();
  expect(onActivate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Khởi chạy' }));
  await waitFor(() => expect(onActivate).toHaveBeenCalledExactlyOnceWith('demo'));
});

it("allows publishing the existing single post after reconnecting Facebook", () => {
  render(detail(1, true, true, true, true));
  expect(screen.queryByRole("button", { name: "Duyệt bài viết" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Đăng ngay" }));
  expect(screen.getByRole("alertdialog", { name: "Đăng ngay lên Facebook?" })).toBeTruthy();
});
