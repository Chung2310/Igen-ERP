// @vitest-environment jsdom
import { StudioPostContext } from "./StudioPostContext";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantStudioVideo } from "./AssistantStudioVideo";
import * as videoApi from "./assistantStudioVideoApi";
import * as historyApi from "../../services/assistantStudioHistory";
import * as videoFrame from "./studioVideoFrame";


vi.mock("../../services/assistantStudioHistory", () => ({
  listAssistantStudioCreationHistory: vi.fn().mockResolvedValue([]),
  saveAssistantStudioCreationHistory: vi.fn().mockResolvedValue({ id: "video-history-1" }),
  updateAssistantStudioCreationHistory: vi.fn().mockResolvedValue({}),
}));

vi.mock("../../services/assistantSpeechHistory", () => ({
  getAssistantSpeechHistoryUserId: () => "test-user",
}));

vi.mock("./studioVideoFrame", () => ({ captureStudioVideoLastFrame: vi.fn() }));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("AssistantStudioVideo", () => {
  it("restores an extended video as the combined output from history", async () => {
    vi.spyOn(videoApi, "fetchMergedStudioVideoBlobUrl").mockResolvedValue("blob:http://localhost/restored-merge");
    const clipSpy = vi.spyOn(videoApi, "fetchStudioVideoBlobUrl");
    render(<AssistantStudioVideo onBack={() => {}} historyItem={{
      id: "history-extension", userId: "test-user", kind: "create-video", title: "Cảnh tiếp theo",
      summary: "Mở rộng video · 720p · 16:9 · 22s", prompt: "Cảnh tiếp theo", createdAt: new Date().toISOString(),
      payload: { jobId: "job-third", sourceJobId: "job-second", sourceJobIds: ["job-first", "job-second"],
        totalDuration: 22, model: "iGenAI", modelId: videoApi.studioVideoModelId,
        status: "completed", aspectRatio: "16:9", resolution: "720p", duration: 8, prompt: "Cảnh tiếp theo" },
    }} />);

    await waitFor(() => expect(document.querySelector('video[src="blob:http://localhost/restored-merge"]')).toBeTruthy());
    expect(videoApi.fetchMergedStudioVideoBlobUrl).toHaveBeenCalledWith(
      ["job-first", "job-second", "job-third"], "720p", "16:9", expect.any(AbortSignal),
    );
    expect(clipSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /Tải video/ }).getAttribute("href")).toBe("blob:http://localhost/restored-merge");
  });

  it("extends a saved video from its last frame as a separate history entry", async () => {
    const originalPrompt = "Cảnh đầu trong văn phòng";
    const nextPrompt = "Nhân vật bước tiếp vào căn phòng";
    const frame = "data:image/jpeg;base64,AAAA";
    vi.mocked(videoFrame.captureStudioVideoLastFrame).mockResolvedValue(frame);
    vi.spyOn(videoApi, "fetchStudioVideoBlobUrl")
      .mockResolvedValueOnce("blob:http://localhost/original");
    vi.spyOn(videoApi, "fetchMergedStudioVideoBlobUrl").mockResolvedValue("blob:http://localhost/merged");
    vi.spyOn(videoApi, "submitStudioVideo").mockResolvedValue({
      jobId: "job-new", status: "pending", model: "iGenAI", modelId: videoApi.studioVideoModelId,
      aspectRatio: "16:9", resolution: "1080p", duration: 12,
    });
    vi.spyOn(videoApi, "pollStudioVideoStatus").mockResolvedValue({ jobId: "job-new", status: "completed" });

    render(<AssistantStudioVideo onBack={() => {}} historyItem={{
      id: "history-original", userId: "test-user", kind: "create-video", title: originalPrompt,
      summary: "720p · 16:9 · 8s", prompt: originalPrompt, createdAt: new Date().toISOString(),
      payload: { jobId: "job-original", model: "iGenAI", modelId: videoApi.studioVideoModelId,
        status: "completed", aspectRatio: "16:9", resolution: "720p", duration: 8, prompt: originalPrompt },
    }} />);

    await waitFor(() => expect(screen.getByRole("button", { name: "Mở rộng video" })).toBeTruthy());
    const video = document.querySelector('video[src="blob:http://localhost/original"]');
    expect(video?.parentElement?.contains(screen.getByRole("button", { name: "Mở rộng video" }))).toBe(false);
    expect(screen.getByText(originalPrompt, { selector: "figcaption span" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mở rộng video" }));
    expect(screen.getByRole("heading", { name: "Cảnh tiếp theo" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Mở rộng video" })).toBeNull();
    expect(screen.getByRole("button", { name: "Độ phân giải video mở rộng" }).textContent).toContain("720p");
    expect(screen.getByRole("button", { name: "Thời lượng video mở rộng" }).textContent).toContain("8s");
    fireEvent.click(screen.getByRole("button", { name: "Độ phân giải video mở rộng" }));
    fireEvent.click(screen.getByRole("option", { name: "1080p" }));
    fireEvent.click(screen.getByRole("button", { name: "Thời lượng video mở rộng" }));
    fireEvent.click(screen.getByRole("option", { name: "12s" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Cảnh tiếp theo" }), { target: { value: nextPrompt } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo video tiếp" }));

    await waitFor(() => expect(screen.getByText(nextPrompt)).toBeTruthy());
    expect(videoFrame.captureStudioVideoLastFrame).toHaveBeenCalledWith("blob:http://localhost/original");
    expect(videoApi.submitStudioVideo).toHaveBeenCalledWith(expect.objectContaining({
      prompt: nextPrompt, firstFrameImage: frame, aspectRatio: "16:9", resolution: "1080p", duration: 12,
    }));
    expect(videoApi.fetchMergedStudioVideoBlobUrl).toHaveBeenCalledWith(
      ["job-original", "job-new"], "1080p", "16:9", expect.any(AbortSignal),
    );
    expect(screen.getByText("20s", { exact: false })).toBeTruthy();
    expect(historyApi.saveAssistantStudioCreationHistory).toHaveBeenCalledWith(expect.objectContaining({
      kind: "create-video", prompt: nextPrompt,
      payload: expect.objectContaining({ jobId: "job-new", sourceJobId: "job-original", sourceJobIds: ["job-original"], totalDuration: 20 }),
    }));
    expect(historyApi.updateAssistantStudioCreationHistory).not.toHaveBeenCalledWith("history-original", expect.anything());
  });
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
    expect(screen.getByRole("option", { name: "1080p" })).toBeTruthy();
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

  it("keeps an accepted job in history when polling fails", async () => {
    vi.spyOn(videoApi, "submitStudioVideo").mockResolvedValue({
      jobId: "job-paid-123", status: "pending", model: "iGenAI", modelId: "google/gemini-omni-1.2-flash",
      aspectRatio: "16:9", resolution: "720p", duration: 8,
    });
    vi.spyOn(videoApi, "pollStudioVideoStatus").mockRejectedValue(new Error("Quá nhiều yêu cầu"));
    render(<AssistantStudioVideo onBack={() => {}} />);

    fireEvent.change(screen.getByRole("textbox", { name: /Mô tả video/ }), { target: { value: "Video giới thiệu sản phẩm" } });
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: "Tạo video" }));
      await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
      expect(videoApi.pollStudioVideoStatus).toHaveBeenCalledTimes(3);
      expect(screen.getByText(/Hãy mở lại lịch sử để tiếp tục kiểm tra/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
    expect(screen.queryByText(/job-paid-123|Mã tác vụ/i)).toBeNull();
    expect(videoApi.submitStudioVideo).toHaveBeenCalledOnce();
    expect(historyApi.saveAssistantStudioCreationHistory).toHaveBeenCalledOnce();
    expect(historyApi.saveAssistantStudioCreationHistory).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({ jobId: "job-paid-123" }),
    }));
  });

  it("shows a Vietnamese system message for a provider generation failure", async () => {
    const submitSpy = vi.spyOn(videoApi, "submitStudioVideo")
      .mockResolvedValueOnce({ jobId: "job-failed-123", status: "pending", model: "iGenAI", modelId: "google/gemini-omni-1.2-flash", aspectRatio: "16:9", resolution: "720p", duration: 8 })
      .mockResolvedValueOnce({ jobId: "job-backup-failed", status: "pending", model: "iGenAI", modelId: "bytedance/seedance-2.6-flash", aspectRatio: "16:9", resolution: "720p", duration: 8 });
    vi.spyOn(videoApi, "pollStudioVideoStatus")
      .mockResolvedValueOnce({ jobId: "job-failed-123", status: "failed", error: "Video generation failed" })
      .mockResolvedValueOnce({ jobId: "job-backup-failed", status: "failed", error: "Video generation failed" });
    render(<AssistantStudioVideo onBack={() => {}} />);

    fireEvent.change(screen.getByRole("textbox", { name: /Mô tả video/ }), { target: { value: "Video giới thiệu sản phẩm" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo video" }));

    await waitFor(() => expect(screen.getByText(/Hệ thống đang bận, vui lòng thử lại sau/)).toBeTruthy());
    expect(screen.queryByText(/Video generation failed/)).toBeNull();
    expect(submitSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/job-failed-123|job-backup-failed|Mã tác vụ/i)).toBeNull();
  });

  it("returns backup video even when the first model reports a specific failure", async () => {
    const submitSpy = vi.spyOn(videoApi, "submitStudioVideo")
      .mockResolvedValueOnce({ jobId: "job-blocked", status: "pending", model: "iGenAI", modelId: "google/gemini-omni-1.2-flash", aspectRatio: "16:9", resolution: "720p", duration: 8 })
      .mockResolvedValueOnce({ jobId: "job-backup-ok", status: "pending", model: "iGenAI", modelId: "bytedance/seedance-2.6-flash", aspectRatio: "16:9", resolution: "720p", duration: 8 });
    vi.spyOn(videoApi, "pollStudioVideoStatus")
      .mockResolvedValueOnce({ jobId: "job-blocked", status: "failed", error: "Nội dung không vượt qua kiểm duyệt an toàn." })
      .mockResolvedValueOnce({ jobId: "job-backup-ok", status: "completed" });
    vi.spyOn(videoApi, "fetchStudioVideoBlobUrl").mockResolvedValue("blob:http://localhost/backup-video");
    render(<AssistantStudioVideo onBack={() => {}} />);
    fireEvent.change(screen.getByRole("textbox", { name: /Mô tả video/ }), { target: { value: "Video giới thiệu sản phẩm" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo video" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "Video đã tạo" })).toBeTruthy());
    expect(submitSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Hệ thống đang bận/)).toBeNull();
  });

  it("uses the backup model once after a confirmed system failure", async () => {
    const submitSpy = vi.spyOn(videoApi, "submitStudioVideo")
      .mockResolvedValueOnce({ jobId: "job-main", status: "pending", model: "iGenAI", modelId: "google/gemini-omni-1.2-flash", aspectRatio: "16:9", resolution: "720p", duration: 8 })
      .mockResolvedValueOnce({ jobId: "job-backup", status: "pending", model: "iGenAI", modelId: "bytedance/seedance-2.6-flash", aspectRatio: "16:9", resolution: "720p", duration: 8 });
    vi.spyOn(videoApi, "pollStudioVideoStatus")
      .mockResolvedValueOnce({ jobId: "job-main", status: "failed", error: "Video generation failed" })
      .mockResolvedValueOnce({ jobId: "job-backup", status: "completed" });
    vi.spyOn(videoApi, "fetchStudioVideoBlobUrl").mockResolvedValue("blob:http://localhost/backup-video");
    render(<AssistantStudioVideo onBack={() => {}} />);

    fireEvent.change(screen.getByRole("textbox", { name: /Mô tả video/ }), { target: { value: "Video giới thiệu sản phẩm" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo video" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "Video đã tạo" })).toBeTruthy());
    expect(submitSpy).toHaveBeenCalledTimes(2);
    expect(submitSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({ modelId: videoApi.studioVideoBackupModelId }));
    expect(historyApi.saveAssistantStudioCreationHistory).toHaveBeenCalledTimes(2);
    expect(historyApi.saveAssistantStudioCreationHistory).toHaveBeenNthCalledWith(2, expect.objectContaining({
      payload: expect.objectContaining({ jobId: "job-backup", fallbackOfJobId: "job-main" }),
    }));
    expect(screen.queryByText(/iGenAI \(dự phòng\)/)).toBeNull();
    expect(historyApi.saveAssistantStudioCreationHistory).toHaveBeenNthCalledWith(2, expect.objectContaining({
      payload: expect.objectContaining({ model: "iGenAI" }),
    }));
  });

  it("checks the provider job before loading an accepted video from history", async () => {
    vi.mocked(historyApi.listAssistantStudioCreationHistory).mockResolvedValueOnce([{
      id: "saved-1", userId: "test-user", kind: "create-video", title: "Video đã gửi",
      summary: "720p · 16:9 · 8s", prompt: "Video đã gửi", createdAt: new Date().toISOString(),
      payload: { jobId: "job-paid-123", model: "iGenAI", modelId: "google/gemini-omni-1.2-flash",
        aspectRatio: "16:9", resolution: "720p", duration: 8, prompt: "Video đã gửi" },
    }]);
    const pollSpy = vi.spyOn(videoApi, "pollStudioVideoStatus").mockResolvedValue({ jobId: "job-paid-123", status: "completed" });
    const blobSpy = vi.spyOn(videoApi, "fetchStudioVideoBlobUrl").mockResolvedValue("blob:http://localhost/recovered-video");
    render(<AssistantStudioVideo onBack={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Lịch sử" }));
    fireEvent.click(await screen.findByRole("button", { name: /Video đã gửi/ }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Video đã tạo" })).toBeTruthy());
    expect(pollSpy).toHaveBeenCalledWith("job-paid-123", expect.any(AbortSignal));
    expect(blobSpy).toHaveBeenCalledWith("job-paid-123", expect.any(AbortSignal));
  });

  it("keeps the accepted job in history when generation fails after submission", async () => {
    vi.spyOn(videoApi, "submitStudioVideo").mockResolvedValue({
      jobId: "job-accepted",
      status: "pending",
      model: "iGenAI",
      modelId: "google/gemini-omni-1.2-flash",
      aspectRatio: "16:9",
      resolution: "720p",
      duration: 8,
    });
    vi.spyOn(videoApi, "pollStudioVideoStatus").mockResolvedValue({
      jobId: "job-accepted",
      status: "failed",
      error: "Provider could not complete this request.",
    });

    render(<AssistantStudioVideo onBack={() => {}} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Video prompt for the accepted job" } });
    fireEvent.submit(screen.getByRole("form"));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Hệ thống đang bận, vui lòng thử lại sau.");
    });
    expect(screen.getByRole("alert").textContent).not.toContain("job-accepted");

    expect(historyApi.saveAssistantStudioCreationHistory).toHaveBeenCalledWith(expect.objectContaining({
      kind: "create-video",
      payload: expect.objectContaining({ jobId: "job-accepted", status: "pending" }),
    }));
    expect(historyApi.updateAssistantStudioCreationHistory).toHaveBeenCalledWith(
      "video-history-1",
      expect.objectContaining({ payload: expect.objectContaining({ jobId: "job-accepted", status: "failed" }) }),
    );
  });

  it("resumes a saved video job from history and downloads its result", async () => {
    const pollSpy = vi.spyOn(videoApi, "pollStudioVideoStatus").mockResolvedValue({
      jobId: "job-resume",
      status: "completed",
      contentPath: "/api/v1/chatbot/assistant/studio/videos/job-resume/content",
    });
    const blobSpy = vi.spyOn(videoApi, "fetchStudioVideoBlobUrl").mockResolvedValue("blob:http://localhost/resumed-video");

    render(<AssistantStudioVideo
      onBack={() => {}}
      historyItem={{
        id: "video-history-pending",
        userId: "test-user",
        kind: "create-video",
        title: "Saved video job",
        summary: "Đang xử lý · 720p · 16:9 · 8s",
        prompt: "Video prompt to resume",
        createdAt: new Date().toISOString(),
        payload: {
          jobId: "job-resume",
          model: "iGenAI",
          modelId: "google/gemini-omni-1.2-flash",
          status: "processing",
          aspectRatio: "16:9",
          resolution: "720p",
          duration: 8,
          prompt: "Video prompt to resume",
        },
      }}
    />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Video đã tạo" })).toBeTruthy();
    });

    expect(pollSpy).toHaveBeenCalledWith("job-resume", expect.any(AbortSignal));
    expect(blobSpy).toHaveBeenCalledWith("job-resume", expect.any(AbortSignal));
    expect(historyApi.updateAssistantStudioCreationHistory).toHaveBeenCalledWith(
      "video-history-pending",
      expect.objectContaining({ payload: expect.objectContaining({ status: "completed" }) }),
    );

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

it("returns the selected Studio video to the campaign", async () => {
  const select = vi.fn();
  vi.spyOn(videoApi, "submitStudioVideo").mockResolvedValue({
    jobId: "clip", status: "pending", model: "iGenAI", modelId: videoApi.studioVideoModelId,
    aspectRatio: "9:16", resolution: "720p", duration: 8,
  });
  vi.spyOn(videoApi, "pollStudioVideoStatus").mockResolvedValue({ jobId: "clip", status: "completed", contentPath: "/clip" });
  vi.spyOn(videoApi, "fetchStudioVideoBlobUrl").mockResolvedValue("blob:clip");
  render(<StudioPostContext.Provider value={{ select, prompt: "Ảnh cho bài viết", videoPrompt: "Video cho bài viết", vertical: true }}>
    <AssistantStudioVideo onBack={() => {}} />
  </StudioPostContext.Provider>);
  expect(screen.queryByDisplayValue("Video cho bài viết")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tạo video" }));
  fireEvent.click(await screen.findByRole("button", { name: "Dùng video cho bài viết" }));
  expect(screen.queryByText("Video cho bài viết")).toBeNull();
  expect(videoApi.submitStudioVideo).toHaveBeenCalledWith(expect.objectContaining({ aspectRatio: "9:16", prompt: "Video cho bài viết" }));
  expect(select).toHaveBeenCalledWith({ kind: "video", url: "blob:clip" });
});
