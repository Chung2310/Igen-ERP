// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { marketingCampaignService as api } from '../../services/marketingCampaignService';
import { resourceService } from '../../../../../services/resourceService';
import { replaceVideoSource, prepareCampaignVideos, RenderForm, RenderProgress, SlotRenderProgress, type VideoDraft } from './CampaignRenderVideos';

vi.mock('../../../shared/components/common/MarketingDialog', () => ({
  MarketingDialog: ({ children }: React.PropsWithChildren) => <div role="dialog">{children}</div>,
}));

test('keeps slide content, template and orientation across mode changes', () => {
  let drafts: VideoDraft[] = [{ key: 'slide', targets: '1', notes: '', style: 'chalkboard-quiz' }];
  function Harness() {
    const [rows, setRows] = useState(drafts);
    return <RenderForm rows={rows} change={next => { drafts = next; setRows(next); }}
      count={1} labels={['Facebook']} busy={false} brief="Câu hỏi giao tiếp" />;
  }
  render(<Harness />);
  expect(screen.queryByText('Người Trung thường nói')).toBeNull();
  vi.stubGlobal('matchMedia', () => new EventTarget());
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  try {
    fireEvent.click(screen.getByRole('button', { name: /Bảng phấn Quiz.*Thư viện/ }));
    fireEvent.change(screen.getByLabelText('Tìm mẫu slide'), { target: { value: 'giao tiếp' } });
    expect(screen.queryByLabelText('Dùng mẫu này · Bảng phấn Quiz')).toBeNull();
    fireEvent.click(screen.getByLabelText('Dùng mẫu này · Người Trung thường nói'));
  } finally {
    vi.unstubAllGlobals();
  }
  fireEvent.click(screen.getByRole('radio', { name: 'Ngang 16:9' }));
  fireEvent.click(screen.getByText('Dùng nội dung chiến dịch'));
  fireEvent.click(screen.getByText('Chỉnh sửa video'));
  fireEvent.click(screen.getByText('Tạo video theo mẫu'));
  expect(screen.getByDisplayValue('Câu hỏi giao tiếp')).toBeTruthy();
  expect(drafts[0]).toMatchObject({ style: 'chinese-saying', aspectRatio: '16:9', prompt: 'Câu hỏi giao tiếp' });
  fireEvent.change(screen.getByLabelText(/Nội dung slide/), { target: { value: 'abc' } });
  expect(screen.getByDisplayValue('abc').getAttribute('aria-invalid')).toBe('true');
});

