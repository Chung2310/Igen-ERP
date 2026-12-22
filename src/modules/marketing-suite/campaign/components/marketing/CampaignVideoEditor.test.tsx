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
it('duplicates only setup on the next free post and takes the user to missing content', () => {
  const save = vi.fn();
  render(<Harness save={save} />);
  fireEvent.click(screen.getByText('Nhân bản'));
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toContain('Video 2');
  fireEvent.click(screen.getByText('Dùng nội dung chiến dịch'));
  fireEvent.click(screen.getByText('Lưu thiết lập'));
  expect(save.mock.calls[0][0][1]).toMatchObject({ style:slide.style, targets:'2', prompt:'Giao tiếp cơ bản', aspectRatio:'16:9' });
});
it('opens an unassigned post from the schedule', () => {
  render(<Harness save={vi.fn()} />);
  fireEvent.click(screen.getByText('Tổng quan'));
  fireEvent.change(screen.getByLabelText('Lọc bài đăng'), {target:{value:'free'}});
  expect(screen.queryByText('Thứ hai')).toBeNull();
  fireEvent.click(screen.getByText('Thứ năm'));
  expect(screen.getByText(/Bài 4 · Thứ năm/)).toBeTruthy();
});
it('offers only visible desktop templates and requires narration for Đạo lý', () => {
  const edit = IGENCUT_RENDER_STYLE_LIBRARY.filter(item => !item.fromText).map(item => item.id);
  expect(edit).toEqual(['ref-b018836f','dao-ly','amber-talk','clean-os','review-bds','sale-promo','tuyen-dung-1','phong-van','dubbing-split','pop']);
  expect(() => renderInputs([{...slide,style:'dao-ly', sourceId:'video'}], 4)).toThrow(/lời thoại/);
  expect(() => renderInputs([{...slide,style:'clean', sourceId:'video'}], 4)).toThrow(/phong cách/);
});
