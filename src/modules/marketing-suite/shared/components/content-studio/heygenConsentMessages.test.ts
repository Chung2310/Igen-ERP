import { describe, expect, it } from "vitest";
import { localizeHeyGenConsentMessage } from "./heygenConsentMessages";

describe("localizeHeyGenConsentMessage", () => {
  it.each([
    ["Please follow the consent script and read it clearly.", "Video xác nhận chưa đạt yêu cầu."],
    ["No face detected in consent footage", "Không nhận diện được khuôn mặt"],
    ["Footage does not match consent", "không khớp người"],
    ["Consent video missing audio", "Không nghe rõ tiếng"],
    ["Code incorrect or not detected in consent footage", "Mã xác nhận chưa đúng"],
    ["Consent video duration is too long", "Video xác nhận quá dài"],
    ["Instant avatar consent identity match failed", "không khớp người"],
    ["API Error: Consent video empty video stream", "không có hình ảnh hợp lệ"],
    ["Video format not supported", "Định dạng video chưa được hỗ trợ"],
    ["Multiple scenes detected", "Video có cảnh cắt hoặc chuyển cảnh"],
    ["HTTP download failed", "HeyGen không tải được video xác nhận"],
    ["Audio is too short or corrupted", "Âm thanh trong video xác nhận quá ngắn"],
    ["Multiple failed attempts", "Bạn đã thử xác thực nhiều lần"],
    ["Workflow Internal Error", "HeyGen gặp lỗi"],
  ])("translates the provider message: %s", (source, expectedText) => {
    expect(localizeHeyGenConsentMessage(source)).toContain(expectedText);
  });

  it("uses a Vietnamese fallback for an unknown English provider error", () => {
    expect(localizeHeyGenConsentMessage("Unrecognized consent error"))
      .toBe("Không thể xác thực video consent. Vui lòng kiểm tra lại hình ảnh, âm thanh và kịch bản rồi thử lại.");
  });
});
