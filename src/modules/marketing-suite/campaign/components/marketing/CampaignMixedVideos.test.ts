// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { marketingCampaignService as api } from '../../services/marketingCampaignService';
import * as upload from '../../../shared/services/videoProjectMediaService';
import { assignFinishedVideos, prepareCampaignVideos, videoAssignments, type VideoDraft } from './CampaignRenderVideos';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const file = (n: number) => new File(['test'], n + '.mp4', { type:'video/mp4' });
const video = (n: number): VideoDraft => ({ key:String(n), targets:String(n), notes:'', style:'amber-talk', file:file(n) });

it('sends only four edits and assigns three finished videos in free post order', async () => {
  const source = vi.spyOn(api, 'uploadRenderSource').mockImplementation(async f => ({id:f.name}));
  const direct = vi.spyOn(upload, 'uploadEditorMedia').mockImplementation(async f => ({url:'https://media.test/' + f.name, mediaType:'video'}));
  const rows = assignFinishedVideos([video(1),video(2),video(3),video(5),video(7)], '2', [file(2),file(4),file(6)],7);
  const result = await prepareCampaignVideos(rows,7,vi.fn(),vi.fn());
  expect(source).toHaveBeenCalledTimes(4);
  expect(direct).toHaveBeenCalledTimes(3);
  expect(result.renderVideos.map(r => [r.posts[0],r.sourceId])).toEqual([1,3,5,7].map(n => [n,n+'.mp4']));
  expect(result.postMedia).toEqual([2,4,6].map(post => ({post,urls:['https://media.test/'+post+'.mp4']})));
});

it('one shared finished file, a slide and a source remain independent', async () => {
  const direct = vi.spyOn(upload,'uploadEditorMedia').mockResolvedValue({url:'ready',mediaType:'video'});
  const rows = [{...video(1),finished:true, targets:'1, 3'}, {...video(2),style:'chalkboard-quiz',prompt:'Bài tập'}, {...video(4),sourceId:'saved'}];
  const result = await prepareCampaignVideos(rows,4,vi.fn(),vi.fn());
  expect(result.postMedia.map(item => item.post)).toEqual([1,3]);
  expect(direct).toHaveBeenCalledTimes(1);
  expect(result.renderVideos.map(r => r.style)).toEqual(['chalkboard-quiz','amber-talk']);
});

it('rejects duplicate targets, invalid uploads and overflow before changing drafts', () => {
  const rows = [video(1),video(2)];
  expect(() => videoAssignments([video(1), {...video(1),finished:true}],2)).toThrow(/một video/);
  expect(() => assignFinishedVideos(rows,'1',[file(1),file(2)],2)).toThrow(/trống/);
  expect(() => assignFinishedVideos(rows,'1',[new File(['image'],'pic.jpg',{type:'image/jpeg'})],2)).toThrow();
  expect(rows.map(row=>row.finished)).toEqual([undefined,undefined]);
});

it('uses the normal campaign upload path for a finished library video with no render task', async () => {
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(new Uint8Array([1,2,3]), { headers: { 'Content-Type':'video/mp4' } })));
  vi.spyOn(upload,'uploadEditorMedia').mockResolvedValue({url:'ready',mediaType:'video'});
  const row = {...video(1),finished:true,file:undefined,sourceMedia:{_id:'id',url:'https://media.test/finished.mp4'}};
  expect(await prepareCampaignVideos([row],1,vi.fn(),vi.fn())).toEqual({renderVideos:[],postMedia:[{post:1,urls:['ready']}]});
});
