// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResourceItem } from "../../types";
import { FilePreviewModal } from "./FilePreviewModal";

vi.mock("../../pages/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const zipItem: ResourceItem = {
  _id: "res-1",
  companyCode: "IGEN",
  section: "local",
  type: "file",
  name: "Claude-Plugins-for-Finance-Guide-v2.0-brand.zip",
  parentId: null,
  fileUrl: "https://cdn.example.com/files/guide.zip",
  mimeType: "application/zip",
  size: 6_606_028,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const originalFetch = globalThis.fetch;
const originalCreateObjectURL = window.URL.createObjectURL;
const originalRevokeObjectURL = window.URL.revokeObjectURL;

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.URL.createObjectURL = originalCreateObjectURL;
  window.URL.revokeObjectURL = originalRevokeObjectURL;
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(globalThis, "localStorage", {
    value: { getItem: vi.fn(() => "test-token") },
    configurable: true,
  });
});

describe("FilePreviewModal unsupported file fallback", () => {
  it("shows a Vietnamese archive message and download button instead of Google Docs iframe even when hideDownload is true", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(["zip-content"], { type: "application/zip" })),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    window.URL.createObjectURL = vi.fn(() => "blob:zip-url");
    window.URL.revokeObjectURL = vi.fn();

    const { container } = render(
      <FilePreviewModal item={zipItem} onClose={vi.fn()} hideDownload={true} hideShare={true} />,
    );

    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByText("Không thể xem trước tệp này")).toBeTruthy();
    expect(screen.getByText(/Trình duyệt không hỗ trợ xem trực tiếp tệp nén/)).toBeTruthy();
    expect(screen.getByText("ZIP")).toBeTruthy();

    const downloadBtn = screen.getByRole("button", { name: "Tải tệp về" });
    fireEvent.click(downloadBtn);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/media/download?url="),
        expect.any(Object),
      ),
    );
  });

  it("shows a clear Vietnamese message for non-archive unsupported files", () => {
    const binItem: ResourceItem = {
      ...zipItem,
      _id: "res-2",
      name: "installer.dmg",
      mimeType: "application/octet-stream",
    };

    const { container } = render(
      <FilePreviewModal item={binItem} onClose={vi.fn()} hideDownload={true} hideShare={true} />,
    );

    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByText("Không thể xem trước tệp này")).toBeTruthy();
    expect(screen.getByText(/Định dạng tệp này chưa được hỗ trợ xem trực tiếp/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tải tệp về" })).toBeTruthy();
  });

  it("does not render the raw mimeType and size subtitle row in the modal header", () => {
    const docxItem: ResourceItem = {
      ...zipItem,
      _id: "res-3",
      name: "Hop_dong_iGen_ERP.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      size: 27_648,
    };

    render(<FilePreviewModal item={docxItem} onClose={vi.fn()} />);

    expect(screen.getByText("Hop_dong_iGen_ERP.docx")).toBeTruthy();
    expect(screen.queryByText(/wordprocessingml/)).toBeNull();
    expect(screen.queryByText(/27 KB/)).toBeNull();
  });

  it("supports zooming in, zooming out, resetting, and showing download for images when allowed", () => {
    const imgItem: ResourceItem = {
      ...zipItem,
      _id: "res-4",
      name: "Screenshot.png",
      fileUrl: "https://cdn.example.com/files/screenshot.png",
      mimeType: "image/png",
      size: 328_000,
    };

    render(<FilePreviewModal item={imgItem} onClose={vi.fn()} />);

    const resetBtn = screen.getByRole("button", { name: "Đặt lại tỷ lệ 100%" });
    expect(resetBtn.textContent).toBe("100%");
    expect(screen.getByRole("button", { name: "Tải ảnh xuống" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Phóng to ảnh" }));
    expect(resetBtn.textContent).toBe("125%");

    fireEvent.click(screen.getByRole("button", { name: "Thu nhỏ ảnh" }));
    fireEvent.click(screen.getByRole("button", { name: "Thu nhỏ ảnh" }));
    expect(resetBtn.textContent).toBe("75%");

    fireEvent.click(resetBtn);
    expect(resetBtn.textContent).toBe("100%");
  });

  it("hides the image download button when hideDownload is true", () => {
    const imgItem: ResourceItem = {
      ...zipItem,
      _id: "res-5",
      name: "Restricted.png",
      fileUrl: "https://cdn.example.com/files/restricted.png",
      mimeType: "image/png",
    };

    render(<FilePreviewModal item={imgItem} onClose={vi.fn()} hideDownload={true} />);

    expect(screen.getByRole("button", { name: "Phóng to ảnh" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tải ảnh xuống" })).toBeNull();
  });

  it("shows the link URL and open action without the iframe security warning notice", () => {
    const linkItem: ResourceItem = {
      ...zipItem,
      _id: "res-6",
      type: "file",
      name: "test",
      fileUrl: "https://staging-erp.igentechnology.net/kho-san-pham?sub=du-bao",
      mimeType: "text/html",
    };

    render(<FilePreviewModal item={linkItem} onClose={vi.fn()} hideShare={true} />);

    expect(screen.queryByText("Không thể hiển thị liên kết trực tiếp")).toBeNull();
    expect(screen.queryByText(/chính sách bảo mật chống Clickjacking/i)).toBeNull();
    expect(screen.getByText("https://staging-erp.igentechnology.net/kho-san-pham?sub=du-bao")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Mở trong tab mới/i })).toBeTruthy();
  });
});
