// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readAssistantConversationAttachment } from "../../services/assistantConversationAttachments";
import { AssistantConversationAttachmentPreviews } from "./AssistantConversationAttachmentPreviews";

vi.mock("../../services/assistantConversationAttachments", () => ({
  readAssistantConversationAttachment: vi.fn(),
}));

describe("AssistantConversationAttachmentPreviews", () => {
  beforeEach(() => {
    vi.mocked(readAssistantConversationAttachment).mockReset();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:attachment-preview") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows a thumbnail for an attached image in the chat history", async () => {
    vi.mocked(readAssistantConversationAttachment).mockResolvedValue(new File(["image"], "student-card.png", { type: "image/png" }));

    render(<AssistantConversationAttachmentPreviews references={[{ id: "image-1", fileName: "student-card.png" }]} />);

    const image = await screen.findByRole("img", { name: "Ảnh đính kèm: student-card.png" });
    expect(image.getAttribute("src")).toBe("blob:attachment-preview");
    expect(image.getAttribute("title")).toBe("student-card.png");
  });

  it("shows a named file card for non-image attachments", async () => {
    vi.mocked(readAssistantConversationAttachment).mockResolvedValue(new File(["sheet"], "students.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));

    render(<AssistantConversationAttachmentPreviews references={[{ id: "file-1", fileName: "students.xlsx" }]} />);

    expect(await screen.findByText("students.xlsx")).not.toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
