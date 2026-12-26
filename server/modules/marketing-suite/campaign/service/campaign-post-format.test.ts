import { expect, it } from "vitest";
import { campaignWritingGuide, renderCampaignBlocks, formatCampaignPost, withOpeningEmoji } from "./campaign-post-format";
import { validateCandidate } from "./candidate-policy";

it("tách mở bài và CTA, tạo hashtag khi AI bỏ sót", () => {
  const post = formatCampaignPost("Bạn thích cà phê? Hạt vừa rang. Đặt ngay!", "Cà phê Việt");
  expect(post).toBe("Bạn thích cà phê?\n\nHạt vừa rang.\n\nĐặt ngay!\n\n#CàPhêViệt");
  expect(formatCampaignPost(post, "Khác")).toBe(post);
});

it("giữ danh sách, liên kết và hashtag trong câu, gộp thẻ cuối bài", () => {
  const post = formatCampaignPost("Thử #Cafe nhé!\\n- https://example.org/#menu\r\n- Trà #Trà #trà", "Menu", ["Cafe", "#Mới"]);
  expect(post).toBe("Thử #Cafe nhé!\n- https://example.org/#menu\n- Trà\n\n#Mới #Trà");
  expect(formatCampaignPost("https://example.org/#menu", "Menu")).toContain("\n\n#Menu");
});

it("ngắt đoạn dài không có dấu câu mà vẫn giữ nguyên từ", () => {
  const original = "Cà phê vừa rang ".repeat(35).trim();
  const post = formatCampaignPost(original, "Demo");
  expect(post.split("\n\n").length).toBeGreaterThan(2);
  expect(post.replace(/\n\n/g, " ")).toBe(original + " #Demo");
});

it("để hashtag sau thông tin liên hệ", () => {
  const post = formatCampaignPost("Gọi ngay! #Demo", "", [], "KHO LIÊN HỆ HIỆU LỰC\nHotline: 0901234567");
  expect(post).toBe("Gọi ngay!\n\nHotline: 0901234567\n\n#Demo");
});

it("không tạo bài rỗng hoặc cắt nội dung vượt giới hạn TikTok", () => {
  expect(formatCampaignPost(" ", "Demo")).toBe("");
  expect(formatCampaignPost("#Demo", "Demo")).toBe("");
  expect(formatCampaignPost("✨\n#Demo", "Demo")).toBe("");
  const bodyText = formatCampaignPost("a".repeat(2200), "Demo");
  expect(validateCandidate({ title: "Demo", bodyText, outline: "Demo", mediaPrompt: "Demo" }, "TikTok", {}, []))
    .toContain("Nội dung vượt giới hạn nền tảng.");
});

it.each([
  "Bạn có bỏ lỡ tin nhắn ngoài giờ?\n\nChia sẻ khó khăn của bạn nhé!",
  "Xin chào 👋",
  "🎉 Ngày hội trải nghiệm\n\n📷 Chụp ảnh\n🎨 Vẽ tranh\n🎤 Hát cùng bạn bè\n\nHẹn gặp bạn nhé! 💛",
])("giữ nguyên số lượng và vị trí emoji theo nội dung bài %s", body => {
  const post = body + "\n\n#IGEN";
  expect(formatCampaignPost(post, "IGEN")).toBe(post);
});

it("giữ nguyên caption vừa đủ giới hạn TikTok", () => {
  const full = "a".repeat(2193) + "\n\n#IGEN";
  expect(formatCampaignPost(full, "IGEN")).toBe(full);
});

it.each([
  ["💡\n\nMột ý tưởng mới", "💡 Một ý tưởng mới"],
  ["Chào bạn!\n\n👩🏽‍💻\nLàm việc cùng nhau.\n🇻🇳\nHẹn gặp lại!", "Chào bạn!\n\n👩🏽‍💻 Làm việc cùng nhau.\n🇻🇳 Hẹn gặp lại!"],
  ["Bạn đã thử chưa? Cùng bắt đầu! 🎉", "Bạn đã thử chưa?\n\nCùng bắt đầu! 🎉"],
  ["Cảm ơn!\n\n❤️\n✨\n#IGEN", "Cảm ơn! ❤️ ✨"],
  ["1️⃣\\nChọn ảnh\n2️⃣\nĐăng bài", "1️⃣ Chọn ảnh\n2️⃣ Đăng bài"],
])("gắn emoji với nội dung trước khi thêm hashtag %s", (input, expected) => {
  const result = formatCampaignPost(input, "IGEN");
  expect(result).toBe(expected + "\n\n#IGEN");
  expect(formatCampaignPost(result, "IGEN")).toBe(result);
});

it("chỉ dùng emoji mở bài AI chọn khi nội dung thiếu emoji", () => {
  expect(withOpeningEmoji("Hẹn bạn cuối tuần!", "📅")).toBe("📅 Hẹn bạn cuối tuần!");
  expect(withOpeningEmoji("Hẹn bạn nhé! 💛", "📅")).toBe("Hẹn bạn nhé! 💛");
  expect(withOpeningEmoji("Thông báo", "")).toBe("Thông báo");
  expect(withOpeningEmoji("Thông báo", "📅 Lịch")).toBe("Thông báo");
  expect(withOpeningEmoji("#IGEN", "✨")).toBe("#IGEN");
});

