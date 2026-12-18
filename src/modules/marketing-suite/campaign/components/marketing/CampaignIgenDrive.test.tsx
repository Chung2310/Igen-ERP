// @vitest-environment jsdom
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ResourceItem } from '../../../../../types/resource';
import { resourceService } from '../../../../../services/resourceService';
import { uploadEditorMedia } from '../../../shared/services/videoProjectMediaService';
import CampaignIgenDrive, { copyDriveMedia } from './CampaignIgenDrive';

vi.mock('../../../../../services/resourceService', () => ({ resourceService: { list: vi.fn(), getDetail: vi.fn() } }));
vi.mock('../../../shared/services/videoProjectMediaService', async importOriginal => ({
  ...await importOriginal<typeof import('../../../shared/services/videoProjectMediaService')>(), uploadEditorMedia: vi.fn(),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
const photo = { _id: 'a', section: 'local', type: 'file', name: 'Ảnh.jpg', driveType: 'file', mimeType: 'image/jpeg' } as ResourceItem;
const clip = { ...photo, _id: 'b', name: 'Clip.mp4', mimeType: 'video/mp4' };
function Picker({ videoOnly = false }) {
  const [files, change] = useState<ResourceItem[]>([]);
  return <CampaignIgenDrive files={files} change={change} limit={1} disabled={false} videoOnly={videoOnly} />;
}
it('opens folders, assigns files and enforces the post limit', async () => {
  vi.mocked(resourceService.list).mockResolvedValueOnce([{ ...photo, name: 'Ảnh chụp', type: 'folder' }]).mockResolvedValueOnce([photo, clip]);
  render(<Picker />);
  expect(resourceService.list).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Chọn từ iGen Drive'));
  fireEvent.click(await screen.findByText('Ảnh chụp'));
  fireEvent.click(await screen.findByText(photo.name));
  expect(resourceService.list).toHaveBeenLastCalledWith('local', 'a');
  expect(screen.getByText('Bài 1 · Ảnh.jpg')).toBeTruthy();
  expect(screen.getByText(clip.name).closest('button')?.disabled).toBe(true);
  fireEvent.click(screen.getByText('Gỡ'));
  expect(screen.getByText(clip.name).closest('button')?.disabled).toBe(false);
});
it('allows retry after failure and hides images for TikTok', async () => {
  vi.mocked(resourceService.list).mockRejectedValueOnce(new Error()).mockResolvedValueOnce([photo, clip]);
  render(<Picker videoOnly />);
  fireEvent.click(screen.getByText('Chọn từ iGen Drive'));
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
