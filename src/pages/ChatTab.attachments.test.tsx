// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ChatTab from "./ChatTab";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), send: vi.fn(), toastError: vi.fn() }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { uid: "me", displayName: "Me", companyCode: "TEST" } }) }));
vi.mock("../context/ChatUnreadContext", () => ({ useChatUnread: () => ({ markRoomRead: vi.fn() }) }));
vi.mock("../services/authService", () => ({ authService: { getColleagues: async () => [] } }));
vi.mock("../services/socketService", () => ({ socketService: { isConnected: () => false, emit: vi.fn() } }));
vi.mock("../services/internalChatService", () => ({ internalChatService: {
  getRooms: async () => [{ _id: "room", name: "Test room", isGroup: true, members: [{ userId: { uid: "me" }, role: "member" }], updatedAt: "2026-01-01" }],
  getMessages: async () => [], markAsRead: async () => {}, uploadAttachment: mocks.upload, sendMessage: mocks.send,
} }));
vi.mock("../components/resource/FilePreviewModal", () => ({ FilePreviewModal: () => null }));
vi.mock("./Toast", () => ({ toast: { success: vi.fn(), error: mocks.toastError, info: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it.each(["success", "retry"])("shows local media before upload and removes the spinner after sending (%s)", async (mode) => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:local-image");
  URL.revokeObjectURL = vi.fn();
  let finish!: (value: unknown) => void;
  let fail!: (error: Error) => void;
  mocks.upload.mockImplementation(() => new Promise((resolve, reject) => { finish = resolve; fail = reject; }));
  const attachment = { url: "https://media/image.png", name: "photo.png", type: "image/png", size: 100 };
  mocks.send.mockResolvedValue({ _id: "sent", roomId: "room", senderId: "me", senderName: "Me", content: "", attachments: [attachment], createdAt: new Date().toISOString(), readBy: ["me"] });
  render(<ChatTab />);
  const input = await screen.findByLabelText("Chọn các tệp đính kèm");
  fireEvent.change(input, { target: { files: [new File(["image"], "photo.png", { type: "image/png" })] } });
  const image = await screen.findByAltText("photo.png");
  expect(image.getAttribute("src")).toBe("blob:local-image");
  expect(image.closest(".chat-message-bubble")).toBeNull();
  expect(screen.getByRole("status", { name: "Đang gửi tệp" })).toBeTruthy();
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.send).not.toHaveBeenCalled();
  if (mode === "retry") {
    await act(async () => fail(new Error("Mất kết nối")));
    expect(screen.getByRole("alert").textContent).toContain("photo.png: Mất kết nối mạng");
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("photo.png: Mất kết nối mạng"));
    expect(screen.getByAltText("photo.png").getAttribute("src")).toBe("blob:local-image");
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(screen.getByRole("status", { name: "Đang gửi tệp" })).toBeTruthy();
  }
  await act(async () => finish(attachment));
  await waitFor(() => expect(screen.queryByRole("status", { name: "Đang gửi tệp" })).toBeNull());
  expect(screen.getByAltText("photo.png").getAttribute("src")).toBe(attachment.url);
  expect(mocks.send).toHaveBeenCalledTimes(1);
});
