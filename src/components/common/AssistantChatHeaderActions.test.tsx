// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AssistantChatHeaderActions } from "./AssistantChatHeaderActions";
import type { AssistantConversationSummary } from "../../services/assistantService";
import type { AssistantChatMessage } from "../../shared/assistant-document";
import type { AssistantProject } from "./assistant-project-data";

afterEach(cleanup);

const sampleConversation: AssistantConversationSummary = {
  conversationId: "conv-1",
  mode: "qa",
  title: "Phân tích doanh thu Q4",
  preview: "Doanh thu tăng 18%",
  messageCount: 2,
  updatedAt: "2026-12-12T05:00:00.000Z",
};

const sampleMessages: AssistantChatMessage[] = [
  {
    role: "user",
    content: "Tóm tắt báo cáo Q4 giúp tôi",
    attachmentRefs: [{ id: "att-1", fileName: "bao-cao-q4.xlsx" }],
  },
  {
    role: "assistant",
    content: "Doanh thu Q4 tăng 18% so với quý trước.",
    illustrations: [
      { alt: "Biểu đồ doanh thu", url: "https://example.com/chart.png" },
      { alt: "Ảnh minh họa AI", url: "data:image/png;base64,iVBORw0KGgo=", sourceTitle: "Ảnh nguồn web", sourceUrl: "https://example.com/source" },
    ],
  },
];

const sampleProjects: AssistantProject[] = [
  {
    id: "proj-1",
    name: "Kế hoạch 2027",
    icon: "folder",
    tone: "primary",
    favorite: false,
    instructions: "",
    model: "iGenAI",
    files: [],
    conversations: [],
    createdAt: "2026-12-01T00:00:00.000Z",
  },
];

test("opens media panel showing attachments and images in the conversation", () => {
  render(
    <AssistantChatHeaderActions
      conversation={sampleConversation}
      messages={sampleMessages}
      projects={sampleProjects}
      isPinned={false}
      onRename={vi.fn()}
      onTogglePin={vi.fn()}
      onMoveToProject={vi.fn()}
      onOpenProjects={vi.fn()}
      onDelete={vi.fn()}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Tệp và media trong cuộc trò chuyện" }));
  expect(screen.getByText("bao-cao-q4.xlsx")).toBeTruthy();
  expect(screen.getByAltText("Biểu đồ doanh thu")).toBeTruthy();
});

test("opens more menu with Đổi tên, Ghim, Thêm vào dự án, Xóa and triggers handlers", () => {
  const onRename = vi.fn();
  const onTogglePin = vi.fn();
  const onMoveToProject = vi.fn();
  const onDelete = vi.fn();

  render(
    <AssistantChatHeaderActions
      conversation={sampleConversation}
      messages={sampleMessages}
      projects={sampleProjects}
      isPinned={false}
      onRename={onRename}
      onTogglePin={onTogglePin}
      onMoveToProject={onMoveToProject}
      onOpenProjects={vi.fn()}
      onDelete={onDelete}
    />,
  );

  const moreBtn = screen.getByRole("button", { name: "Tùy chọn cuộc trò chuyện" });

  // Ghim
  fireEvent.click(moreBtn);
  fireEvent.click(screen.getByRole("menuitem", { name: "Ghim" }));
  expect(onTogglePin).toHaveBeenCalledWith(sampleConversation, true);

  // Thêm vào dự án
  fireEvent.click(moreBtn);
  fireEvent.click(screen.getByText("Thêm vào dự án"));
  fireEvent.click(screen.getByRole("button", { name: "Kế hoạch 2027" }));
  expect(onMoveToProject).toHaveBeenCalledWith(sampleConversation, "proj-1");

  // Đổi tên
  fireEvent.click(moreBtn);
  fireEvent.click(screen.getByRole("menuitem", { name: "Đổi tên" }));
  const input = screen.getByLabelText("Tên cuộc trò chuyện");
  fireEvent.change(input, { target: { value: "Báo cáo doanh thu 2026" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
  expect(onRename).toHaveBeenCalledWith(sampleConversation, "Báo cáo doanh thu 2026");

  // Xóa
  fireEvent.click(moreBtn);
  fireEvent.click(screen.getByRole("menuitem", { name: "Xóa" }));
  expect(onDelete).toHaveBeenCalledWith(sampleConversation);
});

test("copies conversation transcript from Share menu", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });

  render(
    <AssistantChatHeaderActions
      conversation={sampleConversation}
      messages={sampleMessages}
      projects={sampleProjects}
      isPinned={false}
      onRename={vi.fn()}
      onTogglePin={vi.fn()}
      onMoveToProject={vi.fn()}
      onOpenProjects={vi.fn()}
      onDelete={vi.fn()}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Chia sẻ hoặc xuất cuộc trò chuyện" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Sao chép nội dung" }));
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Phân tích doanh thu Q4"));
});
