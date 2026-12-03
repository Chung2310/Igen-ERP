// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatAttachment } from "../../services/internalChatService";
import { FilePreviewModal } from "../resource/FilePreviewModal";
import { toPreviewResourceItem } from "./chatAttachmentPreview";

vi.mock("../../pages/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("../resource/ExcelPreview", () => ({
  ExcelPreview: ({ fileName }: { fileName: string }) => (
    <div data-testid="excel-preview">Excel preview: {fileName}</div>
  ),
}));

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(globalThis, "localStorage", {
    value: { getItem: vi.fn(() => "test-token") },
    configurable: true,
  });
});

describe("chatAttachmentPreview", () => {
  it("returns null when attachment is null or missing url", () => {
    expect(toPreviewResourceItem(null)).toBeNull();
    expect(toPreviewResourceItem({ url: "", name: "empty.xlsx", type: "" })).toBeNull();
  });

  it("maps a chat Excel attachment and renders ExcelPreview inside FilePreviewModal", async () => {
    const attachment: ChatAttachment = {
      url: "https://res.cloudinary.com/demo/raw/upload/Example-Cap-Table.xlsx",
      name: "Example-Cap-Table.xlsx",
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: 18_022,
      uploadToken: "tok-excel-1",
    };

    const item = toPreviewResourceItem(attachment);
    expect(item).toMatchObject({
      _id: "tok-excel-1",
      name: "Example-Cap-Table.xlsx",
      fileUrl: attachment.url,
      mimeType: attachment.type,
      size: 18_022,
    });

    render(<FilePreviewModal item={item} onClose={vi.fn()} hideShare />);

    expect(screen.getByText("Example-Cap-Table.xlsx")).toBeTruthy();
    expect(screen.queryByText(/spreadsheetml/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Chia sẻ" })).toBeNull();
    expect(screen.getByRole("button", { name: "Tải xuống" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Đóng" })).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByTestId("excel-preview").textContent).toContain("Example-Cap-Table.xlsx");
    });
  });

  it("maps a chat PDF attachment and renders the PDF preview iframe", () => {
    const attachment: ChatAttachment = {
      url: "https://res.cloudinary.com/demo/raw/upload/bao-gia.pdf",
      name: "bao-gia.pdf",
      type: "application/pdf",
      size: 51_200,
    };

    const { container } = render(
      <FilePreviewModal item={toPreviewResourceItem(attachment)} onClose={vi.fn()} hideShare />,
    );

    const iframe = container.querySelector("iframe");
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("src")).toContain(encodeURIComponent(attachment.url));
  });
});
