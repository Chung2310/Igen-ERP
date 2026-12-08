// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { assistantService } from "../../services/assistantService";
import type { AssistantGeneratedFile } from "../../shared/assistant-document";
import { AssistantGeneratedFiles } from "./AssistantGeneratedFiles";

vi.mock("../../services/assistantService", () => ({ assistantService: { downloadFile: vi.fn() } }));

const file: AssistantGeneratedFile = {
  id: "file-1", conversationId: "conversation-1", documentId: "document-1", version: 1,
  fileName: "Quyết toán.pdf", format: "pdf", mimeType: "application/pdf", size: 1024,
};

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("automatically previews the finished file, allows retry and releases the closed preview", async () => {
  class PreviewURL extends URL {
    static createObjectURL = vi.fn(() => "blob:preview");
    static revokeObjectURL = vi.fn();
  }
  vi.stubGlobal("URL", PreviewURL);
  vi.mocked(assistantService.downloadFile)
    .mockRejectedValueOnce(new Error("Không thể tải tệp."))
    .mockResolvedValueOnce(new Blob(["%PDF"], { type: file.mimeType }));
  render(<AssistantGeneratedFiles files={[file]} branchId="branch-1" />);
  const button = screen.getByRole("button", { name: "Thu gọn Quyết toán.pdf" });
  expect((await screen.findByRole("alert")).textContent).toBe("Không thể tải tệp.");
  expect(assistantService.downloadFile).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  fireEvent.click(button);
  expect((await screen.findByTitle("Nội dung Quyết toán.pdf")).getAttribute("src")).toBe("blob:preview");
  expect(assistantService.downloadFile).toHaveBeenLastCalledWith(file, "branch-1", expect.any(AbortSignal));
  fireEvent.click(button);
  expect(screen.queryByTitle("Nội dung Quyết toán.pdf")).toBeNull();
  expect(PreviewURL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
});
