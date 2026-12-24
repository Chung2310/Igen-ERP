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
  expect(screen.getByRole('progressbar', { name: 'Tiến độ đăng bài của Demo' }).getAttribute('aria-valuenow')).toBe(String(percent));
});
