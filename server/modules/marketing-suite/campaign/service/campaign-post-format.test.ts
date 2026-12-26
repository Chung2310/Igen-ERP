import { expect, it } from "vitest";
import { formatCampaignPost } from "./campaign-post-format";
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
  expect(post).toMatch(/Hotline: 0901234567\n\n#Demo$/);
});

it("không tạo bài rỗng hoặc cắt nội dung vượt giới hạn TikTok", () => {
  expect(formatCampaignPost(" ", "Demo")).toBe("");
  expect(formatCampaignPost("#Demo", "Demo")).toBe("");
  const bodyText = formatCampaignPost("a".repeat(2200), "Demo");
  expect(validateCandidate({ title: "Demo", bodyText, outline: "Demo", mediaPrompt: "Demo" }, "TikTok", {}, []))
    .toContain("Nội dung vượt giới hạn nền tảng.");
});
