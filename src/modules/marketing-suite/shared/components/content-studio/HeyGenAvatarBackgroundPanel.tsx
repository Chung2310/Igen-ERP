import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowRight, Check, ChevronDown, CloudUpload, Image as ImageIcon, LoaderCircle, Search, Sparkles } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { requestStudioImages } from "../../../../../components/common/assistantStudioImageApi";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import {
  assistantImageTierDetails,
  assistantImageTiers,
  type AssistantImageTier,
} from "../../../../../shared/assistant-image-generation";
import { heygenApi, type HeyGenCompanyAsset } from "../../api/heygen";

interface HeyGenAvatarBackgroundPanelProps {
  sceneAssets: HeyGenCompanyAsset[];
  selectedAssetId: string;
  aspectRatio: "16:9" | "9:16" | "1:1";
  onSelectAsset: (assetId: string) => void;
  onAssetUploaded: (asset: HeyGenCompanyAsset) => void;
}

const INITIAL_VISIBLE_COUNT = 6;

async function imageUrlToFile(imageUrl: string, fileName: string): Promise<File> {
  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error("Không thể tải ảnh AI vừa tạo để lưu làm khung cảnh.");
  }
  const blob = await response.blob();
  const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/png";
  const ext = mimeType.includes("jpeg") ? "jpg" : mimeType.includes("webp") ? "webp" : "png";
  return new File([blob], `${fileName}.${ext}`, { type: mimeType });
}

