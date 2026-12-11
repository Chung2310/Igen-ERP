// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { InBodyScanModal, parseDetectedInbodyIdentifier } from "./InBodyPage";
import type { GymApi } from "./api";

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

const mockApi = {
  request: vi.fn(),
  save: vi.fn(),
} as unknown as GymApi;

describe("InBodyScanModal uploaded file preview", () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  beforeEach(() => {
    vi.clearAllMocks();
    let seq = 0;
    URL.createObjectURL = vi.fn(() => `blob:inbody-preview-${++seq}`);
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    cleanup();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("hides the upload dropzone after selecting a file, shows filename once with inline preview, and restores dropzone when closed", () => {
    render(
      <InBodyScanModal
        api={mockApi}
        customers={[]}
        fixedCustomerId=""
        onClose={vi.fn()}
        onSaved={vi.fn()}
        onOpenFullEditor={vi.fn()}
      />,
    );

    expect(screen.getByText("Kéo thả ảnh hoặc PDF phiếu InBody vào đây")).toBeTruthy();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(["%PDF-1.4"], "InBody 2.pdf", { type: "application/pdf" });

    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    // Upload dropzone is hidden while a file is loaded
    expect(screen.queryByText("Kéo thả ảnh hoặc PDF phiếu InBody vào đây")).toBeNull();

    // Filename appears only once and preview iframe is immediately displayed
    expect(screen.getAllByText("InBody 2.pdf")).toHaveLength(1);
    const previewRegion = screen.getByRole("region", { name: "Xem trước tệp phiếu InBody đã tải lên" });
    const iframe = previewRegion.querySelector("iframe");
    expect(iframe).toBeTruthy();
    expect(iframe!.getAttribute("src")).toBe("blob:inbody-preview-1");
    expect(screen.getByRole("link", { name: "Mở tab mới" }).getAttribute("href")).toBe("blob:inbody-preview-1");

    // Closing/removing the file restores the upload dropzone
    fireEvent.click(screen.getByRole("button", { name: "Bỏ tệp InBody 2.pdf" }));
    expect(screen.queryByText("InBody 2.pdf")).toBeNull();
    expect(screen.getByText("Kéo thả ảnh hoặc PDF phiếu InBody vào đây")).toBeTruthy();
  });

  it("supports switching between multiple uploaded files via tabs and removing each one", () => {
    render(
      <InBodyScanModal
        api={mockApi}
        customers={[]}
        fixedCustomerId=""
        onClose={vi.fn()}
        onSaved={vi.fn()}
        onOpenFullEditor={vi.fn()}
      />,
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(["%PDF-1.4"], "InBody 2.pdf", { type: "application/pdf" });
    const imgFile = new File(["png-bytes"], "inbody-photo.png", { type: "image/png" });

    fireEvent.change(fileInput, { target: { files: [pdfFile, imgFile] } });

    expect(screen.getAllByText("InBody 2.pdf")).toHaveLength(1);
    expect(screen.getAllByText("inbody-photo.png")).toHaveLength(1);

    // Switch tab to image
    fireEvent.click(screen.getByRole("tab", { name: "inbody-photo.png" }));
    const previewRegion = screen.getByRole("region", { name: "Xem trước tệp phiếu InBody đã tải lên" });
    const img = previewRegion.querySelector('img[alt="inbody-photo.png"]');
    expect(img).toBeTruthy();
    expect(img!.getAttribute("src")).toBe("blob:inbody-preview-2");
  });

  it("shows the laser scan overlay directly on the uploaded sheet while scanning", async () => {
    (mockApi.request as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise(() => {}));

    render(
      <InBodyScanModal
        api={mockApi}
        customers={[]}
        fixedCustomerId=""
        onClose={vi.fn()}
        onSaved={vi.fn()}
        onOpenFullEditor={vi.fn()}
      />,
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(["%PDF-1.4"], "InBody 2.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    fireEvent.click(screen.getByRole("button", { name: "Quét InBody" }));

    expect(await screen.findByTestId("inbody-scan-laser-overlay")).toBeTruthy();
    expect(screen.queryByTestId("inbody-scan-progress")).toBeNull();
  });

  it("classifies scanned InBody identifier into phone, email, or name instead of putting phone numbers in fullName", () => {
    expect(parseDetectedInbodyIdentifier("0815971508")).toEqual({ fullName: "", phone: "0815971508", email: "" });
    expect(parseDetectedInbodyIdentifier("+84 815 971 508")).toEqual({ fullName: "", phone: "0815971508", email: "" });
    expect(parseDetectedInbodyIdentifier("khach@example.com")).toEqual({ fullName: "", phone: "", email: "khach@example.com" });
    expect(parseDetectedInbodyIdentifier("KH00123")).toEqual({ fullName: "", phone: "", email: "" });
    expect(parseDetectedInbodyIdentifier("Nguyễn Văn A - 0912 345 678")).toEqual({ fullName: "Nguyễn Văn A", phone: "0912345678", email: "" });
    expect(parseDetectedInbodyIdentifier("Nguyễn Hoàng Nam")).toEqual({ fullName: "Nguyễn Hoàng Nam", phone: "", email: "" });
  });
});
