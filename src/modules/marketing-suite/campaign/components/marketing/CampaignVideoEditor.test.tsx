// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CampaignVideoEditor, campaignVideos } from './CampaignVideoEditor';
import { renderInputs, type VideoDraft } from './CampaignRenderVideos';
import { IGENCUT_RENDER_STYLE_LIBRARY } from '../../../../../../shared/marketing-suite/igencut-render-styles';

afterEach(cleanup);
const slide: VideoDraft = { key: 'a', style: 'chinese-saying', notes: '', prompt: 'Đi nhà hàng', targets: '1, 3', aspectRatio: '16:9' };
const labels = ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm'];
function Harness({ save }: { save: (rows: VideoDraft[]) => void }) {
  const [rows, change] = useState([slide]);
  return <CampaignVideoEditor rows={rows} labels={labels} brief="Giao tiếp cơ bản" change={change} close={vi.fn()} cancel={vi.fn()}
    busy={false} save={() => save(rows)} />;
}
it('counts shared posts once and marks a draft outside the schedule', () => {
  const { free, invalid } = campaignVideos([slide, { ...slide, key: 'b', targets:'2, 5' }], 4);
  expect(free).toEqual([4]);
  expect(invalid.map(item => item.row.key)).toEqual(['b']);
});
it('saves a duplicated slide template without copying the original brief', () => {
  const save = vi.fn();
  render(<Harness save={save} />);
  fireEvent.click(screen.getByText('Nhân bản'));
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText(/Nội dung slide/).hasAttribute('required')).toBe(false);
  expect(renderInputs(save.mock.calls[0][0], labels.length)[1]).toMatchObject({ posts: [2], notes: '' });
  fireEvent.click(screen.getByText('Dùng nội dung chiến dịch'));
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  expect(save.mock.calls[1][0][1]).toMatchObject({ style:slide.style, targets:'2', prompt:'Giao tiếp cơ bản', aspectRatio:'16:9' });
});
it('opens an unassigned post from the schedule', () => {
  function EmptyHarness() {
    const [rows, change] = useState<VideoDraft[]>([]);
    return <CampaignVideoEditor rows={rows} locked={new Map([[1, 'Video đã được gán']])} labels={labels} brief="Giao tiếp cơ bản"
      change={change} close={vi.fn()} cancel={vi.fn()} busy={false} save={vi.fn()} />;
  }
  render(<EmptyHarness />);
  expect(screen.queryByRole('button', {name: 'Thiết lập'})).toBeNull();
  expect(screen.queryByRole('button', {name: 'Tổng quan'})).toBeNull();
  fireEvent.click(screen.getByText('Thứ năm'));
  expect(screen.getByRole('region', {name: 'Thiết lập Video 1'})).toBeTruthy();
});
it('offers only visible desktop templates and requires narration for Đạo lý', () => {
  const edit = IGENCUT_RENDER_STYLE_LIBRARY.filter(item => !item.fromText).map(item => item.id);
  expect(edit).toEqual(['ref-b018836f','dao-ly','amber-talk','clean-os','review-bds','sale-promo','tuyen-dung-1','phong-van','dubbing-split','pop']);
  expect(() => renderInputs([{...slide,style:'dao-ly', sourceId:'video'}], 4)).toThrow(/lời thoại/);
  expect(() => renderInputs([{...slide,style:'clean', sourceId:'video'}], 4)).toThrow(/phong cách/);
});
