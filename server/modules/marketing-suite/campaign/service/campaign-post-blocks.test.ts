import { expect, it } from "vitest";
import { distinctPostTitle, formatCampaignPost, renderCampaignBlocks } from "./campaign-post-format";
import { plannedStyle, writingInstructions, writingStyles } from "./campaign-writing-styles";
import { validateCandidate } from "./candidate-policy";

it.each(Object.keys(writingStyles))("uses the selected %s guide across candidate angles", style => {
  expect(writingInstructions(style, "insight")).toContain(writingStyles[plannedStyle(style)!]);
  expect(writingInstructions(style, "story")).toContain(writingStyles[plannedStyle(style)!]);
});

it("keeps readable text for legacy plans and ignores unknown instructions", () => {
  expect(writingInstructions("fake prompt", "story")).not.toContain("fake prompt");
  expect(renderCampaignBlocks({ bodyText: "Chào bạn!" })).toBe("Chào bạn!");
  expect(renderCampaignBlocks({ blocks: [], hashtags: ["IGEN"] })).toBe("");
});

it("renders the selected blocks in order with optional icons, line breaks and deduplicated hashtags", () => {
  const raw = renderCampaignBlocks({ blocks: [
    { type: "hook", text: "**Khách nhắn lúc nửa đêm?**", emoji: "🌙" },
    { type: "paragraph", text: "Chuyện gì xảy ra sáng hôm sau?" },
    { type: "heading", text: "## Hai việc cần làm" },
    { type: "list", text: "", items: [
      { text: "Gom câu hỏi thường gặp.", emoji: "📚" },
      { text: "🤖 Chọn câu trả lời.", emoji: "🤖" },
      { text: "Nhờ người phụ trách kiểm tra." },
    ] },
    { type: "cta", text: "Xem [hướng dẫn](https://example.org/a_b)." },
  ], openingEmoji: "🎉", hashtags: ["#IGEN", "igen", "TuDongHoa"] });
  expect(formatCampaignPost(raw, "IGEN", ["IGEN"])).toBe(
    "🌙 Khách nhắn lúc nửa đêm?\n\nChuyện gì xảy ra sáng hôm sau?\n\nHai việc cần làm\n\n📚 Gom câu hỏi thường gặp.\n🤖 Chọn câu trả lời.\n• Nhờ người phụ trách kiểm tra.\n\nXem hướng dẫn https://example.org/a_b.\n\n#IGEN #TuDongHoa");
});

it("uses the opening line when a title repeats the campaign or a recent post", () => {
  expect(distinctPostTitle("**IGEN!**", "🌙 Khách nhắn lúc nửa đêm?", "igen")).toBe("Khách nhắn lúc nửa đêm?");
  expect(distinctPostTitle("Bài cũ", "Góc nhìn mới", "IGEN", ["BÀI CŨ"])).toBe("Góc nhìn mới");
});

it("checks links and character limits on the final caption without forcing an icon", () => {
  const check = (text: string) => {
    const bodyText = formatCampaignPost(renderCampaignBlocks({ blocks: [{ type: "cta", text }] }), "Demo");
    return validateCandidate({ title: "Demo", outline: "Demo", bodyText, mediaPrompt: "Demo" }, "TikTok", {}, []);
  };
  expect(check("Truy cập form đăng ký tư vấn ở dưới để được tư vấn.")).toContain("Lời kêu gọi hành động thiếu đường dẫn hoặc biểu mẫu.");
  expect(check("Nhấn vào liên kết bên dưới\nhttps://example.org")).toEqual([]);
  expect(check("Nhắn tin cho chúng tôi.")).toEqual([]);
  expect(check("a".repeat(2200))).toContain("Nội dung vượt giới hạn nền tảng.");
});
