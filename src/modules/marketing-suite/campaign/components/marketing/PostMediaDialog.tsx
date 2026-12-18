import { useId, useState } from 'react';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { marketingCampaignService } from '../../services/marketingCampaignService';
import { toast } from '../../../../../pages/Toast';
import CampaignIgenDrive, { copyDriveMedia, type MediaFile } from './CampaignIgenDrive';

export function canChooseMedia(status: string) {
  return ['planned', 'queued', 'awaiting_assets', 'pending_approval', 'needs_attention', 'failed', 'retrying'].includes(status);
}

export default function PostMediaDialog({ campaignId, slotId, updatedAt, title, videoOnly, existing, onClose, onSaved }: {
  campaignId: string; slotId: string; updatedAt: string; title: string; videoOnly: boolean;
  existing: string[]; onClose: () => void; onSaved: () => void;
}) {
  const id = useId();
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (busy || !files.length) return;
    setBusy(true);
    setError('');
    try {
      const urls = await copyDriveMedia(files, videoOnly);
      await marketingCampaignService.setPostMedia(campaignId, slotId, urls, updatedAt);
      toast.success('Đã lưu tệp cho bài viết.');
      onClose();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được tệp. Hãy thử lại.');
      setBusy(false);
    }
  }
  return <MarketingDialog open labelledBy={id} onClose={() => { if (!busy) onClose(); }}>
    <section className="flex max-h-dvh w-full max-w-xl flex-col rounded-xl bg-surface p-4 text-on-surface sm:p-6">
      <h3 id={id} className="text-balance text-lg font-semibold">Chọn tệp cho bài viết</h3>
      <p className="mt-1 line-clamp-2 text-pretty text-sm text-on-surface-variant">{title}</p>
      <div className="my-3 min-h-0 overflow-y-auto">
        {existing.length > 0 && <div className="space-y-2">
          <p className="text-pretty text-sm">Khi lưu, các tệp mới sẽ thay thế {existing.length} tệp hiện tại của bài này.</p>
          <div className="flex gap-2 overflow-x-auto">{existing.map((url, index) =>
            videoOnly || url.includes('/video/') ? <video key={url} src={url} controls preload="metadata" className="max-h-40 max-w-full" aria-label="Video hiện tại" />
              : <img key={url} src={url} alt={'Ảnh hiện tại ' + (index + 1)} className="size-20 shrink-0 rounded-lg object-cover" />
          )}</div>
        </div>}
        <CampaignIgenDrive files={files} change={setFiles} videoOnly={videoOnly} limit={videoOnly ? 1 : 10} disabled={busy} />
      </div>
      {error && <p role="alert" className="mb-2 text-pretty text-sm text-error">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-medium hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">Hủy</button>
        <button type="button" disabled={busy || !files.length} onClick={save} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
          {busy ? 'Đang lưu…' : existing.length ? 'Thay tệp' : 'Lưu tệp'}
        </button>
      </div>
    </section>
  </MarketingDialog>;
}
