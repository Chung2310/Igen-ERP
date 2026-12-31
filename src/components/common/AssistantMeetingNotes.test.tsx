// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AssistantMeetingNotes } from "./AssistantMeetingNotes";
import { meetingAudioBackup } from "../../services/meetingAudioBackup";
import { downloadGeneratedBlob } from "../../services/generatedFileExport";
import { MeetingBar, MeetingProvider, followMeetingLink, restoredMeeting } from "./MeetingSession";

const { transcribe, chat, speech, speechVoices, downloadSavedBlob } = vi.hoisted(() => ({
  transcribe: vi.fn(), chat: vi.fn(), speech: vi.fn(), speechVoices: vi.fn(), downloadSavedBlob: vi.fn(),
}));
vi.mock("../../services/assistantService", () => ({ assistantService: { transcribeStudioAudio: transcribe, speech, speechVoices } }));
vi.mock("../../services/generatedFileExport", () => ({ downloadSavedBlob, downloadGeneratedBlob: vi.fn() }));
vi.mock("../../services/assistantAgentService", () => ({ assistantAgentService: { chat } }));
vi.mock("./AssistantMessageContent", () => ({ AssistantMessageContent: ({ content }: { content: string }) => <p>{content}</p> }));

const stopTrack = vi.fn();
const stream = { getTracks: () => [{ stop: stopTrack }] };
class Recorder {
  static current: Recorder;
  static isTypeSupported() { return true; }
  mimeType = "audio/webm";
  state = "inactive";
  stream = stream;
  ondataavailable?: (e: { data: Blob }) => void;
  requestData = vi.fn();
  onstop?: () => void;
  start() { Recorder.current = this; this.state = "recording"; }
  pause() { this.state = "paused"; }
  resume() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["speech"]) });
    this.onstop?.();
  }
}

