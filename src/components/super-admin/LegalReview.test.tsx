// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LegalReview } from "./LegalReview";
const request = vi.hoisted(() => vi.fn());
vi.mock("../../services/superAdminRequest", () => ({
  superAdminRequest: request,
}));
afterEach(() => {
  cleanup();
  request.mockReset();
});
const doc = {
  id: "legacy:110",
  title: "Văn bản kiểm thử",
  symbol: "11/2020/QH14",
  status: "review",
  issuingAuthority: "Quốc hội",
  issueDate: "2020-01-01",
  revision: 0,
  chunks: [{ article: "Điều 1", text: "Đoạn gốc để đối chiếu" }],
};
it("searches by symbol and requires explicit confirmation before posting a decision", async () => {
  request
    .mockResolvedValueOnce({ items: [doc] })
    .mockResolvedValueOnce(doc)
    .mockResolvedValueOnce({ ...doc, status: "rejected" });
  render(<LegalReview />);
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: doc.symbol },
  });
  fireEvent.click(screen.getByRole("button", { name: "Xem danh sách" }));
  fireEvent.click(
    await screen.findByRole("button", { name: /Văn bản kiểm thử/ }),
  );
  expect(await screen.findByText(/Đoạn gốc/)).toBeTruthy();
  expect(request.mock.calls[0][0]).toContain("symbol=11%2F2020%2FQH14");
  expect(
    (
      screen.getByRole("button", {
        name: "Công bố vào Hỏi đáp",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Từ chối công bố" }));
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Không đủ căn cứ" },
  });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Từ chối công bố" }));
  expect(await screen.findByText(/Đã từ chối/)).toBeTruthy();
  expect(JSON.parse(request.mock.calls[2][1].body)).toMatchObject({
    note: "Không đủ căn cứ",
    revision: 0,
    status: "rejected",
    confirmed: true,
  });
});
it("shows a failed lookup and permits retry after an empty result", async () => {
  request
    .mockRejectedValueOnce(new Error("Mất kết nối"))
    .mockResolvedValueOnce({ items: [] });
  render(<LegalReview />);
  const load = screen.getByRole("button", { name: "Xem danh sách" });
  fireEvent.click(load);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Mất kết nối",
  );
  fireEvent.click(load);
  expect(await screen.findByText(/Không còn văn bản/)).toBeTruthy();
});
