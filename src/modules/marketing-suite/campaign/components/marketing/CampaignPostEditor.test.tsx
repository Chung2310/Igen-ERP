// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StudioPostContext } from '../../../../../components/common/StudioPostContext';
import { CampaignPostEditor } from './CampaignPostEditor';
import type { CampaignSheetRow, MarketingCampaignSummary } from '../../services/marketingCampaignService';

const api = vi.hoisted(() => ({
  getSheet: vi.fn(), updateSheetRow: vi.fn(), previewSheetAI: vi.fn(), setPostMedia: vi.fn(), editImage: vi.fn(), upload: vi.fn(),
}));
vi.mock('../../services/marketingCampaignService', () => ({ marketingCampaignService: api }));
vi.mock('../../../shared/api/gemini', () => ({ geminiApi: api }));
vi.mock('../../../shared/services/videoProjectMediaService', async original => ({
  ...await original<typeof import('../../../shared/services/videoProjectMediaService')>(), uploadEditorMedia: api.upload,
}));
vi.mock('../../../../../services/resourceService', () => ({ resourceService: { list: async () => [] } }));
vi.mock('./StudioVideoEditor', () => ({
  StudioVideoEditor: ({ onSelect }: { onSelect: (url: string) => void }) =>
    <button onClick={() => onSelect('https://media.test/render.mp4')}>Dùng video này</button>,
}));
vi.mock('../../../../../components/common/AssistantStudio', () => ({
  AssistantStudio: ({ campaignKind }: { campaignKind?: string }) => {
    const context = React.useContext(StudioPostContext)!;
    return <div>
      <p>{context.prompt}</p>
      {campaignKind !== 'video' && <button onClick={() => context.select({ kind: 'image', url: 'blob:image' })}>Chọn ảnh AI</button>}
      {campaignKind !== 'image' && <button onClick={() => context.select({ kind: 'video', url: 'blob:video' })}>Chọn video AI</button>}
    </div>;
  },
}));
vi.mock('../../../shared/components/common/MarketingDialog', () => ({
  MarketingDialog: ({ children }: React.PropsWithChildren) => <div role="dialog">{children}</div>,
}));
vi.mock('../../../../../pages/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const campaign = { _id: 'campaign', status: 'active', startDate: '2099-01-01', endDate: '2099-01-25', timezone: 'Asia/Ho_Chi_Minh' } as MarketingCampaignSummary;
const post = { _id: 'post', scheduledAt: '2099-01-02T03:00:00Z', platform: 'Facebook', topicBrief: 'Demo', status: 'pending_approval' };
const row: CampaignSheetRow = {
  slotId: post._id, readOnly: false, revision: 3, fields: {}, updatedAt: 'v1', slotUpdatedAt: 'v1',
  system: { ...post, bodyText: 'Bản cũ', title: 'Tiêu đề cũ' },
};
function setup(status = post.status, platform = post.platform) {
  const onSaved = vi.fn();
  render(<CampaignPostEditor campaign={campaign} post={{ ...post, status, platform }}
    row={{ ...row, system: { ...row.system, status, platform } }} images={['https://media.test/first.jpg']} onSaved={onSaved} />);
  return onSaved;
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const input = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const suggest = (values: Record<string, string>) => api.previewSheetAI.mockResolvedValueOnce({ proposals: [
  { slotId: post._id, fields: Object.entries(values).map(([key, value]) => ({ key, value })) },
] });

it('uses the campaign timezone and saves manual edits only on confirmation', async () => {
  setup();
  click('Sửa bài viết');
  expect(input(/Thời gian đăng/).value).toBe('2099-01-02T10:00');
  fireEvent.change(input(/^Nội dung/), { target: { value: 'Bản mới' } });
  expect(api.updateSheetRow).not.toHaveBeenCalled();
  api.updateSheetRow.mockRejectedValueOnce(new Error('Xung đột phiên bản'));
  click('Lưu thay đổi');
  expect((await screen.findByRole('alert')).textContent).toContain('Xung đột phiên bản');
  expect(api.updateSheetRow).toHaveBeenCalledWith('campaign', 'post', { expectedRevision: 3, changes: [{ key: 'bodyText', value: 'Bản mới' }] });
  expect(input(/^Nội dung/).value).toBe('Bản mới');
});

it('previews AI copy and time independently, allows manual correction and follows the saved post', async () => {
  const onSaved = setup();
  click('Sửa bài viết');
  suggest({ title: 'AI', bodyText: 'Mới' });
  click('AI viết lại');
  await screen.findByDisplayValue('Mới');
  suggest({ scheduledAt: '2099-01-13T10:30' });
  click('AI đề xuất giờ đăng');
  await waitFor(() => expect(input(/Thời gian đăng/).value).toBe('2099-01-13T10:30'));
  expect(api.updateSheetRow).not.toHaveBeenCalled();
  expect(api.previewSheetAI.mock.calls[1][1].postDraft.bodyText).toBe('Mới');
  fireEvent.change(input(/^Nội dung/), { target: { value: 'Đã sửa' } });
  api.updateSheetRow.mockResolvedValueOnce({ system: { scheduledAt: '2099-01-13T03:30:00Z' } });
  click('Lưu thay đổi');
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('2099-01-13T03:30:00Z'));
  expect(api.updateSheetRow.mock.calls[0][2].changes).toEqual([
    { key: 'title', value: 'AI' }, { key: 'bodyText', value: 'Đã sửa' }, { key: 'scheduledAt', value: '2099-01-13T10:30' },
  ]);
});

it('stages the new image and saves using the original version', async () => {
  setup();
  api.editImage.mockResolvedValueOnce({ url: 'https://media.test/edited.jpg' });
  click('Tạo ảnh / video AI');
  fireEvent.click(await screen.findByRole('button', { name: 'Sửa ảnh' }));
  fireEvent.change(input(/Yêu cầu cho AI/), { target: { value: 'Đổi nền' } });
  click('AI sửa ảnh');
  await screen.findByAltText('Ảnh sau chỉnh sửa');
  expect(api.setPostMedia).not.toHaveBeenCalled();
  expect(api.editImage).toHaveBeenCalledWith(expect.objectContaining({ sourceImageUrl: 'https://media.test/first.jpg', instruction: 'Đổi nền' }));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['image'], { type: 'image/jpeg' }) })));
  api.upload.mockResolvedValue({ url: 'https://media.test/upload.jpg' });
  click('Lưu ảnh');
  await waitFor(() => expect(api.setPostMedia).toHaveBeenCalledWith('campaign', 'post', ['https://media.test/upload.jpg'], 'v1'));
});

