// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantMessageActions, AssistantUserMessageActions } from "./AssistantMessageActions";

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const originalShare = Object.getOwnPropertyDescriptor(navigator, "share");
const originalCanShare = Object.getOwnPropertyDescriptor(navigator, "canShare");
const originalClipboardItem = Object.getOwnPropertyDescriptor(globalThis, "ClipboardItem");

afterEach(() => {
  cleanup();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  if (originalShare) Object.defineProperty(navigator, "share", originalShare);
  else Reflect.deleteProperty(navigator, "share");
  if (originalCanShare) Object.defineProperty(navigator, "canShare", originalCanShare);
  else Reflect.deleteProperty(navigator, "canShare");
  if (originalClipboardItem) Object.defineProperty(globalThis, "ClipboardItem", originalClipboardItem);
  else Reflect.deleteProperty(globalThis, "ClipboardItem");
});

function setup(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  render(<AssistantMessageActions content={"Kết quả\n\n| Tên | Giá trị |\n| --- | --- |\n| An | 12 |\n\nBạn muốn bổ sung không?"} />);
}

it("copies the complete AI reply", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  setup(writeText);
  fireEvent.click(screen.getByRole("button", { name: "Sao chép câu trả lời" }));
  expect(await screen.findByRole("status")).toHaveProperty("textContent", "Đã sao chép câu trả lời.");
  expect(writeText).toHaveBeenCalledWith("Kết quả\n\n| Tên | Giá trị |\n| --- | --- |\n| An | 12 |\n\nBạn muốn bổ sung không?");
});

it("reports denied clipboard access next to the action", async () => {
  setup(vi.fn().mockRejectedValue(new Error("Permission denied")));
  fireEvent.click(screen.getByRole("button", { name: "Sao chép câu trả lời" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Không thể sao chép câu trả lời. Vui lòng thử lại.");
});

it("shares the complete reply using the native share sheet", async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "share", { configurable: true, value: share });
  setup(vi.fn());

  fireEvent.click(screen.getByRole("button", { name: "Chia sẻ câu trả lời" }));

  expect(await screen.findByRole("status")).toHaveProperty("textContent", "Đã chia sẻ câu trả lời.");
  expect(share).toHaveBeenCalledWith({ text: "Kết quả\n\n| Tên | Giá trị |\n| --- | --- |\n| An | 12 |\n\nBạn muốn bổ sung không?" });
});

it("copies the reply as a sharing fallback when native sharing is unavailable", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  setup(writeText);

  fireEvent.click(screen.getByRole("button", { name: "Chia sẻ câu trả lời" }));

  expect(await screen.findByRole("status")).toHaveProperty("textContent", "Đã sao chép câu trả lời để bạn dán chia sẻ.");
  expect(writeText).toHaveBeenCalledWith("Kết quả\n\n| Tên | Giá trị |\n| --- | --- |\n| An | 12 |\n\nBạn muốn bổ sung không?");
});

it("copies an attached file together with the request when the clipboard supports its type", async () => {
  const write = vi.fn().mockResolvedValue(undefined);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write, writeText } });
  class ClipboardItemFixture {
    static supports = vi.fn(() => true);
    constructor(public readonly data: Record<string, Blob>) {}
  }
  Object.defineProperty(globalThis, "ClipboardItem", { configurable: true, value: ClipboardItemFixture });
  const file = new File(["image bytes"], "student.png", { type: "image/png" });
  render(<AssistantUserMessageActions content="Tạo học viên" onEdit={vi.fn()} getAttachments={async () => [file]} />);

  fireEvent.click(screen.getByRole("button", { name: "Sao chép yêu cầu" }));

  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  const item = write.mock.calls[0][0][0] as ClipboardItemFixture;
  expect(item.data["image/png"]).toBe(file);
  expect(await item.data["text/plain"].text()).toBe("Tạo học viên");
  expect(writeText).not.toHaveBeenCalled();
});

it("explains when the clipboard can copy only the request text", async () => {
  const write = vi.fn().mockResolvedValue(undefined);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write, writeText } });
  class ClipboardItemFixture {
    static supports = vi.fn(() => false);
    constructor(_data: Record<string, Blob>) {}
  }
  Object.defineProperty(globalThis, "ClipboardItem", { configurable: true, value: ClipboardItemFixture });
  render(<AssistantUserMessageActions content="Tạo học viên" onEdit={vi.fn()} getAttachments={async () => [new File(["data"], "student.pdf", { type: "application/pdf" })]} />);

  fireEvent.click(screen.getByRole("button", { name: "Sao chép yêu cầu" }));

  expect(await screen.findByRole("status")).toHaveProperty("textContent", "Đã sao chép phần chữ. Trình duyệt chưa hỗ trợ chép kèm tệp; dùng nút Sửa yêu cầu để giữ tệp.");
  expect(writeText).toHaveBeenCalledWith("Tạo học viên");
  expect(write).not.toHaveBeenCalled();
});
