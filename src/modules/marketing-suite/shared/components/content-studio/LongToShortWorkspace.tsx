import { useStudioBatch } from "../../../../../components/common/StudioPostContext";
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars, react-hooks/exhaustive-deps */
import React, { useEffect, useState } from "react";
import {
  Scissors,
  Sparkles,
  Copy,
  Download,
  ExternalLink,
  AlertCircle,
  RefreshCw,
  Check,
  Flame,
  Clock,
  Film,
  ChevronRight,
  Upload,
  X,
} from "lucide-react";
import { opusclipService, OpusClipProject } from "../../services/opusclipService";
import { socketService } from "../../../../../services/socketService";
import { toast } from "../../../../../pages/Toast";
import { getAccessToken } from "../../services/authService";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { AssistantStudioBreadcrumb } from "../../../../../components/common/AssistantStudioBreadcrumb";
import {
  AssistantStudioHistoryAction,
  AssistantStudioHistoryDrawer,
} from "../../../../../components/common/AssistantStudioHistoryDrawer";
import {
  AssistantStudioHeroSlideshow,
  type AssistantStudioHeroSlide,
} from "../../../../../components/common/AssistantStudioHeroSlideshow";
import {
  assistantStudioTitleAccentClass,
  assistantStudioTitleClass,
} from "../../../../../components/common/assistantStudioTitleStyles";
import { cn } from "../../../../student-management/lib/utils";

const LENGTH_OPTIONS = [
  { value: "auto", label: "Tự động (Auto)" },
  { value: "<30s", label: "< 30 giây" },
  { value: "30s-60s", label: "30s – 60s" },
  { value: "60s-90s", label: "60s – 90s" },
  { value: "90s-3m", label: "90s – 3 phút" },
];

const SOURCE_LANG_OPTIONS = [
  { value: "auto", label: "Tự nhận diện (Auto)" },
  { value: "vi", label: "Tiếng Việt (vi)" },
  { value: "en", label: "Tiếng Anh (en)" },
];

const longToShortHeroSlides: readonly AssistantStudioHeroSlide[] = [
  {
    src: "/ai-studio-long-to-short-hero.png",
    alt: "Minh họa cắt video ngang thành các clip dọc 9:16 nổi bật bằng AI",
  },
  {
    src: "/ai-studio-long-to-short-hero-2.png",
    alt: "Minh họa trích xuất đoạn podcast và phỏng vấn thành video ngắn có phụ đề bằng AI",
  },
  {
    src: "/ai-studio-long-to-short-hero-3.png",
    alt: "Minh họa chuyển đổi vlog dài thành nhiều clip ngắn sẵn sàng đăng tải bằng AI",
  },
];

const focusRingClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
const inputClass =
  "block h-10 w-full rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface placeholder:text-slate-400 dark:placeholder:text-on-surface-variant/55 focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60";

