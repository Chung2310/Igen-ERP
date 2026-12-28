import { marketingCampaignService } from '../../services/marketingCampaignService';
import { toast } from '../../../../../pages/Toast';
import { copyDriveMedia, type MediaFile } from './campaignMediaFiles';
import { CampaignMediaPicker } from './CampaignMediaPicker';

export function canChooseMedia(status: string) {
  return ['planned', 'queued', 'awaiting_assets', 'pending_approval', 'needs_attention', 'failed', 'retrying', 'ready_to_publish'].includes(status);
}

export default function PostMediaDialog({ campaignId, slotId, updatedAt, status, title, videoOnly, imageOnly, initial, existing, onClose, onSaved }: {
  status?: string;
  campaignId: string; slotId: string; updatedAt: string; title: string; videoOnly: boolean; imageOnly?: boolean;
  initial?: MediaFile[]; existing: string[]; onClose: () => void; onSaved: () => void;
}) {
  const queueOnSave = status === 'awaiting_assets' && !videoOnly;
  return <CampaignMediaPicker reviewOnSave={status === 'ready_to_publish'} queueOnSave={queueOnSave} title={title} initial={initial} videoOnly={videoOnly} imageOnly={imageOnly} existing={existing} onClose={onClose}
    onConfirm={async files => {
      const urls = await copyDriveMedia(files, videoOnly);
      await marketingCampaignService.setPostMedia(campaignId, slotId, urls, updatedAt);
      toast.success(queueOnSave ? 'Đã lưu tệp. Bài sẽ tự động vào hàng đợi khi media sẵn sàng.' : 'Đã lưu tệp cho bài viết.');
      onSaved();
    }} />;
}
