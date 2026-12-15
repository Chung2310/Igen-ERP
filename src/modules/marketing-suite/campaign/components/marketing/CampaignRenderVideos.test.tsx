// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { marketingCampaignService as api } from '../../services/marketingCampaignService';
import { RenderForm, RenderProgress, SlotRenderProgress, type VideoDraft } from './CampaignRenderVideos';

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

test('selects multi-day campaign posts by STT dropdown, prevents duplicates, and auto-assigns next post', () => {
  const labels = [
    '2026-12-15 · 09:00 · Facebook',
    '2026-12-16 · 09:00 · Facebook',
    '2026-12-17 · 09:00 · Facebook',
  ];
  function Harness() {
    const [rows, setRows] = useState<VideoDraft[]>([
      { key: 'v1', targets: '1', notes: '', style: 'amber-talk' },
    ]);
    return <RenderForm rows={rows} change={setRows} count={3} busy={false} labels={labels} />;
  }

  render(<Harness />);

  const firstDropdown = screen.getByRole('button', { name: 'Bài nhận video (chọn theo STT ngày đăng)' });
  expect(firstDropdown.textContent).toContain('Bài 1 · 2026-12-15');
  fireEvent.click(firstDropdown);
  const listbox = screen.getByRole('listbox', { name: 'Danh sách bài nhận video theo thứ tự ngày' });
  fireEvent.click(within(listbox).getByRole('button', { name: /Bài 3/ }));
  expect(firstDropdown.textContent).toContain('Đã chọn 2 bài: Bài 1, Bài 3');

  fireEvent.click(screen.getByRole('button', { name: 'Thêm video cần dựng' }));
  const dropdowns = screen.getAllByRole('button', { name: 'Bài nhận video (chọn theo STT ngày đăng)' });
  expect(dropdowns[1].textContent).toContain('Bài 2 · 2026-12-16');
  fireEvent.click(dropdowns[1]);
  const listboxes = screen.getAllByRole('listbox', { name: 'Danh sách bài nhận video theo thứ tự ngày' });
  const secondListbox = listboxes[listboxes.length - 1];
  expect((within(secondListbox).getByRole('button', { name: /Bài 1/ }) as HTMLButtonElement).disabled).toBe(true);
  expect((within(secondListbox).getByRole('button', { name: /Bài 3/ }) as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Bỏ chọn Bài 3' }));
  expect(dropdowns[0].textContent).toContain('Bài 1 · 2026-12-15');
});