it("phân biệt góc kể chuyện và hướng dẫn, chỉ dùng bố cục Facebook đúng nền tảng", () => {
  const story = campaignWritingGuide("story", "Facebook");
  expect(story).toContain("Kể một cảnh");
  expect(story).toContain("emoji riêng theo nghĩa");
  expect(story).toContain("Không sao chép tên chiến dịch");
  const guide = campaignWritingGuide("education", "TikTok");
  expect(guide).toContain("Làm mẫu");
  expect(guide).not.toContain("Kể một cảnh");
  expect(guide).not.toContain("emoji riêng theo nghĩa");
});

it("giới hạn phần tham khảo ở câu mở của bốn bài gần nhất", () => {
  const guide = campaignWritingGuide("insight", "Facebook", [
    "🔎 Mở đầu\nPhần sau", "B".repeat(200), "C", "D", "Bài cũ",
  ]);
  expect(guide).toContain("🔎 Mở đầu");
  expect(guide).not.toContain("Phần sau");
  expect(guide).not.toContain("B".repeat(141));
  expect(guide).not.toContain("Bài cũ");
});

it("sửa lỗi hashtag ở cuối bài và gộp với phiên bản đúng", () => {
  const text = "Xây dựng chiến lược nội dung.\n\n#MarketingTheoDữLiệu #ChiếnLộchNộidung #IGEN_AI_Marketing #ChiếnLượcNộiDung";
  const result = formatCampaignPost(text, "IGEN");
  expect(result).toBe("Xây dựng chiến lược nội dung.\n\n#MarketingTheoDữLiệu #ChiếnLượcNộiDung #IGEN_AI_Marketing");
  expect(formatCampaignPost(result, "IGEN")).toBe(result);
});

it("ghép cụm từ tiếng Việt và giữ tên riêng, chữ viết tắt, dấu gạch dưới", () => {
  const caption = renderCampaignBlocks({
    blocks: [{ type: "paragraph", text: "IGEN ứng dụng AI trong chiến lược nội dung và tối ưu vận hành." }],
    hashtags: ["chiến lược nội dung".normalize("NFD"), "#tối ưu vận hành", "IGEN_AI_Marketing", "AI", null, "http://example.org"],
  });
  expect(formatCampaignPost(caption, "IGEN")).toContain("\n\n#ChiếnLượcNộiDung #TốiƯuVậnHành #IGEN_AI_Marketing #AI");
});

it("không tự sửa hashtag bắt buộc, hashtag giữa câu hoặc phần neo của URL", () => {
  const text = "Xem #Nộidung tại https://example.org/#ChiếnLộchNộidung";
  expect(formatCampaignPost(text + "\n\n#IGEN_Nộidung", "IGEN", ["IGEN_Nộidung"])).toBe(text + "\n\n#IGEN_Nộidung");
});

it.each([
  ["#TốiUyVậnHành", "#TốiƯuVậnHành"],
  ["#TốiƯyVậnHành", "#TốiƯuVậnHành"],
  ["#ToiUyVanHanh", "#ToiUuVanHanh"],
  ["#ToiUy", "#ToiUu"],
  ["#TốiƯuVậnHành", "#TốiƯuVậnHành"],
  ["#ToiUyen", "#ToiUyen"],
])("chuẩn hóa %s thành %s", (input, expected) => {
  expect(formatCampaignPost("IGEN\n\n" + input, "IGEN")).toBe("IGEN\n\n" + expected);
});

it("sửa cả hai lỗi trong cùng một bài và gộp thẻ trùng sau khi sửa", () => {
  const text = "IGEN\n\n#MarketingTheoDữLiệu #ChiếnLộchNộidung #IGEN_AI_Marketing #TốiUyVậnHành #ChuyểnĐổiSốDoanhNghiệp #TốiƯuVậnHành";
  expect(formatCampaignPost(text, "IGEN")).toBe("IGEN\n\n#MarketingTheoDữLiệu #ChiếnLượcNộiDung #IGEN_AI_Marketing #TốiƯuVậnHành #ChuyểnĐổiSốDoanhNghiệp");
  expect(formatCampaignPost("IGEN\n\n#ToiUy", "IGEN", ["#ToiUy"])).toBe("IGEN\n\n#ToiUy");
});

it("đối chiếu từng từ với tiêu đề, chủ đề và nội dung cho mọi ngành", () => {
  const body = "Thưởng thức cà phê rang xay cùng iGen. Hạt được chọn lọc.";
  const result = formatCampaignPost(body + "\n\n#CàPhềRangXay #CàPhêRangXai #HatChonLoc #iGen #QuánNhỏ #TâyNguyên",
    "Ghé quán nhỏ", ["#Brand_Official"], "", "Cà phê Tây Nguyên");
  expect(result).toBe(body + "\n\n#Brand_Official #CàPhêRangXay #HatChonLoc #iGen #QuánNhỏ #TâyNguyên");
});

it("không đoán dấu khi một từ có nhiều cách viết trong bài", () => {
  expect(formatCampaignPost("Bán bánh cho bạn. #BảnBánh #Bánh", "Bánh", [], "", ""))
    .toBe("Bán bánh cho bạn.\n\n#Bánh");
});

it("ghép hashtag cho chính bài marketing thay vì nhận thẻ AI sai chính tả", () => {
  const body = "IGEN dùng AI trong chiến lược nội dung và tối ưu vận hành.";
  const caption = renderCampaignBlocks({ blocks: [{ type: "paragraph", text: body }],
    hashtags: ["chiến lộch nộidung", "tối uy vận hành", "IGEN_AI_Marketing", "NộiDungSaii"] });
  expect(formatCampaignPost(caption, "Marketing", [], "", "Marketing cho doanh nghiệp"))
    .toBe(body + "\n\n#ChiếnLượcNộiDung #TốiƯuVậnHành #IGEN_AI_Marketing");
});
