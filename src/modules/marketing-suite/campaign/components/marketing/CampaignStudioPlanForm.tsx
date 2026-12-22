import type { CampaignStudioPlan } from '../../../../../../shared/marketing-suite/campaign-studio';

export type StudioPlans = Record<number, CampaignStudioPlan>;
export const planNames = {
  image: 'Tạo hình ảnh', infographic: 'Tạo infographic', video: 'Tạo video',
  'edit-image': 'Chỉnh sửa hình ảnh', chart: 'Tạo biểu đồ', 'ai-presenter': 'Video người dẫn AI',
  'image-motion': 'Chuyển động từ ảnh', 'long-to-short': 'Cắt video dài',
};
