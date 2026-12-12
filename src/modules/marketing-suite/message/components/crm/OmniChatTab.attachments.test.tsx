// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { OmniChatTab, type PendingChatAttachment } from "./OmniChatTab";

afterEach(cleanup);

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
if (typeof HTMLElement !== "undefined" && !HTMLElement.prototype.scrollTo) {
  HTMLElement.prototype.scrollTo = () => {};
}

const baseCustomer = {
  id: "conv-1",
  name: "Linh",
  avatar: "",
  channel: "zalo" as const,
  accountId: "oa-1",
  lastMessage: "Có em ạ",
  time: "07:10",
  unreadCount: 0,
  isVip: false,
  status: "online" as const,
  tags: [],
};

test("renders attachment toolbar, reply quote bar, copy, and recall actions", () => {
  const onAddAttachments = vi.fn();
  const onRemoveAttachment = vi.fn();
  const onReplyToMessage = vi.fn();
  const onCancelReply = vi.fn();
  const onRecallMessage = vi.fn();
  const pending: PendingChatAttachment[] = [
    { id: "att-1", file: new File(["a"], "photo.png", { type: "image/png" }), kind: "image", previewUrl: "blob:photo" },
    { id: "att-2", file: new File(["b"], "clip.mp4", { type: "video/mp4" }), kind: "video" },
    { id: "att-3", file: new File(["c"], "bao-gia.pdf", { type: "application/pdf" }), kind: "file" },
  ];

  render(
    <OmniChatTab
      inboxCustomers={[baseCustomer]}
      activeCustomer={baseCustomer}
      chatHistory={[
        {
          id: "msg-1",
          providerMessageId: "zalo-mid-1",
          sender: "agent",
          text: "Chào bạn",
          timestamp: new Date("2026-12-12T04:00:00Z"),
        },
      ]}
      chatPagination={{ hasMore: false, loadingMore: false, nextBefore: null, limit: 20 }}
      typeMessage=""
      setTypeMessage={vi.fn()}
      aiWaiting={false}
      aiConfig={{ enabled: false } as any}
      setAIConfig={vi.fn()}
      handleSelectCustomer={vi.fn()}
      handleSendChatMessage={vi.fn()}
      handleLoadOlderMessages={vi.fn()}
      linkedLead={null}
      onCreateLeadFromChat={vi.fn()}
      facebookPages={[]}
      selectedFacebookPageId=""
      selectedZaloAccountId="oa-1"
      selectedTiktokAccountId=""
      setSelectedFacebookPageId={vi.fn()}
      activeChannel="all"
      setActiveChannel={vi.fn()}
      isFbConnected={false}
      isZaloConnected={true}
      isInboxLoading={false}
      pendingAttachments={pending}
      onAddAttachments={onAddAttachments}
      onRemoveAttachment={onRemoveAttachment}
      replyingTo={{ id: "msg-1", messageId: "zalo-mid-1", senderLabel: "Bạn", text: "Chào bạn" }}
      onReplyToMessage={onReplyToMessage}
      onCancelReply={onCancelReply}
      onRecallMessage={onRecallMessage}
    />,
  );

  // 3 toolbar buttons & multi-select file inputs
  expect(screen.getByRole("button", { name: "Gửi ảnh" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Gửi video" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Gửi tệp" })).toBeTruthy();
  const fileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
  expect(fileInputs.length).toBe(3);
  for (const input of fileInputs) expect(input.multiple).toBe(true);

  // Pending attachments + quote bar
  expect(screen.getByAltText("photo.png")).toBeTruthy();
  expect(screen.getByText("clip.mp4")).toBeTruthy();
  expect(screen.getByText("bao-gia.pdf")).toBeTruthy();
  expect(screen.getByText("Trả lời Bạn")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hủy trả lời" }));
  expect(onCancelReply).toHaveBeenCalledTimes(1);

  // Reply quote action on message
  fireEvent.click(screen.getByRole("button", { name: "Trả lời tin nhắn" }));
  expect(onReplyToMessage).toHaveBeenCalledWith(expect.objectContaining({ id: "msg-1", text: "Chào bạn" }));

  // More menu -> Copy & Recall
  fireEvent.click(screen.getByRole("button", { name: "Tùy chọn tin nhắn" }));
  expect(screen.getByRole("menuitem", { name: "Copy tin nhắn" })).toBeTruthy();
  fireEvent.click(screen.getByRole("menuitem", { name: "Thu hồi tin nhắn" }));
  expect(onRecallMessage).toHaveBeenCalledWith(expect.objectContaining({ id: "msg-1" }));

  // Remove attachment
  fireEvent.click(screen.getByRole("button", { name: "Xóa bao-gia.pdf" }));
  expect(onRemoveAttachment).toHaveBeenCalledWith("att-3");
});
