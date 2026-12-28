// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { prepareStudioVideo, renderInputs } from './CampaignRenderVideos';

const slide = {
  key: 'one', targets: '1', style: 'chalkboard-quiz', notes: 'Ghi chú dựng cũ',
  sourceId: 'old', clipId: 'old-clip', prompt: '  Kiểm tra tiếng Anh  ',
};

it('gửi nội dung slide và video quay sẵn trong cùng chiến dịch', () => {
  const video = { key: 'two', targets: '2', style: 'amber-talk', sourceId: 'video', notes: 'Giữ tiếng gốc' };
  const rows = renderInputs([slide, video], 2);
  expect(rows[0]).toEqual({ posts: [1], style: slide.style, notes: 'Kiểm tra tiếng Anh', aspectRatio: '9:16' });
  expect(rows[1]).toMatchObject({ posts: [2], sourceId: 'video', notes: video.notes });
  expect(rows[1]).not.toHaveProperty('aspectRatio');
});

it('giữ tỷ lệ ngang và máy dựng cho thẻ tiếng Trung', () => {
  const [row] = renderInputs([{ ...slide, style: 'chinese-saying', aspectRatio: '16:9', machine: {device:'pc', name:'PC'} }], 1);
  expect(row).toMatchObject({ aspectRatio: '16:9', targetDevice: 'pc', style: 'chinese-saying' });
});

it('chỉ cho phép bỏ trống nội dung slide khi dựng trong chiến dịch', async () => {
  const blank = { ...slide, prompt: '   ' };
  expect(renderInputs([blank], 1)[0].notes).toBe('');
  await expect(prepareStudioVideo(blank)).rejects.toThrow(/nội dung slide/);
  expect(() => renderInputs([{ ...slide, prompt: 'abc' }], 1)).toThrow(/ký tự/);
  expect(() => renderInputs([{ ...slide, style: 'amber-talk', sourceId: undefined }], 1)).toThrow(/video nguồn/);
});
