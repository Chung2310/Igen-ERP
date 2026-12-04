import { expect, it } from "vitest";
import { ChatUploadError, getChatUploadErrorMessage } from "./chatUploadError";

it.each([
  [413, {}, "dung lượng quá lớn"],
  [500, { message: "Upload failed", details: "File size too large. Got 20000000. Maximum is 10000000." }, "dung lượng quá lớn"],
  [415, {}, "chưa được hỗ trợ"],
  [500, { details: { error: { message: "Unsupported file type" } } }, "chưa được hỗ trợ"],
  [500, { details: "Invalid image file" }, "tệp bị hỏng"],
  [undefined, new TypeError("Failed to fetch"), "Mất kết nối mạng"],
  [undefined, new Error("NetworkError when attempting to fetch resource"), "Mất kết nối mạng"],
  [504, {}, "Tệp tải lên quá lâu"],
  [500, { details: "ETIMEDOUT" }, "Tệp tải lên quá lâu"],
  [401, {}, "đăng nhập"],
  [403, {}, "không có quyền"],
  [undefined, new Error("Chỉ Trưởng nhóm hoặc Phó nhóm mới được phép gửi tin nhắn"), "không có quyền"],
  [404, {}, "không còn tồn tại"],
  [400, { message: "Thiếu dữ liệu tệp" }, "chưa hợp lệ"],
  [429, {}, "quá nhiều tệp liên tiếp"],
  [503, { message: "cloud_name is disabled" }, "lưu trữ tệp"],
  [500, { details: "Storage quota exceeded" }, "Dung lượng lưu trữ"],
  [502, {}, "Hệ thống nhận tệp đang tạm gặp sự cố"],
  [undefined, { code: "CHAT_FILE_EMPTY" }, "Tệp đang trống"],
  [undefined, { code: "CHAT_FILE_READ" }, "Không đọc được tệp từ máy"],
  [undefined, new Error("secret-provider-diagnostic HTTP 400"), "sự cố không mong muốn"],
] as const)("translates %s / %j into clear Vietnamese without technical diagnostics", (status, error, expected) => {
  const message = getChatUploadErrorMessage(error, status);
  expect(message).toContain(expected);
  expect(message).not.toMatch(/HTTP|Cloudinary|ETIMEDOUT|Failed to fetch|secret-provider|byte|\b[45]\d{2}\b/i);
});

it("keeps the approved reason and avoids duplicating filename prefix", () => {
  const error = new ChatUploadError(new TypeError("Failed to fetch"), undefined, "report.pdf");
  const wrappedAgain = new ChatUploadError(error, undefined, "report.pdf");
  expect(getChatUploadErrorMessage(error)).toBe(error.message);
  expect(wrappedAgain.message).toBe(error.message);
  expect(error.message).toMatch(/^report\.pdf: Mất kết nối mạng/);
});
