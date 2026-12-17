// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockListAgents = vi.fn(async () => []);
const mockCreateAgent = vi.fn(async (draft: any) => ({ ...draft, id: "saved-template-1" }));

vi.mock("../../services/assistantAgentService", () => ({
  assistantAgentService: {
    listAgents: () => mockListAgents(),
    createAgent: (draft: any) => mockCreateAgent(draft),
    updateAgent: vi.fn(),
    setAgentFavorite: vi.fn(),
    deleteAgent: vi.fn(),
  },
}));

import { AssistantAgents } from "./AssistantAgents";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AssistantAgents template quick add", () => {
  it("adds a template assistant immediately without opening the setup screen", async () => {
    render(<AssistantAgents storageScope="template-quick-add" />);

    const exploreButton = screen.getByRole("button", { name: "Khám phá trợ lý mẫu" });
    await waitFor(() => expect(exploreButton.hasAttribute("disabled")).toBe(false));
    expect(screen.queryByRole("heading", { name: "Gợi ý trợ lý" })).toBeNull();

    fireEvent.click(exploreButton);
    const addButton = await screen.findByRole("button", { name: "Thêm Trợ lý Phân tích Đối thủ" });
    fireEvent.click(addButton);

    await waitFor(() => expect(mockCreateAgent).toHaveBeenCalledTimes(1));
    expect(mockCreateAgent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Trợ lý Phân tích Đối thủ" }),
    );
    expect(screen.queryByRole("navigation", { name: "Thiết lập Trợ lý AI" })).toBeNull();
    expect(
      await screen.findByRole("button", { name: "Trợ lý Phân tích Đối thủ đã có trong danh sách của bạn" }),
    ).toBeTruthy();
  });

  it("hides Thiết lập trợ lý for system template assistants while keeping it for custom assistants", async () => {
    mockListAgents.mockResolvedValueOnce([
      {
        id: "sys-1",
        name: "Trợ lý Phân tích Đối thủ 33",
        description: "Phân tích đối thủ theo 4P, SWOT và đề xuất hành động chiến lược.",
        instructions: "Custom copy",
        tone: "Chuyên nghiệp",
        avatar: 0,
        knowledge: [],
        templates: [],
      },
      {
        id: "custom-1",
        name: "Trợ lý Nội bộ Riêng",
        description: "Hỗ trợ tra cứu quy trình riêng của công ty.",
        instructions: "Chỉ trả lời theo tài liệu nội bộ.",
        tone: "Chuyên nghiệp",
        avatar: 1,
        knowledge: [],
        templates: [],
      },
    ]);

    render(<AssistantAgents storageScope="template-hide-setup" />);

    expect(await screen.findByRole("heading", { name: "Trợ lý Nội bộ Riêng" })).toBeTruthy();
    const setupButtons = screen.getAllByRole("button", { name: "Thiết lập trợ lý" });
    expect(setupButtons).toHaveLength(1);
  });
});