test('picks a Drive video for editing and keeps it when cancelling a switch to device upload', async () => {
  const video = {
    _id: 'source', companyCode: 'test', name: 'Clip.mp4', type: 'file', section: 'local',
    parentId: null, createdAt: '', updatedAt: '', mimeType: 'video/mp4', size: 8,
  } as const;
  vi.spyOn(resourceService, 'list').mockResolvedValue([
    video, { ...video, _id: 'image', name: 'Cover.jpg', mimeType: 'image/jpeg' },
    { ...video, _id: 'large', name: 'Large.mp4', size: 101 * 1024 * 1024 },
  ]);
  vi.spyOn(resourceService, 'getDetail').mockResolvedValue({ ...video, fileUrl: 'data:video/mp4;base64,YQ==' });
  const upload = vi.spyOn(api, 'uploadRenderSource').mockResolvedValue({ id: 'uploaded' });
  let drafts: VideoDraft[] = [{ key: 'video', targets: '1', notes: '', style: 'amber-talk' }];
  function Harness() {
    const [rows, setRows] = useState(drafts);
    return <RenderForm rows={rows} change={next => { drafts = next; setRows(next); }} count={1} labels={['Facebook']} busy={false} />;
  }
  render(<Harness />);
  fireEvent.click(screen.getByText('Media của bạn'));
  fireEvent.click(await screen.findByText('Large.mp4'));
  expect(screen.queryByText('Cover.jpg')).toBeNull();
  fireEvent.click(screen.getByText('Xác nhận'));
  await screen.findByText('Video vượt quá 100 MB.');
  fireEvent.click(screen.getByLabelText('Gỡ Large.mp4'));
  fireEvent.click(screen.getByText('Clip.mp4'));
  fireEvent.click(screen.getByText('Xác nhận'));
  await screen.findByText('Đã chọn: Clip.mp4');
  fireEvent.click(screen.getByText('Media của bạn'));
  fireEvent.click(screen.getByLabelText('Gỡ Clip.mp4'));
  const sources = within(screen.getByRole('group', { name: 'Nguồn tệp' }));
  expect(sources.getAllByRole('button').map(button => button.textContent)).toEqual(['iGen Drive', 'Tải lên']);
  fireEvent.click(sources.getByText('Tải lên'));
  expect(screen.getByText('Chọn từ thiết bị')).toBeTruthy();
  fireEvent.click(screen.getByText('Hủy'));
  expect(screen.getByText('Đã chọn: Clip.mp4')).toBeTruthy();
  const result = await prepareCampaignVideos(drafts, 1, vi.fn(), vi.fn());
  expect(upload).toHaveBeenCalledWith(expect.objectContaining({ name: 'Clip.mp4' }));
  expect(result.renderVideos[0].sourceId).toBe('uploaded');
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test('uses the dropped photo for a compatible slide without uploading a source video', async () => {
  const slideImage = new File(['photo'],'opening.png',{type:'image/png'});
  const slide = {id:'podcast-cam-hung',name:'Podcast',category:'Slide',description:'',tags:[],fromText:true,openingImage:true};
  vi.spyOn(api,'renderDevices').mockResolvedValue([{device:'a',name:'Máy A',busy:false,styles:[slide]}]);
  const upload = vi.spyOn(api,'uploadOpeningImage').mockResolvedValue({id:'photo-id'});
  const source = vi.spyOn(api,'uploadRenderSource');
  let draft: VideoDraft = {key:'draft',targets:'1',style:'chalkboard-quiz',notes:'',prompt:'Nội dung',slideImage,preferImage:true};
  function Editor() {
    const [row,setRow] = useState(draft);
    return <RenderForm rows={[row]} count={1} labels={['Facebook']} busy={false} change={next=>{draft=next[0];setRow(draft);}} />;
  }
  render(<Editor />);
  expect(await screen.findByText(/Ảnh hiển thị trong 3 giây/)).toBeTruthy();
  const result = await prepareCampaignVideos([draft],1,vi.fn(),vi.fn());
  expect(upload).toHaveBeenCalledWith(slideImage);
  expect(source).not.toHaveBeenCalled();
  expect(result.renderVideos[0]).toMatchObject({openingImageId:'photo-id',style:slide.id,posts:[1]});
  expect(result.postMedia).toEqual([]);
});

test('switches catalogs and preserves offline previews without submitting a render', async () => {
  const slide = {id:'dynamic-quiz',name:'Đố vui',category:'Slide',description:'Mẫu mới',tags:[],fromText:true,imageOnly:true,posterUrl:'/preview/a'};
  const edit = {...slide,id:'dynamic-edit',name:'Video mới',fromText:false};
  vi.spyOn(api,'renderDevices').mockResolvedValue([
    {device:'a',name:'Máy A',online:true,busy:false,version:'0.4.0',styles:[edit,slide]},
    {device:'b',name:'Máy B',online:false,busy:false,version:'0.4.1',styles:[{...slide,id:'other',name:'Trò chơi'}]},
  ]);
  let draft: VideoDraft = {key:'draft',targets:'',style:'amber-talk',notes:'',prompt:'Nội dung'};
  function Editor() {
    const [row,setRow] = useState(draft);
    return <RenderForm standalone rows={[row]} count={1} labels={[]} busy={false} change={next=>{draft=next[0];setRow(draft);}} />;
  }
  render(<Editor />);
  expect(await screen.findByText('Video mới')).toBeTruthy();
  fireEvent.click(screen.getByText('Tạo video theo mẫu'));
  expect(screen.getByText('Đố vui')).toBeTruthy();
  fireEvent.click(screen.getByText('Tìm máy'));
  fireEvent.click(screen.getByRole('button',{name:/Máy B.*0.4.1/}));
  expect(screen.getByText('Trò chơi')).toBeTruthy();
  expect(draft.machine?.online).toBe(false);
  expect(screen.getByText(/Máy ngoại tuyến/)).toBeTruthy();
  fireEvent.click(screen.getByText('Trò chơi'));
  expect(screen.queryByText('Đố vui')).toBeNull();
  fireEvent.click(screen.getByLabelText('Dùng mẫu này · Trò chơi'));
  fireEvent.click(screen.getByText('Đổi máy'));
  fireEvent.click(screen.getByRole('button',{name:/Máy A.*0.4.0/}));
  expect(draft).toMatchObject({machine:{device:'a',online:true},style:slide.id,prompt:'Nội dung'});
});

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

test('replacing one shared video isolates its source and keeps editing settings', () => {
  const old = new File(['old'], 'old.mp4', { type: 'video/mp4' });
  const file = new File(['new'], 'new.mp4', { type: 'video/mp4' });
  const row = { key:'first', targets:'1,2,3', style:'amber-talk', notes:'Lời thoại', file:old, sourceId:'old-id' };
  const rows = replaceVideoSource([row], 2, 'second', file);
  expect(rows[0]).toEqual({ ...row, targets:'1,3' });
  expect(rows[1]).toMatchObject({ key:'second', targets:'2', style:row.style, notes:row.notes, sourceId:undefined });
  expect(rows[1].file).toBe(file);
  expect(replaceVideoSource(rows, 2, 'unused')[1].file).toBeUndefined();
});

test('reviews and submits only the edited script for the selected post', async () => {
  const tasks = [1,2].map(n=>({_id:'task'+n, posts:[n], slots:['slot'+n], status:'awaiting_approval' as const, progress:0, notes:'Kịch bản '+n}));
  vi.spyOn(api,'renderTasks').mockResolvedValue({online:1,busy:0,tasks});
  const approve = vi.spyOn(api,'approveSlide').mockRejectedValueOnce(new Error('Thử lại')).mockResolvedValue(true);
  render(<RenderProgress campaign="demo"><SlotRenderProgress slotId="slot2" /></RenderProgress>);
  fireEvent.click(await screen.findByText('Xem và duyệt bài 2'));
  const script = screen.getByDisplayValue('Kịch bản 2');
  const submit = screen.getByText('Duyệt và gửi iGenCut');
  fireEvent.change(script,{target:{value:' '}});
  fireEvent.click(submit);
  expect(approve).not.toHaveBeenCalled();
  fireEvent.change(script,{target:{value:'Slide 1 đã sửa'}});
  fireEvent.click(submit);
  await screen.findByText('Thử lại');
  expect(approve).toHaveBeenCalledWith('demo','task2','Slide 1 đã sửa');
  fireEvent.click(submit);
  await screen.findByText('Xem và duyệt bài 1');
  expect(approve).toHaveBeenCalledTimes(2);
});
