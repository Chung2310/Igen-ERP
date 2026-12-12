// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantMessageActions, AssistantUserMessageActions } from "./AssistantMessageActions";
import { internalChatService } from "../../services/internalChatService";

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

it("triggers regenerate when clicked and respects disabled state", () => {
  const onRegenerate = vi.fn();
  const { rerender } = render(<AssistantMessageActions content="Câu trả lời mẫu" onRegenerate={onRegenerate} />);

  const regenButton = screen.getByRole("button", { name: "Tạo lại câu trả lời" }) as HTMLButtonElement;
  expect(regenButton.disabled).toBe(false);
  fireEvent.click(regenButton);
  expect(onRegenerate).toHaveBeenCalledTimes(1);

  rerender(<AssistantMessageActions content="Câu trả lời mẫu" onRegenerate={onRegenerate} regenerateDisabled />);
  expect((screen.getByRole("button", { name: "Tạo lại câu trả lời" }) as HTMLButtonElement).disabled).toBe(true);
});

it("forwards an AI reply to a selected internal chat room", async () => {
  const getRoomsSpy = vi.spyOn(internalChatService, "getRooms").mockResolvedValue([
    {
      _id: "room-1",
      isGroup: true,
      name: "Phòng Kinh doanh",
      companyCode: "ACME",
      creatorId: "u1",
      members: [
        { userId: { _id: "u1", uid: "u1", displayName: "An", email: "an@example.com", role: "staff" }, role: "admin", joinedAt: "2026-01-01" },
        { userId: { _id: "u2", uid: "u2", displayName: "Bình", email: "binh@example.com", role: "staff" }, role: "member", joinedAt: "2026-01-01" },
      ],
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
    {
      _id: "room-bot",
      isGroup: false,
      isChatbot: true,
      name: "AI Bot",
      companyCode: "ACME",
      creatorId: "u1",
      members: [],
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
  ]);
  const sendMessageSpy = vi.spyOn(internalChatService, "sendMessage").mockResolvedValue({
    _id: "msg-1",
    roomId: "room-1",
    senderId: "u1",
    senderName: "An",
    content: "Báo cáo doanh thu tháng 12",
    readBy: ["u1"],
    createdAt: "2026-12-12T05:00:00Z",
  });

  render(<AssistantMessageActions content="Báo cáo doanh thu tháng 12" currentUserId="u1" />);

  fireEvent.click(screen.getByRole("button", { name: "Gửi sang trò chuyện nội bộ" }));

  expect(await screen.findByText("Phòng Kinh doanh")).toBeTruthy();
  expect(screen.queryByText("AI Bot")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /Phòng Kinh doanh/i }));

  await waitFor(() => {
    expect(sendMessageSpy).toHaveBeenCalledWith("room-1", "Báo cáo doanh thu tháng 12");
  });
  expect(await screen.findByRole("status")).toHaveProperty("textContent", "Đã gửi sang Phòng Kinh doanh.");

  getRoomsSpy.mockRestore();
  sendMessageSpy.mockRestore();
});
