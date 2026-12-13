// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantAgents } from "./AssistantAgents";
import { assistantAgentService, type UserAssistantAgent } from "../../services/assistantAgentService";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ownAgent: UserAssistantAgent = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Trợ lý bán hàng",
  description: "Hỗ trợ kịch bản tư vấn",
  instructions: "Trả lời ngắn gọn theo quy trình bán hàng.",
  avoid: "",
  tone: "Chuyên nghiệp",
  avatar: 1,
  favorite: false,
  openingQuestions: ["Tư vấn gói mới"],
  knowledge: [],
  shareScope: "private",
  sharedWithUserIds: [],
  ownerName: "Minh",
  isSharedWithMe: false,
};

const sharedAgent: UserAssistantAgent = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Trợ lý CSKH nội bộ",
  description: "Giải đáp chính sách bảo hành",
  instructions: "Giải đáp chính sách bảo hành công ty.",
  avoid: "",
  tone: "Thân thiện",
  avatar: 2,
  favorite: false,
  openingQuestions: [],
  knowledge: [],
  shareScope: "company",
  sharedWithUserIds: [],
  ownerName: "Trưởng phòng Lan",
  isSharedWithMe: true,
};

describe("AssistantAgents company sharing", () => {
  it("shares an owned agent with the entire company and updates its badge", async () => {
    vi.spyOn(assistantAgentService, "listAllAgents").mockResolvedValue({
      agents: [ownAgent],
      sharedAgents: [],
    });
    const shareSpy = vi.spyOn(assistantAgentService, "updateAgentSharing").mockResolvedValue({
      ...ownAgent,
      shareScope: "company",
      sharedWithUserIds: [],
    });

    render(<AssistantAgents storageScope="share-company-test" />);
    expect(await screen.findByText("Trợ lý bán hàng")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Chia sẻ" }));
    expect(await screen.findByText("Chia sẻ “Trợ lý bán hàng”")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /Toàn bộ công ty/i }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu chia sẻ" }));

    await waitFor(() => {
      expect(shareSpy).toHaveBeenCalledWith(ownAgent.id, {
        shareScope: "company",
        sharedWithUserIds: [],
      });
    });

    expect(await screen.findByText("Của tôi · Chia sẻ toàn công ty")).toBeTruthy();
  });

  it("shares an owned agent with selected colleagues in the same company", async () => {
    vi.spyOn(assistantAgentService, "listAllAgents").mockResolvedValue({
      agents: [ownAgent],
      sharedAgents: [],
    });
    vi.spyOn(assistantAgentService, "listShareTargets").mockResolvedValue([
      { id: "user-2", displayName: "Nguyễn Văn Bình", email: "binh@company.vn" },
      { id: "user-3", displayName: "Trần Thị Cúc", email: "cuc@company.vn" },
    ]);
    const shareSpy = vi.spyOn(assistantAgentService, "updateAgentSharing").mockResolvedValue({
      ...ownAgent,
      shareScope: "users",
      sharedWithUserIds: ["user-2"],
    });

    render(<AssistantAgents storageScope="share-users-test" />);
    expect(await screen.findByText("Trợ lý bán hàng")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Chia sẻ" }));
    fireEvent.click(screen.getByRole("radio", { name: /Chọn thành viên cụ thể/i }));

    expect(await screen.findByText("Nguyễn Văn Bình")).toBeTruthy();
    fireEvent.click(screen.getByText("Nguyễn Văn Bình"));
    fireEvent.click(screen.getByRole("button", { name: "Lưu chia sẻ" }));

    await waitFor(() => {
      expect(shareSpy).toHaveBeenCalledWith(ownAgent.id, {
        shareScope: "users",
        sharedWithUserIds: ["user-2"],
      });
    });

    expect(await screen.findByText("Của tôi · Chia sẻ với 1 người")).toBeTruthy();
  });

  it("displays shared agents in the 'Được chia sẻ với tôi' tab without owner edit controls", async () => {
    vi.spyOn(assistantAgentService, "listAllAgents").mockResolvedValue({
      agents: [ownAgent],
      sharedAgents: [sharedAgent],
    });

    render(<AssistantAgents storageScope="shared-tab-test" />);
    expect(await screen.findByText("Trợ lý bán hàng")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Được chia sẻ với tôi" }));

    expect(screen.getByText("Trợ lý CSKH nội bộ")).toBeTruthy();
    expect(screen.getByText("Chia sẻ bởi Trưởng phòng Lan")).toBeTruthy();
    expect(screen.queryByText("Trợ lý bán hàng")).toBeNull();
    expect(screen.queryByRole("button", { name: "Thiết lập trợ lý" })).toBeNull();
  });
});
