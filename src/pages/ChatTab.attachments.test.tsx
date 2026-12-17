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
vi.mock("../components/resource/FilePreviewModal", () => ({
  FilePreviewModal: ({ item }: { item: { name?: string } | null }) =>
    item ? <div data-testid="file-preview-modal">{`Preview:${item.name}`}</div> : null,
}));
vi.mock("./Toast", () => ({ toast: { success: vi.fn(), error: mocks.toastError, info: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it.each(["success", "error"])("stages local media and keeps failed files with a reason until retried (%s)", async (mode) => {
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
  const stagedImage = await screen.findByAltText("photo.png");
  expect(stagedImage.getAttribute("src")).toBe("blob:local-image");
  expect(screen.getByText("Đã chọn 1 tệp")).toBeTruthy();
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  const image = await screen.findByAltText("photo.png");
  expect(image.getAttribute("src")).toBe("blob:local-image");
  expect(image.closest(".chat-message-bubble")).toBeNull();
  expect(screen.getByRole("status", { name: "Đang gửi tệp" })).toBeTruthy();
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.send).not.toHaveBeenCalled();
  if (mode === "error") {
    await act(async () => fail(new Error("Mất kết nối")));
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("photo.png: Mất kết nối mạng"));
    expect(screen.getByAltText("photo.png").getAttribute("src")).toBe("blob:local-image");
    expect(screen.getByRole("alert").textContent).toContain("photo.png: Mất kết nối mạng");
    expect(screen.queryByRole("status", { name: "Đang gửi tệp" })).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.upload.mockResolvedValueOnce(attachment);
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  } else {
    await act(async () => finish(attachment));
  }
  await waitFor(() => expect(screen.queryByRole("status", { name: "Đang gửi tệp" })).toBeNull());
  expect(screen.getByAltText("photo.png").getAttribute("src")).toBe(attachment.url);
  expect(mocks.send).toHaveBeenCalledTimes(1);
});

it("retains a failed file beside a successful upload and releases it only when dismissed", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  Element.prototype.scrollIntoView = vi.fn();
  let seq = 0;
  URL.createObjectURL = vi.fn(() => `blob:batch-${++seq}`);
  URL.revokeObjectURL = vi.fn();
  mocks.upload.mockImplementation(async (file: File) => {
    if (file.name === "broken.pdf") throw new Error("Mất kết nối");
    return { url: "https://media/good.pdf", name: file.name, type: file.type, size: file.size };
  });
  mocks.send.mockImplementation(async (_roomId, content, attachments) => ({
    _id: "sent-good", roomId: "room", senderId: "me", senderName: "Me", content, attachments,
    createdAt: new Date().toISOString(), readBy: ["me"],
  }));
  render(<ChatTab />);
  fireEvent.change(await screen.findByLabelText("Chọn các tệp đính kèm"), {
    target: { files: [new File(["bad"], "broken.pdf", { type: "application/pdf" }), new File(["ok"], "good.pdf", { type: "application/pdf" })] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  expect((await screen.findByRole("alert")).textContent).toContain("broken.pdf: Mất kết nối mạng");
  await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
  expect(screen.getByText("broken.pdf")).toBeTruthy();
  expect(screen.getByText("good.pdf")).toBeTruthy();
  const failedPreviewButton = screen.getByRole("button", { name: "Không thể xem trước tệp lỗi broken.pdf" }) as HTMLButtonElement;
  expect(failedPreviewButton.disabled).toBe(true);
  expect(failedPreviewButton.closest("div.grayscale")).toBeTruthy();
  fireEvent.click(failedPreviewButton);
  expect(screen.queryByTestId("file-preview-modal")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Xem trước good.pdf" }));
  expect(screen.getByTestId("file-preview-modal").textContent).toBe("Preview:good.pdf");
  expect(URL.revokeObjectURL).not.toHaveBeenCalledWith("blob:batch-1");
  fireEvent.click(screen.getByRole("button", { name: /^Xóa$/ }));
  expect(screen.queryByText("broken.pdf")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("good.pdf")).toBeTruthy();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:batch-1");
});

it("previews multiple files before sending, allows adding/removing files, and cancels individual uploads after send", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  Element.prototype.scrollIntoView = vi.fn();
  let seq = 0;
  URL.createObjectURL = vi.fn(() => `blob:local-file-${++seq}`);
  URL.revokeObjectURL = vi.fn();

  const resolvers = new Map<string, (value: unknown) => void>();
  mocks.upload.mockImplementation((file: File, options?: { signal?: AbortSignal }) =>
    new Promise((resolve, reject) => {
      resolvers.set(file.name, resolve);
      options?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }),
  );
  mocks.send.mockImplementation(async (_roomId: string, content: string, uploaded: Array<{ url: string; name: string; type: string; size: number }>) => ({
    _id: `sent-${uploaded[0].name}`,
    roomId: "room",
    senderId: "me",
    senderName: "Me",
    content,
    attachments: uploaded,
    createdAt: new Date().toISOString(),
    readBy: ["me"],
  }));

  render(<ChatTab />);
  const input = await screen.findByLabelText("Chọn các tệp đính kèm");
  fireEvent.change(input, {
    target: {
      files: [
        new File(["excel"], "report.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        new File(["pdf"], "proposal.pdf", { type: "application/pdf" }),
      ],
    },
  });

  expect(await screen.findByText("Đã chọn 2 tệp")).toBeTruthy();
  expect(mocks.upload).not.toHaveBeenCalled();

  fireEvent.change(input, {
    target: {
      files: [new File(["img"], "extra.png", { type: "image/png" })],
    },
  });
  expect(screen.getByText("Đã chọn 3 tệp")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Bỏ tệp extra.png" }));
  expect(screen.getByText("Đã chọn 2 tệp")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));

  expect(await screen.findByRole("button", { name: "Hủy tải lên report.xlsx" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Hủy tải lên proposal.pdf" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Hủy tải lên report.xlsx" }));
  await waitFor(() => expect(screen.queryByText("report.xlsx")).toBeNull());
  expect(screen.getByText("proposal.pdf")).toBeTruthy();

  await act(async () => {
    resolvers.get("proposal.pdf")?.({ url: "https://media/proposal.pdf", name: "proposal.pdf", type: "application/pdf", size: 3 });
  });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Hủy tải lên proposal.pdf" })).toBeNull());
  expect(screen.getByText("proposal.pdf")).toBeTruthy();
  expect(mocks.send).toHaveBeenCalledTimes(1);
});

it("stages dropped files instead of inserting file paths into the message input", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:dropped-file");
  URL.revokeObjectURL = vi.fn();

  render(<ChatTab />);
  const textarea = (await screen.findByLabelText("Nhập tin nhắn")) as HTMLTextAreaElement;
  const droppedFile = new File(["pdf"], "dropped-doc.pdf", { type: "application/pdf" });

  fireEvent.dragEnter(textarea, { dataTransfer: { types: ["Files"], files: [droppedFile] } });
  expect(screen.getByText("Thả tệp vào đây để gửi")).toBeTruthy();

  fireEvent.drop(textarea, { dataTransfer: { types: ["Files"], files: [droppedFile] } });
  expect(screen.queryByText("Thả tệp vào đây để gửi")).toBeNull();
  expect(screen.getByText("Đã chọn 1 tệp")).toBeTruthy();
  expect(screen.getByText("dropped-doc.pdf")).toBeTruthy();
  expect(textarea.value).toBe("");
});

it("persists failed attachments in localStorage across reload and allows deleting them", async () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { store.set(key, value); }),
    removeItem: vi.fn((key: string) => { store.delete(key); }),
  });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:persist-failed");
  URL.revokeObjectURL = vi.fn();
  mocks.upload.mockRejectedValueOnce(new Error("Mất kết nối"));

  const firstRender = render(<ChatTab />);
  fireEvent.change(await screen.findByLabelText("Chọn các tệp đính kèm"), {
    target: { files: [new File(["pdf"], "persist-broken.pdf", { type: "application/pdf" })] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  expect((await screen.findByRole("alert")).textContent).toContain("persist-broken.pdf: Mất kết nối mạng");
  expect(store.get("igen_chat_failed_outbox:me")).toContain("persist-broken.pdf");

  firstRender.unmount();

  render(<ChatTab />);
  expect(await screen.findByText("persist-broken.pdf")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("persist-broken.pdf: Mất kết nối mạng");
  expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
  const previewBtn = screen.getByRole("button", { name: "Không thể xem trước tệp lỗi persist-broken.pdf" }) as HTMLButtonElement;
  expect(previewBtn.disabled).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: /^Xóa$/ }));
  expect(screen.queryByText("persist-broken.pdf")).toBeNull();
  expect(store.has("igen_chat_failed_outbox:me")).toBe(false);
});

it("does not display a failed file card when an upload is cancelled externally", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:ext-cancelled");
  URL.revokeObjectURL = vi.fn();
  mocks.upload.mockRejectedValueOnce(new DOMException("Đã hủy tải tệp lên.", "AbortError"));

  render(<ChatTab />);
  fireEvent.change(await screen.findByLabelText("Chọn các tệp đính kèm"), {
    target: { files: [new File(["pdf"], "cancelled.pdf", { type: "application/pdf" })] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));

  await waitFor(() => expect(screen.queryByText("cancelled.pdf")).toBeNull());
  expect(screen.queryByRole("alert")).toBeNull();
  expect(mocks.toastError).not.toHaveBeenCalled();
});
