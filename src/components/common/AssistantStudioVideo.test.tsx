// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantStudioVideo } from "./AssistantStudioVideo";
import * as videoApi from "./assistantStudioVideoApi";

vi.mock("../../services/assistantStudioHistory", () => ({
  listAssistantStudioCreationHistory: vi.fn().mockResolvedValue([]),
  saveAssistantStudioCreationHistory: vi.fn().mockResolvedValue({}),
}));

vi.mock("../../services/assistantSpeechHistory", () => ({
  getAssistantSpeechHistoryUserId: () => "test-user",
}));

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("AssistantStudioVideo", () => {
  it("renders model, prompt controls, aspect ratio, resolution, duration slider, and templates", () => {
    render(<AssistantStudioVideo onBack={() => {}} />);

    expect(screen.getByRole("form", { name: "Thiết lập tạo video" })).toBeTruthy();
    expect(screen.getByLabelText("Mô hình iGenAI")).toBeTruthy();
    expect(screen.getByText("iGenAI")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /Mô tả video/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Tỷ lệ khung hình/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Độ phân giải/ })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Thời lượng video" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Thư viện mẫu" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tạo video" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: /Độ phân giải/ }));
    expect(screen.getByText("Độ phân giải 1080p và 4K là bản nâng cấp độ phân giải.")).toBeTruthy();
  });

  it("populates prompt and supports undo/redo when selecting a template", () => {
    render(<AssistantStudioVideo onBack={() => {}} />);

    const templateButton = screen.getByRole("button", { name: /Giới thiệu đội ngũ văn phòng hiện đại/ });
    fireEvent.click(templateButton);

    const textarea = screen.getByRole("textbox", { name: /Mô tả video/ }) as HTMLTextAreaElement;
    expect(textarea.value).toContain("văn phòng hiện đại");
    expect(screen.getByRole("button", { name: "Tạo video" })).toHaveProperty("disabled", false);

    fireEvent.click(screen.getByRole("button", { name: "Hoàn tác mô tả" }));
    expect(textarea.value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Làm lại mô tả" }));
    expect(textarea.value).toContain("văn phòng hiện đại");
  });

  it("submits video generation, polls until completed, and renders playable video", async () => {
    const submitSpy = vi.spyOn(videoApi, "submitStudioVideo").mockResolvedValue({
      jobId: "job-123",
      status: "pending",
      model: "iGenAI",
      modelId: "google/gemini-omni-1.2-flash",
      aspectRatio: "16:9",
      resolution: "720p",
      duration: 8,
    });
    const pollSpy = vi.spyOn(videoApi, "pollStudioVideoStatus").mockResolvedValue({
      jobId: "job-123",
      status: "completed",
      contentPath: "/api/v1/chatbot/assistant/studio/videos/job-123/content",
    });
    const blobSpy = vi.spyOn(videoApi, "fetchStudioVideoBlobUrl").mockResolvedValue("blob:http://localhost/video-123");

    render(<AssistantStudioVideo onBack={() => {}} />);

    fireEvent.change(screen.getByRole("textbox", { name: /Mô tả video/ }), {
      target: { value: "Một buổi họp sáng tạo trong văn phòng hiện đại với ánh sáng tự nhiên." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Tạo video" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Video đã tạo" })).toBeTruthy();
    });

    expect(submitSpy).toHaveBeenCalledWith(expect.objectContaining({
      aspectRatio: "16:9",
      resolution: "720p",
      duration: 8,
    }));
    expect(pollSpy).toHaveBeenCalledWith("job-123", expect.any(AbortSignal));
    expect(blobSpy).toHaveBeenCalledWith("job-123", expect.any(AbortSignal));
    expect(screen.getByRole("link", { name: /Tải video/ }).getAttribute("href")).toBe("blob:http://localhost/video-123");
  });

  it("rotates hero showcase slides every 3 seconds without dot controls", () => {
    vi.useFakeTimers();
    try {
      render(<AssistantStudioVideo onBack={() => {}} />);

      expect(screen.queryByRole("group", { name: "Chuyển ảnh minh họa" })).toBeNull();
      const slide1Img = screen.getByAltText("Minh họa quy trình tạo video bằng AI từ mô tả, ảnh và video tham chiếu");
      const slide2Img = screen.getByAltText("Minh họa video quảng cáo sản phẩm sắc nét 4K");
      const slide3Img = screen.getByAltText("Minh họa video khung ngang 16:9");

      expect(slide1Img.parentElement?.getAttribute("aria-hidden")).toBe("false");
      expect(slide2Img.closest("[aria-hidden]")?.getAttribute("aria-hidden")).toBe("true");

      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(slide1Img.parentElement?.getAttribute("aria-hidden")).toBe("true");
      expect(slide2Img.closest("[aria-hidden]")?.getAttribute("aria-hidden")).toBe("false");

      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(slide3Img.closest("[aria-hidden]")?.getAttribute("aria-hidden")).toBe("false");
    } finally {
      vi.useRealTimers();
    }
  });
});
