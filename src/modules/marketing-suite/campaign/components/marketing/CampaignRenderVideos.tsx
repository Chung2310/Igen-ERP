import { useEffect, useState } from 'react';
import { marketingCampaignService as api, type RenderVideoState } from '../../services/marketingCampaignService';

export type VideoDraft = { key: string; targets: string; file?: File; sourceId?: string; style: string; notes: string };
export function renderInputs(rows: VideoDraft[], count: number) {
  const used = new Set<number>();
  return rows.map((row, i) => {
    const posts = row.targets.split(',').map(n => Number(n.trim()));
    if (posts.some(n => !Number.isInteger(n) || n < 1 || n > count || used.has(n)) || new Set(posts).size !== posts.length)
      throw new Error('Video ' + (i+1) + ': kiểm tra lại số thứ tự bài. Mỗi bài chỉ nhận một video.');
    posts.forEach(n => used.add(n));
    if (!row.file || !row.notes.trim()) throw new Error('Video ' + (i+1) + ': chọn video nguồn và nhập yêu cầu dựng.');
    return { posts, sourceId:row.sourceId || '', notes:row.notes.trim(), style:row.style };
  });
}

export function RenderForm({rows, change, count, busy, labels}: {labels:string[];rows:VideoDraft[];change:(rows:VideoDraft[])=>void;count:number;busy:boolean}) {
  const [pairing,setPairing] = useState<{pairingToken:string;expiresAt:number} | null>(null);
  const [pairBusy,setPairBusy] = useState(false);
  const [copied,setCopied] = useState(false);
  const [pairError,setPairError] = useState('');
  useEffect(()=>{
    if (!pairing) return;
    const timer=setTimeout(()=>setPairing(null),Math.max(0,pairing.expiresAt-Date.now()));
    return ()=>clearTimeout(timer);
  },[pairing]);
  async function pair() {
    setPairBusy(true); setPairError(''); setCopied(false);
    try { setPairing(await api.pairDevice()); }
    catch (error) { setPairError(error instanceof Error ? error.message : 'Không tạo được mã ghép máy.'); }
    finally { setPairBusy(false); }
  }
  function patch(key:string, fields:Partial<VideoDraft>) { change(rows.map(row=>row.key===key ? {...row,...fields} : row)); }
  const field = 'block w-full rounded-lg border border-outline-variant bg-surface-container-lowest p-2 text-on-surface focus:border-primary';
  return <fieldset disabled={busy} className="min-w-0 space-y-3">
    <legend className="font-medium">Dựng video bằng iGenCut</legend>
    <button type="button" className="block text-primary" disabled={pairBusy} onClick={()=>void pair()}>Ghép máy iGenCut</button>
    {pairing && <label className="block">Mã ghép có hiệu lực 5 phút. Sao chép vào mục Tài khoản trên iGenCut.
      <input className={field} readOnly value={pairing.pairingToken} onFocus={e=>e.currentTarget.select()}/>
    </label>}
    {pairing && <button type="button" className="text-primary" onClick={async()=>{
      try { await navigator.clipboard.writeText(pairing.pairingToken); setCopied(true); setPairError(''); }
      catch { setPairError('Chọn mã ở trên và sao chép thủ công.'); }
    }}>{copied ? 'Đã sao chép mã' : 'Sao chép mã ghép'}</button>}
    {pairError && <p role="alert">{pairError}</p>}
    {rows.length>0 && <details><summary>Thứ tự bài theo lịch chiến dịch</summary><ol className="max-h-48 list-decimal overflow-y-auto pl-6">{labels.map((label,index)=><li key={index}>{label}</li>)}</ol></details>}
    {rows.map((row,i)=><fieldset key={row.key} className="space-y-2 rounded-lg border border-outline-variant p-3"><legend>Video {i+1}</legend>
      <label className="block">Bài nhận video (1–{count}, ngăn cách bằng dấu phẩy)<input className={field} value={row.targets} onChange={e=>patch(row.key,{targets:e.target.value})}/></label>
      <label className="block">Video nguồn (tối đa 100 MB)<input className={field} type="file" accept="video/mp4,video/quicktime,video/webm"
        ref={input => {
          if (!input || !row.file || input.files?.[0] === row.file) return;
          const selected = new DataTransfer();
          selected.items.add(row.file);
          input.files = selected.files;
        }}
        onChange={e=>patch(row.key,{file:e.target.files?.[0],sourceId:undefined})}/></label>
      <label className="block">Phong cách<select className={field} value={row.style} onChange={e=>patch(row.key,{style:e.target.value})}>{Object.entries({'amber-talk':'Tâm sự / Vlog','clean-os':'Kỹ năng / Tips','sale-promo':'Sale / Khuyến mãi','review-bds':'Review BĐS','phong-van':'Phỏng vấn'}).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label className="block">Yêu cầu dựng<textarea className={field} maxLength={3000} value={row.notes} onChange={e=>patch(row.key,{notes:e.target.value})}/></label>
      <button type="button" className="text-primary" onClick={()=>change(rows.filter(r=>r.key!==row.key))}>Bỏ video {i+1}</button>
    </fieldset>)}
    <button type="button" className="text-primary" disabled={rows.length>=count} onClick={()=>change([...rows,{key:crypto.randomUUID(),targets:'',notes:'',style:'amber-talk'}])}>Thêm video cần dựng</button>
  </fieldset>;
}

export function RenderProgress({campaign}:{campaign:string}) {
  const [rows,setRows] = useState<RenderVideoState[]>([]);
  const [online,setOnline] = useState<number | null>(null);
  const [busy,setBusy] = useState(0);
  const [error,setError] = useState('');
  const [reload,setReload] = useState(0);
  useEffect(()=>{
    let active=true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try { const result=await api.renderTasks(campaign); if(active){setRows(result.tasks);setOnline(result.online);setBusy(result.busy || 0);setError('');} }
      catch { if(active)setError('Không tải được tiến độ dựng video.'); }
      if(active) timer=setTimeout(read,5000);
    }
    void read();
    return ()=>{active=false;clearTimeout(timer);};
  },[campaign,reload]);
  if (online!==null && !rows.length && !error) return null;
  return <section className="space-y-2"><h3 className="font-medium">Tiến độ dựng video</h3>{online!==null && <p>{online ? online+" máy iGenCut đang online"+(busy?" · "+busy+" máy đang bận":"") : "Chưa có máy iGenCut online bằng tài khoản của bạn."}</p>}{error && <p role="alert">{error}</p>}
    {rows.map(r=><div key={r._id} className="flex flex-wrap items-center gap-2"><span>Bài {r.posts.join(', ')} · {r.status==='waiting'?'Đang chờ máy dựng của bạn':r.status==='running'?(r.delivering?'Đang gửi video về ERP':'Đang dựng '+r.progress+'%'):r.status==='done'?'Hoàn tất':r.error || 'Dựng thất bại'}</span>
      {r.result && <a href={r.result} target="_blank" rel="noreferrer" className="text-primary">Xem video bài {r.posts.join(', ')}</a>}
      {!!r.skippedPosts?.length && <span>Bài {r.skippedPosts.join(', ')} đã thay đổi hoặc bị xóa. Video dựng xong được lưu riêng.</span>}
      {r.status==='failed' && <button type="button" className="text-primary" onClick={()=>void api.retryRender(campaign,r._id).then(()=>setReload(n=>n+1)).catch(()=>setError('Không thể thử lại video.'))}>Dựng lại bài {r.posts.join(', ')}</button>}
    </div>)}</section>;
}
