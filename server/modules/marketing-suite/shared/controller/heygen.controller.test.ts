import { expect, it, vi } from "vitest";

vi.mock("../service/heygen.service", () => {
  class HeyGenApiError extends Error {
    constructor(message: string, public statusCode: number) { super(message); }
  }
  return { HeyGenApiError, heygenService: { getLibrary: vi.fn() } };
});

import { heygenController } from "./heygen.controller";
import { HeyGenApiError, heygenService } from "../service/heygen.service";

it("does not report a rejected HeyGen key as an expired ERP session", async () => {
  vi.mocked(heygenService.getLibrary).mockRejectedValueOnce(new HeyGenApiError("HeyGen credential rejected", 401));
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  await heygenController.getLibrary({ user: { id: "user-1" }, query: {} } as any, { status } as any);
  expect(status).toHaveBeenCalledWith(502);
  expect(json).toHaveBeenCalledWith(expect.objectContaining({
    status: "error",
    message: "HeyGen từ chối API Key. Vui lòng kiểm tra hoặc cập nhật key trong Cấu hình tích hợp.",
  }));
});
