// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SocialComments } from "./SocialComments";

vi.mock("../../../shared/services/authService", () => ({ getAccessToken: () => "test" }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const facebook = [{ username: "123", displayName: "Cửa hàng" }];
const time = "2026-12-01T10:00:00Z";
const posts = { rows: [{ id: "123_4", text: "Bài đầu tiên", time, count: 1 }] };
const comments = { rows: [{ id: "4_5", text: "Còn hàng?", time, author: "An", proof: "test" }] };

it("shows only confirmed replies under the selected post and preserves failed drafts", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(posts))
    .mockResolvedValueOnce(Response.json(comments))
    .mockResolvedValueOnce(Response.json({}, { status: 502 }))
    .mockResolvedValueOnce(Response.json({ id: "4_6", text: "Còn ạ", own: true, time }))
    .mockResolvedValueOnce(Response.json({ rows: [] }));
  vi.stubGlobal("fetch", fetcher);
  render(<SocialComments facebook={facebook} tiktok={[]} canManage />);
  fireEvent.click(await screen.findByText("Xem 1 bình luận"));
  fireEvent.click(await screen.findByText("Trả lời"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Còn ạ" } });
  fireEvent.click(screen.getByText("Gửi công khai"));
  await screen.findByRole("alert");
  expect(screen.queryByText("Đã trả lời công khai")).toBeNull();
  fireEvent.click(screen.getByText("Gửi công khai"));
  await screen.findByText("Đã trả lời công khai");
  expect(screen.getByText("Còn ạ")).toBeTruthy();
  expect(fetcher.mock.calls[3][0]).toContain("/reply?pageId=123&postId=123_4&commentId=4_5&proof=test");
  expect(JSON.parse(fetcher.mock.calls[3][1].body)).toEqual({ text: "Còn ạ" });
});

it("paginates comments without enabling replies for read-only accounts", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(posts))
    .mockResolvedValueOnce(Response.json({ ...comments, next: "next" }))
    .mockResolvedValueOnce(Response.json({ rows: [{ id: "4_7", text: "Giá?", time }] })));
  render(<SocialComments facebook={facebook} tiktok={[]} canManage={false} />);
  fireEvent.click(await screen.findByText("Xem 1 bình luận"));
  fireEvent.click(await screen.findByText("Xem thêm bình luận"));
  await screen.findByText("Giá?");
  expect(screen.getByText("Còn hàng?")).toBeTruthy();
  expect(screen.queryByText("Trả lời")).toBeNull();
});
