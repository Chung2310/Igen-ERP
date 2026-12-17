// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LegalBackfillPanel } from "./LegalBackfillPanel";

const request = vi.hoisted(() => vi.fn());
vi.mock("../../services/superAdminRequest", () => ({ superAdminRequest: request }));
afterEach(() => { cleanup(); request.mockReset(); });
const progress = { configured: true, scope: "tw", year: 2025, page: 8, offset: 12, pageSize: 50,
  documentsFound: 362, documentsAdded: 100, reviewRequired: 1, missingOriginal: 262, outsideWindow: 0 };

it("resumes a failed import from the displayed checkpoint and blocks a second click", async () => {
  request.mockResolvedValueOnce({ ...progress, status: "failed", lastError: "Kiểm tra khóa." })
    .mockResolvedValue({ ...progress, status: "running" });
  render(<LegalBackfillPanel />);
  expect((await screen.findByRole("alert")).textContent).toBe("Kiểm tra khóa.");
  expect(screen.getByRole("status").textContent).toContain("12/50");
  fireEvent.click(screen.getByRole("button", { name: "Tiếp tục đồng bộ" }));
  const busy = await screen.findByRole("button", { name: "Đang đồng bộ…" });
  expect(busy.hasAttribute("disabled")).toBe(true);
  fireEvent.click(busy);
  expect(request.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
});
it("requires an APIBox key and does not launch on mount", async () => {
  request.mockResolvedValue({ status: "idle", configured: false });
  render(<LegalBackfillPanel />);
  await screen.findByText(/Chưa cấu hình khóa/);
  expect(screen.getByRole("button").hasAttribute("disabled")).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
});
