// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TenantPageChatSimulation } from "./TenantPageChatSimulation";

const { simulatePageChat, simulatePageChatReal } = vi.hoisted(() => ({
  simulatePageChat: vi.fn(),
  simulatePageChatReal: vi.fn(),
}));

vi.mock("../../../services/superAdminTenantIntegrationService", () => ({
  superAdminTenantIntegrationService: { simulatePageChat, simulatePageChatReal },
}));

afterEach(cleanup);

beforeEach(() => {
  localStorage.clear();
  simulatePageChat.mockReset().mockResolvedValue({ text: "Phản hồi thử", stage: "Đang tư vấn", nextStep: "", sources: [] });
  simulatePageChatReal.mockReset();
});

describe("TenantPageChatSimulation", () => {
  it("renders and sends simulation requests scoped to the selected tenant", async () => {
    render(<TenantPageChatSimulation code="ACME" />);

    expect(await screen.findByRole("region", { name: "Chatbot Page" })).toBeTruthy();
    const message = await screen.findByRole("textbox", { name: "Nội dung tin nhắn" });
    fireEvent.change(message, { target: { value: "Xin chào" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi thử" }));

    await waitFor(() => expect(simulatePageChat).toHaveBeenCalledWith("ACME", expect.objectContaining({
      message: "Xin chào", history: [], documentText: "", rule: "",
    })));
    expect((await screen.findAllByText("Phản hồi thử")).length).toBeGreaterThan(0);
  });
});
