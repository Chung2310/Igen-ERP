// @vitest-environment jsdom
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ResourceItem } from '../../../../../types/resource';
import { resourceService } from '../../../../../services/resourceService';
import { uploadEditorMedia } from '../../../shared/services/videoProjectMediaService';
import { mediaAssignments } from './campaignMediaAssignments';
import { CampaignMediaOverview } from './CampaignMediaOverview';
import { CampaignPostFiles } from './CampaignIgenDrive';
import { CampaignMediaPicker } from './CampaignMediaPicker';
import { copyDriveMedia, MediaFileName, type PostFiles } from './campaignMediaFiles';

vi.mock('../../../shared/components/common/MarketingDialog', () => ({ MarketingDialog: ({ children }: React.PropsWithChildren) => <div role="dialog">{children}</div> }));

vi.mock('../../../../../services/resourceService', () => ({ resourceService: { list: vi.fn(), getDetail: vi.fn() } }));
vi.mock('../../../shared/services/videoProjectMediaService', async importOriginal => ({
  ...await importOriginal<typeof import('../../../shared/services/videoProjectMediaService')>(), uploadEditorMedia: vi.fn(),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
const photo = { _id: 'a', section: 'local', type: 'file', name: 'Ảnh.jpg', driveType: 'file', mimeType: 'image/jpeg' } as ResourceItem;
const clip = { ...photo, _id: 'b', name: 'Clip.mp4', mimeType: 'video/mp4' };
it('keeps the third post album when moving between posts and reordering photos', async () => {
  function Posts() {
    const [value, change] = useState<PostFiles>({});
    const assigned = mediaAssignments(value, {}, []);
    return <CampaignMediaOverview single={false} posts={['A', 'B', 'C']} owners={assigned.owners} locked={assigned.studioLocks} files={value} plans={[]} custom={{}} credits={{}} busy={false}
      openStudio={vi.fn()} editVideo={vi.fn()} remove={vi.fn()} schedule={[
      { date: '2026-12-23', time: '09:00' }, { date: '2026-12-23', time: '11:00' }, { date: '2026-12-30', time: '09:00' },
    ]} weeks={[{ range: '23/12 – 29/12', start: 0, end: 2 }, { range: '30/12', start: 2, end: 3 }]} platforms={['Facebook', 'TikTok']}
      upload={post => <CampaignPostFiles post={post} label="Test" platform={post === 2 ? 'TikTok' : 'Facebook'}
        value={value} change={change} disabled={false} />} />;
  }
  const other = { ...photo, _id: 'c', name: 'B.jpg' };
  vi.mocked(resourceService.list).mockResolvedValue([photo, other, clip]);
  render(<Posts />);
  const selectWeek = (number: number) => fireEvent.click(screen.getByRole('button', { name: new RegExp('Tuần ' + number) }));
  expect(screen.getAllByRole('heading', { level: 4 })).toHaveLength(1);
  selectWeek(2);
  fireEvent.click(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 3'));
  fireEvent.click(await screen.findByText(photo.name));
  fireEvent.click(screen.getByText(other.name));
  fireEvent.click(screen.getByLabelText('Đưa lên B.jpg'));
  expect(screen.getByText('1. B.jpg')).toBeTruthy();
  expect(screen.getByText(clip.name).closest('button')?.disabled).toBe(true);
  fireEvent.click(screen.getByText('Xác nhận'));
  await screen.findByLabelText('Sửa tệp cho bài 3');
  selectWeek(1);
  expect(screen.queryByText('1. B.jpg')).toBeNull();
  fireEvent.click(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 2'));
  fireEvent.click(await screen.findByText(clip.name));
  expect(screen.queryByText(photo.name)).toBeNull();
  fireEvent.click(screen.getByText('Hủy'));
  expect(screen.getByLabelText('Tải lên từ thiết bị hoặc iGen Drive cho bài 2')).toBeTruthy();
  selectWeek(2);
  fireEvent.click(screen.getByLabelText('Thay đổi bài 3'));
  fireEvent.click(screen.getByLabelText('Sửa tệp cho bài 3'));
  expect(screen.getByText('1. B.jpg')).toBeTruthy();
  expect(screen.getByText('2. Ảnh.jpg')).toBeTruthy();
});
function Picker({ videoOnly = false }) {
  return <CampaignMediaPicker title="Bài 1" onClose={vi.fn()} onConfirm={vi.fn()} videoOnly={videoOnly} />;
}
it('opens folders, assigns files and enforces the post limit', async () => {
  vi.mocked(resourceService.list).mockResolvedValueOnce([{ ...photo, name: 'Ảnh chụp', type: 'folder' }]).mockResolvedValueOnce([photo, clip]);
  render(<Picker />);
  fireEvent.click(await screen.findByText('Ảnh chụp'));
  fireEvent.click(await screen.findByText(photo.name));
  expect(resourceService.list).toHaveBeenLastCalledWith('local', 'a');
  expect(screen.getByText('1. Ảnh.jpg')).toBeTruthy();
  expect(screen.getByText(clip.name).closest('button')?.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('Gỡ Ảnh.jpg'));
  expect(screen.getByText(clip.name).closest('button')?.disabled).toBe(false);
});
it('allows retry after failure and hides images for TikTok', async () => {
  vi.mocked(resourceService.list).mockRejectedValueOnce(new Error()).mockResolvedValueOnce([photo, clip]);
  render(<Picker videoOnly />);
  fireEvent.click(await screen.findByText('Thử lại'));
  expect(await screen.findByText(clip.name)).toBeTruthy();
  expect(screen.queryByText(photo.name)).toBeNull();
});
it('copies a fresh file and stops when Drive access has been revoked', async () => {
  vi.mocked(resourceService.getDetail).mockResolvedValueOnce({ ...photo, fileUrl: 'https://example.test/fresh' }).mockRejectedValueOnce(new Error('Từ chối'));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/jpeg' } })));
  vi.mocked(uploadEditorMedia).mockResolvedValue({ url: 'copy', mediaType: 'image' });
  expect(await copyDriveMedia([photo], false)).toEqual(['copy']);
  await expect(copyDriveMedia([photo], false)).rejects.toThrow('Từ chối');
  expect(uploadEditorMedia).toHaveBeenCalledTimes(1);
});

it('keeps the file ending, sequence number and full accessible name for long names', () => {
  const name = 'Chien-dich-thang-12-hinh-0123.webp';
  render(<MediaFileName name={name} />);
  const display = screen.getByTitle(name);
  expect(Array.from(display.querySelectorAll('[aria-hidden]')).map(el => el.textContent).join('')).toBe('Chien-dich-t…0123.webp');
  expect(display.querySelector('.sr-only')?.textContent).toBe(name);
});
