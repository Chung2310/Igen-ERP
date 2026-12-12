// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeyGenAvatarBackgroundPanel } from "./HeyGenAvatarBackgroundPanel";
import { heygenApi, type HeyGenCompanyAsset } from "../../api/heygen";
import * as studioImageApi from "../../../../../components/common/assistantStudioImageApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sampleAssets: HeyGenCompanyAsset[] = [
  {
    id: "1",
    assetId: "scene-1",
    kind: "scene",
    name: "Phòng khám Luxdefa",
    url: "https://example.com/clinic.png",
    mimeType: "image/png",
    sizeBytes: 1024,
    createdAt: "2026-12-12T00:00:00Z",
  },
  {
    id: "2",
    assetId: "scene-2",
    kind: "scene",
    name: "Văn phòng hiện đại",
    url: "https://example.com/office.png",
    mimeType: "image/png",
    sizeBytes: 2048,
    createdAt: "2026-12-12T00:00:00Z",
  },
];

describe("HeyGenAvatarBackgroundPanel", () => {
  it("filters uploaded scenes by search and selects a clicked scene", () => {
    const onSelectAsset = vi.fn();
    render(
      <HeyGenAvatarBackgroundPanel
        sceneAssets={sampleAssets}
        selectedAssetId=""
        aspectRatio="16:9"
        onSelectAsset={onSelectAsset}
        onAssetUploaded={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Tìm khung cảnh đã tải lên"), {
      target: { value: "Luxdefa" },
    });

    expect(screen.getByTitle("Phòng khám Luxdefa")).toBeTruthy();
    expect(screen.queryByTitle("Văn phòng hiện đại")).toBeNull();

    fireEvent.click(screen.getByTitle("Phòng khám Luxdefa"));
    expect(onSelectAsset).toHaveBeenCalledWith("scene-1");
  });

  it("generates an AI background using the selected model tier and uploads it as a scene asset", async () => {
    const uploadedScene: HeyGenCompanyAsset = {
      id: "99",
      assetId: "scene-ai-99",
      kind: "scene",
      name: "ai-bg.png",
      url: "https://example.com/ai-bg.png",
      mimeType: "image/png",
      sizeBytes: 4096,
      createdAt: "2026-12-12T00:00:00Z",
    };

    const requestImagesSpy = vi.spyOn(studioImageApi, "requestStudioImages").mockResolvedValue({
      images: [{ url: "data:image/png;base64,iVBORw0KGgo=" }],
      model: "google/gemini-3-pro-image",
      aspectRatio: "9:16",
      tier: "nano-banana-pro-2k",
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Blob(["png-bytes"], { type: "image/png" }), { status: 200 }),
    );
    const uploadSpy = vi.spyOn(heygenApi, "uploadAsset").mockResolvedValue(uploadedScene);
    const onSelectAsset = vi.fn();
    const onAssetUploaded = vi.fn();

    render(
      <HeyGenAvatarBackgroundPanel
        sceneAssets={sampleAssets}
        selectedAssetId=""
        aspectRatio="9:16"
        onSelectAsset={onSelectAsset}
        onAssetUploaded={onAssetUploaded}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Chọn model tạo nền AI/i }));
    fireEvent.click(screen.getByRole("option", { name: /Nano Banana Pro · 2K/i }));
    fireEvent.change(screen.getByLabelText("Mô tả khung cảnh AI"), {
      target: { value: "Phòng khám sáng ấm áp" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Tạo nền bằng AI" }));

    await waitFor(() => {
      expect(requestImagesSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          aspectRatio: "9:16",
          count: 1,
          tier: "nano-banana-pro-2k",
        }),
      );
      expect(uploadSpy).toHaveBeenCalledWith(expect.any(File), "scene");
      expect(onAssetUploaded).toHaveBeenCalledWith(uploadedScene);
      expect(onSelectAsset).toHaveBeenCalledWith("scene-ai-99");
    });

    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Đã tạo và áp dụng nền AI.");
    fetchSpy.mockRestore();
  });
});