export default function LongToShortTab({ onBack }: { onBack?: () => void }) {
  const batch = useStudioBatch();
  const saved = batch?.current?.tool === "long-to-short" ? batch.current.clip : undefined;
  const [videoUrl, setVideoUrl] = useState(saved?.videoUrl ?? "");
  const [name, setName] = useState(saved?.name ?? "");
  const [lengthOption, setLengthOption] = useState(saved?.lengthOption ?? "auto");
  const [sourceLang, setSourceLang] = useState(saved?.sourceLang ?? "auto");
  const [brandTemplateId, setBrandTemplateId] = useState(saved?.brandTemplateId ?? "");

  const [projects, setProjects] = useState<OpusClipProject[]>([]);
  const [selectedProject, setSelectedProject] = useState<OpusClipProject | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [copiedTextId, setCopiedTextId] = useState<string | null>(null);

  // Load projects list
  const fetchProjects = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await opusclipService.getProjects(1, 20);
      setProjects(res.list || []);

      // Update selected project if active
      if (selectedProject) {
        const updated = (res.list || []).find((p) => p.projectId === selectedProject.projectId);
        if (updated) {
          setSelectedProject(updated);
        }
      }
    } catch (err: any) {
      console.error("Lỗi lấy danh sách dự án:", err);
      toast.error(err.message || "Không thể tải danh sách dự án.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();

    // Đăng ký nhận sự kiện realtime qua Socket.IO khi Opus xử lý xong
    const unsubComplete = socketService.on("opusclip:completed", (data: any) => {
      console.log("[Socket] OpusClip project completed:", data);
      toast.success(`Dự án video ngắn #${data.projectId} đã xử lý hoàn tất!`);
      fetchProjects(true);
    });

    const unsubFailed = socketService.on("opusclip:failed", (data: any) => {
      console.error("[Socket] OpusClip project failed:", data);
      toast.error(`Dự án #${data.projectId} xử lý thất bại: ${data.error}`);
      fetchProjects(true);
    });

    return () => {
      unsubComplete();
      unsubFailed();
    };
  }, [selectedProject?.projectId]);

  // Handle upload local video file in chunks directly to Cloudinary
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Giới hạn dung lượng video tối đa 1.5GB cho video dài 20-30 phút
    const MAX_SIZE = 1500 * 1024 * 1024; // 1.5GB
    if (file.size > MAX_SIZE) {
      toast.error("Dung lượng video không được vượt quá 1.5GB.");
      return;
    }

    setUploading(true);
    setUploadProgress(0);

    try {
      // 1. Tạo các tham số cần ký
      const timestamp = Math.round(Date.now() / 1000).toString();
      const folder = "igen_erp/opusclip";
      const paramsToSign = {
        timestamp,
        folder,
      };

      // 2. Gọi backend lấy chữ ký bảo mật
      const signRes = await fetch("/api/v1/media/sign-upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getAccessToken()}`,
        },
        body: JSON.stringify({ paramsToSign }),
      });

      if (!signRes.ok) {
        const errText = await signRes.text();
        throw new Error(`Không thể lấy chữ ký tải lên từ máy chủ: ${errText}`);
      }

      const { signature, apiKey, cloudName } = await signRes.json();

      // 3. Tiến hành tải lên theo phân đoạn (Chunked Upload) trực tiếp sang Cloudinary
      // Sử dụng chunk 6MB (Cloudinary yêu cầu từ 5MB - 100MB cho mỗi chunk)
      const chunkSize = 6 * 1024 * 1024;
      const totalSize = file.size;
      const uniqueUploadId = "igen_upload_" + Math.random().toString(36).substring(2, 15);

      let start = 0;
      let secureUrl = "";

      while (start < totalSize) {
        const end = Math.min(start + chunkSize, totalSize);
        const chunk = file.slice(start, end);

        const formData = new FormData();
        formData.append("file", chunk);
        formData.append("api_key", apiKey);
        formData.append("timestamp", timestamp);
        formData.append("signature", signature);
        formData.append("folder", folder);

        const headers: Record<string, string> = {
          "X-Unique-Upload-Id": uniqueUploadId,
          "Content-Range": `bytes ${start}-${end - 1}/${totalSize}`,
        };

        const uploadUrl = `https://api.cloudinary.com/v1_1/${cloudName}/video/upload`;

        const response = await fetch(uploadUrl, {
          method: "POST",
          headers,
          body: formData,
        });

        if (!response.ok) {
          const errText = await response.text();
          let detail = errText;
          try {
            const parsed = JSON.parse(errText) as { error?: { message?: string } | string; message?: string };
            if (typeof parsed.error === "string") detail = parsed.error;
            else if (typeof parsed.error?.message === "string") detail = parsed.error.message;
            else if (typeof parsed.message === "string") detail = parsed.message;
          } catch {
            // Plain text error body
          }
          const fileMb = Math.round(totalSize / (1024 * 1024));
          const maxMatch = detail.match(/maximum(?:\s+file\s+size)?\s+is\s+(\d+)/i);
          if (response.status === 413 || /file size too large|payload too large|too large/i.test(detail)) {
            const maxMb = maxMatch ? Math.round(Number(maxMatch[1]) / (1024 * 1024)) : null;
            throw new Error(
              maxMb
                ? `Video quá dung lượng cho phép (${fileMb} MB). Hệ thống hiện chỉ hỗ trợ tải trực tiếp tối đa ${maxMb} MB — vui lòng nén video hoặc dán link Google Drive / YouTube.`
                : `Video quá dung lượng cho phép (${fileMb} MB). Vui lòng nén video nhỏ hơn hoặc dán link Google Drive / YouTube.`,
            );
          }
          if (/invalid video|unsupported|format|resource_type/i.test(detail)) {
            throw new Error("Định dạng video không được hỗ trợ. Vui lòng chọn tệp MP4, MOV hoặc WebM.");
          }
          if (response.status === 401 || response.status === 403) {
            throw new Error("Phiên tải lên không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.");
          }
          if (response.status === 420 || response.status === 429) {
            throw new Error("Hệ thống lưu trữ đang quá tải tạm thời. Vui lòng thử lại sau ít phút.");
          }
          throw new Error(`Tải video lên thất bại (mã ${response.status}). Vui lòng thử lại hoặc dán link Google Drive / YouTube.`);
        }

        const data = await response.json();

        // Cập nhật phần trăm tiến trình
        const progress = Math.round((end / totalSize) * 100);
        setUploadProgress(progress);

        if (end === totalSize) {
          secureUrl = data.secure_url;
        }

        start = end;
      }

      if (secureUrl) {
        setVideoUrl(secureUrl);
        toast.success("Tải lên thành công!");
      } else {
        throw new Error("Tải lên hoàn tất nhưng không nhận được URL video.");
      }
    } catch (err: any) {
      console.error("Lỗi tải video chunked:", err);
      toast.error(err.message || "Tải video thất bại. Vui lòng thử lại.");
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  // Handle submit new project
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoUrl) {
      toast.error("Vui lòng nhập link video.");
      return;
    }

    if (batch) return batch.save({ post: batch.post, tool: "long-to-short", ratio: "9:16", clip: { videoUrl, name, lengthOption, sourceLang, brandTemplateId } });
    setSubmitting(true);
    try {
      const newProj = await opusclipService.createProject({
        videoUrl,
        name: name || undefined,
        lengthOption,
        sourceLang,
        brandTemplateId: brandTemplateId || undefined,
      });

      toast.success("Khởi tạo dự án cắt video AI thành công! Video đang được phân tích.");
      setVideoUrl("");
      setName("");

      // Reload list and set as selected
      await fetchProjects(true);
      setSelectedProject(newProj);
    } catch (err: any) {
      toast.error(err.message || "Khởi tạo dự án thất bại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectProject = async (proj: OpusClipProject) => {
    setSelectedProject(proj);
    setShowHistory(false);
    // Nếu project đang xử lý, fetch chi tiết để sync trạng thái mới từ API
    if (proj.status === "processing") {
      try {
        const detail = await opusclipService.getProjectDetail(proj.projectId);
        setSelectedProject(detail);
        // Cập nhật lại vào list cục bộ
        setProjects((prev) => prev.map((p) => (p.projectId === proj.projectId ? detail : p)));
      } catch (err) {
        console.warn("Lỗi đồng bộ trạng thái dự án:", err);
      }
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTextId(id);
    toast.success("Đã sao chép vào bộ nhớ tạm!");
    setTimeout(() => setCopiedTextId(null), 2000);
  };

  // Helper render badges
  const getStatusBadge = (status: string) => {
    switch (status) {
      case "completed":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <Check className="size-3" aria-hidden="true" /> Hoàn thành
          </span>
        );
      case "failed":
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-error/25 bg-error/10 px-2 py-0.5 text-xs font-medium text-error">
            <AlertCircle className="size-3" aria-hidden="true" /> Thất bại
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            <Clock className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Đang cắt…
          </span>
        );
    }
  };

  const getViralScoreColor = (score: number) => {
    if (score >= 85) return "border-emerald-500/30 bg-emerald-50 text-emerald-700";
    if (score >= 70) return "border-amber-500/30 bg-amber-50 text-amber-700";
    return "border-rose-500/30 bg-rose-50 text-rose-700";
  };

  return (
    <div
      id="long_to_short_root"
      className="relative grid h-full min-h-0 min-w-0 overflow-hidden font-sans lg:h-[calc(100dvh-4rem)] lg:max-h-[calc(100dvh-4rem)] lg:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]"
    >
      <div className="absolute right-4 top-3 z-20 sm:right-8 sm:top-4">
        <AssistantStudioHistoryAction
          open={showHistory}
          onClick={() => {
            setShowHistory(true);
            void fetchProjects();
          }}
        />
      </div>

      {/* LEFT SIDEBAR: Form cấu hình */}
      <form
        aria-label="Thiết lập cắt video dài thành video ngắn"
        onSubmit={handleSubmit}
        className="flex h-full min-h-0 min-w-0 shrink-0 flex-col border-b border-outline-variant bg-surface-container-lowest lg:border-b-0 lg:border-r"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4 sm:p-5">
          {onBack && (
            <div className="mb-1">
              <AssistantStudioBreadcrumb title="Cắt video dài thành video ngắn" onBack={onBack} truncateTitle />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="lts-video-url" className="text-sm font-medium text-on-surface">
              Đường dẫn video <span className="text-error">*</span>
            </label>
            <input
              id="lts-video-url"
              type="url"
              required
              placeholder="Dán link YouTube, Google Drive hoặc URL trực tiếp…"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              className={inputClass}
              disabled={uploading}
            />

            {/* Tải lên video cục bộ */}
            <label className="mt-1 flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-outline-variant bg-surface-container-low/50 px-3 py-2 text-sm font-medium text-primary transition-colors duration-150 hover:border-primary hover:bg-primary/5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 focus-within:ring-offset-surface">
              {uploading ? (
                <>
                  <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  <span className="tabular-nums">Đang tải tệp lên: {uploadProgress}%</span>
                </>
              ) : (
                <>
                  <Upload className="size-4" aria-hidden="true" />
                  <span>Tải tệp video từ máy tính</span>
                </>
              )}
              <input
                type="file"
                accept="video/*"
                className="sr-only"
                onChange={handleFileUpload}
                disabled={uploading}
              />
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="lts-project-name" className="text-sm font-medium text-on-surface">
              Tên dự án <span className="font-normal text-on-surface-variant">(tùy chọn)</span>
            </label>
            <input
              id="lts-project-name"
              type="text"
              placeholder="Ví dụ: Review công nghệ số 01"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-on-surface">Độ dài clip ngắn</span>
              <StyledSelect
                appearance="erp"
                ariaLabel="Độ dài clip ngắn"
                value={lengthOption}
                onChange={value => setLengthOption(value as typeof lengthOption)}
                options={LENGTH_OPTIONS}
                className="h-10 rounded-md"
                menuClassName="rounded-md [&_[role=option]]:rounded-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-on-surface">Ngôn ngữ gốc</span>
              <StyledSelect
                appearance="erp"
                ariaLabel="Ngôn ngữ gốc"
                value={sourceLang}
                onChange={setSourceLang}
                options={SOURCE_LANG_OPTIONS}
                className="h-10 rounded-md"
                menuClassName="rounded-md [&_[role=option]]:rounded-sm"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="lts-brand-template" className="text-sm font-medium text-on-surface">
              Brand Template ID <span className="font-normal text-on-surface-variant">(tùy chọn)</span>
            </label>
            <input
              id="lts-brand-template"
              type="text"
              placeholder="Nhập Template ID nếu có"
              value={brandTemplateId}
              onChange={(e) => setBrandTemplateId(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-outline-variant bg-surface-container-lowest px-4 py-3 sm:px-5">
          <button
            type="submit"
            disabled={submitting || uploading}
            className={cn(
              "inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-on-primary transition-colors duration-150 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50",
              focusRingClass,
            )}
          >
            {submitting ? (
              <>
                <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>Đang khởi tạo dự án…</span>
              </>
            ) : (
              <>
                <Scissors className="size-4" aria-hidden="true" />
                <span>{batch ? "Lưu cấu hình · Dùng clip có điểm cao nhất" : "Bắt đầu cắt video AI"}</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* RIGHT MAIN STAGE: Selected Project Details or Hero Slideshow */}
      <section
        aria-label="Kết quả cắt video"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 pb-8 pt-6 sm:px-8 sm:pt-12"
      >
        {selectedProject ? (
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col">
            {/* Selected Project Header */}
            <div className="mb-5 flex flex-col justify-between gap-3 border-b border-outline-variant pb-4 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <h2 className="truncate text-balance text-base font-semibold text-on-surface">
                  {selectedProject.name || `Dự án #${selectedProject.projectId}`}
                </h2>
                <a
                  href={selectedProject.videoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={cn("mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline", focusRingClass)}
                >
                  <span>Xem video gốc</span>
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </div>
              <div className="flex items-center gap-2">
                {getStatusBadge(selectedProject.status)}
                {selectedProject.status === "processing" && (
                  <button
                    type="button"
                    aria-label="Đồng bộ trạng thái dự án"
                    onClick={() => handleSelectProject(selectedProject)}
                    className={cn(
                      "inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface",
                      focusRingClass,
                    )}
                    title="Đồng bộ trạng thái"
                  >
                    <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Đóng chi tiết dự án"
                  onClick={() => setSelectedProject(null)}
                  className={cn(
                    "inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface",
                    focusRingClass,
                  )}
                  title="Đóng chi tiết"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Processing View */}
            {selectedProject.status === "processing" && (
              <div role="status" className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                <div className="relative mb-5 flex size-14 items-center justify-center">
                  <div className="size-14 animate-spin rounded-full border-2 border-outline-variant border-t-primary motion-reduce:animate-none" />
                  <Scissors className="absolute size-5 text-primary" aria-hidden="true" />
                </div>
                <h3 className="text-balance text-sm font-semibold text-on-surface">AI đang tiến hành cắt video dài…</h3>
                <p className="mt-2 max-w-sm text-pretty text-xs leading-relaxed text-on-surface-variant">
                  Hệ thống đang phân tích nội dung, trích xuất phụ đề và dựng các clip ngắn dọc 9:16. Quá trình này thường mất 3–8 phút và sẽ tự động cập nhật khi hoàn tất.
                </p>
              </div>
            )}

            {/* Failed View */}
            {selectedProject.status === "failed" && (
              <div role="alert" className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-error/10 text-error">
                  <AlertCircle className="size-6" aria-hidden="true" />
                </div>
                <h3 className="text-balance text-sm font-semibold text-error">Xử lý video AI thất bại</h3>
                <p className="mt-1.5 max-w-sm text-pretty text-xs leading-relaxed text-on-surface-variant">
                  {selectedProject.error || "Không rõ nguyên nhân. Vui lòng kiểm tra lại chất lượng hoặc đường dẫn video nguồn."}
                </p>
              </div>
            )}

            {/* Completed Clips Grid View */}
            {selectedProject.status === "completed" && (
              <div className="flex-1 space-y-5">
                {!selectedProject.clips || selectedProject.clips.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-outline-variant bg-surface-container-low/50 py-16 text-center text-sm text-on-surface-variant">
                    AI không tìm thấy phân cảnh ngắn phù hợp trong video này.
                  </div>
                ) : (
                  <div>
                    <div className="mb-4 flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/10 px-3.5 py-2.5 text-sm text-on-surface">
                      <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>
                        AI đã tạo{" "}
                        <strong className="font-semibold tabular-nums text-primary">{selectedProject.clips.length} clip ngắn</strong>{" "}
                        nổi bật từ video gốc.
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {selectedProject.clips.map((clip) => {
                        const copyIdTitle = `${clip.clipId}-title`;
                        const copyIdDesc = `${clip.clipId}-desc`;

                        return (
                          <article
                            key={clip.clipId}
                            className="flex flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest"
                          >
                            {/* 9:16 Video Player Area */}
                            <div className="relative flex aspect-[9/16] max-h-[360px] w-full items-center justify-center overflow-hidden bg-black">
                              <video
                                src={clip.videoUrl}
                                controls
                                preload="metadata"
                                className="size-full object-contain"
                              />
                              <div
                                className={cn(
                                  "absolute right-3 top-3 z-10 flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums shadow-xs",
                                  getViralScoreColor(clip.viralityScore),
                                )}
                              >
                                <Flame className="size-3.5 fill-current" aria-hidden="true" />
                                <span>{clip.viralityScore}/100</span>
                              </div>
                            </div>

                            {/* Details Info */}
                            <div className="flex flex-1 flex-col gap-3.5 p-4">
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-on-surface-variant">Tiêu đề đề xuất</span>
                                  <button
                                    type="button"
                                    aria-label="Sao chép tiêu đề"
                                    onClick={() => copyToClipboard(clip.title, copyIdTitle)}
                                    className={cn(
                                      "inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-primary",
                                      focusRingClass,
                                    )}
                                    title="Sao chép tiêu đề"
                                  >
                                    {copiedTextId === copyIdTitle ? (
                                      <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                                    ) : (
                                      <Copy className="size-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                                <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-on-surface">
                                  {clip.title || "Không có tiêu đề"}
                                </p>
                              </div>

                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-on-surface-variant">Nội dung đăng tải &amp; Hashtags</span>
                                  <button
                                    type="button"
                                    aria-label="Sao chép mô tả và hashtags"
                                    onClick={() => copyToClipboard(`${clip.description}\n\n${clip.hashtags}`, copyIdDesc)}
                                    className={cn(
                                      "inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-primary",
                                      focusRingClass,
                                    )}
                                    title="Sao chép mô tả"
                                  >
                                    {copiedTextId === copyIdDesc ? (
                                      <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                                    ) : (
                                      <Copy className="size-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                                <p className="mt-1 line-clamp-3 rounded-lg border border-outline-variant bg-surface-container-low/60 p-2.5 text-xs leading-relaxed text-on-surface">
                                  {clip.description || "Không có mô tả."}
                                  {clip.hashtags && <span className="mt-1.5 block font-medium text-primary">{clip.hashtags}</span>}
                                </p>
                              </div>

                              <div>
                                <span className="block text-xs font-medium text-on-surface-variant">Phân tích điểm nổi bật</span>
                                <p className="mt-1 rounded-lg border border-outline-variant bg-surface-container-low/60 p-2.5 text-pretty text-xs leading-relaxed text-on-surface-variant">
                                  {clip.viralReason || "Không có phân tích."}
                                </p>
                              </div>

                              <div className="grid grid-cols-2 gap-2 border-t border-outline-variant pt-3 text-xs tabular-nums text-on-surface-variant">
                                <div>
                                  Thời lượng: <span className="font-semibold text-on-surface">{clip.duration}s</span>
                                </div>
                                <div>
                                  Mốc thời gian:{" "}
                                  <span className="font-semibold text-on-surface">
                                    {clip.startTime}s – {clip.endTime}s
                                  </span>
                                </div>
                              </div>

                              <a
                                href={clip.videoUrl}
                                download
                                target="_blank"
                                rel="noreferrer"
                                className={cn(
                                  "mt-auto inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 py-2 text-sm font-medium text-on-surface transition-colors duration-150 hover:border-primary hover:text-primary",
                                  focusRingClass,
                                )}
                              >
                                <Download className="size-4" aria-hidden="true" />
                                <span>Tải clip xuống</span>
                              </a>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center py-6 text-center lg:py-8">
            <div className="space-y-2.5">
              <h2 className={cn("mx-auto max-w-3xl", assistantStudioTitleClass)}>
                <span className={assistantStudioTitleAccentClass}>Cắt video dài</span>{" "}
                <span className="text-on-surface">thành clip ngắn nổi bật</span>{" "}
                <span className="text-primary">cùng AI</span>
              </h2>
              <p className="mx-auto max-w-xl text-pretty text-sm text-on-surface-variant sm:text-base">
                Dán đường dẫn hoặc tải video lên để AI tự động tách phân cảnh và xuất clip dọc 9:16.
              </p>
            </div>

            <div className="my-5 flex w-full justify-center">
              <AssistantStudioHeroSlideshow slides={longToShortHeroSlides} />
            </div>
          </div>
        )}
      </section>

      {/* HISTORY DRAWER */}
      <AssistantStudioHistoryDrawer open={showHistory} title="Lịch sử video đã cắt" onClose={() => setShowHistory(false)}>
        <section aria-label="Danh sách dự án cắt video" aria-busy={loading} className="py-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
              <Film className="size-3.5" aria-hidden="true" />
              <span className="tabular-nums">{projects.length} dự án</span>
            </span>
            <button hidden
              type="button"
              onClick={() => fetchProjects()}
              disabled={loading}
              aria-label="Làm mới danh sách dự án"
              className={cn(
                "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 text-xs font-medium text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface disabled:opacity-50",
                focusRingClass,
              )}
            >
              <RefreshCw className={cn("size-3.5", loading && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
          </div>

          {loading && projects.length === 0 ? (
            <p role="status" className="py-3 text-sm text-on-surface-variant">
              Đang tải lịch sử…
            </p>
          ) : projects.length === 0 ? (
            <p className="py-3 text-pretty text-sm text-on-surface-variant">Video bạn cắt sẽ xuất hiện ở đây.</p>
          ) : (
            <ul className="space-y-2">
              {projects.map((proj) => {
                const isActive = selectedProject?.projectId === proj.projectId;
                return (
                  <li key={proj._id}>
                    <button
                      type="button"
                      onClick={() => handleSelectProject(proj)}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors duration-150",
                        focusRingClass,
                        isActive
                          ? "border-primary bg-primary/10"
                          : "border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-on-surface" title={proj.name}>
                          {proj.name || `Video #${proj.projectId}`}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <span className="text-xs tabular-nums text-on-surface-variant">
                            {new Date(proj.createdAt).toLocaleDateString("vi-VN")}
                          </span>
                          {getStatusBadge(proj.status)}
                        </div>
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </AssistantStudioHistoryDrawer>
    </div>
  );
}
