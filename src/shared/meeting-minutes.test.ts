import { expect, it, vi } from "vitest";
import { createMeetingMinutes } from "./meeting-minutes";
import { reviewMeetingTranscript, unclearMeetingSpeech } from "./meeting-transcript";

const ad = "Hãy subscribe cho kênh Ghiền Mì Gõ Để không bỏ lỡ những video hấp dẫn";
const loop = "Xin chào tạm biệt. - Xin chào tạm biệt.  Chào tạm biệt.";

it("keeps promotional and farewell loops out of the minutes", async () => {
  const chat = vi.fn(async () => ({ reply: "Đã ghi nhận" }));
  const text = "Dự toán 73.715.500 đồng ngày 30/12/2026.";
  await createMeetingMinutes(text + " " + ad + "  " + loop, "", chat);
  expect(chat).toHaveBeenCalledWith(expect.objectContaining({ avoid: expect.stringContaining("số tiền") }),
    [{ role: "user", content: expect.stringContaining(text) }]);
  expect(JSON.stringify(chat.mock.calls)).not.toMatch(/Ghiền|tạm biệt/);
});

it("does not invent minutes if the transcript contains only suspect speech", async () => {
  const chat = vi.fn();
  await expect(createMeetingMinutes(ad + ". " + loop, "Có ghi chú", chat)).rejects.toThrow(unclearMeetingSpeech);
  expect(chat).not.toHaveBeenCalled();
});

it("retains discussion of the channel, a single goodbye and distinct amounts", () => {
  const text = "Đang phân tích câu “" + ad + "”. Chi 1.500 đồng. Chi 1,500 đồng. Chào tạm biệt.";
  expect(reviewMeetingTranscript(text)).toEqual({ text, flagged: [] });
});

it("flags repeated statements and preserves the first statement and corrections", () => {
  const text = "Dự toán 60 triệu. ".repeat(3) + "Sửa thành 61 triệu.";
  expect(reviewMeetingTranscript(text)).toEqual({
    text: "Dự toán 60 triệu.\nSửa thành 61 triệu.", flagged: ["Dự toán 60 triệu."],
  });
});
