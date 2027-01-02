// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SocialComments } from "./SocialComments";

vi.mock("../../../shared/services/authService", () => ({ getAccessToken: () => "test" }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const facebook = [{ username: "123", displayName: "Cửa hàng" }];
const time = "2026-12-01T10:00:00Z";
const posts = { rows: [{ id: "123_4", text: "Bài đầu tiên", time, count: 1, proof: "post" }] };
const comments = { rows: [{ id: "4_5", text: "Còn hàng?", time, author: "An", proof: "test" }] };

it("posts a new comment, shows it once and allows replying", async () => {
  const entry = { id: "4_8", text: "Hàng mới", time, own: true, proof: "comment" };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(posts))
    .mockResolvedValueOnce(Response.json({ rows: [] }))
    .mockResolvedValueOnce(Response.json(entry));
  vi.stubGlobal("fetch", fetcher);
  render(<SocialComments facebook={facebook} tiktok={[]} canManage />);
  await screen.findByText("Chưa có bình luận.");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " Hàng mới " } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi công khai" }));
  await screen.findByText("Đã bình luận công khai");
  expect(fetcher.mock.calls[2][0]).toBe("/api/v1/facebook/comments?pageId=123&postId=123_4&proof=post");
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ text: "Hàng mới" });
  expect(screen.getByText("2 bình luận")).toBeTruthy();
  expect(screen.getAllByText("Hàng mới")).toHaveLength(1);
  fireEvent.click(screen.getByText("Trả lời"));
  expect(screen.getByLabelText(/Trả lời công khai/)).toBeTruthy();
});

it("shows only confirmed replies under the selected post and preserves failed drafts", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(posts))
    .mockResolvedValueOnce(Response.json(comments))
    .mockResolvedValueOnce(Response.json({}, { status: 502 }))
    .mockResolvedValueOnce(Response.json({ id: "4_6", text: "Còn ạ", own: true, time }))
    .mockResolvedValueOnce(Response.json({ rows: [] }));
  vi.stubGlobal("fetch", fetcher);
  render(<SocialComments facebook={facebook} tiktok={[]} canManage />);
  await screen.findByText("Còn hàng?");
  fireEvent.click(await screen.findByText("Trả lời"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Còn ạ" } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi công khai" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("Đã trả lời công khai")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Gửi công khai" }));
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
  await screen.findByText("Còn hàng?");
  fireEvent.click(await screen.findByText("Xem thêm bình luận"));
  await screen.findByText("Giá?");
  expect(screen.getByText("Còn hàng?")).toBeTruthy();
  expect(screen.queryByText("Trả lời")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("replaces each page of posts and resets the cursor when filtering by date", async () => {
  const first = { ...posts, next: "a+b" };
  const last = { rows: [{ ...posts.rows[0], id: "123_5", text: "Bài cũ" }] };
  const fetcher = vi.fn();
  for (const batch of [first, last, first, last, { rows: [] }]) fetcher.mockResolvedValueOnce(Response.json(batch));
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => url.includes("postId=")
    ? Promise.resolve(Response.json({ rows: [] })) : fetcher(url, init));
  render(<SocialComments facebook={facebook} tiktok={[]} canManage />);
  fireEvent.click(await screen.findByText("Trang sau"));
  await screen.findAllByText("Bài cũ");
  expect(screen.queryByText("Bài đầu tiên")).toBeNull();
  expect(fetcher.mock.calls[1][0]).toContain("after=a%2Bb");
  fireEvent.click(screen.getByText("Trang trước"));
  await screen.findAllByText("Bài đầu tiên");
  expect(fetcher.mock.calls[2][0]).toEqual(fetcher.mock.calls[0][0]);
  fireEvent.click(screen.getByText("Trang sau"));
  await screen.findByText("Trang 2");
  fireEvent.click(screen.getByText("Hôm nay"));
  await screen.findByText(/Không có bài viết/);
  const params = new URL(fetcher.mock.calls[4][0], "https://example.org").searchParams;
  expect(params.has("after")).toBe(false);
  expect(params.get("from")).toBeTruthy();
  expect(params.get("from")).toBe(params.get("to"));
  expect(screen.queryByText("Cập nhật bài viết")).toBeNull();
});

it("keeps the date filter when paging through TikTok comments", async () => {
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ rows: [], hasMore: true }));
  vi.stubGlobal("fetch", fetcher);
  render(<SocialComments facebook={[]} tiktok={[{ username: "shop", displayName: "Shop" }]} canManage={false} />);
  fireEvent.click(screen.getByText("Hôm nay"));
  fireEvent.click(await screen.findByText("Trang sau"));
  await screen.findByText("2");
  const params = new URL(fetcher.mock.calls.at(-1)![0], "https://example.org").searchParams;
  expect(params.get("page")).toBe("1");
  expect(params.get("from")).toBeTruthy();
  expect(params.get("to")).toBe(params.get("from"));
  fireEvent.click(screen.getByText("Tất cả"));
  await screen.findByText("1");
  expect(fetcher.mock.calls.at(-1)![0]).toMatch(/accountId=shop&page=0$/);
});
