// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { internalChatService } from "./internalChatService";

vi.mock("./authService", () => ({ getAccessToken: () => "test" }));
afterEach(() => vi.unstubAllGlobals());

it.each([
  [413, null, "Tệp có dung lượng quá lớn"],
  [500, { message: "Upload failed", details: "Unsupported file type" }, "Loại tệp này hiện chưa được hỗ trợ"],
  [500, { details: "File size too large" }, "Tệp có dung lượng quá lớn"],
] as const)("handles upload response %s with the real cause and file name", async (status, body, expected) => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status, json: async () => {
    if (body === null) throw new SyntaxError("Unexpected token <");
    return body;
  } })));
  await expect(internalChatService.uploadAttachment(new File(["x"], "report.pdf"))).rejects.toThrow(`report.pdf: ${expected}`);
});

it("explains a browser network failure", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  await expect(internalChatService.uploadAttachment(new File(["x"], "report.pdf"))).rejects.toThrow("report.pdf: Mất kết nối mạng");
});

it("keeps cancellation separate from an upload failure", async () => {
  const controller = new AbortController();
  controller.abort();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(internalChatService.uploadAttachment(new File(["x"], "report.pdf"), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).not.toHaveBeenCalled();
});
