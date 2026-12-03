import { describe, expect, it } from "vitest";
import { userMessage } from "./user-message";
import { publicErrorMessage } from "../../../server/modules/quotation/public-errors";

describe("quotation human-friendly error messages", () => {
  it("replaces generic 'Yêu cầu không thể xử lý.' with clear reason based on status without leaking HTTP codes", () => {
    const cases: Array<[number, RegExp]> = [
      [429, /quá nhiều yêu cầu|đang bận/i],
      [502, /máy chủ đang bận|tạm thời gián đoạn/i],
      [503, /máy chủ đang bận|tạm thời gián đoạn/i],
      [504, /quá thời gian chờ/i],
      [408, /quá thời gian chờ/i],
      [401, /phiên đăng nhập/i],
      [403, /không có quyền/i],
      [404, /không còn tồn tại/i],
      [422, /chưa đủ hợp lệ/i],
    ];

    for (const [status, pattern] of cases) {
      const err = Object.assign(new Error("Yêu cầu không thể xử lý."), { status });
      const fe = userMessage(err);
      const be = publicErrorMessage(Object.assign(new Error("Yêu cầu không thể xử lý."), { statusCode: status }));

      for (const msg of [fe, be]) {
        expect(msg).not.toBe("Yêu cầu không thể xử lý.");
        expect(msg).toMatch(pattern);
        expect(msg).not.toMatch(/\b\d{3}\b|http|openrouter|json|api/i);
      }
    }
  });

  it("explains OpenRouter / AI provider busy or overloaded failures clearly without technical jargon", () => {
    const busyInputs = [
      "OpenRouter returned HTTP 429: Too Many Requests",
      "Dịch vụ AI tạm thời không khả dụng (HTTP 503).",
      "Provider overloaded (502 Bad Gateway)",
      Object.assign(new Error("OpenRouter error"), { status: 503 }),
    ];

    for (const input of busyInputs) {
      const fe = userMessage(input);
      const be = publicErrorMessage(input);
      for (const msg of [fe, be]) {
        expect(msg).toContain("Hệ thống AI hiện đang bận hoặc quá tải");
        expect(msg).not.toMatch(/openrouter|http|\b\d{3}\b|provider|gateway/i);
      }
    }
  });

  it("explains timeout and network failures in plain Vietnamese", () => {
    expect(userMessage("Request timed out")).toContain("lâu hơn dự kiến");
    expect(userMessage("Failed to fetch")).toContain("Không thể kết nối tới máy chủ");
    expect(publicErrorMessage("ECONNRESET")).toContain("Không thể kết nối tới máy chủ");
  });

  it("preserves clear Vietnamese business messages intact", () => {
    const businessMsg = "Bảng giá chưa có sản phẩm đang áp dụng.";
    expect(userMessage(businessMsg)).toBe(businessMsg);
    expect(publicErrorMessage(businessMsg)).toBe(businessMsg);
  });
});