it('keeps approved schedules and TikTok media read-only, and hides editing on published posts', () => {
  setup('ready_to_publish', 'TikTok');
  click('Sửa bài viết');
  expect(input(/Thời gian đăng/).disabled).toBe(true);
  expect(screen.queryByText('AI đề xuất giờ đăng')).toBeNull();
  expect(screen.queryByText('Sửa ảnh')).toBeNull();
  cleanup();
  setup('published');
  expect(screen.queryByText('Sửa bài viết')).toBeNull();
  expect(screen.queryByText('Prompt AI')).toBeNull();
});

it('discards a proposed schedule without changing the campaign', async () => {
  const onSaved = setup();
  click('Sửa bài viết');
  suggest({ scheduledAt: '2099-01-16T08:10' });
  click('AI đề xuất giờ đăng');
  await waitFor(() => expect(input(/Thời gian đăng/).value).toBe('2099-01-16T08:10'));
  click('Hủy');
  expect(api.updateSheetRow).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
  click('Sửa bài viết');
  expect(input(/Thời gian đăng/).value).toBe('2099-01-02T10:00');
});

it('prefills the selected preview even when sheet copy and schedule are empty', async () => {
  const empty = { ...row, system: { status: post.status, title: '', bodyText: '' } };
  api.getSheet.mockResolvedValueOnce({ rows: [{ ...row, slotId: 'other' }, empty] });
  render(<CampaignPostEditor campaign={campaign} post={post} images={[]} onSaved={vi.fn()}
    preview={{ title: 'Bài đang xem', caption: 'Dòng đầu\nDòng cuối' }} />);
  click('Sửa bài viết');
  await screen.findByDisplayValue('Bài đang xem');
  expect(input(/^Nội dung/).value).toBe('Dòng đầu\nDòng cuối');
  expect(input(/Thời gian đăng/).value).toBe('2099-01-02T10:00');
  expect((screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement).disabled).toBe(true);
});

