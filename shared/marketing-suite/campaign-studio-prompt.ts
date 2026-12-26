import type { CampaignStudioPlan } from './campaign-studio';

export type StudioPromptSpec = {
  field: 'studioImagePrompt' | 'studioVideoPrompt';
  label: string;
  guidance: string;
};

const editModes = {
  custom: 'Chỉnh sửa theo mục tiêu của bài',
  erase: 'Mô tả vật thể hoặc vùng cần xóa, phục hồi nền tự nhiên',
  'remove-background': 'Tách nền trong suốt, giữ nguyên chủ thể',
  'change-background': 'Mô tả nền mới, ánh sáng và phối cảnh phù hợp',
  enhance: 'Tăng độ nét, giảm nhiễu và giữ màu tự nhiên',
};

// Only send public settings to the planner, never the reference files or their URLs.
export function studioPromptSpec(plan: CampaignStudioPlan): StudioPromptSpec | undefined {
  const image = (label: string, guidance: string): StudioPromptSpec => ({ field: 'studioImagePrompt', label, guidance });
  switch (plan.tool) {
    case 'image':
      return image('Prompt tạo ảnh', 'Tạo ảnh ' + plan.ratio + '. Mô tả chủ thể, bối cảnh, bố cục, ánh sáng và bảng màu.' +
        (plan.refs?.length ? ' Giữ đặc điểm chủ thể trong ảnh tham chiếu.' : ''));
    case 'edit-image':
      return image('Prompt chỉnh sửa ảnh', 'Chỉnh sửa ảnh gốc. ' + editModes[plan.mode] + '. Giữ nguyên các chi tiết ngoài phạm vi chỉnh sửa và nhận diện thương hiệu.');
    case 'infographic':
      return image('Prompt tạo infographic', 'Thiết kế infographic ' + plan.ratio + ', bố cục ' + (plan.layout || 'auto') + '. Nêu tiêu đề, các ý chính theo thứ tự, nhãn và biểu tượng. Chỉ dùng dữ kiện đã cung cấp.');
    case 'chart':
      return image('Prompt tạo biểu đồ', 'Tạo biểu đồ theo lựa chọn “' + plan.chartType + '”' + ' từ tệp dữ liệu đính kèm. Nêu mục tiêu so sánh, nhãn, đơn vị và điểm cần nhấn mạnh. Chỉ dùng dữ liệu trong tệp, không tự đặt tên cột hoặc bịa số liệu.');
    case 'video':
      return { field: 'studioVideoPrompt', label: 'Prompt tạo video', guidance: 'Tạo video ' + plan.ratio +
        (plan.duration ? ', ' + plan.duration + ' giây' : '') + '. Mô tả cảnh mở, hành động, chuyển động máy quay và cảnh kết.' +
        (plan.refs?.length ? ' Bám sát tư liệu tham chiếu.' : '') };
  }
}

export function resolveStudioPrompts(plan: CampaignStudioPlan, topic: string, generated?: string, supplied?: string) {
  const spec = studioPromptSpec(plan);
  if (!spec) return { studioImagePrompt: '', studioVideoPrompt: '' };
  const prompt = plan.prompt?.trim() || supplied?.trim() || generated?.trim() || spec.guidance + '\n' + topic;
  return {
    studioImagePrompt: spec.field === 'studioImagePrompt' ? prompt : '',
    studioVideoPrompt: spec.field === 'studioVideoPrompt' ? prompt : '',
  };
}
