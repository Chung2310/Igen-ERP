// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { resourceService } from '../../../../../services/resourceService';
import PostMediaDialog, { canChooseMedia } from './PostMediaDialog';

vi.mock('../../../shared/components/common/MarketingDialog', () => ({ MarketingDialog: ({ children }: React.PropsWithChildren) => children }));
vi.mock('../../../shared/services/authService', () => ({ getAccessToken: () => 'test' }));
vi.mock('../../../../../pages/Toast', () => ({ toast: { success: vi.fn() } }));
vi.mock('../../../../../services/resourceService', () => ({ resourceService: { list: vi.fn(), getDetail: vi.fn() } }));
vi.mock('../../../shared/services/videoProjectMediaService', async original => ({
  ...await original<typeof import('../../../shared/services/videoProjectMediaService')>(),
  uploadEditorMedia: async (file: File) => ({ url: 'https://example.test/' + file.name }),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('saves only the chosen slot, sends the album in display order and does not close on a revision conflict', async () => {
  const items = ['one.jpg', 'two.jpg'].map(name => ({
    name, _id: name, type: 'file' as const, section: 'local' as const, companyCode: 'ERP', parentId: null,
    createdAt: '2026-12-18T09:00:00.000Z', updatedAt: '2026-12-18T09:00:00.000Z',
    fileUrl: 'https://example.test/drive/' + name, mimeType: 'image/jpeg',
  }));
  vi.mocked(resourceService.list).mockResolvedValue(items);
  vi.mocked(resourceService.getDetail).mockImplementation(async key => items.find(item => item._id === key)!);
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') return Response.json({ message: 'Bài đã thay đổi' }, { status: 409 });
    return new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/jpeg' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  const onSaved = vi.fn(), onClose = vi.fn();
  const updatedAt = '2026-12-18T10:00:00.000Z';
  render(<PostMediaDialog campaignId="campaign" slotId="third" title="Bài 3" updatedAt={updatedAt}
    videoOnly={false} existing={[]} onSaved={onSaved} onClose={onClose} />);
  fireEvent.click(await screen.findByText('one.jpg'));
  fireEvent.click(screen.getByText('two.jpg'));
  fireEvent.click(screen.getByLabelText('Đưa lên two.jpg'));
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Lưu tệp'));
  expect(await screen.findByText('Bài đã thay đổi')).toBeTruthy();
  expect(onSaved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  const [path, request] = fetchMock.mock.calls.find(([, options]) => options?.method === 'PUT')!;
  expect(path).toBe('/api/v1/marketing-campaigns/campaign/slots/third/media');
  expect(JSON.parse(String(request?.body))).toEqual({ updatedAt, urls: ['https://example.test/two.jpg', 'https://example.test/one.jpg'] });
  fetchMock.mockImplementation(async (_, init) => init?.method === 'PUT'
    ? Response.json({ data: true })
    : new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/jpeg' } }));
  fireEvent.click(screen.getByText('Lưu tệp'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(onClose).toHaveBeenCalledOnce();
});

it.each([false, true])('explains scheduling only when saving will queue the post (TikTok: %s)', async videoOnly => {
  vi.mocked(resourceService.list).mockResolvedValue([]);
  render(<PostMediaDialog campaignId="campaign" slotId="third" title="Bài 3" updatedAt="v1"
    status="awaiting_assets" videoOnly={videoOnly} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
  const button = await screen.findByRole('button', { name: videoOnly ? 'Lưu tệp' : 'Lưu và xếp hàng đăng' });
  expect(button.hasAttribute('disabled')).toBe(true);
  expect(button.hasAttribute('aria-describedby')).toBe(!videoOnly);
  expect(Boolean(screen.queryByText(/Bài sẽ tự động đăng theo lịch/))).toBe(!videoOnly);
});

it('does not offer edits while publishing or processing', () => {
  expect(canChooseMedia('ready_to_publish')).toBe(true);
  expect(canChooseMedia('planned')).toBe(true);
  expect(canChooseMedia('awaiting_assets')).toBe(true);
  for (const state of ['generating_media', 'published', 'publishing']) expect(canChooseMedia(state)).toBe(false);
});
