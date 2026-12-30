export const legalStages = {
  planning: "Mình đang tách câu hỏi thành các vấn đề cần kiểm tra.",
  searching: "Mình đang tra cứu các văn bản pháp luật liên quan đến câu hỏi của bạn.",
  assessing: "Mình đang đối chiếu các nguồn để xem còn thiếu căn cứ nào.",
  supplementing: "Mình đang tìm thêm văn bản cho những phần chưa đủ căn cứ.",
  comparing: "Mình đang đối chiếu quy định ở các mốc thời gian bạn hỏi.",
  drafting: "Mình đang tổng hợp câu trả lời từ các văn bản tìm được.",
  verifying: "Mình đang kiểm tra lại các nhận định và trích dẫn trước khi gửi.",
} as const;

export type LegalStage = keyof typeof legalStages;
