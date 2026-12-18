import { marketingCampaignService } from '../../services/marketingCampaignService';
import { toast } from '../../../../../pages/Toast';
import { copyDriveMedia } from './campaignMediaFiles';
import { CampaignMediaPicker } from './CampaignMediaPicker';

export function canChooseMedia(status: string) {
  return ['planned', 'queued', 'awaiting_assets', 'pending_approval', 'needs_attention', 'failed', 'retrying'].includes(status);
}

export default function PostMediaDialog({ campaignId, slotId, updatedAt, title, videoOnly, existing, onClose, onSaved }: {
  campaignId: string; slotId: string; updatedAt: string; title: string; videoOnly: boolean;
  existing: string[]; onClose: () => void; onSaved: () => void;
}) {
  return <CampaignMediaPicker title={title} videoOnly={videoOnly} existing={existing} onClose={onClose}
    onConfirm={async files => {
      const urls = await copyDriveMedia(files, videoOnly);
      await marketingCampaignService.setPostMedia(campaignId, slotId, urls, updatedAt);
      toast.success('Đã lưu tệp cho bài viết.');
      onSaved();
    }} />;
}
