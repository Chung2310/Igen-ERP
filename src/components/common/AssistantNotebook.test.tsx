// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantNotebook } from "./AssistantNotebook";
import { assistantAgentService } from "../../services/assistantAgentService";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AssistantNotebook", () => {
  it("preserves long text sources (>10,000 chars) and sends all selected sources without truncation", async () => {
    let counter = 0;
    vi.stubGlobal("crypto", { randomUUID: () => `source-${++counter}` });
    const notebookChatSpy = vi.spyOn(assistantAgentService, "notebookChat").mockResolvedValue({ reply: "Đã phân tích đủ nội dung." });

    render(<AssistantNotebook />);
    fireEvent.click(screen.getByRole("button", { name: /Nghiên cứu tài liệu/ }));
    expect(screen.getByRole("heading", { name: "Nguồn tài liệu" })).toBeTruthy();

    const longContent = "Đoạn tài liệu dài. ".repeat(1200);
    expect(longContent.length).toBeGreaterThan(20_000);

    fireEvent.click(screen.getByRole("button", { name: "Thêm tài liệu" }));
    fireEvent.click(screen.getByRole("button", { name: "Nhập văn bản" }));
    fireEvent.change(screen.getByLabelText("Nội dung tài liệu"), { target: { value: longContent } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm nguồn" }));

    expect(screen.getByText(/ký tự/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Câu hỏi cho Notebook"), { target: { value: "Tóm tắt toàn bộ tài liệu" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi" }));

    await waitFor(() => expect(notebookChatSpy).toHaveBeenCalledTimes(1));
    const [agentArg] = notebookChatSpy.mock.calls[0];
    expect(agentArg.knowledge).toHaveLength(1);
    expect(agentArg.knowledge[0].content.length).toBe(longContent.trim().length);
    expect(await screen.findByText("Đã phân tích đủ nội dung.")).toBeTruthy();
  });

  it("shows animated thinking dots instead of 'Đang phân tích...' text and renders markdown replies", async () => {
    let counter = 0;
    vi.stubGlobal("crypto", { randomUUID: () => `source-${++counter}` });
    let resolveChat!: (value: { reply: string }) => void;
    vi.spyOn(assistantAgentService, "notebookChat").mockImplementation(
      () => new Promise(resolve => { resolveChat = resolve; }),
    );

    render(<AssistantNotebook />);
    fireEvent.click(screen.getByRole("button", { name: /Phân tích dữ liệu/ }));
    fireEvent.click(screen.getByRole("button", { name: "Thêm tài liệu" }));
    fireEvent.click(screen.getByRole("button", { name: "Nhập văn bản" }));
    fireEvent.change(screen.getByLabelText("Nội dung tài liệu"), { target: { value: "Nội dung mẫu" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm nguồn" }));

    fireEvent.change(screen.getByLabelText("Câu hỏi cho Notebook"), { target: { value: "Thống kê kịch bản" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi" }));

    const status = await screen.findByRole("status", { name: "Đang phân tích" });
    expect(status.querySelectorAll(".assistant-thinking-dots span")).toHaveLength(3);
    expect(screen.queryByText(/Đang phân tích/)).toBeNull();

    resolveChat({
      reply: [
        "### Kết quả thống kê",
        "",
        "Tổng cộng có **12 kịch bản** cho tính năng lao động:",
        "",
        "- Kịch bản chấm công",
        "- Kịch bản tính lương",
        "",
        "| Nhóm | Số lượng |",
        "| --- | ---: |",
        "| Lao động | 12 |",
      ].join("\n"),
    });

    expect(await screen.findByRole("heading", { name: "Kết quả thống kê" })).toBeTruthy();
    const bold = screen.getByText("12 kịch bản");
    expect(bold.tagName).toBe("STRONG");
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Đang phân tích" })).toBeNull();
  });
});
