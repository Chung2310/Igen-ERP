import type { CampaignStudioPlan } from '../../../../../../shared/marketing-suite/campaign-studio';

export type StudioPlans = Record<number, CampaignStudioPlan>;

export function StudioReferenceImages({ plan }: { plan: CampaignStudioPlan }) {
  const images = plan.refs?.filter(ref => ref.kind === 'image' && ref.dataUrl);
  if (!images?.length) return null;
  return <div className="flex flex-wrap items-center gap-2">
    {images.map((image, index) => <img key={index} src={image.dataUrl} title={image.name}
      alt={`Ảnh tham chiếu ${index + 1} của bài ${plan.post}`}
      className="size-14 rounded-lg object-cover" />)}
  </div>;
}

export const planNames = {
  image: 'Tạo hình ảnh', infographic: 'Tạo infographic', video: 'Tạo video',
  'edit-image': 'Chỉnh sửa hình ảnh', chart: 'Tạo biểu đồ', 'ai-presenter': 'Video người dẫn AI',
  'image-motion': 'Chuyển động từ ảnh', 'long-to-short': 'Cắt video dài',
};