it('uses system copy when sheet fields contain only whitespace', () => {
  render(<CampaignPostEditor campaign={campaign} post={post} images={[]} onSaved={vi.fn()}
    row={{ ...row, fields: { bodyText: { key: 'bodyText', value: '  ', locked: false, source: 'user', updatedBy: 'demo', updatedAt: 'v1' } } }} />);
  click('Sửa bài viết');
  expect(input(/^Nội dung/).value).toBe('Bản cũ');
});

it.each([
  ['Góc nhìn — Ý đầu — Ý sau', 'Góc nhìn', 'Ý đầu — Ý sau'],
  ['Chủ đề chưa tách', 'Chủ đề chưa tách', 'Chủ đề chưa tách'],
])('prefills planned copy from the selected topic %s without saving it automatically', async (topicBrief, title, body) => {
  const planned = { ...post, status: 'planned', topicBrief };
  api.getSheet.mockResolvedValueOnce({ rows: [{ ...row, system: { ...planned, title: '', bodyText: '' } }] });
  render(<CampaignPostEditor campaign={campaign} post={planned} images={[]} onSaved={vi.fn()} />);
  click('Sửa bài viết');
  await screen.findByLabelText(/^Tiêu đề/);
  expect(input(/^Tiêu đề/).value).toBe(title);
  expect(input(/^Nội dung/).value).toBe(body);
  expect(input(/Thời gian đăng/).value).toBe('2099-01-02T10:00');
  expect((screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement).disabled).toBe(true);
  expect(api.updateSheetRow).not.toHaveBeenCalled();
});

it.each([
  ['Facebook', 'Dựng video iGenCut', 'video', 'video/mp4'],
  ['Facebook', 'Tạo ảnh / video AI', 'ảnh', 'image/png'],
  ['Facebook', 'Tạo ảnh / video AI', 'video', 'video/mp4'],
  ['TikTok', 'Tạo video AI', 'video', 'video/mp4'],
  ['Zalo', 'Tạo ảnh AI', 'ảnh', 'image/png'],
])('stages the Studio result for %s and only replaces media after confirmation', async (platform, open, kind, mime) => {
  const onSaved = setup('ready_to_publish', platform);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:preview';
    static revokeObjectURL = vi.fn();
  });
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1]), { headers: { 'content-type': mime } }));
  api.upload.mockResolvedValueOnce({ url: 'https://media.test/result' });
  click(open);
  if (open === 'Dựng video iGenCut') {
    fireEvent.click(await screen.findByText('Dùng video này'));
  } else {
    await within(screen.getByRole('dialog')).findByText(/Tiêu đề cũ Bản cũ/);
    expect(!!screen.queryByText('Chọn ảnh AI')).toBe(platform !== 'TikTok');
    expect(!!screen.queryByText('Chọn video AI')).toBe(platform !== 'Zalo');
    click('Chọn ' + kind + ' AI');
  }
  const confirm = await screen.findByRole('button', { name: 'Thay tệp' });
  expect(api.setPostMedia).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(api.setPostMedia).toHaveBeenCalledWith('campaign', 'post', ['https://media.test/result'], 'v1');
});

