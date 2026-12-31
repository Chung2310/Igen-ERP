import { expect, it, vi } from "vitest";
import { createMeetingMinutes } from "./meeting-minutes";
import { reviewMeetingTranscript, stripMeetingPromotion, unclearMeetingSpeech } from "./meeting-transcript";

const ad = "Hãy subscribe cho kênh Ghiền Mì Gõ Để không bỏ lỡ những video hấp dẫn";
const loop = "Xin chào tạm biệt. - Xin chào tạm biệt.  Chào tạm biệt.";
const signOff = "Cảm ơn các bạn đã theo dõi và hẹn gặp lại.";

it("rejects the joined subscription and video outro before requesting minutes", async () => {
  const raw = ad + "  " + signOff + "   ";
  const chat = vi.fn();
  expect(stripMeetingPromotion(raw)).toBe("");
  await expect(createMeetingMinutes(raw, "", chat)).rejects.toThrow(unclearMeetingSpeech);
  expect(chat).not.toHaveBeenCalled();
});

it("removes the outro across recording segments and in quoted sentences", () => {
  const raw = "Duyệt 2.000.000 đồng.\n" + ad.replace(" Để", ".\nĐể") + ".\n" + signOff + " Hẹn họp thứ hai.";
  expect(stripMeetingPromotion(raw)).toBe("Duyệt 2.000.000 đồng.\nHẹn họp thứ hai.");
  expect(stripMeetingPromotion(signOff)).toBe(signOff);
  const quote = "Phân tích câu “" + ad + "  " + signOff + "”";
  expect(stripMeetingPromotion(quote)).toBe("");
});

it("keeps promotional and farewell loops out of the minutes", async () => {
  const chat = vi.fn(async () => ({ reply: "Đã ghi nhận" }));
  const text = "Dự toán 73.715.500 đồng ngày 30/12/2026.";
  await createMeetingMinutes(text + " " + ad + "  " + loop, "", chat);
  expect(chat).toHaveBeenCalledWith(expect.objectContaining({
    instructions: expect.not.stringMatching(/điểm còn thiếu hoặc mâu thuẫn|Vấn đề chưa thống nhất/i),
    avoid: expect.stringContaining("số tiền"),
  }),
    [{ role: "user", content: expect.stringContaining(text) }]);
  expect(JSON.stringify(chat.mock.calls)).not.toMatch(/Ghiền|tạm biệt/);
});

it("does not invent minutes if the transcript contains only suspect speech", async () => {
  const chat = vi.fn();
  await expect(createMeetingMinutes(ad + ". " + loop, "Có ghi chú", chat)).rejects.toThrow(unclearMeetingSpeech);
  expect(chat).not.toHaveBeenCalled();
});

it("discards the whole sentence but keeps neighboring amounts and a single goodbye", () => {
  const text = "Đang phân tích câu “" + ad + "”. Chi 1.500 đồng. Chi 1,500 đồng. Chào tạm biệt.";
  expect(reviewMeetingTranscript(text).text).toBe("Chi 1.500 đồng.\nChi 1,500 đồng.\nChào tạm biệt.");
});

it.each(["Ghiền Mì Gõ", "GHIỀN MI GÕ", "ghien mi go", "Ghiền-Mì-Gõ", "Ghiền\nMì Gõ", "GhienMiGo"])(
  "drops every sentence mentioning %s even without a subscription request", name => {
    const repeated = ("Đầu câu " + name + " cuối câu. ").repeat(100);
    expect(stripMeetingPromotion("Chốt lịch. " + repeated + "Họp thứ ba.")).toBe("Chốt lịch.\nHọp thứ ba.");
  },
);

it("filters the generated minutes as well as the input", async () => {
  const chat = vi.fn(async () => ({ reply: "Đã chốt lịch. Hãy đăng kí Ghiền Mì Gõ nhé!" }));
  expect(await createMeetingMinutes("Chốt lịch.", "", chat)).toBe("Đã chốt lịch.");
});

it("flags repeated statements and preserves the first statement and corrections", () => {
  const text = "Dự toán 60 triệu. ".repeat(3) + "Sửa thành 61 triệu.";
  expect(reviewMeetingTranscript(text)).toEqual({
    text: "Dự toán 60 triệu.\nSửa thành 61 triệu.", flagged: ["Dự toán 60 triệu."],
  });
});

it("strips La La School, Nhỏ Lớp Trưởng, and generic YouTube subscribe hallucinations", () => {
  const raw = [
    "Tôi xin kết thúc tự nhiên.",
    "Chốt lịch họp sáng mai.",
    "“Hãy subscribe cho kênh La La School Để không bỏ lỡ những video hấp dẫn”",
    "Nhỏ Lớp Trưởng.",
    "Hãy đăng ký kênh Bất Kỳ Nào Đó.",
    "Để không bỏ lỡ những video hấp dẫn.",
    "Cảm ơn các bạn đã theo dõi và hẹn gặp lại.",
    "Phụ đề được thực hiện bởi cộng đồng.",
    "Phân công anh Nam chuẩn bị tài liệu.",
  ].join("\n");
  expect(stripMeetingPromotion(raw)).toBe("Chốt lịch họp sáng mai.\nPhân công anh Nam chuẩn bị tài liệu.");
});
