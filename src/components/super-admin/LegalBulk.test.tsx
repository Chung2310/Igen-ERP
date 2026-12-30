// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, it, vi, expect } from "vitest";
import { LegalBulk } from "./LegalBulk";
const request = vi.hoisted(() => vi.fn());
vi.mock("../../services/superAdminRequest", () => ({
  superAdminRequest: request,
}));
afterEach(() => {
  cleanup();
  request.mockReset();
});
const data = {
  totals: { ready: 1, check: 2, blocked: 3, pending: 4 },
  partial: 1,
  recent: [],
  available: [{ id: "sample", mode: "publish", count: 1 }],
};
it("loads batch contents and requires a note and a separate confirmation", async () => {
  request
    .mockResolvedValueOnce(data)
    .mockResolvedValueOnce([
      {
        symbol: "123/QH",
        title: "Thử nghiệm",
        effectiveDate: "2020-01-01",
        sourceUrl: "https://vbpl.vn/doc/123",
      },
    ])
    .mockResolvedValueOnce({ id: "next" })
    .mockResolvedValueOnce({ ...data, available: [] });
  render(<LegalBulk input="" onChange={() => {}} />);
  fireEvent.click(screen.getByText("Thống kê và rà soát hàng loạt"));
  fireEvent.click(await screen.findByText("Duyệt hàng loạt"));
  expect(await screen.findByText("123/QH")).toBeTruthy();
  const button = screen.getByRole("button", { name: /Duyệt hàng loạt · 1/ });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: /Căn cứ/ }), {
    target: { value: "Đã đối chiếu" },
  });
  fireEvent.click(button);
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(await screen.findByRole("button", { name: "Xác nhận" }));
  expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({
    mode: "publish",
    count: 1,
    parent: "sample",
    confirmed: true,
    note: "Đã đối chiếu",
  });
});
it("can retry a failed read", async () => {
  request
    .mockRejectedValueOnce(new Error("Chưa kết nối"))
    .mockResolvedValueOnce(data);
  render(<LegalBulk input="" onChange={() => {}} />);
  const btn = screen.getByText("Thống kê và rà soát hàng loạt");
  fireEvent.click(btn);
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(btn);
  expect(await screen.findByText("Phân loại kho")).toBeTruthy();
});
it("submits targeted official checks without a publication request", async () => {
  request
    .mockResolvedValueOnce(data)
    .mockResolvedValueOnce({ id: "run" })
    .mockResolvedValueOnce(data);
  render(<LegalBulk input="" onChange={() => {}} />);
  fireEvent.click(screen.getByText("Thống kê và rà soát hàng loạt"));
  fireEvent.change(await screen.findByLabelText(/Số hiệu cần tra riêng/), {
    target: { value: "78/2015/QH13 | 70817" },
  });
  fireEvent.click(screen.getByText("Tra theo số hiệu"));
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({
    mode: "official",
    lookup: "78/2015/QH13 | 70817",
  });
});
