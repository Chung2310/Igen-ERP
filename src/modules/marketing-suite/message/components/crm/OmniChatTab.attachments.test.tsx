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
  status: "open" as const,
  tags: [],
};

test("renders image, video, and file multi-select toolbar above reply input and shows pending attachments", () => {
  const onAddAttachments = vi.fn();
  const onRemoveAttachment = vi.fn();
  const pending: PendingChatAttachment[] = [
    { id: "att-1", file: new File(["a"], "photo.png", { type: "image/png" }), kind: "image", previewUrl: "blob:photo" },
    { id: "att-2", file: new File(["b"], "clip.mp4", { type: "video/mp4" }), kind: "video" },
    { id: "att-3", file: new File(["c"], "bao-gia.pdf", { type: "application/pdf" }), kind: "file" },
  ];

  render(
    <OmniChatTab
      inboxCustomers={[baseCustomer]}
      activeCustomer={baseCustomer}
      chatHistory={[]}
      chatPagination={{ hasMore: false, isLoadingMore: false, total: 0, limit: 20, offset: 0 }}
      typeMessage=""
      setTypeMessage={vi.fn()}
      aiWaiting={false}
      aiConfig={{ enabled: false, prompt: "", autoCreateLead: false } as any}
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
    />,
  );

  // 3 toolbar buttons exist
  expect(screen.getByRole("button", { name: "Gửi ảnh" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Gửi video" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Gửi tệp" })).toBeTruthy();

  // All 3 file inputs support multiple selection
  const fileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
  expect(fileInputs.length).toBe(3);
  for (const input of fileInputs) {
    expect(input.multiple).toBe(true);
  }
  expect(fileInputs[0].accept).toBe("image/*");
  expect(fileInputs[1].accept).toBe("video/*");
  expect(fileInputs[2].accept).toBe("");

  // Pending attachments render and submit button is enabled even with empty text
  expect(screen.getByAltText("photo.png")).toBeTruthy();
  expect(screen.getByText("clip.mp4")).toBeTruthy();
  expect(screen.getByText("bao-gia.pdf")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Gửi tin nhắn" }).hasAttribute("disabled")).toBe(false);

  // Removing an attachment triggers callback
  fireEvent.click(screen.getByRole("button", { name: "Xóa bao-gia.pdf" }));
  expect(onRemoveAttachment).toHaveBeenCalledWith("att-3");
});