function workspace(show = true) {
  return <MeetingProvider>
    <MeetingBar />
    {show && <AssistantMeetingNotes storageScope="company:user:branch" />}
  </MeetingProvider>;
}
const bar = () => within(screen.getByRole("region", { name: "Điều khiển cuộc họp" }));
async function start() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Bắt đầu ghi âm" })); });
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const name of ["localStorage", "sessionStorage"]) {
    const data = new Map<string, string>();
    vi.stubGlobal(name, {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: vi.fn().mockResolvedValue(stream) }, configurable: true });
  transcribe.mockResolvedValue({ id: "m1", text: "Họp vào thứ hai", createdAt: new Date().toISOString() });
  chat.mockResolvedValue({ reply: "Đã thống nhất lịch họp" });
  speech.mockResolvedValue(new Blob(["audio"], { type: "audio/mpeg" }));
  speechVoices.mockResolvedValue({ provider: "vbee", voices: [{ id: "another", name: "Minh Quân" }, { id: "huyen", name: "Ngọc Huyền" }] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AssistantMeetingNotes", () => {
  async function openMinutes(summary = "## Tóm tắt\n- **Chốt lịch** thứ hai.", transcript = "Bản chép lời riêng") {
    const key = "igen_erp_meeting_minutes:company:user:branch";
    localStorage.setItem(key, JSON.stringify([{
      id: "m1", title: "Nhóm A/B", notes: "", transcript,
      summary, fileName: "hop.webm", createdAt: new Date().toISOString(),
    }]));
    sessionStorage.setItem(key + ":current", "m1");
    await act(async () => { render(workspace()); });
  }

  it("flags suspect speech without changing the raw transcript", async () => {
    const raw = "Chốt họp thứ hai. Xin chào tạm biệt. Chào tạm biệt.";
    await openMinutes("Họp thứ hai.", raw);
    expect(screen.getByText("Cần kiểm tra lại lời nhận dạng")).toBeTruthy();
    expect(screen.getByText(raw)).toBeTruthy();
  });

  it("exports the summary separately from the transcript without generating speech", async () => {
    await openMinutes();
    const button = screen.getByRole("button", { name: "Tải bản tóm tắt (.txt)" });
    expect(button.previousElementSibling?.textContent).toBe("Tải bản chép lời (.txt)");
    vi.mocked(downloadGeneratedBlob).mockRejectedValueOnce(new Error("offline"));
    await act(async () => { fireEvent.click(button); });
    expect(screen.getByRole("alert").textContent).toContain("Không tải được bản tóm tắt");
    await act(async () => { fireEvent.click(button); });
    expect(downloadGeneratedBlob).toHaveBeenLastCalledWith(expect.any(Blob), "Nhóm A-B-tom-tat.txt", "AI Studio");
    const reader = new FileReader();
    const text = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(vi.mocked(downloadGeneratedBlob).mock.calls[1][0]);
    });
    expect(text).toContain("Chốt lịch thứ hai.");
    expect(text).not.toContain("Bản chép lời riêng");
    expect(speech).not.toHaveBeenCalled();
  });

  it("only offers the transcript until a summary exists", async () => {
    await openMinutes("");
    expect(screen.queryByRole("button", { name: "Tải bản tóm tắt (.txt)" })).toBeNull();
    expect(screen.getByRole("button", { name: "Tải bản chép lời (.txt)" })).toBeTruthy();
  });

  it("downloads the formatted summary as MP3 with Ngọc Huyền by default or the selected Vbee voice", async () => {
    await openMinutes();
    const trigger = screen.getByRole("button", { name: "Giọng đọc" });
    expect(trigger.textContent).toContain("Ngọc Huyền");
    const download = screen.getByRole("button", { name: "Tải tóm tắt (MP3)" });
    await act(async () => { fireEvent.click(download); });
    expect(speech).toHaveBeenCalledWith("Tóm tắt\nChốt lịch thứ hai.", expect.anything(), "huyen", undefined, "vbee");
    expect(downloadSavedBlob).toHaveBeenCalledWith(expect.any(Blob), "Nhóm A-B-tom-tat.mp3");
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name: "Minh Quân" }));
    await act(async () => { fireEvent.click(download); });
    expect(speech).toHaveBeenLastCalledWith(expect.any(String), expect.anything(), "another", undefined, "vbee");
  });

  it("keeps Ngọc Huyền when voice discovery fails and lets the user retry a failed download", async () => {
    speechVoices.mockResolvedValueOnce({ provider: "openrouter", voices: [{ id: "wrong", name: "Other" }] });
    speech.mockRejectedValueOnce(new Error("Vbee chưa sẵn sàng"));
    await openMinutes();
    const download = screen.getByRole("button", { name: "Tải tóm tắt (MP3)" });
    await act(async () => { fireEvent.click(download); });
    expect(screen.getByRole("alert").textContent).toContain("Vbee chưa sẵn sàng");
    expect(downloadSavedBlob).not.toHaveBeenCalled();
    expect(speech.mock.calls[0][2]).toBe("hn_female_ngochuyen_full_48k-fhg");
    await act(async () => { fireEvent.click(download); });
    expect(downloadSavedBlob).toHaveBeenCalledOnce();
  });

  it("warns at 45 MB of recorded data and finishes at 49 MB", async () => {
    render(workspace());
    await start();
    const emit = (mb: number) => act(() => {
      const data = new Blob(["audio"]);
      Object.defineProperty(data, "size", { value: mb * 1024 * 1024 });
      Recorder.current.ondataavailable?.({ data });
    });
    emit(44);
    expect(bar().queryByRole("alert")).toBeNull();
    emit(1);
    expect(bar().getByRole("alert").textContent).toContain("50 MB");
    expect(bar().getByRole("alert").textContent).not.toContain("phút");
    expect(stopTrack).not.toHaveBeenCalled();
    emit(4);
    expect(bar().getByRole("status").textContent).toContain("không vượt quá 50 MB");
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(transcribe).toHaveBeenCalledOnce();
    expect(chat).toHaveBeenCalledOnce();
  });

  it("excludes pauses across modules, does not stop on duration alone, and opens the minutes when finished", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const tick = (minute: number) => act(() => {
      now = minute * 60_000;
      vi.advanceTimersByTime(1000);
    });
    const ui = render(workspace());
    await start();
    fireEvent.change(screen.getByLabelText("Tiêu đề ghi chú"), { target: { value: "Họp nhóm" } });
    fireEvent.change(screen.getByLabelText("Ghi chú cuộc họp"), { target: { value: "Lịch tuần" } });
    expect(bar().queryByRole("button")).toBeNull();
    expect(screen.getByLabelText("Tạm dừng ghi âm")).toBeTruthy();
    expect(screen.getByLabelText("Hoàn tất ghi âm")).toBeTruthy();
    ui.rerender(workspace(false));
    expect(stopTrack).not.toHaveBeenCalled();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    tick(10);
    fireEvent.click(bar().getByLabelText("Tạm dừng ghi âm"));
    tick(20);
    expect(bar().getByRole("timer").textContent).toBe("00:10:00");
    fireEvent.click(bar().getByLabelText("Tiếp tục ghi âm"));
    tick(70);
    expect(bar().getByRole("timer").textContent).toBe("01:00:00");
    expect(bar().queryByRole("alert")).toBeNull();
    expect(stopTrack).not.toHaveBeenCalled();
    ui.rerender(workspace());
    expect((screen.getByLabelText("Ghi chú cuộc họp") as HTMLTextAreaElement).value).toBe("Lịch tuần");
    ui.rerender(workspace(false));
    fireEvent.click(bar().getByLabelText("Hoàn tất ghi âm"));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(transcribe).toHaveBeenCalledOnce();
    expect(chat.mock.calls[0][1][0].content).toContain("Lịch tuần");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    ui.rerender(workspace());
    expect(screen.getByRole("heading", { name: "Họp nhóm" })).toBeTruthy();
    expect(screen.getByText("Đã thống nhất lịch họp")).toBeTruthy();
    expect(screen.queryByText("Bắt đầu ghi âm")).toBeNull();
    expect(restoredMeeting("company:user:branch")?.summary).toBe("Đã thống nhất lịch họp");
    expect(restoredMeeting("company:other:branch")).toBeUndefined();
    ui.unmount();
    render(workspace());
    expect(screen.getByRole("heading", { name: "Họp nhóm" })).toBeTruthy();
    fireEvent.click(screen.getByText(/Ghi chép mới/));
    expect(restoredMeeting("company:user:branch")).toBeUndefined();
    expect(screen.getByText("Bắt đầu ghi âm")).toBeTruthy();
  });

  it("retains audio after a failed upload and retries without recording again", async () => {
    transcribe.mockRejectedValueOnce(new Error("Mất kết nối"));
    const ui = render(workspace());
    await start();
    ui.rerender(workspace(false));
    fireEvent.click(bar().getByLabelText("Hoàn tất ghi âm"));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(bar().getByRole("alert").textContent).toContain("Mất kết nối");
    fireEvent.click(bar().getByText("Thử lại"));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(transcribe.mock.calls[0][0]).toBe(transcribe.mock.calls[1][0]);
    expect(chat).toHaveBeenCalledOnce();
  });

  it("releases the microphone when the account session ends", async () => {
    const ui = render(workspace());
    await start();
    ui.unmount();
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("warns on accidental close and keeps recording when the user stays", async () => {
    render(workspace());
    await start();
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    expect(stopTrack).not.toHaveBeenCalled();
    expect(bar().getByText("Đang ghi âm")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Hoàn tất ghi âm"));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it("allows recording while transcription is pending and saves the late minutes only to history", async () => {
    let resolve!: (value: { id: string; text: string; createdAt: string }) => void;
    transcribe.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    render(workspace());
    await start();
    fireEvent.click(screen.getByLabelText("Hoàn tất ghi âm"));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(screen.getByText("Hệ thống đang tổng hợp nội dung cuộc họp, vui lòng chờ một lát")).toBeTruthy();
    expect(document.querySelector(".assistant-thinking-dots")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bắt đầu ghi âm" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ghi chép mới/ }));
    await start();
    await act(async () => {
      resolve({ id: "old", text: "Họp thứ hai.", createdAt: new Date().toISOString() });
      await vi.dynamicImportSettled();
    });
    expect(bar().getByText("Đang ghi âm")).toBeTruthy();
    expect(localStorage.getItem("igen_erp_meeting_minutes:company:user:branch")).toContain("Đã thống nhất lịch họp");
    expect(restoredMeeting("company:user:branch")).toBeUndefined();
  });

  it("starts a new recording while a late result stays in history", async () => {
    const account = "company:user", scope = account + ":branch";
    const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
    const next = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2211";
    localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
    let complete!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { complete = resolve; });
    const old = { id, title: "Phiên trước", status: "completed", createdAt: new Date().toISOString(), bytes: 12, segments: [] };
    vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
      if (url.endsWith(id)) return pending;
      return Promise.resolve(Response.json({ success: true, data: init.method === "POST" ? { id: next } : [old] }));
    }));
    render(<MeetingProvider account={account}><MeetingBar /><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Ghi chép mới/ }));
    expect(screen.getByText("Tải âm thanh")).toBeTruthy();
    await start();
    expect(bar().getByText("Đang ghi âm")).toBeTruthy();
    await act(async () => { complete(Response.json({ success: true, data: old })); });
    expect(bar().getByText("Đang ghi âm")).toBeTruthy();
    expect(localStorage.getItem("igen:meeting:" + account)).toContain(next);
    fireEvent.click(screen.getByText("Lịch sử"));
    expect(await screen.findByText("Phiên trước")).toBeTruthy();
  });

  it("shows processing then the minutes on a fresh tab until a new meeting is requested", async () => {
    const account = "company:user";
    const scope = account + ":branch";
    const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
    localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
    let complete!: (response: Response) => void;
    const response = new Promise<Response>(resolve => { complete = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => response));
    const view = render(<MeetingProvider account={account}><MeetingBar /></MeetingProvider>);
    expect(screen.queryByRole("region", { name: "Điều khiển cuộc họp" })).toBeNull();
    expect(screen.queryByText(/Hệ thống đang tổng hợp nội dung cuộc họp/)).toBeNull();
    view.rerender(<MeetingProvider account={account}><MeetingBar /><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    expect(screen.getByRole("status").textContent).toContain("Hệ thống đang tổng hợp nội dung cuộc họp");
    expect(screen.queryByText("Tải âm thanh")).toBeNull();
    await act(async () => {
      complete(Response.json({ success: true, data: {
        id, title: "Giao ban", transcript: "Nội dung", summary: "Đã duyệt lịch", segments: [],
        status: "completed", createdAt: new Date().toISOString(), notes: "",
      } }));
    });
    expect(screen.getByText("Đã duyệt lịch")).toBeTruthy();
    view.unmount();
    vi.stubGlobal("sessionStorage", { getItem: () => null, removeItem: vi.fn() });
    render(<MeetingProvider account={account}><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    expect(screen.getByText("Đã duyệt lịch")).toBeTruthy();
    expect(screen.queryByText("Bắt đầu ghi âm")).toBeNull();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/Ghi chép mới/));
    expect(screen.getByText("Bắt đầu ghi âm")).toBeTruthy();
  });

  it("finds server audio missing from local history even if transcription failed", async () => {
    const scope = "company:user:branch";
    const row = { id: "new", status: "failed", title: "Họp mới", createdAt: new Date().toISOString(), bytes: 1024 };
    localStorage.setItem("igen_erp_meeting_minutes:" + scope, JSON.stringify([{
      id: "old", title: "Họp cũ", notes: "", fileName: "old.webm", transcript: "old", createdAt: "2026-12-02T09:50:00Z",
    }]));
    const request = vi.fn().mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ success: true, data: [row] }))
      .mockResolvedValueOnce(Response.json({ success: true, data: {
        ...row, notes: "", segments: ["1798604770221.webm"], expires: new Date(Date.now() + 86400000).toISOString(),
      } }));
    vi.stubGlobal("fetch", request);
    render(<MeetingProvider account="company:user"><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    fireEvent.click(screen.getByText("Lịch sử"));
    expect(await screen.findByText(/Chưa tải được lịch sử/)).toBeTruthy();
    expect(screen.getByText("Họp cũ")).toBeTruthy();
    fireEvent.click(screen.getByText("Thử lại"));
    fireEvent.click(await screen.findByText("Họp mới"));
    expect(await screen.findByText("Chưa tạo được biên bản từ bản ghi.")).toBeTruthy();
    expect(screen.queryByText(/Tải ghi âm gốc/)).toBeNull();
    expect(request.mock.calls[2][0]).toBe("/api/v1/chatbot/assistant/meetings/new");
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it("replaces the retry notice with a single in-page progress status when polling resumes", async () => {
    vi.useFakeTimers();
    try {
      const account = "company:user", scope = account + ":branch";
      const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
      localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
      vi.stubGlobal("fetch", vi.fn()
        .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "10" } }))
        .mockResolvedValueOnce(Response.json({ success: true, data: {
          id, status: "processing", createdAt: new Date().toISOString(), segments: [], title: "Giao ban", notes: "",
        } })));
      render(<MeetingProvider account={account}><MeetingBar /><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(screen.getByRole("status").textContent).toContain("sẽ tự thử lại");
      expect(screen.queryByRole("alert")).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(screen.getByRole("status").textContent).toContain("Hệ thống đang tổng hợp nội dung cuộc họp");
      expect(screen.queryByText(/sẽ tự thử lại/)).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("refreshes history automatically after the server cooldown", async () => {
    vi.useFakeTimers();
    try {
      const network = vi.fn()
        .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "10" } }))
        .mockResolvedValueOnce(Response.json({ success: true, data: [{
          id: "test", title: "Cuộc họp chiều", createdAt: new Date().toISOString(), bytes: 500, status: "completed",
        }] }));
      vi.stubGlobal("fetch", network);
      render(<MeetingProvider account="company:user"><AssistantMeetingNotes storageScope="company:user:branch" /></MeetingProvider>);
      await act(async () => { fireEvent.click(screen.getByText("Lịch sử")); });
      expect(screen.getByText(/Đang chờ máy chủ/)).toBeTruthy();
      window.dispatchEvent(new Event("online"));
      await act(async () => { await vi.advanceTimersByTimeAsync(9999); });
      expect(network).toHaveBeenCalledOnce();
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(screen.getByText("Cuộc họp chiều")).toBeTruthy();
      expect(screen.queryByText(/Đang chờ máy chủ/)).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("shows pending results and cached minutes without reading local audio during a 429", async () => {
    const account = "company:user", scope = account + ":branch";
    const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
    const createdAt = new Date().toISOString();
    localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
    localStorage.setItem("igen_erp_meeting_minutes:" + scope, JSON.stringify([{
      id: "old", title: "Họp cũ", notes: "", fileName: "hop.webm", transcript: "Nội dung trước", summary: "Đã chốt lịch.", createdAt,
    }]));
    const segments = ["1798604770221.webm", "1798606570221.webm"];
    vi.spyOn(meetingAudioBackup, "list").mockResolvedValue([{ id, segments, createdAt }]);
    const read = vi.spyOn(meetingAudioBackup, "audio");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 429 })));
    render(<MeetingProvider account={account}><MeetingBar /><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    fireEvent.click(screen.getByText("Lịch sử"));
    fireEvent.click(await screen.findByText("Đang xử lý · Xem kết quả"));
    expect(screen.queryByText(/Bản ghi trên máy|Tải bản lưu trên máy|Tải ghi âm gốc/)).toBeNull();
    expect(screen.getByText("Tóm tắt AI")).toBeTruthy();
    expect(screen.getByText("Chưa có bản chép lời.")).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    expect(document.querySelector("audio")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Hệ thống đang tổng hợp nội dung cuộc họp/)).toBeNull();
    expect(screen.queryByRole("list", { name: "Lịch sử ghi chép" })).toBeNull();
    expect(screen.queryByText("Họp cũ")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Quay lại" }));
    fireEvent.click(screen.getByText("Họp cũ"));
    expect(screen.queryByText("Đang xử lý · Xem kết quả")).toBeNull();
    expect(screen.getByText("Đã chốt lịch.")).toBeTruthy();
    expect(screen.getByText("Nội dung trước")).toBeTruthy();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it("shows the transcript while processing and adds the AI summary without reopening history", async () => {
    const account = "company:user", scope = account + ":branch";
    const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
    const createdAt = new Date().toISOString();
    localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
    const row = { id, createdAt, title: "Họp chiều", notes: "", status: "processing", bytes: 12, segments: ["1798604770221.webm"] };
    vi.spyOn(meetingAudioBackup, "list").mockResolvedValue([row]);
    let finished = false;
    const fetcher = vi.fn(async (url: string) => Response.json({ success: true, data: url.endsWith("/meetings")
      ? [row] : { ...row, transcript: "Chốt lịch thứ hai.", ...(finished ? { status: "completed", summary: "Họp đầu tuần." } : {}) } }));
    vi.stubGlobal("fetch", fetcher);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(<MeetingProvider account={account}><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    await act(async () => { fireEvent.click(screen.getByText("Lịch sử")); });
    fireEvent.click(screen.getByText("Họp chiều"));
    expect(screen.getByRole("region", { name: "Chi tiết cuộc họp" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Lịch sử ghi chép" })).toBeNull();
    expect(screen.getByText("Chốt lịch thứ hai.")).toBeTruthy();
    expect(screen.getByText("Đang chờ bản tóm tắt AI.")).toBeTruthy();
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith(id))).toHaveLength(1);
    finished = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    expect(screen.getByText("Họp đầu tuần.")).toBeTruthy();
    expect(screen.getByText("Chốt lịch thứ hai.")).toBeTruthy();
    expect(document.querySelector("audio")).toBeNull();
  });

  it("keeps local audio backups out of offline history", async () => {
    const segment = "1798604770221.webm";
    vi.spyOn(meetingAudioBackup, "list").mockResolvedValue([{ id: "local", segments: [segment], createdAt: new Date().toISOString() }]);
    const audio = new Blob(["recording"]);
    const read = vi.spyOn(meetingAudioBackup, "audio").mockResolvedValue(audio);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<MeetingProvider account="company:user"><AssistantMeetingNotes storageScope="company:user:branch" /></MeetingProvider>);
    fireEvent.click(screen.getByText("Lịch sử"));
    expect(await screen.findByText(/Chưa tải được lịch sử/)).toBeTruthy();
    expect(screen.queryByText(/Bản ghi trên máy|Tải bản lưu trên máy/)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it("does not show the start recording button while an uploaded audio file is processing", async () => {
    let resolve!: (value: { id: string; text: string; createdAt: string }) => void;
    transcribe.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    render(workspace());
    fireEvent.click(screen.getByText("Tải âm thanh"));
    fireEvent.change(screen.getByLabelText("Tệp âm thanh cuộc họp"), {
      target: { files: [new File(["audio"], "hop.mp3", { type: "audio/mpeg" })] },
    });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Phân tích cuộc họp" })); });
    expect(screen.getByText("Hệ thống đang tổng hợp nội dung cuộc họp, vui lòng chờ một lát")).toBeTruthy();
    expect(document.querySelector(".assistant-thinking-dots")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bắt đầu ghi âm" })).toBeNull();
    expect(screen.queryByText(/ghi âm cuộc họp tiếp theo|bắt đầu ghi chép mới/i)).toBeNull();
    await act(async () => {
      resolve({ id: "u1", text: "Họp thứ ba.", createdAt: new Date().toISOString() });
      await vi.dynamicImportSettled();
    });
  });

  it("shows waiting status instead of a server error for a local meeting without summary yet", async () => {
    const scope = "company:user:branch";
    localStorage.setItem("igen_erp_meeting_minutes:" + scope, JSON.stringify([{
      id: "local-upload", title: "Buổi họp BNI", notes: "", fileName: "bni.mp3",
      transcript: "Nội dung bản chép lời đã có sẵn.", createdAt: new Date().toISOString(),
    }]));
    const fetcher = vi.fn(async (_url: string) => Response.json({ success: true, data: [] }));
    vi.stubGlobal("fetch", fetcher);
    render(<MeetingProvider account="company:user"><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    await start();
    fireEvent.click(screen.getByText("Lịch sử"));
    fireEvent.click(await screen.findByText("Buổi họp BNI"));
    expect(screen.getByText("Đang chờ bản tóm tắt AI.")).toBeTruthy();
    expect(screen.queryByText(/Chưa tải được kết quả từ máy chủ/)).toBeNull();
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes("local-upload"))).toHaveLength(0);
  });

  it("auto-dismisses inactive MeetingBar error notices after 6 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const account = "company:user", scope = account + ":branch";
    const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
    localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      success: true,
      data: {
        id, title: "Cuộc họp", status: "failed", bytes: 100, segments: [],
        createdAt: new Date().toISOString(), notes: "",
        error: "Không đủ lời nói đáng tin cậy để lập biên bản.",
      },
    })));
    render(<MeetingProvider account={account}><MeetingBar /><AssistantMeetingNotes storageScope={scope} /></MeetingProvider>);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(bar().getByRole("alert").textContent).toContain("Không đủ lời nói đáng tin cậy để lập biên bản.");
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(screen.queryByRole("region", { name: "Điều khiển cuộc họp" })).toBeNull();
  });

  it("validates audio uploads and shows an empty history in the popup", () => {
    render(<AssistantMeetingNotes standalone={false} />);
    fireEvent.click(screen.getByText("Tải âm thanh"));
    fireEvent.change(screen.getByLabelText("Tệp âm thanh cuộc họp"), { target: { files: [new File(["notes"], "hop.txt")] } });
    expect(screen.getByRole("alert").textContent).toContain("MP3");
    fireEvent.click(screen.getByText("Lịch sử"));
    expect(screen.getByText("Chưa có lịch sử")).toBeTruthy();
  });

  it("navigates via the ERP router without reloading the document", () => {
    const listener = vi.fn();
    window.addEventListener("popstate", listener, { once: true });
    render(<a href="/modules" onClick={followMeetingLink}>Phân hệ</a>);
    fireEvent.click(screen.getByText("Phân hệ"));
    expect(window.location.pathname).toBe("/modules");
    expect(listener).toHaveBeenCalledOnce();
    window.history.replaceState(null, "", "/");
  });
});
