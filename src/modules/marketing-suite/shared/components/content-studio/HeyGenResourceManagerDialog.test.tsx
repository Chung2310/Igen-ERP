// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { heygenApi } from "../../api/heygen";
import { HeyGenResourceManagerDialog } from "./HeyGenResourceManagerDialog";

vi.mock("../../api/heygen", () => ({
  heygenApi: {
    listAssets: vi.fn(),
    getAvatarGroups: vi.fn(),
    uploadAsset: vi.fn(),
    createAvatar: vi.fn(),
    createAvatarConsent: vi.fn(),
    createVoice: vi.fn(),
    getVoiceStatus: vi.fn(),
    setAvatarDefaultVoice: vi.fn(),
    setAvatarDefaultScene: vi.fn(),
    deleteSceneAsset: vi.fn(),
    clearLibraryCache: vi.fn(),
  },
}));

vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn(async () => "data:image/png;base64,qr") },
}));

const originalMediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn((file: File) => `blob:${file.name}`) });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.mocked(heygenApi.listAssets).mockResolvedValue([]);
  vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalMediaDevicesDescriptor) {
    Object.defineProperty(navigator, "mediaDevices", originalMediaDevicesDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "mediaDevices");
  }
});

describe("HeyGenResourceManagerDialog", () => {
  it("asks for confirmation before creating a digital twin consent link", async () => {
    vi.mocked(heygenApi.uploadAsset).mockResolvedValue({
      id: "db-asset-1", assetId: "asset-training-1", kind: "avatar_footage", name: "training.mp4", url: "", mimeType: "video/mp4", sizeBytes: 100, createdAt: null,
    });
    vi.mocked(heygenApi.createAvatar).mockResolvedValue({
      avatar: { avatar_id: "avatar-1", name: "Người dẫn" },
      group: { id: "group-1", name: "Người dẫn" },
    });
    vi.mocked(heygenApi.createAvatarConsent).mockResolvedValue({
      consentUrl: "https://app.heygen.com/consent/group-1",
      expiresAt: "2026-12-10T10:00:00.000Z",
    });

    const { container } = render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Cách tạo avatar/i }));
    fireEvent.click(screen.getByRole("option", { name: "Digital twin từ video" }));
    fireEvent.change(screen.getByLabelText("Tên avatar"), { target: { value: "Người dẫn" } });
    const videoInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="video/mp4,video/webm"]');
    expect(videoInput).toBeTruthy();
    fireEvent.change(videoInput!, {
      target: { files: [new File(["video"], "training.mp4", { type: "video/mp4" })] },
    });
    fireEvent.submit(container.querySelector("form")!);

    await waitFor(() => expect(heygenApi.uploadAsset).toHaveBeenCalledWith(expect.any(File), "avatar_footage"));
    await waitFor(() => expect(heygenApi.createAvatar).toHaveBeenCalledWith(expect.objectContaining({
      type: "digital_twin",
      name: "Người dẫn",
      fileAssetId: "asset-training-1",
    })));
    const confirmation = await screen.findByRole("alertdialog");
    expect(within(confirmation).getByText("Tạo link consent cho digital twin?")).toBeTruthy();
    expect(heygenApi.createAvatarConsent).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole("button", { name: "Tạo link consent" }));

    await waitFor(() => expect(heygenApi.createAvatarConsent).toHaveBeenCalledWith("group-1", expect.any(String)));
    expect(heygenApi.createAvatarConsent).toHaveBeenCalledWith("group-1", expect.any(String));
    expect((await screen.findByRole("link", { name: /Mở trang xác nhận consent/ })).getAttribute("href")).toBe("https://app.heygen.com/consent/group-1");
    expect(await screen.findByRole("img", { name: "Mã QR mở trang xác nhận consent HeyGen" })).toBeTruthy();
  });

  it("previews multiple photo uploads and adds each photo to one avatar group", async () => {
    vi.mocked(heygenApi.uploadAsset).mockImplementation(async (file) => ({
      id: `db-${file.name}`,
      assetId: `asset-${file.name}`,
      kind: "avatar_photo",
      name: file.name,
      url: "",
      mimeType: file.type,
      sizeBytes: file.size,
      createdAt: null,
    }));
    vi.mocked(heygenApi.createAvatar)
      .mockResolvedValueOnce({ avatar: { id: "look-1" }, group: { id: "group-photos" } })
      .mockResolvedValueOnce({ avatar: { id: "look-2" }, group: { id: "group-photos" } });

    const { container } = render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Tên avatar"), { target: { value: "Người dẫn" } });
    const photoInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="image/jpeg,image/png"]');
    expect(photoInput?.multiple).toBe(true);

    fireEvent.change(photoInput!, {
      target: {
        files: [
          new File(["front"], "presenter-front.png", { type: "image/png" }),
          new File(["side"], "presenter-side.jpg", { type: "image/jpeg" }),
        ],
      },
    });

    expect(await screen.findByRole("img", { name: "Xem trước presenter-front.png" })).toBeTruthy();
    expect(await screen.findByRole("img", { name: "Xem trước presenter-side.jpg" })).toBeTruthy();
    fireEvent.submit(container.querySelector("form")!);

    await waitFor(() => expect(heygenApi.createAvatar).toHaveBeenCalledTimes(2));
    expect(heygenApi.createAvatar).toHaveBeenNthCalledWith(1, expect.objectContaining({
      type: "photo",
      name: "Người dẫn",
      fileAssetId: "asset-presenter-front.png",
      avatarGroupId: undefined,
    }));
    expect(heygenApi.createAvatar).toHaveBeenNthCalledWith(2, expect.objectContaining({
      type: "photo",
      name: "Người dẫn",
      fileAssetId: "asset-presenter-side.jpg",
      avatarGroupId: "group-photos",
    }));
    expect(screen.getByText(/Đã gửi 2\/2 ảnh thành look/)).toBeTruthy();
  });

  it("does not offer consent for a photo-only avatar group", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      id: "photo-group",
      name: "Photo only",
      consentStatus: "not_submitted",
      status: "completed",
    }]);

    render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    await waitFor(() => expect(heygenApi.getAvatarGroups).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Nhóm avatar/i }));
    fireEvent.click(await screen.findByRole("option", { name: /Photo only/ }));

    expect(screen.queryByRole("button", { name: "Tạo link consent" })).toBeNull();
    expect(screen.getByText(/Chỉ digital twin tạo từ video mới cần consent/)).toBeTruthy();
    expect(heygenApi.createAvatarConsent).not.toHaveBeenCalled();
  });

  it("offers a fresh consent link for a digital twin group awaiting consent", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      id: "digital-twin-group",
      name: "Digital twin",
      consentStatus: "pending",
      status: "pending_consent",
    }]);
    vi.mocked(heygenApi.createAvatarConsent).mockResolvedValue({
      consentUrl: "https://app.heygen.com/consent/digital-twin-group",
      expiresAt: "2026-12-10T10:00:00.000Z",
    });

    render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    await waitFor(() => expect(heygenApi.getAvatarGroups).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Nhóm avatar/i }));
    fireEvent.click(await screen.findByRole("option", { name: /Digital twin/ }));
    expect(screen.queryByText(/Trạng thái consent:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tạo link consent" }));

    await waitFor(() => expect(heygenApi.createAvatarConsent).toHaveBeenCalledWith("digital-twin-group", expect.any(String)));
    expect((await screen.findByRole("link", { name: /Mở trang xác nhận consent/ })).getAttribute("href")).toBe("https://app.heygen.com/consent/digital-twin-group");
    expect(await screen.findByRole("img", { name: "Mã QR mở trang xác nhận consent HeyGen" })).toBeTruthy();
  });

  it("shows the HeyGen review status for a consent submitted from a phone", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      id: "digital-twin-group",
      name: "Người dẫn",
      consentStatus: "pending",
      status: "processing",
      hasDigitalTwin: true,
    }]);

    render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    await waitFor(() => expect(heygenApi.getAvatarGroups).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Nhóm avatar/i }));
    fireEvent.click(await screen.findByRole("option", { name: /Người dẫn/ }));

    expect(await screen.findByRole("status", { name: "" })).toBeTruthy();
    expect(screen.getByText(/HeyGen đã nhận video xác nhận cho avatar “Người dẫn” và đang xác minh/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tạo link consent" })).toBeNull();
  });

  it("lists all avatars, shows existing voices, and assigns a new voice to the selected avatar", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([
      {
        id: "photo-needs-voice",
        name: "Avatar ảnh chưa có voice",
        previewImage: "https://cdn.example.com/avatar.jpg",
        defaultVoiceId: "",
        consentStatus: "not_submitted",
        status: "completed",
      },
      {
        id: "photo-has-voice",
        name: "Avatar đã có voice",
        defaultVoiceId: "voice-existing",
        consentStatus: "not_submitted",
        status: "completed",
      },
    ]);
    vi.mocked(heygenApi.uploadAsset).mockResolvedValue({
      id: "db-audio-1", assetId: "asset-audio-1", kind: "voice_recording", name: "voice.mp3", url: "", mimeType: "audio/mpeg", sizeBytes: 100, createdAt: null,
    });
    vi.mocked(heygenApi.createVoice).mockResolvedValue({ voiceId: "voice-new", jobStatus: "completed" });
    vi.mocked(heygenApi.getVoiceStatus)
      .mockResolvedValueOnce({ id: "voice-new", name: "Giọng mới", state: "pending", previewAudioUrl: "", language: "vi-VN", errorMessage: "" })
      .mockResolvedValueOnce({ id: "voice-new", name: "Giọng mới", state: "active", previewAudioUrl: "", language: "vi-VN", errorMessage: "" });
    vi.mocked(heygenApi.setAvatarDefaultVoice).mockResolvedValue();

    const { container } = render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));

    expect(await screen.findByRole("heading", { name: "Avatar và voice mặc định (2)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Avatar đã có voice/ })).toBeTruthy();
    expect(screen.getByText("Đã có voice mặc định · chọn để thay")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Avatar ảnh chưa có voice/ }));
    fireEvent.change(screen.getByLabelText("Tên voice"), { target: { value: "Giọng Việt" } });
    const audioInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="audio/mpeg,audio/wav,audio/mp4,audio/webm,.mp3,.wav,.m4a"]');
    expect(audioInput).toBeTruthy();
    fireEvent.change(audioInput!, {
      target: { files: [new File(["audio"], "voice.mp3", { type: "audio/mpeg" })] },
    });
    fireEvent.submit(container.querySelector("form")!);

    expect(await screen.findByText(/Khi sẵn sàng, voice sẽ thành voice mặc định của avatar “Avatar ảnh chưa có voice”/)).toBeTruthy();
    expect(heygenApi.setAvatarDefaultVoice).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Làm mới trạng thái" }));
    await waitFor(() => expect(heygenApi.setAvatarDefaultVoice).toHaveBeenCalledWith("photo-needs-voice", "voice-new"));
    expect(await screen.findByText(/Voice “Giọng Việt” đã được gắn làm voice mặc định cho avatar “Avatar ảnh chưa có voice”/)).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Avatar và voice mặc định (2)" })).toBeTruthy();
  });

  it("assigns a default scene to an avatar from the ERP resource manager", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      id: "scene-group",
      name: "Người dẫn",
      consentStatus: "not_submitted",
      status: "completed",
    }]);
    vi.mocked(heygenApi.listAssets).mockResolvedValue([{
      id: "scene-db-1", assetId: "scene-office", kind: "scene", name: "Văn phòng", url: "https://cdn.example.com/office.jpg", mimeType: "image/jpeg", sizeBytes: 100, createdAt: null,
    }]);
    vi.mocked(heygenApi.setAvatarDefaultScene).mockResolvedValue();

    render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Khung cảnh" }));
    const sceneSelect = await screen.findByRole("button", { name: /Khung cảnh mặc định · Người dẫn/i });
    fireEvent.click(sceneSelect);
    fireEvent.click(await screen.findByRole("option", { name: "Văn phòng" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu cảnh" }));

    await waitFor(() => expect(heygenApi.setAvatarDefaultScene).toHaveBeenCalledWith("scene-group", "scene-office"));
    expect(await screen.findByText(/Đã đặt “Văn phòng” làm khung cảnh mặc định cho avatar “Người dẫn”/)).toBeTruthy();
  });

  it("replaces an avatar's current default voice with the newly created voice", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      id: "avatar-with-voice",
      name: "Avatar có voice",
      defaultVoiceId: "voice-old",
      consentStatus: "not_submitted",
      status: "completed",
    }]);
    vi.mocked(heygenApi.uploadAsset).mockResolvedValue({
      id: "db-audio-2", assetId: "asset-audio-2", kind: "voice_recording", name: "voice.mp3", url: "", mimeType: "audio/mpeg", sizeBytes: 100, createdAt: null,
    });
    vi.mocked(heygenApi.createVoice).mockResolvedValue({ voiceId: "voice-new", jobStatus: "completed" });
    vi.mocked(heygenApi.getVoiceStatus).mockResolvedValue({
      id: "voice-new", name: "Giọng mới", state: "active", previewAudioUrl: "", language: "vi-VN", errorMessage: "",
    });
    vi.mocked(heygenApi.setAvatarDefaultVoice).mockResolvedValue();

    const { container } = render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    fireEvent.click(await screen.findByRole("button", { name: /Avatar có voice/ }));
    fireEvent.change(screen.getByLabelText("Tên voice"), { target: { value: "Giọng mới" } });
    const audioInput = container.querySelector<HTMLInputElement>('input[type="file"][accept="audio/mpeg,audio/wav,audio/mp4,audio/webm,.mp3,.wav,.m4a"]');
    fireEvent.change(audioInput!, { target: { files: [new File(["audio"], "voice.mp3", { type: "audio/mpeg" })] } });
    fireEvent.submit(container.querySelector("form")!);

    await waitFor(() => expect(heygenApi.setAvatarDefaultVoice).toHaveBeenCalledWith("avatar-with-voice", "voice-new"));
    expect(await screen.findByText(/đã thay voice trước đó/)).toBeTruthy();
  });

  it("records audio directly from the microphone and uses it to create a voice", async () => {
    const stopTrack = vi.fn();
    const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });

    class FakeMediaRecorder {
      static isTypeSupported = vi.fn(() => true);
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onstop: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      state: RecordingState = "inactive";
      mimeType: string;

      constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
        this.mimeType = options?.mimeType || "audio/webm";
      }

      start() {
        this.state = "recording";
      }

      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["voice sample"], { type: this.mimeType }) } as BlobEvent);
        this.onstop?.(new Event("stop"));
      }
    }
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    vi.mocked(heygenApi.uploadAsset).mockImplementation(async (file) => ({
      id: "db-recording", assetId: "recording-asset", kind: "voice_recording", name: file.name, url: "", mimeType: file.type, sizeBytes: file.size, createdAt: null,
    }));
    vi.mocked(heygenApi.createVoice).mockResolvedValue({ voiceId: "voice-recorded", jobStatus: "pending" });
    vi.mocked(heygenApi.getVoiceStatus).mockResolvedValue({
      id: "voice-recorded", name: "Voice thu âm", state: "pending", previewAudioUrl: "", language: "vi-VN", errorMessage: "",
    });

    const { container } = render(<HeyGenResourceManagerDialog onClose={vi.fn()} onScenesChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Thu âm trực tiếp" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("Tên voice"), { target: { value: "Voice thu âm" } });
    fireEvent.click(screen.getByRole("button", { name: "Thu âm trực tiếp" }));

    expect(await screen.findByRole("status", { name: "" })).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    fireEvent.click(screen.getByRole("button", { name: "Dừng thu âm" }));
    expect(await screen.findByText("Đã sẵn sàng 1 tệp ghi âm.")).toBeTruthy();
    expect(screen.getByLabelText("Nghe thử bản ghi voice")).toBeTruthy();
    expect(stopTrack).toHaveBeenCalledOnce();

    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(heygenApi.uploadAsset).toHaveBeenCalledWith(
      expect.objectContaining({ name: expect.stringMatching(/ghi-am-heygen-\d+\.webm/), type: "audio/webm" }),
      "voice_recording",
    ));
    expect(heygenApi.createVoice).toHaveBeenCalledWith(expect.objectContaining({ audioAssetIds: ["recording-asset"] }));
  });

  it("opens consent management after choosing to do consent later", async () => {
    const onOpenConsentManager = vi.fn();
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      id: "group-1",
      name: "Người dẫn",
      consentStatus: "not_submitted",
      status: "pending_consent",
    }]);
    vi.mocked(heygenApi.uploadAsset).mockResolvedValue({
      id: "db-asset-1", assetId: "asset-training-1", kind: "avatar_footage", name: "training.mp4", url: "", mimeType: "video/mp4", sizeBytes: 100, createdAt: null,
    });
    vi.mocked(heygenApi.createAvatar).mockResolvedValue({
      avatar: { avatar_id: "avatar-1", name: "Người dẫn" },
      group: { id: "group-1", name: "Người dẫn" },
    });
    vi.mocked(heygenApi.createAvatarConsent).mockResolvedValue({
      consentUrl: "https://app.heygen.com/consent/group-1",
      expiresAt: "2026-12-10T10:00:00.000Z",
    });

    const { container } = render(<HeyGenResourceManagerDialog onClose={vi.fn()} onOpenConsentManager={onOpenConsentManager} onScenesChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Cách tạo avatar/i }));
    fireEvent.click(screen.getByRole("option", { name: "Digital twin từ video" }));
    fireEvent.change(screen.getByLabelText("Tên avatar"), { target: { value: "Người dẫn" } });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"][accept="video/mp4,video/webm"]')!, {
      target: { files: [new File(["video"], "training.mp4", { type: "video/mp4" })] },
    });
    fireEvent.submit(container.querySelector("form")!);

    const confirmation = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmation).getByRole("button", { name: "Để sau" }));

    expect(await screen.findByText(/Bạn có thể tạo link consent sau/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Mở quản lý consent" }));
    expect(onOpenConsentManager).toHaveBeenCalledOnce();
    expect(heygenApi.createAvatarConsent).not.toHaveBeenCalled();
  });
});
