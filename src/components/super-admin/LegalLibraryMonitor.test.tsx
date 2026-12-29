// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LegalLibrary } from "./LegalLibrary";

const request = vi.hoisted(() => vi.fn());
vi.mock("../../services/superAdminRequest", () => ({ superAdminRequest: request }));
afterEach(() => { cleanup(); request.mockReset(); vi.useRealTimers(); });
const directory = {
  status: "running", processed: 1200, total: 53204, indexed: 1190, passed: 1100,
  articles: 3000, links: 17, updated: "2026-12-28T22:00:00.000Z",
};
const usage = {
  requests: 8, average: 312, p95: 500, empty: 1, ambiguous: 2, unverified: 1, failed: 1,
  calls: 10, priced: 6, cost: 0.00327,
};

it("pauses and resumes the article index separately from the import", async () => {
  let status = "running";
  request.mockImplementation(async (path: string) => {
    if (path.endsWith("/pause-index")) status = "paused";
    if (path.endsWith("/reindex")) status = "running";
    return { monitor: { directory: { ...directory, status } } };
  });
  render(<LegalLibrary />);
  fireEvent.click(await screen.findByRole("button", { name: "Tạm dừng lập chỉ mục" }));
  fireEvent.click(await screen.findByRole("button", { name: "Tiếp tục lập chỉ mục" }));
  await waitFor(() => expect(status).toBe("running"));
  expect(screen.getByText("1.100/1.190")).toBeTruthy();
  expect(screen.getByText(/Kết quả định tuyến chỉ/)).toBeTruthy();
  for (const action of ["pause-index", "reindex"]) {
    expect(request).toHaveBeenCalledWith("/api/v1/super-admin/legal-library/" + action, expect.objectContaining({ method: "POST" }));
  }
});

it("refreshes while indexing and stops after completion", async () => {
  vi.useFakeTimers();
  let status = "running";
  request.mockImplementation(async () => ({ monitor: { directory: { ...directory, status } } }));
  await act(async () => { render(<LegalLibrary />); });
  status = "completed";
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByText("Lập lại chỉ mục")).toBeTruthy();
  request.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(10000));
  expect(request).not.toHaveBeenCalled();
});

it("distinguishes partial costs, unknown prices and unavailable semantic search", async () => {
  request.mockResolvedValue({ monitor: {
    metrics: { day: "2026-12-29", search: usage, answer: { ...usage, priced: 0, p95: -1 }, month: usage },
    vector: { available: false, backend: "unavailable" },
  } });
  render(<LegalLibrary />);
  expect(await screen.findByText("Hoạt động ngày 29/12/2026")).toBeTruthy();
  expect(screen.getByText(/P95 trên 60 giây/)).toBeTruthy();
  expect(screen.getByText(/Chưa có giá cho 10/)).toBeTruthy();
  expect(screen.getByText(/0,00327 USD · Có giá cho 6\/10/)).toBeTruthy();
  expect(screen.getByText("Chưa đọc được trạng thái.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Lập chỉ mục" })).toBeTruthy();
});
