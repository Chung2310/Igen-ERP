// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { marketingCampaignService as api } from '../../services/marketingCampaignService';
import { RenderProgress, SlotRenderProgress } from './CampaignRenderVideos';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test('previews the finished result and excludes posts skipped during delivery', async () => {
  const result = 'https://example.test/edited.mp4';
  vi.spyOn(api, 'renderTasks').mockResolvedValue({
    online: 0, busy: 0,
    tasks: [{ _id: 'done', posts: [1, 2], slots: ['a', 'b'], skippedPosts: [2], status: 'done', progress: 100, result }],
  });
  const selectRow = vi.fn();
  render(<RenderProgress campaign="demo">
    <div onClick={selectRow}><SlotRenderProgress slotId="a" /><SlotRenderProgress slotId="b" /></div>
  </RenderProgress>);
  const label = 'Video đã dựng cho bài 1, 2';
  const player = await screen.findByLabelText(label);
  expect(player.getAttribute('src')).toBe(result);
  expect(player.hasAttribute('controls')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Xem video đã dựng' }));
  expect(selectRow).not.toHaveBeenCalled();
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByLabelText(label).getAttribute('src')).toBe(result);
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.error(player);
  expect(screen.getByRole('link').getAttribute('href')).toBe(result);
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(screen.getByLabelText(label).getAttribute('src')).toBe(result);
});

test('matches the actual worker to each assigned slot regardless of row order', async () => {
  vi.spyOn(api, 'renderTasks').mockResolvedValue({
    online: 2, busy: 1,
    tasks: [
      { _id: 'video', posts: [1, 3], slots: ['a', 'c'], status: 'running', progress: 64, workerDeviceName: 'Studio A' },
      { _id: 'queued', posts: [2], slots: ['b'], status: 'waiting', progress: 0, targetDeviceName: 'Studio B' },
    ],
  });
  render(<RenderProgress campaign="demo">
    {['c', 'b', 'a', 'other'].map(id => <div key={id} data-testid={id}><SlotRenderProgress slotId={id} /></div>)}
  </RenderProgress>);
  const progress = await screen.findByRole('progressbar', { name: 'Tiến độ dựng bài 1, 3' });
  expect(progress.getAttribute('value')).toBe('64');
  for (const id of ['a', 'c']) {
    const slot = within(screen.getByTestId(id));
    expect(slot.getByText('Studio A')).toBeTruthy();
    expect(slot.getByText('64%')).toBeTruthy();
  }
  expect(screen.getByTestId('b').textContent).toContain('Chờ máy nhận lệnh');
  expect(screen.getByTestId('b').textContent).toContain('Studio B');
  expect(screen.getByTestId('other').textContent).toBe('');
});
