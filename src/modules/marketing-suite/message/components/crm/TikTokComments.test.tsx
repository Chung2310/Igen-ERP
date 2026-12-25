// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TikTokComments } from "./TikTokComments";

vi.mock("../../../shared/services/authService", () => ({ getAccessToken: () => "test" }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const accounts = [{ username: "shop", displayName: "Shop" }];
const row = { _id: "1", videoId: "123", author: "Lan", text: "Giá bao nhiêu?", postedAt: new Date().toISOString(), status: "open" };

it("separates public reply settings and submits the selected comment", async () => {
  const request = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body || "{}"));
    return Response.json({ enabled: body.enabled || false, rows: [url.includes("/reply?")
      ? { ...row, status: "sent", source: "human", reply: body.text } : row] });
  });
  vi.stubGlobal("fetch", request);
  render(<TikTokComments accounts={accounts} canManage />);
  await screen.findByText(row.text);
  fireEvent.click(screen.getByRole("checkbox"));
  await screen.findByRole("checkbox", { checked: true });
  expect(request.mock.calls[1][0]).toContain("/comments/settings?accountId=shop");
  fireEvent.click(screen.getByRole("button", { name: "Trả lời Lan" }));
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "a".repeat(151) } });
  const submit = screen.getByRole("button", { name: "Gửi công khai" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.change(input, { target: { value: "50.000 đồng" } });
  fireEvent.click(submit);
  await screen.findByText("Nhân viên");
  expect(JSON.parse(String(request.mock.calls[2][1].body))).toEqual({ id: "1", text: "50.000 đồng" });
});

it("does not offer public posting to read-only users", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ enabled: false, rows: [row] }));
  render(<TikTokComments accounts={accounts} canManage={false} />);
  await screen.findByText(row.text);
  expect(screen.queryByRole("button", { name: "Trả lời Lan" })).toBeNull();
  expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
});

it("renders illustrated empty states when disconnected or when no comments exist", async () => {
  const disconnected = render(<TikTokComments accounts={[]} canManage />);
  expect(screen.getByText("Vào Tích hợp Marketing để kết nối tài khoản TikTok doanh nghiệp.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Mở Tích hợp Marketing" }).getAttribute("href")).toBe("/tich-hop-marketing");
  expect(disconnected.container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  disconnected.unmount();

  vi.stubGlobal("fetch", async () => Response.json({ enabled: false, rows: [], hasMore: false }));
  const emptyComments = render(<TikTokComments accounts={accounts} canManage />);
  await screen.findByText("Chưa có bình luận mới. Hãy thử bình luận từ tài khoản khác trên video công khai.");
  expect(screen.getByRole("button", { name: "Làm mới bình luận" })).toBeTruthy();
  expect(emptyComments.container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
});
