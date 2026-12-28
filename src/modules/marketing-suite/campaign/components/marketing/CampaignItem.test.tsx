// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { MarketingCampaignSummary } from '../../services/marketingCampaignService';
import CampaignItem from './CampaignItem';

afterEach(cleanup);

it.each([
  [10, 4, 2, 40],
  [1, 0, 1, 0],
  [1, 1, 0, 100],
  [0, 0, 0, 0],
  [300, 299, 0, 99],
])('shows published progress for %i posts, %i published and %i failed', (totalSlots, publishedSlots, failedSlots, percent) => {
  const campaign = { title: 'Demo', status: 'active', statistics: { totalSlots, publishedSlots, failedSlots } } as MarketingCampaignSummary;
  render(<CampaignItem compact campaign={campaign} onLifecycle={vi.fn()} onOpenDetail={vi.fn()}
    statusLabel={{ draft: '', preparing: '', active: 'Đang chạy', paused: '', completed: '', cancelled: '', failed: '' }} />);
  expect(screen.getByText('Đã đăng').textContent).toBe('Đã đăng ' + publishedSlots);
  expect(screen.getByText('Chưa đăng').textContent).toBe('Chưa đăng ' + (totalSlots - publishedSlots));
  expect(screen.getByText(percent + '%')).toBeTruthy();
});

it.each([
  ['active', false, 'Đang chạy', 'primary'],
  ['completed', false, 'Hoàn thành', 'primary'],
  ['draft', false, 'Bản nháp', 'outline'],
  ['failed', false, 'Có lỗi', 'error'],
] as const)('uses the history status dot color for %s without a left accent border', (status, waitingForIgenCut, label, dotColor) => {
  const campaign = { title: 'Demo', status, waitingForIgenCut, statistics: { totalSlots: 1, publishedSlots: 0 } } as MarketingCampaignSummary;
  const item = (selected: boolean) => <CampaignItem compact selected={selected} campaign={campaign}
    onLifecycle={vi.fn()} onOpenDetail={vi.fn()}
    statusLabel={{ draft: 'Bản nháp', preparing: '', active: 'Đang chạy', paused: '', completed: 'Hoàn thành', cancelled: '', failed: 'Có lỗi' }} />;
  const view = render(item(false));
  for (const selected of [false, true]) {
    view.rerender(item(selected));
    const badge = screen.getByText(label);
    const card = badge.closest('.campaign-side-item')!;
    expect(card.classList.contains('border-l-4')).toBe(false);
    expect(card.classList.contains(selected ? 'border-primary' : 'border-outline-variant')).toBe(true);
    expect(badge.firstElementChild?.classList.contains('bg-' + dotColor)).toBe(true);
  }
});
