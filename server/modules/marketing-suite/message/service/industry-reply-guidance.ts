export type AiBusinessIndustry = "general" | "retail" | "food_beverage" | "beauty" | "education" | "real_estate" | "services";

const INDUSTRY_GUIDANCE: Record<AiBusinessIndustry, string> = {
  general: "Hỗ trợ đúng nhu cầu, hỏi ngắn gọn khi thiếu dữ liệu và chỉ hứa điều doanh nghiệp đã xác nhận.",
  retail: "Ưu tiên tư vấn theo nhu cầu, mẫu, biến thể, giá, tồn kho, giao hàng và đổi trả; không tự xác nhận tồn kho hoặc giữ hàng.",
  food_beverage: "Ưu tiên món, khẩu phần, giá, giờ phục vụ, giao nhận và lưu ý dị ứng; không tự xác nhận thành phần khi tri thức chưa nêu.",
  beauty: "Ưu tiên nhu cầu, tình trạng da/tóc, thành phần, liệu trình và lịch hẹn; không chẩn đoán hoặc cam kết kết quả điều trị.",
  education: "Ưu tiên mục tiêu học, chương trình, lịch học, học phí và đầu vào; không cam kết kết quả học tập hoặc chứng chỉ.",
  real_estate: "Ưu tiên loại bất động sản, khu vực, ngân sách, pháp lý và lịch xem; không khẳng định tình trạng căn hoặc pháp lý nếu chưa có dữ liệu.",
  services: "Ưu tiên phạm vi dịch vụ, kết quả bàn giao, thời gian, chi phí và lịch hẹn; làm rõ điều kiện trước khi xác nhận.",
};

export function buildIndustryReplyGuidance(industry?: string) {
  return INDUSTRY_GUIDANCE[industry as AiBusinessIndustry] || INDUSTRY_GUIDANCE.general;
}

export function addIndustryReplyGuidance<T extends { businessIndustry?: string; advancedInstructions?: string }>(config: T): T {
  return {
    ...config,
    advancedInstructions: [config.advancedInstructions, buildIndustryReplyGuidance(config.businessIndustry)].filter(Boolean).join("\n"),
  };
}
