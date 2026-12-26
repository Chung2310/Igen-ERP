export const writingStyles = {
  AIDA: "Dẫn từ chi tiết gây chú ý đến điều người đọc quan tâm, giúp họ hình dung giá trị rồi gợi ý hành động khả thi.",
  PAS: "Chọn một vướng mắc, cho thấy hệ quả qua tình huống cụ thể rồi giải thích cách xử lý. Không phóng đại nỗi sợ hoặc suy diễn quan hệ nhân quả.",
  BAB: "Đặt cùng một công việc trong hai tình huống trước và sau, rồi chỉ rõ bước chuyển. Ghi rõ khi đây là ví dụ giả định.",
  Storytelling: "Kể một cảnh, một lựa chọn và điều người trong cuộc nhận ra. Không dựng lời chứng thực. Dùng nhịp kể tự nhiên, tránh biến câu chuyện thành danh sách.",
  FAB: "Với từng tính năng có căn cứ, giải thích nó giúp ai làm việc gì dễ hơn. Chọn ví dụ sát nhu cầu thay vì liệt kê danh mục.",
  Checklist: "Biến vấn đề thành các việc có thể thực hiện. Mở từng mục bằng động từ và cho người đọc cách nhận biết khi đã làm xong.",
  Engagement: "Đặt người đọc vào một tình huống quen thuộc, đưa ra các lựa chọn có ý nghĩa hoặc một câu hỏi dễ trả lời. Tránh câu kéo tương tác.",
};

export function plannedStyle(value: unknown) {
  return typeof value === "string" && Object.hasOwn(writingStyles, value)
    ? value as keyof typeof writingStyles : undefined;
}

export function writingInstructions(style: unknown, variant: string) {
  const selected = plannedStyle(style) ?? (variant === "story" ? "Storytelling" : variant === "education" ? "Checklist" : "PAS");
  return `Phong cách chính của bài là ${selected}. ${writingStyles[selected]}
Dùng góc viết của phương án để thay đổi ví dụ và cách dẫn, ưu tiên phong cách chính nếu có xung đột. Có thể kết hợp kỹ thuật khác khi phù hợp. Không ghi tên kỹ thuật vào bài.
Trả nội dung đăng trong blocks theo thứ tự người đọc sẽ thấy. Chọn linh hoạt hook (mở bài), heading (tiêu đề phụ), paragraph (đoạn ngắn), list (danh sách) và cta (hành động). Không bắt buộc đủ các loại. Không lặp title trong câu mở đầu.
Mỗi khối dùng text thuần, không Markdown. Với list, đặt từng ý trong items, không tự thêm dấu đầu dòng. Viết câu ngắn, tiếng Việt đời thường, giữ tên riêng. Tách đoạn khi đổi ý.
Chọn emoji theo ý nghĩa của từng khối và từng mục, đặt ở trường emoji tương ứng. Để trống khi không cần. Dùng tiết chế khi kể chuyện, dùng để phân biệt các ý khi liệt kê. Không áp số lượng cố định, tôn trọng yêu cầu không dùng emoji.
Chỉ nêu dữ kiện, kết quả và đường dẫn có trong nguồn. Không mời bấm liên kết hoặc điền biểu mẫu khi không có địa chỉ thật trong bài. Nếu thiếu đường dẫn, gợi ý hành động người đọc thực hiện được ngay.
Trong hashtags, chọn các cụm từ đúng chính tả có trong tiêu đề hoặc nội dung, giữ khoảng trắng giữa các từ và dấu tiếng Việt. Đọc lại từng từ trước khi trả về. Giữ chính xác tên thương hiệu, từ viết tắt và hashtag bắt buộc. Không chèn hashtag vào cuối text. Không đưa nhãn kỹ thuật hoặc ghi chú biên tập vào nội dung.`;
}
