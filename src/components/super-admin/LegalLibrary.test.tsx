// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LegalLibrary } from "./LegalLibrary";

const request = vi.hoisted(() => vi.fn());
vi.mock("../../services/superAdminRequest", () => ({ superAdminRequest: request }));
afterEach(() => { cleanup(); request.mockReset(); });
const initial = { seed: { page: 0, status: "idle", documents: 0, chunks: 0 }, daily: { pending: 0, history: [], enabled: true, configured: true } };

it("uploads only a requested range, then starts import", async () => {
  request.mockResolvedValueOnce(initial).mockResolvedValueOnce([{ index: 8, offset: 100, length: 42 }])
    .mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValue(initial);
  render(<LegalLibrary />);
  const slice = vi.fn(() => new Blob());
  fireEvent.change(await screen.findByLabelText(/Chọn Igen/), { target: { files: [{ size: 1818441175, slice }] } });
  fireEvent.click(screen.getByText("Tải lên và nhập dữ liệu"));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringMatching(/library\/import$/), expect.objectContaining({ method: "POST" })));
  expect(slice).toHaveBeenCalledWith(100, 142);
  expect(request.mock.calls[2][0]).toMatch(/upload\/8$/);
});

it("allows retry without selecting a file after upload", async () => {
  request.mockResolvedValue({ ...initial, seed: { ...initial.seed, status: "failed", available: true } });
  render(<LegalLibrary />);
  expect(await screen.findByText("Tiếp tục nhập")).toBeTruthy();
  expect(screen.queryByLabelText(/Chọn Igen/)).toBeNull();
});

it("pauses and resumes a running import without uploading again", async () => {
  const state = (status: string) => ({ ...initial, seed: { ...initial.seed, status, available: true } });
  request.mockImplementation(async (path: string) => {
    if (path.endsWith("/pause")) { paused = true; return {}; }
    return state(paused ? "paused" : "running");
  });
  let paused = false;
  render(<LegalLibrary />);
  fireEvent.click(await screen.findByRole("button", { name: "Tạm dừng nhập" }));
  fireEvent.click(await screen.findByRole("button", { name: "Tiếp tục nhập" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringMatching(/library\/import$/), expect.objectContaining({ method: "POST" })));
  expect(screen.queryByLabelText(/Chọn Igen/)).toBeNull();
});