export function HeyGenAvatarBackgroundPanel({
  sceneAssets,
  selectedAssetId,
  aspectRatio,
  onSelectAsset,
  onAssetUploaded,
}: HeyGenAvatarBackgroundPanelProps) {
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [selectedTier, setSelectedTier] = useState<AssistantImageTier>("nano-banana-21-1k");
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(""), 3500);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const handleSelectScene = (assetId: string) => {
    setStatusMessage("");
    setErrorMessage("");
    onSelectAsset(assetId);
  };

  const filteredAssets = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return sceneAssets;
    return sceneAssets.filter((asset) => asset.name.toLowerCase().includes(query));
  }, [sceneAssets, search]);

  const visibleAssets = showAll ? filteredAssets : filteredAssets.slice(0, INITIAL_VISIBLE_COUNT);
  const hasMoreAssets = !showAll && filteredAssets.length > INITIAL_VISIBLE_COUNT;

  const handleUploadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading || generating) return;
    setErrorMessage("");
    setStatusMessage("");
    setUploading(true);
    try {
      const uploaded = await heygenApi.uploadAsset(file, "scene");
      onAssetUploaded(uploaded);
      onSelectAsset(uploaded.assetId);
      setStatusMessage("Đã tải lên và áp dụng khung cảnh.");
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : "Không thể tải ảnh nền lên. Vui lòng thử lại.");
    } finally {
      setUploading(false);
    }
  };

  const handleGenerateAiBackground = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedPrompt = aiPrompt.trim();
    if (!trimmedPrompt || generating || uploading) return;
    setErrorMessage("");
    setStatusMessage("");
    setGenerating(true);
    try {
      const generated = await requestStudioImages({
        prompt: `Ảnh nền khung cảnh sạch, không có người ở tiền cảnh, dùng làm phông nền video người dẫn AI: ${trimmedPrompt}`,
        aspectRatio,
        count: 1,
        tier: selectedTier,
      });
      const firstImageUrl = generated.images[0]?.url;
      if (!firstImageUrl) {
        throw new Error("AI chưa trả về ảnh khung cảnh. Vui lòng thử lại.");
      }
      const file = await imageUrlToFile(firstImageUrl, `ai-bg-${Date.now()}`);
      const uploaded = await heygenApi.uploadAsset(file, "scene");
      onAssetUploaded(uploaded);
      onSelectAsset(uploaded.assetId);
      setAiPrompt("");
      setStatusMessage("Đã tạo và áp dụng nền AI.");
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : "Không thể tạo nền bằng AI lúc này. Vui lòng thử lại.");
    } finally {
      setGenerating(false);
    }
  };

  const isBusy = uploading || generating;

  return (
    <div className="flex min-h-full flex-col justify-between gap-4">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Tìm khung cảnh đã tải lên"
              placeholder="Tìm kiếm"
              className="h-9 w-full rounded-full border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
            />
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(event) => void handleUploadFile(event)}
            className="hidden"
            tabIndex={-1}
          />
          <button
            type="button"
            disabled={isBusy}
            aria-label="Tải ảnh nền lên"
            title="Tải ảnh nền lên"
            onClick={() => fileInputRef.current?.click()}
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface transition-colors duration-150 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {uploading ? (
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <CloudUpload className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-on-surface">Tải lên</p>
            {selectedAssetId ? (
              <button
                type="button"
                onClick={() => handleSelectScene("")}
                className="cursor-pointer text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Dùng nền mặc định
              </button>
            ) : null}
          </div>

          {visibleAssets.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-outline-variant bg-surface px-4 py-6 text-center">
              <ImageIcon className="mb-2 size-5 text-on-surface-variant" aria-hidden="true" />
              <p className="text-xs text-on-surface-variant">
                {search.trim()
                  ? "Không tìm thấy khung cảnh phù hợp."
                  : "Chưa có khung cảnh nào. Tải ảnh lên hoặc tạo nền bằng AI bên dưới."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {visibleAssets.map((asset) => {
                const isSelected = selectedAssetId === asset.assetId;
                return (
                  <button
                    key={asset.assetId}
                    type="button"
                    aria-pressed={isSelected}
                    title={asset.name}
                    onClick={() => handleSelectScene(asset.assetId)}
                    className={cn(
                      "group relative aspect-square cursor-pointer overflow-hidden rounded-xl border bg-surface transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                      isSelected
                        ? "border-primary ring-1 ring-primary"
                        : "border-outline-variant hover:border-outline",
                    )}
                  >
                    <img
                      src={asset.url}
                      alt={asset.name}
                      className="size-full object-cover"
                    />
                    {isSelected ? (
                      <span
                        className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-primary text-on-primary shadow-xs"
                        aria-hidden="true"
                      >
                        <Check className="size-3" />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {hasMoreAssets ? (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-4 text-xs font-medium text-on-surface transition-colors duration-150 hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <ChevronDown className="size-3.5" aria-hidden="true" />
                <span>Xem thêm</span>
              </button>
            </div>
          ) : null}
        </div>

        {errorMessage ? (
          <p role="alert" className="rounded-lg border border-error/30 bg-error-container/30 px-3 py-2 text-xs text-error">
            {errorMessage}
          </p>
        ) : null}
        {statusMessage ? (
          <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
            {statusMessage}
          </p>
        ) : null}
      </div>

      <form
        onSubmit={(event) => void handleGenerateAiBackground(event)}
        className="space-y-2.5 rounded-2xl border border-primary/40 bg-surface-container-lowest p-3 shadow-xs focus-within:border-primary"
      >
        <textarea
          rows={3}
          value={aiPrompt}
          disabled={isBusy}
          onChange={(event) => setAiPrompt(event.target.value)}
          aria-label="Mô tả khung cảnh AI"
          placeholder="Thêm không khí ấm áp, ấm cúng..."
          className="w-full resize-none rounded-lg bg-surface px-2.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none disabled:opacity-60"
        />

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <StyledSelect
              ariaLabel="Chọn model tạo nền AI"
              value={selectedTier}
              disabled={isBusy}
              menuMinWidth={230}
              className="h-8 rounded-full px-2.5 text-xs"
              options={assistantImageTiers.map((tier) => {
                const detail = assistantImageTierDetails[tier];
                return {
                  value: tier,
                  label: `${detail.label} (${detail.credits} credit)`,
                  icon: <Sparkles className="size-3.5 text-primary" aria-hidden="true" />,
                };
              })}
              onChange={(nextValue) => setSelectedTier(nextValue as AssistantImageTier)}
            />
          </div>

          <button
            type="submit"
            disabled={isBusy || !aiPrompt.trim()}
            aria-label={generating ? "Đang tạo nền AI" : "Tạo nền bằng AI"}
            title={generating ? "Đang tạo nền AI..." : "Tạo nền bằng AI"}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-primary text-on-primary transition-colors duration-150 hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-outline-variant disabled:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {generating ? (
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <ArrowRight className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