it('hides prompts from post details but keeps them editable in the post editor', async () => {
  const saved = { key: 'studioImagePrompt', value: 'Ảnh đã lưu', locked: false, source: 'user' as const, updatedBy: 'me', updatedAt: 'v1' };
  render(<CampaignPostEditor campaign={campaign} post={post} images={[]} onSaved={vi.fn()}
    row={{ ...row, fields: { studioImagePrompt: saved }, system: { ...row.system, studioImagePrompt: 'Ảnh dự kiến', studioVideoPrompt: 'Video dự kiến' } }} />);
  expect(screen.queryByText('Prompt AI')).toBeNull();
  click('Sửa bài viết');
  fireEvent.click(screen.getByText('Prompt AI'));
  expect(input(/^Prompt tạo ảnh/).value).toBe('Ảnh đã lưu');
  expect(input(/^Prompt tạo video/).value).toBe('Video dự kiến');
  fireEvent.change(input(/^Prompt tạo video/), { target: { value: 'Cảnh quay mới' } });
  api.updateSheetRow.mockResolvedValueOnce({});
  click('Lưu thay đổi');
  await waitFor(() => expect(api.updateSheetRow).toHaveBeenCalledWith('campaign', 'post', {
    expectedRevision: 3, changes: [{ key: 'studioVideoPrompt', value: 'Cảnh quay mới' }],
  }));
  expect(api.setPostMedia).not.toHaveBeenCalled();
});

it('rewrites a prompt using unsaved copy only when requested and discards it on cancel', async () => {
  setup();
  click('Sửa bài viết');
  fireEvent.change(input(/^Nội dung/), { target: { value: 'Nội dung mới nhất' } });
  expect(api.previewSheetAI).not.toHaveBeenCalled();
  suggest({ studioImagePrompt: 'Ảnh sản phẩm dưới nắng' });
  click('AI viết lại prompt tạo ảnh');
  await screen.findByDisplayValue('Ảnh sản phẩm dưới nắng');
  expect(api.previewSheetAI.mock.calls[0][1].targetFieldKeys).toEqual(['studioImagePrompt']);
  expect(api.previewSheetAI.mock.calls[0][1].postDraft).toEqual({
    title: 'Tiêu đề cũ', bodyText: 'Nội dung mới nhất', scheduledAt: '2099-01-02T10:00',
  });
  click('Hủy');
  expect(api.updateSheetRow).not.toHaveBeenCalled();
});

it.each(['TikTok', 'Zalo'])('only shows the applicable prompt for legacy %s posts', platform => {
  setup('planned', platform);
  click('Sửa bài viết');
  const video = platform === 'TikTok';
  expect(input(video ? /^Prompt tạo video/ : /^Prompt tạo ảnh/).value).toContain('Bản cũ');
  expect(screen.queryByLabelText(video ? /^Prompt tạo ảnh/ : /^Prompt tạo video/)).toBeNull();
});

it("shows and rewrites only the configured chart prompt", async () => {
  render(<CampaignPostEditor campaign={campaign} post={post} images={[]} onSaved={vi.fn()} row={row}
    preview={{ mediaSource: 'ai', studioPlan: { post: 1, tool: 'chart', ratio: 'original', chartType: 'Biểu đồ cột' },
      studioImagePrompt: 'So sánh doanh thu', studioVideoPrompt: 'Không dùng' }} />);
  click('Sửa bài viết');
  fireEvent.click(screen.getByText('Prompt AI'));
  expect(input(/^Prompt tạo biểu đồ/).value).toBe('So sánh doanh thu');
  expect(screen.queryByLabelText(/^Prompt tạo video/)).toBeNull();
  expect(screen.queryByLabelText(/^Prompt tạo ảnh/)).toBeNull();
  suggest({ studioImagePrompt: 'Doanh thu theo tháng' });
  click('AI viết lại prompt tạo biểu đồ');
  await screen.findByDisplayValue('Doanh thu theo tháng');
  expect(api.previewSheetAI.mock.calls[0][1].instruction).toContain('Biểu đồ cột');
});

it("does not offer generation prompts for an uploaded file", () => {
  render(<CampaignPostEditor campaign={campaign} post={post} images={[]} onSaved={vi.fn()} row={row}
    preview={{ mediaSource: 'upload', mediaType: 'image' }} />);
  click('Sửa bài viết');
  expect(screen.queryByText('Prompt AI')).toBeNull();
});
